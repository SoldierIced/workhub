import { addDays, BREAKDOWN_STEPS, type MetricGoal } from '@workhub/core'
import { BREAKDOWN_OTHER, type BreakdownRangeDays, type MetricBreakdownDays, type MetricRow, type MetricViewFunnel, type MetricViewInfo } from '@shared/metrics-api'
import { translate, type Locale, type MessageKey } from '../i18n/translate'
import { changeOf, type MetricChange } from './metricsInsight'
import { formatMetricValue, type MetricValueKind } from './metricsUi'

/**
 * The dashboard of a view (Health → Metrics with a view chosen): the plain-language summary, the
 * funnel across sources, the KPI tiles, the campaign markers and the reasons per day. Everything
 * here is computed from numbers already on screen (or one split asked for); nothing is stored and
 * no text is written by a model.
 */

/** Where a metric's number comes from, in words a product team uses. */
export type SourceKind = 'app' | 'backend' | 'campaigns' | 'calculated'

/** The source of a metric by its query type: Mixpanel is the app, Elastic the backend, MoEngage the campaigns, a ratio is calculated. */
export function sourceKindOfType(type: string): SourceKind {
  if (type.startsWith('mixpanel.')) return 'app'
  if (type.startsWith('elastic.')) return 'backend'
  // A chart of MoEngage's analytics counts what people do in the app; only its campaigns are campaigns.
  if (type === 'moengage.chart') return 'app'
  if (type.startsWith('moengage.')) return 'campaigns'
  return 'calculated'
}

/** The source of a person lookup source by its provider. */
export function sourceKindOfProvider(provider: string): SourceKind {
  if (provider === 'mixpanel') return 'app'
  if (provider === 'moengage') return 'campaigns'
  if (provider.startsWith('elastic')) return 'backend'
  return 'calculated'
}

/** The categorical slot (`--wh-series-N`) that marks each source; 0 is the neutral gray. Fixed, so a source keeps its color everywhere. */
export const SOURCE_SLOT: Record<SourceKind, number> = { app: 1, campaigns: 2, backend: 7, calculated: 0 }
export const SOURCE_KEY: Record<SourceKind, MessageKey> = {
  app: 'metrics.source.app',
  backend: 'metrics.source.backend',
  campaigns: 'metrics.source.campaigns',
  calculated: 'metrics.source.calculated'
}

/** The range the dashboard speaks of: the last complete day, or the 7 days that end on it. */
export type DashboardRange = 'yesterday' | 'week'
export const DASHBOARD_RANGES: readonly DashboardRange[] = ['yesterday', 'week']
export const RANGE_DAYS: Record<DashboardRange, number> = { yesterday: 1, week: 7 }
/** Days a typical day averages (the days with a value before the one compared). */
const TYPICAL_DAYS = 7

/** The last day every metric given has complete: today minus the longest lag (yesterday at least). */
export function lastCompleteDay(rows: readonly Pick<MetricRow, 'lagDays'>[], today: string): string {
  const lag = Math.max(1, ...rows.map((r) => r.lagDays ?? 1))
  return addDays(today, -lag)
}

/** The days of a range that ends on `endDay`, oldest first. */
export function rangeDays(endDay: string, days: number): string[] {
  const out: string[] = []
  for (let i = days - 1; i >= 0; i--) out.push(addDays(endDay, -i))
  return out
}

/** A metric over a range against what is usual: a typical day (the mean of the 7 days with a value before), or for a week the 7 days before it. */
export interface RangeValue {
  value?: number
  typical?: number
  change?: MetricChange
}

function aggregate(values: readonly number[], kind: MetricValueKind): number | undefined {
  if (values.length === 0) return undefined
  const sum = values.reduce((a, b) => a + b, 0)
  return kind === 'rate' ? sum / values.length : sum
}

