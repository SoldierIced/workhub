/**
 * What may explain a metric's move on one day, from every source the profile reads: the step
 * before it in the view's funnel, other metrics that moved against their direction (a backend error
 * count up), campaigns that went out or did not, what is usual for that weekday, open alerts and,
 * once the day was read, the log sources against their typical day. Pure: it reads nothing.
 */
import { addDays } from '@workhub/core'
import type { MetricDayDetail, MetricRow, MetricViewInfo } from '@shared/metrics-api'
import type { MessageKey } from '../i18n/translate'
import { sourceKindOfType, type SourceKind } from './metricsDashboard'
import { changeOf, metricDayStats, type MetricChange } from './metricsInsight'
import { formatMetricChange, formatMetricTypical, formatMetricValue } from './metricsUi'

/** `upstream`: the funnel step before moved the same way; `related`: another metric moved against its direction; `campaign` / `noCampaign`: one went out, or did not when it usually does; `weekday`: usual for that weekday; `alerts`: it has open alerts; `logs`: a log source was above its typical day. */
export type CauseKind = 'upstream' | 'related' | 'campaign' | 'noCampaign' | 'weekday' | 'alerts' | 'logs'

export interface MetricCause {
  kind: CauseKind
  /** Which source says it. */
  source: SourceKind
  /** `bad`: it may explain a move for the worse; `good`: for the better; `neutral`: context. */
  tone: 'bad' | 'good' | 'neutral'
  /** The metric or log source the cause is about. */
  id?: string
  label?: string
  /** Its value that day, its typical day and the change between them. */
  value?: number
  typical?: number
  change?: MetricChange
  valueKind?: 'count' | 'rate'
  /** Open alerts (`alerts`), or the top group of a log source (`logs`). */
  count?: number
  detail?: string
  /** The day looked at (`YYYY-MM-DD`), for the causes that speak of its weekday. */
  day?: string
}

export interface MetricCausesInput {
  row: MetricRow
  /** The day looked at (`YYYY-MM-DD`). */
  day: string
  /** Every metric of the file. */
  rows: readonly MetricRow[]
  /** The view shown, when one is. */
  view?: Pick<MetricViewInfo, 'metrics' | 'funnel' | 'markers'>
  /** Open alerts of the metric. */
  alerts?: number
  /** The day as read from the sources, when the user asked for it. */
  detail?: MetricDayDetail
}

/** Causes listed for one metric and day. */
export const CAUSES_MAX = 5

/** The query type of a MoEngage campaign metric. */
export const CAMPAIGN_TYPE = 'moengage.campaign'
/** Campaigns listed as "went out" and as "did not go out" on one day, and log sources named: a busy day must not fill the list with one kind. */
const CAMPAIGNS_PER_KIND = 2
const LOGS_MAX = 2

/** A move of a count of this share (percent) or of a rate of these points is worth saying. */
export const MOVE_STEP = { count: 10, rate: 2 } as const
/** The same for a metric that moved the bad way and is named as another cause. */
export const MOVE_RELATED = { count: 20, rate: 3 } as const
/** A log source this share (percent) above its typical day is named. */
export const LOGS_ABOVE = 20
/** Same weekdays looked back at, and how many must be stored. */
const WEEKS = 4
const WEEKS_MIN = 3
const RELATED_MAX = 2

const ORDER: CauseKind[] = ['upstream', 'logs', 'related', 'noCampaign', 'campaign', 'weekday', 'alerts']

const sign = (n: number): number => (n > 0 ? 1 : n < 0 ? -1 : 0)
const valueOn = (row: Pick<MetricRow, 'days'>, day: string): number | undefined => row.days.find((d) => d.day === day)?.value
/** The change is at least `limit` (percent for a count, points for a rate). */
const atLeast = (change: MetricChange | undefined, limit: { count: number; rate: number }): boolean => !!change && Math.abs(change.value) >= (change.unit === 'pts' ? limit.rate : limit.count) - 1e-9
/** The move is for the worse given what the metric means: a count that rose and is "up is bad", or one that fell and is "down is bad". */
const moveIsBad = (row: Pick<MetricRow, 'direction'>, moved: number): boolean => (row.direction === 'upIsBad' ? moved > 0 : moved < 0)

