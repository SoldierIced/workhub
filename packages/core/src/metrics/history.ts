/**
 * The local history of a metric: one value per day, kept on disk, so a screen is drawn from what
 * is stored and the source is only asked for the days that are not final yet.
 *
 * A source's day (`YYYY-MM-DD`, in the source's own time zone) is taken as the local day of the
 * same date.
 */
import { addDays, isDay, localDay } from '../alerts/days'
import type { MetricQuery } from './document'
import type { MetricDay } from './provider'

/** Days asked for on the first read of a metric: what the alert rules look back over. */
export const METRIC_IMPORT_DAYS = 45
/** Days of history kept. */
export const METRIC_HISTORY_DAYS = 90

export interface MetricHistory {
  /** Days with a value, oldest first; a day missing between `readFrom` and the last read had none. */
  days: MetricDay[]
  /** The oldest day ever asked for. */
  readFrom: string
  /** Every day up to this one is final and is not asked again; null before any day is. */
  settledUntil: string | null
  /** When the source was last asked (epoch ms). */
  fetchedAt: number
}

/** A stable text of a query (keys sorted): two metrics that read the same thing share their history. */
export function metricHistoryKey(query: MetricQuery): string {
  const entries = Object.entries(query).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return JSON.stringify(entries)
}

/**
 * The days to ask the source for: from the first day not final to today, and never more than
 * `maxDays` (`METRIC_IMPORT_DAYS` unless the provider allows fewer per read), which is also what
 * the first read imports.
 */
export function metricHistoryGap(history: MetricHistory | undefined, now: number, maxDays: number = METRIC_IMPORT_DAYS): { fromDay: string; toDay: string } {
  const toDay = localDay(now)
  const start = addDays(toDay, -(Math.max(1, Math.min(METRIC_IMPORT_DAYS, Math.round(maxDays))) - 1))
  const next = history?.settledUntil ? addDays(history.settledUntil, 1) : (history?.readFrom ?? start)
  return { fromDay: next > start ? (next > toDay ? toDay : next) : start, toDay }
}

/**
 * The history after a read of `fromDay` to today: the days read replace the stored ones from
 * `fromDay` on, days older than `METRIC_HISTORY_DAYS` are dropped, and a day becomes final
 * `settleDays` after it ended.
 */
export function mergeMetricHistory(history: MetricHistory | undefined, read: readonly MetricDay[], fromDay: string, now: number, settleDays: number): MetricHistory {
  const today = localDay(now)
  const keepFrom = addDays(today, -(METRIC_HISTORY_DAYS - 1))
  const byDay = new Map<string, MetricDay>()
  for (const d of history?.days ?? []) if (d.day >= keepFrom && d.day < fromDay) byDay.set(d.day, d)
  for (const d of read) {
    if (!isDay(d.day) || d.day < fromDay || d.day > today || d.day < keepFrom || !Number.isFinite(d.value) || d.value < 0) continue
    byDay.set(d.day, { day: d.day, value: d.value, ...(d.base !== undefined && Number.isFinite(d.base) ? { base: d.base } : {}) })
  }
  const days = [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  // Days between the last final day and `fromDay` were never read (the app was closed for longer than
  // one read reaches back): what is stored before them stays, but "read" starts again at `fromDay`.
  const reachedBefore = history ? (history.settledUntil ?? addDays(history.readFrom, -1)) : undefined
  const joined = history !== undefined && reachedBefore !== undefined && reachedBefore >= addDays(fromDay, -1)
  const oldest = joined && history.readFrom < fromDay ? history.readFrom : fromDay
  const readFrom = oldest < keepFrom ? keepFrom : oldest
  // Day D ended when D+1 began and is final `settleDays` later: on the day D + 1 + settleDays.
  const final = addDays(today, -(Math.max(1, Math.round(settleDays)) + 1))
  const reached = final >= readFrom ? final : null
  const settledUntil = history?.settledUntil && (!reached || history.settledUntil > reached) ? history.settledUntil : reached
  return { days, readFrom, settledUntil, fetchedAt: now }
}

/** The last day a history was read through: the local day of its last read. */
export const metricReadThrough = (history: Pick<MetricHistory, 'fetchedAt'>): string => localDay(history.fetchedAt)