/** A count adds up over the range, a rate is averaged; a range with no value at all has none. */
export function rangeValue(row: Pick<MetricRow, 'days' | 'kind'>, endDay: string, range: DashboardRange): RangeValue {
  const byDay = new Map(row.days.map((d) => [d.day, d.value]))
  const n = RANGE_DAYS[range]
  const pick = (days: readonly string[]) => days.flatMap((d) => (byDay.has(d) ? [byDay.get(d)!] : []))
  const current = pick(rangeDays(endDay, n))
  const value = aggregate(current, row.kind)
  let typical: number | undefined
  if (range === 'yesterday') {
    const before = row.days.filter((d) => d.day < endDay).slice(-TYPICAL_DAYS)
    typical = before.length > 0 ? before.reduce((s, d) => s + d.value, 0) / before.length : undefined
  } else {
    // A week before with fewer days read (the history starts inside it) would read as a jump.
    const previous = pick(rangeDays(addDays(endDay, -n), n))
    typical = previous.length >= current.length ? aggregate(previous, row.kind) : undefined
  }
  const change = value !== undefined ? changeOf(value, typical, row.kind) : undefined
  return { ...(value !== undefined ? { value } : {}), ...(typical !== undefined ? { typical } : {}), ...(change ? { change } : {}) }
}

/** What a goal is compared with: the value of a rate, and the daily mean of a count (a goal is per day). */
export function goalValue(value: number, kind: MetricValueKind, range: DashboardRange): number {
  return kind === 'count' ? value / RANGE_DAYS[range] : value
}

export type GoalState = 'below' | 'above' | 'within'
export function goalState(goal: MetricGoal, value: number): GoalState {
  if (goal.min !== undefined && value < goal.min) return 'below'
  if (goal.max !== undefined && value > goal.max) return 'above'
  return 'within'
}

/** "25–30 %", "at least 300", "at most 5 %". */
export function formatGoal(goal: MetricGoal, kind: MetricValueKind, locale: Locale): string {
  const plain = (v: number) => formatMetricValue(v, 'count', locale)
  if (goal.min !== undefined && goal.max !== undefined) return translate(locale, 'metrics.goal.range', { min: plain(goal.min), max: formatMetricValue(goal.max, kind, locale) })
  if (goal.min !== undefined) return translate(locale, 'metrics.goal.min', { min: formatMetricValue(goal.min, kind, locale) })
  if (goal.max !== undefined) return translate(locale, 'metrics.goal.max', { max: formatMetricValue(goal.max, kind, locale) })
  return ''
}

/* ---------------------------------------------------------------- markers */

/** A day on which one or more marker metrics (a campaign that went out) had a value above 0. */
export interface MarkerDay {
  day: string
  labels: string[]
}

/** The days of the marker metrics with a value above 0, by day, each with the labels of the markers of that day. */
export function markerDays(rows: readonly Pick<MetricRow, 'id' | 'label' | 'days'>[], markerIds: readonly string[] | undefined): Map<string, string[]> {
  const out = new Map<string, string[]>()
  if (!markerIds?.length) return out
  const byId = new Map(rows.map((r) => [r.id, r]))
  for (const id of markerIds) {
    const row = byId.get(id)
    if (!row) continue
    for (const d of row.days) if (d.value > 0) out.set(d.day, [...(out.get(d.day) ?? []), row.label])
  }
  return out
}

/* ---------------------------------------------------------------- funnel */

export interface FunnelStep {
  metric: string
  label: string
  kind: MetricValueKind
  source: SourceKind
  value?: number
  /** Percent of the first step (counts only). */
  ofFirst?: number
  /** Against the step before: what was lost (negative when this step is larger), and that as a percent of it. */
  drop?: { lost: number; pct: number }
  /** The `reasons` entry of the funnel that explains the drop before this step. */
  reason?: MetricViewFunnel['reasons'][number]
}

