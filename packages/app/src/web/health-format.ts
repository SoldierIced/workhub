// What the phone's Health screens say, worked out without a DOM so it can be tested: the order of
// the alerts and how a change reads (points for a rate, decided F04), the snoozed ones last and
// marked (F05), short dates (F18), the view shown on Salud, what a metric card says (q4 A), the
// metric's chart and last days (its detail), an environment's line, and the summary sentence of a
// view without the funnel reasons the phone does not read.
import { addDays, localDay, type MetricAlert } from '@workhub/core'
import type { HealthEnvironmentView } from '../shared/health-api'
import type { MetricRow, MetricViewInfo } from '../shared/metrics-api'
import type { I18n } from '../renderer/i18n/I18nProvider'
import type { MessageKey } from '../renderer/i18n/translate'
import { HEALTH_LABEL, HEALTH_TONE, blindSpotText, reasonText, visibleBlindSpots } from '../renderer/lib/health'
import { changeTone, type ChangeTone } from '../renderer/lib/metricCards'
import { metricName, SEVERITY_LABEL } from '../renderer/lib/metricAlerts'
import { formatGoal, lastCompleteDay, rangeDays, rangeValue, type RangeValue } from '../renderer/lib/metricsDashboard'
import { SUMMARY_MISSING, type SummaryContent } from '../renderer/lib/metricsSummary'
import { formatMetricChange, formatMetricTypical, formatMetricValue, metricRowStatus, metricToday } from '../renderer/lib/metricsUi'
import type { ChipTone } from './chip'
import { viewSummary } from './health-data'
import { shortDay } from './plan-format'

/** The words and formats of the screen's language (what `useI18n()` gives). */
export type Words = Pick<I18n, 't' | 'tn' | 'locale' | 'formatDate' | 'formatNumber'>

const MINUS = '−'
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? MINUS : '')

/** «7 dic» for a stored day of this year (the phone's `shortDay`). */
export const dayShort = (day: string, now: number, w: Pick<Words, 'formatDate'>) => shortDay(day, now, w.formatDate)