/** The metric as a cause names it. */
function about(row: MetricRow, source: SourceKind = sourceKindOfType(row.type)): Pick<MetricCause, 'source' | 'id' | 'label'> {
  return { source, id: row.id, label: row.label }
}

/** The causes of `row`'s move on `day`, the most telling first, at most `CAUSES_MAX`. */
export function metricCauses(input: MetricCausesInput): MetricCause[] {
  const { row, day, rows, view } = input
  const stats = metricDayStats(row, day)
  const known = stats.value !== undefined && stats.typical !== undefined
  const moved = known ? sign(stats.value! - stats.typical!) : 0
  const byId = new Map(rows.map((r) => [r.id, r]))
  const inView = view ? new Set(view.metrics) : null
  const pool = inView ? rows.filter((r) => inView.has(r.id)) : rows
  const campaigns = rows.filter((r) => r.type === CAMPAIGN_TYPE && r.id !== row.id && (inView ? inView.has(r.id) || (view?.markers ?? []).includes(r.id) : true))
  const found: MetricCause[] = []

  // The step before moved the same way.
  const at = view?.funnel ? view.funnel.steps.findIndex((s) => s.metric === row.id) : -1
  const before = at > 0 ? byId.get(view!.funnel!.steps[at - 1]!.metric) : undefined
  const upstreamId = before?.id
  if (known && moved !== 0 && before) {
    const s = metricDayStats(before, day)
    if (s.change && s.value !== undefined && sign(s.change.value) === moved && atLeast(s.change, MOVE_STEP)) {
      found.push({ kind: 'upstream', ...about(before), tone: moveIsBad(row, moved) ? 'bad' : 'good', value: s.value, ...(s.typical !== undefined ? { typical: s.typical } : {}), change: s.change, valueKind: before.kind, day })
    }
  }

  // A log source of the day's read above its typical day.
  if (known && input.detail) {
    const logs: MetricCause[] = []
    for (const log of input.detail.logs) {
      const total = log.total
      if (log.error || log.stale || !total || total.typical === undefined) continue
      const change = changeOf(total.value, total.typical, 'count')
      if (!change || change.value < LOGS_ABOVE - 1e-9) continue
      const top = [...log.groups].sort((a, b) => b.value - a.value)[0]
      logs.push({ kind: 'logs', source: 'backend', tone: 'bad', id: log.id, label: log.label, value: total.value, typical: total.typical, change, valueKind: 'count', ...(top ? { detail: top.label ?? top.segment } : {}), day })
    }
    found.push(...logs.sort((a, b) => b.change!.value - a.change!.value).slice(0, LOGS_MAX))
  }

  // Another metric of the view that moved the bad way.
  if (known) {
    const others: MetricCause[] = []
    for (const other of pool) {
      if (other.id === row.id || other.id === upstreamId || other.type === CAMPAIGN_TYPE) continue
      const s = metricDayStats(other, day)
      if (!s.change || s.value === undefined || !moveIsBad(other, s.change.value) || !atLeast(s.change, MOVE_RELATED)) continue
      others.push({ kind: 'related', ...about(other), tone: 'bad', value: s.value, ...(s.typical !== undefined ? { typical: s.typical } : {}), change: s.change, valueKind: other.kind, day })
    }
    others.sort((a, b) => Math.abs(b.change!.value) - Math.abs(a.change!.value))
    found.push(...others.slice(0, RELATED_MAX))
  }

  // A campaign that usually goes out on this weekday and did not.
  if (known) {
    const missing: MetricCause[] = []
    for (const c of campaigns) {
      const v = valueOn(c, day)
      if (v !== undefined && v > 0) continue
      // A source stores only the days a campaign sent something: a day without a value says "did not go out" only when the campaign was read past it.
      if (!readPast(c, day)) continue
      const past = Array.from({ length: WEEKS }, (_, i) => valueOn(c, addDays(day, -7 * (i + 1))))
      if (past.filter((p) => p !== undefined && p > 0).length < WEEKS_MIN) continue
      missing.push({ kind: 'noCampaign', ...about(c, 'campaigns'), tone: moved < 0 ? 'bad' : 'neutral', day })
    }
    found.push(...missing.slice(0, CAMPAIGNS_PER_KIND))
  }

  // A campaign that went out that day.
  const out: MetricCause[] = []
  for (const c of campaigns) {
    const v = valueOn(c, day)
    if (v !== undefined && v > 0) out.push({ kind: 'campaign', ...about(c, 'campaigns'), tone: 'neutral', value: v, valueKind: c.kind, day })
  }
  out.sort((a, b) => b.value! - a.value!)
  found.push(...out.slice(0, CAMPAIGNS_PER_KIND))

  // The move is what the weekday usually brings.
  if (known && stats.change && atLeast(stats.change, MOVE_STEP)) {
    const same = Array.from({ length: WEEKS }, (_, i) => valueOn(row, addDays(day, -7 * (i + 1)))).filter((v): v is number => v !== undefined)
    if (same.length >= WEEKS_MIN && stats.value! >= Math.min(...same) && stats.value! <= Math.max(...same)) {
      found.push({ kind: 'weekday', ...about(row), tone: 'neutral', value: stats.value!, typical: same.reduce((a, b) => a + b, 0) / same.length, valueKind: row.kind, day })
    }
  }

  if (input.alerts !== undefined && input.alerts > 0) found.push({ kind: 'alerts', ...about(row), tone: 'bad', count: input.alerts, day })

  const ordered = found.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
  if (ordered.length <= CAUSES_MAX) return ordered
  const kept = ordered.slice(0, CAUSES_MAX)
  // Open alerts are always said: on a busy day they take the last place.
  const open = ordered.find((c) => c.kind === 'alerts')
  if (open && !kept.includes(open)) kept[CAUSES_MAX - 1] = open
  return kept
}

