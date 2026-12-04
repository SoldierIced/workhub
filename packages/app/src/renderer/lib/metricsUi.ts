import { addDays, findProvider, localDay, flowMetricErrorOf, flowMetricParts, type FlowMap, type FlowMapReading, type FlowMetricError, type FlowMetricReading, type FlowPartRef } from '@workhub/core'
import type { MetricErrorCode, MetricRow } from '@shared/metrics-api'
import type { MessageKey } from '../i18n/translate'

/** A rate is a percentage from 0 to 100; a count is shown with thousands separators. */
export type MetricValueKind = 'count' | 'rate'

const nf = new Map<string, Intl.NumberFormat>()
function formatter(locale: string, digits: number): Intl.NumberFormat {
  const key = `${locale}:${digits}`
  let f = nf.get(key)
  if (!f) {
    f = new Intl.NumberFormat(locale, { maximumFractionDigits: digits })
    nf.set(key, f)
  }
  return f
}

/** One value as the screens show it: "12.5 %" for a rate, "1,234" for a count, a dash for none. */
export function formatMetricValue(value: number | undefined, kind: MetricValueKind, locale: string): string {
  if (value === undefined || !Number.isFinite(value)) return '–'
  if (kind === 'rate') return `${formatter(locale, 1).format(value)} %`
  return formatter(locale, Number.isInteger(value) ? 0 : 2).format(value)
}

export const METRIC_ERROR_KEY: Record<MetricErrorCode, MessageKey> = {
  noConnection: 'metrics.error.noConnection',
  providerMismatch: 'metrics.error.providerMismatch',
  incomplete: 'metrics.error.incomplete',
  auth: 'metrics.error.auth',
  rateLimited: 'metrics.error.rateLimited',
  unreachable: 'metrics.error.unreachable',
  badResponse: 'metrics.error.badResponse',
  unknownMember: 'metrics.error.unknownMember',
  failed: 'metrics.error.failed'
}
export const METRIC_STALE_KEY = { budget: 'metrics.stale.budget', backoff: 'metrics.stale.backoff' } as const satisfies Record<NonNullable<MetricRow['stale']>, MessageKey>
export const METRIC_WARNING_KEY = { ratioOver100: 'metrics.warning.ratioOver100' } as const satisfies Record<NonNullable<MetricRow['warning']>, MessageKey>

/** What a row says about its health, as message keys: the error (with the source's own words as a tooltip), why it is stale, and any warning. Nothing when it is fine. */
export interface MetricRowStatus {
  error?: { key: MessageKey; detail?: string }
  stale?: MessageKey
  warning?: MessageKey
}

export function metricRowStatus(row: Pick<MetricRow, 'error' | 'stale' | 'warning'>): MetricRowStatus {
  const out: MetricRowStatus = {}
  if (row.error) out.error = { key: METRIC_ERROR_KEY[row.error.code] ?? METRIC_ERROR_KEY.failed, ...(row.error.detail ? { detail: row.error.detail } : {}) }
  if (row.stale) out.stale = METRIC_STALE_KEY[row.stale]
  if (row.warning) out.warning = METRIC_WARNING_KEY[row.warning]
  return out
}

/** Where a metric comes from: the connection's name and its provider ("Acme analytics · Mixpanel"); empty for a ratio, which has none. */
export function metricSource(row: Pick<MetricRow, 'connectionId' | 'connectionName' | 'provider'>): { name: string; provider: string } | null {
  if (!row.connectionId && !row.connectionName && !row.provider) return null
  const provider = row.provider ? (findProvider(row.provider)?.name ?? row.provider) : ''
  return { name: row.connectionName || row.connectionId || '', provider }
}

/** The values of the 14-day sparkline, oldest first. */
export const metricSparkValues = (row: Pick<MetricRow, 'days'>): number[] => row.days.slice(-14).map((d) => d.value)

/** Days the "typical" value of a metric averages: the complete days before the one compared. */
export const METRIC_TYPICAL_DAYS = 7

/**
 * What a metric card leads with: its last complete day (yesterday, or for a funnel the day its lag
 * makes final), how it compares with the typical day (the mean of the up to 7 stored days before
 * it), and today so far. The change is a percentage for a count and points for a rate. Nothing is
 * compared without a typical day.
 */
export interface MetricSummary {
  /** The day compared: the last complete one. */
  day: string
  /** Its value; named `yesterday` because it is yesterday unless the metric has a longer lag. */
  yesterday?: number
  today?: number
  typical?: number
  change?: { value: number; unit: 'pct' | 'pts' }
  /** The change goes the way the file calls bad (a drop where down is bad). */
  worse?: boolean
}