/**
 * The funnel's steps over the range: each step's total, its share of the first step and the drop
 * from the step before. The steps can come from different sources, so these are daily totals, not
 * the same people walking through.
 */
export function funnelSteps(funnel: MetricViewFunnel, rows: readonly MetricRow[], endDay: string, range: DashboardRange): FunnelStep[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const steps: FunnelStep[] = funnel.steps.map((s, i) => {
    const row = byId.get(s.metric)
    const value = row ? rangeValue(row, endDay, range).value : undefined
    const reason = funnel.reasons.find((r) => r.step === i + 1)
    return { metric: s.metric, label: s.label, kind: row?.kind ?? 'count', source: sourceKindOfType(row?.type ?? ''), ...(value !== undefined ? { value } : {}), ...(reason ? { reason } : {}) }
  })
  const first = steps[0]
  steps.forEach((s, i) => {
    if (s.value === undefined || s.kind !== 'count') return
    if (first?.value !== undefined && first.kind === 'count' && first.value > 0) s.ofFirst = (s.value / first.value) * 100
    const prev = steps[i - 1]
    if (i > 0 && prev?.value !== undefined && prev.kind === 'count' && prev.value > 0) s.drop = { lost: prev.value - s.value, pct: ((prev.value - s.value) / prev.value) * 100 }
  })
  return steps
}

/** The index of the step with the largest drop (in percent) from the one before; `withReason` keeps only steps that have reasons. */
export function biggestDrop(steps: readonly FunnelStep[], withReason = false): number | undefined {
  let best: number | undefined
  steps.forEach((s, i) => {
    if (!s.drop || s.drop.pct <= 0 || (withReason && !s.reason)) return
    if (best === undefined || s.drop.pct > steps[best]!.drop!.pct) best = i
  })
  return best
}

/* ---------------------------------------------------------------- reasons */

/** A segment of a split over a range, with its label and its share of the whole. */
export interface ReasonShare {
  segment: string
  label: string
  value: number
  /** Percent of the range's total. */
  share: number
}

/** A segment's label: the view's own word for the raw value, "Other" for the rest. */
export function reasonLabel(segment: string, labels: Readonly<Record<string, string>> | undefined, other: string): string {
  if (segment === BREAKDOWN_OTHER) return other
  return labels && Object.hasOwn(labels, segment) ? labels[segment]! : segment
}

/** The segments of a count split summed over the days of the range (the ones the split covers), largest first, "Other" last. */
export function reasonShares(detail: Pick<MetricBreakdownDays, 'days' | 'segments' | 'kind'>, days: readonly string[], labels: Readonly<Record<string, string>> | undefined, other: string): ReasonShare[] {
  if (detail.kind !== 'count') return []
  const at = days.map((d) => detail.days.indexOf(d)).filter((i) => i >= 0)
  const summed = detail.segments.map((s) => ({ segment: s.segment, value: at.reduce((sum, i) => sum + (s.values[i] ?? 0), 0) }))
  const total = summed.reduce((a, s) => a + s.value, 0)
  if (total <= 0) return []
  return summed
    .filter((s) => s.value > 0)
    .map((s) => ({ ...s, label: reasonLabel(s.segment, labels, other), share: (s.value / total) * 100 }))
    .sort((a, b) => (a.segment === BREAKDOWN_OTHER ? 1 : b.segment === BREAKDOWN_OTHER ? -1 : b.value - a.value))
}

/** Whether the range is fully inside the days a split covers. */
export function coversRange(detail: Pick<MetricBreakdownDays, 'days'>, days: readonly string[]): boolean {
  return days.every((d) => detail.days.includes(d))
}

/** The splits of a metric drawn as stacked bars per day: count splits only (a funnel's steps are rates). */
export function stackableSplits(row: Pick<MetricRow, 'breakdowns'>): string[] {
  return (row.breakdowns ?? []).filter((by) => by !== BREAKDOWN_STEPS)
}

