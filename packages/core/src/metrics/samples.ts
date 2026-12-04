/**
 * The metrics of a profile as a source of the metric alert engine (`../alerts`): what each metric
 * is, and its stored days as samples. Only complete days are sent: a day in course reads as a
 * drop, so today is never scored, a day counts only once it was read after it ended, and a metric
 * may wait longer (`metricLagDays`).
 */
import { addDays, localDay } from '../alerts/days'
import type { MetricCollection, MetricCoverageScope, MetricDefinition, MetricSample } from '../alerts/types'
import { metricAbsentIsZero, metricKind, metricLagDays, ratioMembers, type MetricSpec, type MetricsDocument } from './document'
import { metricReadThrough, type MetricHistory } from './history'
import type { MetricDay } from './provider'

export const METRICS_SOURCE = 'metrics'
const DAY_MS = 86_400_000

/** The id a metric of the file has in the alert engine (rule overrides are keyed by it). */
export const metricDefinitionId = (id: string): string => `${METRICS_SOURCE}.${id}`

export function metricDefinitions(document: MetricsDocument): MetricDefinition[] {
  return document.metrics.map((m) => {
    const kind = metricKind(m)
    return {
      id: metricDefinitionId(m.id),
      label: m.label,
      source: METRICS_SOURCE,
      direction: m.direction,
      kind,
      // A count's day that was read and brought nothing is a zero; a rate's is unknown.
      ...(absentIsZero(m) ? { absentIsZero: true } : {}),
      ...(m.expectDaily ? { expectDaily: true } : {}),
      ...(m.link ? { link: m.link } : {})
    }
  })
}

const round1 = (n: number): number => Math.round(n * 10) / 10

/**
 * The days of a ratio: numerator over denominator as a percentage, for the days both have and the
 * denominator is not 0. `zeros` is the range of days the numerator was read complete when it is a
 * count: a day in it with nothing stored is a zero (the step stopped), so the ratio is 0 % and not unknown.
 */
export function ratioDays(numerator: readonly MetricDay[], denominator: readonly MetricDay[], zeros?: { from: string; through: string }): MetricDay[] {
  const above = new Map(numerator.map((n) => [n.day, n.value]))
  const out: MetricDay[] = []
  for (const d of denominator) {
    if (!(d.value > 0)) continue
    const value = above.get(d.day) ?? (zeros && d.day >= zeros.from && d.day <= zeros.through ? 0 : undefined)
    if (value !== undefined) out.push({ day: d.day, value: round1((value / d.value) * 100), base: d.value })
  }
  return out
}

/** A metric whose read day with nothing stored means zero (`metricAbsentIsZero`). */
const absentIsZero = metricAbsentIsZero

/** What is stored for a metric: its own history, or for a ratio the history computed from its members. */
export interface MetricStored {
  days: MetricDay[]
  /** The days read: from the oldest day asked to the day of the last read (for a ratio, what both members cover). */
  readFrom: string
  readThrough: string
  fetchedAt: number
}

/** The stored days of a metric of the file; nothing when it (or a member of its ratio) was never read. */
export function metricStored(document: MetricsDocument, spec: MetricSpec, historyOf: (spec: MetricSpec) => MetricHistory | undefined): MetricStored | undefined {
  if (spec.query.type !== 'ratio') {
    const h = historyOf(spec)
    return h ? { days: h.days, readFrom: h.readFrom, readThrough: metricReadThrough(h), fetchedAt: h.fetchedAt } : undefined
  }
  const members = ratioMembers(document, spec)
  const n = members && historyOf(members.numerator)
  const d = members && historyOf(members.denominator)
  if (!n || !d) return undefined
  const through = [metricReadThrough(n), metricReadThrough(d)].sort()[0]!
  // Only days the numerator was read after they ended: a day read in its first minutes had nothing yet, which is not a zero.
  const zeros = members && absentIsZero(members.numerator) ? { from: n.readFrom, through: addDays(metricReadThrough(n), -1) } : undefined
  return { days: ratioDays(n.days, d.days, zeros), readFrom: n.readFrom > d.readFrom ? n.readFrom : d.readFrom, readThrough: through, fetchedAt: Math.min(n.fetchedAt, d.fetchedAt) }
}

/** The start of the local day after `day`, in epoch ms: when `day` ended. */
function dayEnd(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + 1).getTime()
}

/**
 * The samples of a profile's metrics at `now`, with the days that were read. A day is sent only
 * when it was read after it ended: a value read at five in the afternoon is not that day's value,
 * and scoring it would read as a drop. A sample's `at` is the moment its day became old enough to
 * score, so a metric that stops reporting is seen as missing a day later. `failingSince` says since
 * when the reads of a metric fail (nothing when they do not): days that wait for a read are not
 * "missing" while nobody tried to read them, and are a day after the reads started to fail.
 */
export function metricSamples(document: MetricsDocument, historyOf: (spec: MetricSpec) => MetricHistory | undefined, now: number, failingSince?: (spec: MetricSpec) => number | undefined): MetricCollection {
  const today = localDay(now)
  const samples: MetricSample[] = []
  const covered: MetricCoverageScope[] = []
  for (const spec of document.metrics) {
    const stored = metricStored(document, spec, historyOf)
    if (!stored) continue
    const lag = Math.max(1, metricLagDays(document, spec))
    const newest = addDays(today, -lag)
    // The last day read after it ended: the day before the last read.
    const complete = addDays(stored.readThrough, -1)
    const through = complete < newest ? complete : newest
    const metric = metricDefinitionId(spec.id)
    const sent = stored.days.filter((d) => d.day <= through)
    sent.forEach((d, i) => {
      // Days old enough to score that were not read since they ended say nothing yet. A metric
      // that was up to date at its last read is not "missing" for that: its clock runs from now
      // (the app was closed or asleep), or from the first read that failed (the source stopped).
      const waiting = through < newest && i === sent.length - 1 && d.day === through
      const scorable = dayEnd(d.day) + (lag - 1) * DAY_MS
      const failing = waiting ? failingSince?.(spec) : undefined
      const at = Math.min(now, waiting ? (failing !== undefined ? Math.max(scorable, failing) : now) : scorable)
      samples.push({ metric, subject: spec.id, day: d.day, value: d.value, ...(d.base !== undefined ? { base: d.base } : {}), source: METRICS_SOURCE, at, ...(spec.link ? { link: spec.link } : {}) })
    })
    for (let day = stored.readFrom; day <= through; day = addDays(day, 1)) covered.push({ source: METRICS_SOURCE, metric, day })
  }
  return { samples, covered }
}