export function metricSummary(row: Pick<MetricRow, 'days' | 'kind' | 'direction' | 'lagDays'>, today: string): MetricSummary {
  const day = addDays(today, -Math.max(1, row.lagDays ?? 1))
  const byDay = new Map(row.days.map((d) => [d.day, d.value]))
  const yesterday = byDay.get(day)
  const todayValue = byDay.get(today)
  const before = row.days.filter((d) => d.day < day).slice(-METRIC_TYPICAL_DAYS)
  const typical = before.length > 0 ? before.reduce((sum, d) => sum + d.value, 0) / before.length : undefined
  const out: MetricSummary = { day, ...(yesterday !== undefined ? { yesterday } : {}), ...(todayValue !== undefined ? { today: todayValue } : {}), ...(typical !== undefined ? { typical } : {}) }
  if (yesterday === undefined || typical === undefined) return out
  const change = row.kind === 'rate' ? { value: yesterday - typical, unit: 'pts' as const } : typical > 0 ? { value: ((yesterday - typical) / typical) * 100, unit: 'pct' as const } : undefined
  if (!change) return out
  return { ...out, change, worse: row.direction === 'upIsBad' ? change.value > 0 : change.value < 0 }
}

/** "+4.1 %" or "−2.3 pts": the change as the card shows it, with a real minus sign. */
export function formatMetricChange(change: NonNullable<MetricSummary['change']>, locale: string): string {
  const n = Math.abs(change.value)
  const sign = change.value > 0 ? '+' : change.value < 0 ? '\u2212' : ''
  return `${sign}${formatter(locale, n >= 10 ? 0 : 1).format(n)} ${change.unit === 'pct' ? '%' : 'pts'}`
}

/** One column of a metric's chart: a calendar day, its value when one is stored, and whether it is today (still counting). */
export interface MetricChartDay {
  day: string
  value?: number
  partial: boolean
}

/** The last `count` calendar days up to today, oldest first, each with its value when stored: a day without one stays a gap. */
export function metricChartDays(row: Pick<MetricRow, 'days'>, today: string, count: number): MetricChartDay[] {
  const byDay = new Map(row.days.map((d) => [d.day, d.value]))
  const out: MetricChartDay[] = []
  for (let i = count - 1; i >= 0; i--) {
    const day = addDays(today, -i)
    const value = byDay.get(day)
    out.push({ day, ...(value !== undefined ? { value } : {}), partial: i === 0 })
  }
  return out
}

/** A short axis value: "4.5k", "1.2M", "63 %". */
export function formatMetricAxis(value: number, kind: MetricValueKind, locale: string): string {
  if (kind === 'rate') return `${formatter(locale, 0).format(value)} %`
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

/** A value on a part of a flow map: what the diagram, the drawer and the prompt show for a part that carries a metric. */
export type FlowMetricShown = { id: string } & ({ state: 'reading'; reading: FlowMetricReading } | { state: 'error'; code: FlowMetricError } | { state: 'pending' })

/** Part (`<of>:<key>`) to metric id of every part of the map that shows a metric. */
export function metricPartIndex(map: FlowMap): Map<string, string> {
  return new Map(flowMetricParts(map).map((p) => [`${p.of}:${p.key}`, p.id]))
}

/**
 * What a part of the map shows when it carries a metric: its reading (day values), the reason it has none, or "no numbers yet"
 * (no reading at all: Health is off or the map has not been read). Null for a part that is not a metric part.
 */
export function flowMetricShown(map: FlowMap, reading: FlowMapReading | undefined, part: FlowPartRef): FlowMetricShown | null {
  const id = metricPartIndex(map).get(`${part.of}:${part.key}`)
  if (id === undefined) return null
  if (!reading) return { id, state: 'pending' }
  const found = reading.metrics?.[part.key]
  if (found) return { id, state: 'reading', reading: found }
  const text = reading.errors[part.key]
  return { id, state: 'error', code: flowMetricErrorOf(text) ?? (text ? 'failed' : 'notRead') }
}

export const FLOW_METRIC_ERROR_KEY: Record<FlowMetricError, MessageKey> = {
  unknownMetric: 'flowMaps.metric.error.unknownMetric',
  notInEnvironment: 'flowMaps.metric.error.notInEnvironment',
  notRead: 'flowMaps.metric.error.notRead',
  failed: 'flowMaps.metric.error.failed'
}
export const FLOW_METRIC_HINT_KEY: Record<FlowMetricError, MessageKey> = {
  unknownMetric: 'flowMaps.metric.errorHint.unknownMetric',
  notInEnvironment: 'flowMaps.metric.errorHint.notInEnvironment',
  notRead: 'flowMaps.metric.errorHint.notRead',
  failed: 'flowMaps.metric.errorHint.failed'
}

/** "today / yesterday" of a reading, each formatted for its kind. */
export function flowMetricValues(reading: FlowMetricReading, locale: string): { today: string; yesterday: string } {
  return { today: formatMetricValue(reading.today, reading.kind, locale), yesterday: formatMetricValue(reading.yesterday, reading.kind, locale) }
}

/**
 * The day a metric's card calls today: this computer's day, or the newest stored day when the
 * source's time zone is already a day ahead, so its newest column is never left out.
 */
export function metricToday(row: Pick<MetricRow, 'days'>, now: number): string {
  const local = localDay(now)
  const newest = row.days.at(-1)?.day
  return newest !== undefined && newest > local ? newest : local
}

/** The typical day as the screens write it: a mean of counts is rounded (to tenths below 100), a rate keeps its decimal. */
export function formatMetricTypical(value: number, kind: MetricValueKind, locale: string): string {
  if (kind === 'rate') return formatMetricValue(value, kind, locale)
  return formatMetricValue(Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10, kind, locale)
}