/** The range to ask a split for so it covers `needed` days back from today: the shortest that does, within the source's limit. */
export function splitRangeFor(neededDays: number, maxDays?: number): BreakdownRangeDays | undefined {
  const fits = ([7, 30, 90] as const).filter((r) => maxDays === undefined || r <= maxDays)
  return fits.find((r) => r >= neededDays) ?? fits.at(-1)
}

/* ---------------------------------------------------------------- summary */

/** What a key number is wrapped in (private-use characters: never typed, never copied). */
export const EMPHASIS_OPEN = '\uE000'
export const EMPHASIS_CLOSE = '\uE001'

/** What marks a phrase the sentence shows in the danger color (a move the wrong way for its metric). */
export const BAD_OPEN = '\uE002'
export const BAD_CLOSE = '\uE003'

/** A piece of a sentence: plain, or emphasized (bold), or in the danger color. */
export interface SummaryPart {
  text: string
  strong: boolean
  tone?: 'bad'
}

/** A sentence cut into plain and emphasized parts. */
export function summaryParts(sentence: string): SummaryPart[] {
  const out: SummaryPart[] = []
  let strong = false
  let bad = false
  let buf = ''
  const flush = () => {
    if (buf) out.push({ text: buf, strong, ...(bad ? { tone: 'bad' as const } : {}) })
    buf = ''
  }
  for (const ch of sentence) {
    if (ch === EMPHASIS_OPEN || ch === EMPHASIS_CLOSE) {
      flush()
      strong = ch === EMPHASIS_OPEN
    } else if (ch === BAD_OPEN || ch === BAD_CLOSE) {
      flush()
      bad = ch === BAD_OPEN
    } else buf += ch
  }
  flush()
  return out
}

/** A sentence without its marks. */
export const plainSentence = (sentence: string): string => sentence.replace(/[\uE000-\uE003]/g, '')

/** The summary as one text to copy: a title line, then the sentences. */
export function summaryText(title: string, sentences: readonly string[]): string {
  return [title, ...sentences.map(plainSentence)].join('\n')
}

/** The shares of a split without the segment that went on (`pass`), each as a share of the rest. */
export function lostShares(shares: readonly ReasonShare[], pass: string | undefined): ReasonShare[] {
  if (pass === undefined || !shares.some((s) => s.segment === pass)) return [...shares]
  const rest = shares.filter((s) => s.segment !== pass)
  const total = rest.reduce((a, s) => a + s.value, 0)
  return rest.map((s) => ({ ...s, share: total > 0 ? (s.value / total) * 100 : 0 }))
}

/** The view's metrics a summary or tiles speak of. */
export function dashboardRows(view: Pick<MetricViewInfo, 'metrics'>, rows: readonly MetricRow[]): MetricRow[] {
  const byId = new Map(rows.map((r) => [r.id, r]))
  return view.metrics.flatMap((id) => byId.get(id) ?? [])
}

/** The query type of a campaign metric. */
const CAMPAIGN_METRIC = 'moengage.campaign'

/**
 * The metric a view's campaigns are set against: its first metric with a goal, else the last step
 * of its funnel, else its first metric. Never a campaign or a marker (a campaign is not compared
 * with itself); nothing when the view holds only those.
 */
export function viewLeadMetric(view: Pick<MetricViewInfo, 'metrics' | 'funnel' | 'markers'>, rows: readonly MetricRow[]): MetricRow | undefined {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const markers = new Set(view.markers ?? [])
  const usable = (r: MetricRow | undefined): r is MetricRow => r !== undefined && !markers.has(r.id) && r.type !== CAMPAIGN_METRIC
  const own = view.metrics.map((id) => byId.get(id)).filter(usable)
  const last = view.funnel ? byId.get(view.funnel.steps.at(-1)!.metric) : undefined
  return own.find((r) => r.goal) ?? (usable(last) ? last : undefined) ?? own[0]
}