/** How long after a day ended here its numbers are taken as whole: a source whose clock is behind this computer's is still counting that day for a few hours. */
export const DAY_SETTLED_MS = 6 * 60 * 60_000

/**
 * `day` was read and is over: it is inside the unbroken run of reads (`readFrom`), the last read
 * did not fail, and it happened at least `DAY_SETTLED_MS` after the day ended here. A stored later
 * day proves nothing: reads may have skipped the days between.
 */
function readPast(row: Pick<MetricRow, 'readFrom' | 'fetchedAt' | 'error' | 'stale'>, day: string): boolean {
  if (row.error || row.stale || row.readFrom === undefined || row.fetchedAt === undefined || day < row.readFrom) return false
  return row.fetchedAt >= new Date(`${addDays(day, 1)}T00:00:00`).getTime() + DAY_SETTLED_MS
}

/** The weekday of a calendar day (`2026-03-08`) in the user's language: "Sunday". */
export function weekdayName(day: string | undefined, locale: string): string {
  const [y, m, d] = (day ?? '').split('-').map(Number)
  if (!y || !m || !d) return ''
  return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(y, m - 1, d))
}

/** A cause as one sentence, for the screen and for the "Ask Claude" draft. */
export function causeSentence(cause: MetricCause, t: (key: MessageKey, params?: Record<string, string | number>) => string, locale: string): string {
  const label = cause.label ?? ''
  const kind = cause.valueKind ?? 'count'
  const value = formatMetricValue(cause.value, kind, locale)
  // A typical day is a mean: rounded like the rest of the screen rounds it.
  const typical = cause.typical === undefined ? formatMetricValue(undefined, kind, locale) : formatMetricTypical(cause.typical, kind, locale)
  const change = cause.change ? formatMetricChange(cause.change, locale) : ''
  const up = (cause.change?.value ?? 0) > 0
  const weekday = weekdayName(cause.day, locale)
  switch (cause.kind) {
    case 'upstream':
      return t(up ? 'metrics.causes.upstream.rose' : 'metrics.causes.upstream.fell', { label, value, typical, change })
    case 'related':
      return t(up ? 'metrics.causes.related.rose' : 'metrics.causes.related.fell', { label, value, typical, change })
    case 'campaign':
      return t('metrics.causes.campaign', { label, value })
    case 'noCampaign':
      return t('metrics.causes.noCampaign', { label, weekday })
    case 'weekday':
      return t('metrics.causes.weekday', { weekday, typical })
    case 'alerts':
      return t((cause.count ?? 0) === 1 ? 'metrics.causes.alerts.one' : 'metrics.causes.alerts.other', { count: cause.count ?? 0 })
    case 'logs':
      return t(cause.detail ? 'metrics.causes.logs.top' : 'metrics.causes.logs', { label, value, typical, change, detail: cause.detail ?? '' })
  }
}