/** «mié 3 dic»: a day of the last days list, with its weekday. */
export function dayWithWeekday(day: string, w: Pick<Words, 'formatDate'>): string {
  const [y, m, d] = day.split('-').map(Number)
  if (!y || !m || !d) return day
  return w.formatDate(new Date(y, m - 1, d, 12).getTime(), { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')
}

// ---------------------------------------------------------------- alerts

/** A severity as a chip tone. */
export const SEVERITY_CHIP: Record<MetricAlert['severity'], ChipTone> = { high: 'danger', medium: 'warning', low: 'info' }
const SEVERITY_RANK: Record<MetricAlert['severity'], number> = { high: 0, medium: 1, low: 2 }

/** An alert carries points when it is about a rate (decided F04: «−11,6 pts», like the computer). */
export const isRateAlert = (alert: Pick<MetricAlert, 'changePoints'>) => alert.changePoints !== undefined

/** «+224 %» or «−11,6 pts»; null for an alert without a change (a new subject, missing data). */
export function alertChange(alert: Pick<MetricAlert, 'changePct' | 'changePoints'>, w: Pick<Words, 'locale' | 't'>): string | null {
  const nf = (n: number, digits: number) => new Intl.NumberFormat(w.locale, { maximumFractionDigits: digits }).format(n)
  if (alert.changePoints !== undefined) return `${sign(alert.changePoints)}${nf(Math.abs(alert.changePoints), 1)} ${w.t('metricAlerts.points')}`
  if (alert.changePct !== undefined) {
    const n = Math.abs(alert.changePct)
    return `${sign(alert.changePct)}${nf(n, n >= 10 ? 0 : 1)} %`
  }
  return null
}

/** An alert's value as its metric reads: a rate in percent, a count as a number. */
export function alertValue(value: number, alert: Pick<MetricAlert, 'changePoints'>, locale: string): string {
  return isRateAlert(alert) ? formatMetricValue(value, 'rate', locale) : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)
}

/**
 * The open alerts in the order the phone lists them: the ones that wait first, highest severity
 * first (the computer's order otherwise), then the snoozed ones, which say until when (F05).
 */
export function orderAlerts(alerts: readonly MetricAlert[]): { active: MetricAlert[]; snoozed: MetricAlert[] } {
  const bySeverity = (list: MetricAlert[]) =>
    list
      .map((a, i) => ({ a, i }))
      .sort((x, y) => (SEVERITY_RANK[x.a.severity] ?? 3) - (SEVERITY_RANK[y.a.severity] ?? 3) || x.i - y.i)
      .map((x) => x.a)
  const open = alerts.filter((a) => a.status !== 'resolved')
  return { active: bySeverity(open.filter((a) => a.status !== 'snoozed')), snoozed: bySeverity(open.filter((a) => a.status === 'snoozed')) }
}

/** «Pospuesta hasta el 11 dic» / «Pospuesta hasta que cambie la tendencia»; null when it is not snoozed. */
export function snoozedLine(alert: Pick<MetricAlert, 'status' | 'snoozedUntil'>, now: number, w: Words): string | null {
  if (alert.status !== 'snoozed') return null
  const status = w.t('metricAlerts.status.snoozed')
  if (alert.snoozedUntil === 'trendChange') return `${status} ${w.t('metricAlerts.snoozedTrend')}`
  if (typeof alert.snoozedUntil === 'number') return `${status} ${w.t('metricAlerts.snoozedUntil', { date: dayShort(localDay(alert.snoozedUntil), now, w) })}`
  return status
}

/** What a row and the detail say of an alert, in the screen's language. */
export interface AlertText {
  name: string
  severity: string
  /** «checkout-api · Production». */
  where: string
  change: string | null
  /** «Nueva · desde el 4 dic», or the snooze. */
  status: string
  /** «130 el 4 dic, contra 40,1 típico de los 7 días hábiles anteriores». */
  values: string
}

export function alertText(alert: MetricAlert, now: number, w: Words): AlertText {
  const since = w.t('metricAlerts.since', { date: dayShort(alert.firstSeenDay, now, w) })
  const statusKey = `metricAlerts.status.${alert.status}` as MessageKey
  return {
    name: metricName(alert, w.t),
    severity: SEVERITY_LABEL[alert.severity] ? w.t(SEVERITY_LABEL[alert.severity]) : alert.severity,
    where: alert.segment ? `${alert.subject} · ${alert.segment}` : alert.subject,
    change: alertChange(alert, w),
    status: snoozedLine(alert, now, w) ?? `${w.t(statusKey)} · ${since}`,
    values: w.t('web.health.alert.values', { value: alertValue(alert.lastValue, alert, w.locale), day: dayShort(alert.lastSeenDay, now, w), baseline: alertValue(alert.baseline, alert, w.locale) })
  }
}

/** The host of a link, for «Abrir en dashboards.example.test»; null for a link that is not http(s). */
export function linkHost(link: string | undefined): string | null {
  if (!link) return null
  try {
    const url = new URL(link)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.host : null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- the view on Salud

/** Where the phone keeps the view Salud shows, per profile (the last view opened). */
export const PINNED_VIEW_KEY = 'workhub-remote-health-view'

/** The stored choices (`{ [profileId]: viewId }`), whatever was stored. */
export function parsePinnedViews(raw: string | null): Record<string, string> {
  try {
    const value = raw ? (JSON.parse(raw) as unknown) : null
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    return Object.fromEntries(Object.entries(value).filter((e): e is [string, string] => typeof e[1] === 'string'))
  } catch {
    return {}
  }
}

/** The view Salud shows: the one picked last when the file still has it, else the file's first view. */
export function pinnedView(views: readonly MetricViewInfo[], picked: string | undefined): MetricViewInfo | undefined {
  return views.find((v) => v.id === picked) ?? views[0]
}

export function readPinnedView(profileId: string): string | undefined {
  try {
    return parsePinnedViews(localStorage.getItem(PINNED_VIEW_KEY))[profileId]
  } catch {
    return undefined
  }
}

export function writePinnedView(profileId: string, viewId: string): void {
  try {
    localStorage.setItem(PINNED_VIEW_KEY, JSON.stringify({ ...parsePinnedViews(localStorage.getItem(PINNED_VIEW_KEY)), [profileId]: viewId }))
  } catch {
    // Private mode or a full storage: Salud falls back to the first view.
  }
}

/**
 * The views under their groups, in the order the file first names each group; the views without a
 * group go last, under `other`. Without any group, one list with no heading (`label` null).
 */
export function viewGroups(views: readonly MetricViewInfo[], other: string): { label: string | null; views: MetricViewInfo[] }[] {
  if (!views.some((v) => v.group)) return views.length > 0 ? [{ label: null, views: [...views] }] : []
  const groups = new Map<string, MetricViewInfo[]>()
  for (const v of views) if (v.group) groups.set(v.group, [...(groups.get(v.group) ?? []), v])
  const rest = views.filter((v) => !v.group)
  return [...[...groups].map(([label, list]) => ({ label, views: list })), ...(rest.length > 0 ? [{ label: other, views: rest }] : [])]
}

// ---------------------------------------------------------------- a metric card (q4 A)

export const STATUS_CHIP: Record<NonNullable<MetricRow['status']>['status'], ChipTone> = { good: 'success', watch: 'warning', bad: 'danger', unknown: 'neutral' }
export const STATUS_WORD: Record<NonNullable<MetricRow['status']>['status'], MessageKey> = { good: 'metrics.status.good', watch: 'metrics.status.watch', bad: 'metrics.status.bad', unknown: 'metrics.status.unknown' }
/** The last column of a card's bars in its state colour. */
export const STATUS_BAR: Record<NonNullable<MetricRow['status']>['status'], 'good' | 'warning' | 'danger' | 'neutral'> = { good: 'good', watch: 'warning', bad: 'danger', unknown: 'neutral' }

/** Days a card's bars draw. */
export const CARD_DAYS = 14

export interface MetricCard {
  /** The day the card speaks of: its last complete day. */
  day: string
  value: string
  /** «+26 %», «+1,2 pts»; null with nothing to compare. */
  change: string | null
  /** Whether the change goes the way the metric wants. */
  tone: ChangeTone
  /** Up or down, for the arrow; null when it did not move. */
  direction: 'up' | 'down' | null
  status: NonNullable<MetricRow['status']>['status']
  statusWord: string
  /** «Objetivo 2500–3600 · típico 2627»: what the number is read against. */
  context: string
  /** The last 14 days up to the card's day, oldest first; null for a day without a value. */
  bars: (number | null)[]
  /** The goal as a band behind the bars, when it has both ends or a floor. */
  band: [number, number] | null
  /** The source was never read: the card says so instead of empty numbers. */
  unread: boolean
  /** The last read failed or was put off: the stored numbers stay, with this line. */
  problem: string | null
}

/** The goal as the range a chart draws: both ends, or from the floor up / from 0 to the ceiling. */
export function goalBand(goal: MetricRow['goal']): [number, number] | null {
  if (!goal || (goal.min === undefined && goal.max === undefined)) return null
  if (goal.min !== undefined && goal.max !== undefined) return [goal.min, goal.max]
  if (goal.max !== undefined) return [0, goal.max]
  return null
}

/** What a metric's card says (q4 A): the number of its last complete day, the change against a typical day, 14 days of bars and its state. */
export function metricCard(row: MetricRow, now: number, w: Words): MetricCard {
  const today = metricToday(row, now)
  const day = lastCompleteDay([row], today)
  const v: RangeValue = rangeValue(row, day, 'yesterday')
  const byDay = new Map(row.days.map((d) => [d.day, d.value]))
  const status = row.status?.status ?? 'unknown'
  // A metric complete later than yesterday (a funnel's lag) names its own day first, as the computer's cells do.
  const lagged = day !== addDays(today, -1) ? dayShort(day, now, w) : null
  const context = [lagged, row.goal ? w.t('metrics.dash.goal', { goal: formatGoal(row.goal, row.kind, w.locale) }) : null, v.typical !== undefined ? w.t('metrics.cell.typical', { value: formatMetricTypical(v.typical, row.kind, w.locale) }) : null].filter(Boolean).join(' · ')
  const read = metricRowStatus(row)
  return {
    day,
    value: formatMetricValue(v.value, row.kind, w.locale),
    change: v.change ? formatMetricChange(v.change, w.locale) : null,
    tone: changeTone(v.change, row.direction),
    direction: v.change && v.change.value !== 0 ? (v.change.value > 0 ? 'up' : 'down') : null,
    status,
    statusWord: w.t(STATUS_WORD[status]),
    context: v.typical === undefined ? [lagged, row.goal ? w.t('metrics.dash.goal', { goal: formatGoal(row.goal, row.kind, w.locale) }) : null, w.t('metrics.dash.noCompare')].filter(Boolean).join(' · ') : context,
    bars: rangeDays(day, CARD_DAYS).map((d) => byDay.get(d) ?? null),
    band: goalBand(row.goal),
    unread: row.days.length === 0 && row.fetchedAt === undefined && !row.error,
    problem: read.error ? w.t(read.error.key) : read.stale ? w.t(read.stale) : read.warning ? w.t(read.warning) : null
  }
}

/** «ayer, 3 dic» or «2 dic»: the day most of a list of cards speak of (a card of another day names its own). */
export function cardsDay(rows: readonly MetricRow[], now: number, w: Words): string | null {
  if (rows.length === 0) return null
  const counts = new Map<string, number>()
  for (const r of rows) {
    const d = lastCompleteDay([r], metricToday(r, now))
    counts.set(d, (counts.get(d) ?? 0) + 1)
  }
  const day = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]![0]
  return dayHeading(day, now, w)
}

/** «ayer, 3 dic» for yesterday, «2 dic» for another day. */
export function dayHeading(day: string, now: number, w: Pick<Words, 't' | 'formatDate'>): string {
  const short = dayShort(day, now, w)
  return day === addDays(localDay(now), -1) ? w.t('web.health.yesterdayOn', { day: short }) : short
}

// ---------------------------------------------------------------- a metric in detail

/** The ranges the detail switches between. */
export const DETAIL_RANGES = [7, 30, 90] as const
export type DetailRange = (typeof DETAIL_RANGES)[number]

export interface DetailChart {
  /** Every calendar day of the range, oldest first, up to the last complete one. */
  days: string[]
  values: (number | null)[]
  /** The scale's bottom and top (the goal band and the typical day fit in). */
  min: number
  max: number
  band: [number, number] | null
  typical: number | null
}

/** The detail chart over `range` days that end on the last complete day; a day without a value is a gap. */
export function detailChart(row: MetricRow, now: number, range: DetailRange): DetailChart {
  const day = lastCompleteDay([row], metricToday(row, now))
  const byDay = new Map(row.days.map((d) => [d.day, d.value]))
  const days = rangeDays(day, range)
  const values = days.map((d) => byDay.get(d) ?? null)
  const typical = rangeValue(row, day, 'yesterday').typical ?? null
  const band = goalBand(row.goal)
  const known = values.filter((v): v is number => v !== null)
  const all = [...known, ...(typical !== null ? [typical] : []), ...(band ? band.filter((b) => b > 0) : [])]
  const top = all.length > 0 ? Math.max(...all) : 1
  const bottom = all.length > 0 ? Math.min(...all) : 0
  const pad = (top - bottom) * 0.1 || Math.max(1, Math.abs(top) * 0.1)
  return { days, values, min: Math.max(0, bottom - pad), max: top + pad, band, typical }
}

export interface LastDay {
  day: string
  value: string
  /** Against the typical day before it (the mean of the up to 7 stored days before). */
  change: string | null
  tone: ChangeTone
}

/** The last `count` complete days with a value, newest first, each against its own typical day. */
export function lastDaysList(row: MetricRow, now: number, w: Pick<Words, 'locale'>, count = 7): LastDay[] {
  const end = lastCompleteDay([row], metricToday(row, now))
  return row.days
    .filter((d) => d.day <= end)
    .slice(-count)
    .reverse()
    .map((d) => {
      const v = rangeValue(row, d.day, 'yesterday')
      return { day: d.day, value: formatMetricValue(d.value, row.kind, w.locale), change: v.change ? formatMetricChange(v.change, w.locale) : null, tone: changeTone(v.change, row.direction) }
    })
}

/** Today so far, when the source already has a number for it. */
export function todaySoFar(row: MetricRow, now: number): number | undefined {
  const today = metricToday(row, now)
  return row.days.find((d) => d.day === today)?.value
}

/** Why a metric is in its state, in words («Vigilar: Dentro de su objetivo, cerca del borde · Algo peor que un día típico»). */
export function statusWhy(row: MetricRow, w: Pick<Words, 't'>): string | null {
  const reasons = row.status?.reasons ?? []
  if (reasons.length === 0) return null
  return reasons.map((r) => w.t(`metrics.status.reason.${r}` as MessageKey)).join(' · ')
}

// ---------------------------------------------------------------- environments

/** «45 min», «20 h», «3 d»: how long a service has been silent. */
export function silentTime(minutes: number, formatNumber: Words['formatNumber']): string {
  if (minutes < 90) return `${formatNumber(Math.max(0, Math.round(minutes)))} min`
  if (minutes < 48 * 60) return `${formatNumber(Math.round(minutes / 60))} h`
  return `${formatNumber(Math.round(minutes / 1440))} d`
}

export interface EnvironmentLine {
  state: HealthEnvironmentView['snapshot']['state']
  stateWord: string
  tone: ChipTone
  /** One line under the name: what makes it degraded, why it is blind, or how many services report. */
  line: string
}

const TONE_CHIP: Record<string, ChipTone> = { success: 'success', danger: 'danger', warning: 'warning', neutral: 'neutral', info: 'info' }

export function environmentLine(env: HealthEnvironmentView, w: Words): EnvironmentLine {
  const s = env.snapshot
  const reasons = s.reasons.map((r) => reasonText(r, w.tn))
  const blind = visibleBlindSpots(s.blindSpots).map((b) => blindSpotText(b, w.t))
  const services = w.tn('web.health.env.services', s.reportingServiceCount)
  const quiet = s.silentServices.find((x) => !x.isReporting)
  const silent = quiet ? `${quiet.service} · ${w.t('web.health.env.silentFor', { time: silentTime(quiet.silentMinutes, w.formatNumber) })}` : null
  const line =
    s.state === 'degraded' && reasons.length > 0
      ? reasons.join(' · ')
      : s.state === 'blind' && (blind.length > 0 || silent || s.blindSpots.length > 0)
        ? (blind[0] ?? silent ?? blindSpotText(s.blindSpots[0]!, w.t))
        : s.state === 'unreachable'
          ? w.t('health.stateHint.unreachable')
          : w.t('web.health.env.calm', { services, errors: w.formatNumber(s.errorServices.filter((e) => e.stats.state === 'new').length) })
  return { state: s.state, stateWord: w.t(HEALTH_LABEL[s.state]), tone: TONE_CHIP[HEALTH_TONE[s.state]] ?? 'neutral', line }
}

/** Worst first, the order the computer's strip uses; the desktop's order otherwise. */
export function orderEnvironments(envs: readonly HealthEnvironmentView[]): HealthEnvironmentView[] {
  const rank = { degraded: 0, unreachable: 1, blind: 2, healthy: 3 } as const
  return envs
    .map((e, i) => ({ e, i }))
    .sort((a, b) => rank[a.e.snapshot.state] - rank[b.e.snapshot.state] || a.i - b.i)
    .map((x) => x.e)
}

// ---------------------------------------------------------------- the summary of a view

/** A template cut into sentences: a `.`, `!` or `?` outside a placeholder ends one (metric ids carry dots). Each keeps its punctuation and the spaces after it. */
export function templateSentences(template: string): string[] {
  const out: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < template.length; i++) {
    const ch = template[i]!
    if (ch === '{') depth++
    else if (ch === '}') depth = Math.max(0, depth - 1)
    else if (depth === 0 && /[.!?]/.test(ch)) {
      let end = i + 1
      while (end < template.length && /[.!?]/.test(template[end]!)) end++
      if (end < template.length && !/\s/.test(template[end]!)) continue
      while (end < template.length && /\s/.test(template[end]!)) end++
      out.push(template.slice(start, end))
      start = end
      i = end - 1
    }
  }
  if (start < template.length) out.push(template.slice(start))
  return out
}

/**
 * A view's template without the clauses that need a funnel reason (`{reason}`, `{reason:share}`):
 * the phone does not read the splits behind them. The clause is cut from the comma (or semicolon)
 * before the reason to the end of its sentence; a sentence that opens with it goes whole.
 */
export function withoutReason(template: string): string {
  return templateSentences(template)
    .map((s) => {
      const at = s.indexOf('{reason')
      if (at < 0) return s
      const cut = Math.max(s.lastIndexOf(',', at), s.lastIndexOf(';', at))
      if (cut < 0) return ''
      const end = /[.!?]+\s*$/.exec(s)?.[0] ?? ''
      return `${s.slice(0, cut).replace(/\s+(and|y|e)$/i, '')}${end}`
    })
    .join('')
    .trim()
}

/**
 * The summary the phone shows for a view: its template without the reason clauses, read by the
 * desktop's own code; never a sentence with a missing number («—»): then the summary's rows.
 */
export function phoneSummary(view: MetricViewInfo, rows: readonly MetricRow[], opts: Parameters<typeof viewSummary>[2]): SummaryContent {
  const { summary, ...rest } = view
  const template = summary ? withoutReason(summary) : ''
  const content = viewSummary(template ? { ...rest, summary: template } : rest, rows, opts)
  if (content.kind === 'sentence' && content.text.includes(SUMMARY_MISSING)) return viewSummary(rest, rows, opts)
  return content
}
