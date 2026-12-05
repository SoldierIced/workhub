import { addDays, parseSummaryTemplate } from '@workhub/core'
import { BREAKDOWN_OTHER, type MetricRow, type MetricViewFunnel } from '@shared/metrics-api'
import { translate, translatePlural, type Locale, type MessageKey } from '../i18n/translate'
import type { MetricChange } from './metricsInsight'
import {
  BAD_CLOSE,
  BAD_OPEN,
  biggestDrop,
  EMPHASIS_CLOSE,
  EMPHASIS_OPEN,
  formatGoal,
  funnelSteps,
  goalState,
  goalValue,
  lastCompleteDay,
  lostShares,
  rangeValue,
  type DashboardRange,
  type RangeValue,
  type ReasonShare
} from './metricsDashboard'
import { formatMetricChange, formatMetricValue } from './metricsUi'

/**
 * The summary card's words. A view with a `summary` template is told as that sentence (each
 * placeholder filled from the numbers on screen); a view without one, or whose numbers are mostly
 * missing, is told as a few insight rows. Nothing is stored and no model writes any of it. Phrases
 * carry marks (`EMPHASIS_*` for key numbers, `BAD_*` for a move the wrong way) that `summaryParts`
 * reads and `plainSentence` removes.
 */

export interface SummaryInput {
  locale: Locale
  range: DashboardRange
  /** The day the dashboard calls today; each metric speaks of its own last complete day (`lastCompleteDay`). */
  today: string
  /** The view's label and its metrics. */
  viewLabel: string
  rows: readonly MetricRow[]
  /** Every metric of the file, for funnel steps and placeholders the view does not list. */
  allRows?: readonly MetricRow[]
  markers?: readonly string[]
  funnel?: MetricViewFunnel
  /** The reasons loaded so far, by 1-based step. */
  reasons?: ReadonlyMap<number, readonly ReasonShare[]>
  /** Whether a reason is still being read: a `{reason}` then waits instead of counting as missing. */
  reasonsLoading?: boolean
  /** The weekday and date of a day, for a headline that is not about yesterday. */
  formatDay?: (day: string) => string
}

/** What a placeholder shows when its number is missing. */
export const SUMMARY_MISSING = '—'
/** A move under this (percent for a count, points for a rate) is not "the biggest change". */
export const MOVER_MIN_PCT = 5
export const MOVER_MIN_POINTS = 1
/** Goal misses the rows name; more are counted. */
export const SUMMARY_GOAL_MISSES_MAX = 2
/** Rows the fallback shows. */
export const SUMMARY_ROWS_MAX = 4
/** A move this small reads as "the same". */
const SAME_BELOW = 0.05

/* ---------------------------------------------------------------- labels */

/** "(app)", "(backend)", "(campaigns)", "(calculated)" at the end of a label: the source, which a sentence does not need. */
const SOURCE_SUFFIX = /\s*\((?:app|back-?end|campaigns?|campañas?|calculated|calculad[oa])\)\s*$/i
const PREFIX_SEP = ' · '

/** The prefixes ("Checkout · ") a sentence drops: the view's own label, and any prefix at least two of its labels share. */
export function strippablePrefixes(viewLabel: string, labels: readonly string[]): Set<string> {
  const out = new Set([viewLabel.trim().toLowerCase()])
  const counts = new Map<string, number>()
  for (const label of new Set(labels)) {
    const i = label.indexOf(PREFIX_SEP)
    if (i <= 0) continue
    const prefix = label.slice(0, i).trim().toLowerCase()
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1)
  }
  for (const [prefix, n] of counts) if (n >= 2) out.add(prefix)
  return out
}

/** Whether a word keeps its capital in the middle of a sentence: an acronym (QR), a brand (PayPal) or one with a digit. */
function keepsCapital(word: string): boolean {
  return /\p{Lu}/u.test(word.slice(1)) || /\d/.test(word)
}

/**
 * A label as a sentence says it: without its source suffix and without a leading "<prefix> · " the
 * view already says; its first letter lowercase when it comes mid-sentence (unless the first word is
 * an acronym) and uppercase when it opens one.
 */
export function cleanLabel(label: string, prefixes: ReadonlySet<string>, mid: boolean): string {
  let s = label.replace(SOURCE_SUFFIX, '').trim()
  for (;;) {
    const i = s.indexOf(PREFIX_SEP)
    if (i <= 0 || !prefixes.has(s.slice(0, i).trim().toLowerCase())) break
    s = s.slice(i + PREFIX_SEP.length).trim()
  }
  if (s === '') return label.trim()
  const first = s.split(/[\s,;:(]/)[0]!
  if (mid) return keepsCapital(first) ? s : s.charAt(0).toLowerCase() + s.slice(1)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/* ---------------------------------------------------------------- facts */

const em = (text: string) => `${EMPHASIS_OPEN}${text}${EMPHASIS_CLOSE}`
const bad = (text: string) => `${BAD_OPEN}${text}${BAD_CLOSE}`

interface Facts {
  input: SummaryInput
  t: (key: MessageKey, params?: Record<string, string | number>) => string
  all: readonly MetricRow[]
  scored: readonly MetricRow[]
  endOf: (r: Pick<MetricRow, 'lagDays'>) => string
  value: (r: MetricRow) => RangeValue
  /** The headline day: yesterday, a weekday and date, or the week. */
  day: () => string
  reason?: { step: string; stepIndex: number; dropPct: number; label: string; share: number }
}

function facts(input: SummaryInput): Facts {
  const { locale, today, rows } = input
  const t = (key: MessageKey, params?: Record<string, string | number>) => translate(locale, key, params)
  const markers = new Set(input.markers ?? [])
  const all = input.allRows ?? rows
  const stepRows = (input.funnel?.steps ?? []).flatMap((st) => all.find((r) => r.id === st.metric) ?? [])
  // The sentence names one day (`day`), so every number in it is of that day: the last day complete for
  // all of the view's metrics. A metric that is complete later still says that day's number, not its own last one.
  const viewEnd = lastCompleteDay([...rows, ...stepRows], today)
  const endOf = () => viewEnd
  const cache = new Map<string, RangeValue>()
  const value = (r: MetricRow) => {
    let v = cache.get(r.id)
    if (!v) cache.set(r.id, (v = rangeValue(r, viewEnd, input.range)))
    return v
  }
  const day = () => {
    if (input.range === 'week') return t('metrics.summary.day.week')
    if (viewEnd === addDays(today, -1)) return t('metrics.summary.day.yesterday')
    return t('metrics.summary.day.on', { day: input.formatDay?.(viewEnd) ?? viewEnd })
  }
  const out: Facts = { input, t, all, scored: rows.filter((r) => !markers.has(r.id)), endOf, value, day }
  if (input.funnel && input.reasons) {
    const steps = funnelSteps(input.funnel, all, viewEnd, input.range)
    const at = biggestDrop(steps, true)
    const shares = at !== undefined ? input.reasons.get(at + 1) : undefined
    // A segment the file names as went on (`pass`) is no reason; the others are shares of what was lost.
    const pass = at !== undefined ? input.funnel.reasons.find((r) => r.step === at + 1)?.pass : undefined
    const top = shares ? lostShares(shares, pass).find((s) => s.segment !== BREAKDOWN_OTHER) : undefined
    if (at !== undefined && top) out.reason = { step: steps[at]!.label, stepIndex: at, dropPct: steps[at]!.drop!.pct, label: top.label, share: top.share }
  }
  return out
}

type Tone = 'good' | 'watch' | 'bad' | 'neutral'

/** Whether a move is the wrong way for its metric (less of an up-is-good one, more of an up-is-bad one), the right way, or neither. */
function toneOf(change: MetricChange | undefined, direction: MetricRow['direction']): Tone {
  if (!change || Math.abs(change.value) < SAME_BELOW) return 'neutral'
  return (change.value < 0) === (direction === 'downIsBad') ? 'bad' : 'good'
}

/** "22 % less", "4 pts more", "the same"; the number and unit are what is emphasized. */
function deltaWords(f: Facts, change: MetricChange, direction: MetricRow['direction']): string {
  if (Math.abs(change.value) < SAME_BELOW) return f.t('metrics.summary.delta.same')
  const n = formatMetricChange({ value: Math.abs(change.value), unit: change.unit }, f.input.locale).replace(/^\+/, '')
  const phrase = em(f.t(change.value < 0 ? 'metrics.summary.delta.less' : 'metrics.summary.delta.more', { n }))
  return toneOf(change, direction) === 'bad' ? bad(phrase) : phrase
}

/* ---------------------------------------------------------------- template */

export interface RenderedTemplate {
  text: string
  /** Placeholders that stand for a number, and how many of them had none. */
  total: number
  missing: number
}

/** A view's `summary` template filled with the numbers of the range. */
export function renderSummaryTemplate(template: string, input: SummaryInput): RenderedTemplate {
  const f = facts(input)
  const { t, all } = f
  const locale = input.locale
  let total = 0
  let missing = 0
  const gap = (waiting = false) => {
    total++
    if (waiting) return '…'
    missing++
    return SUMMARY_MISSING
  }
  const ok = (text: string) => {
    total++
    return text
  }
  const parts = parseSummaryTemplate(template).map((tok) => {
    if (tok.kind === 'text') return tok.text
    if (tok.name === 'day') return f.day()
    if (tok.name === 'reason') {
      if (!f.reason) return gap(input.reasonsLoading)
      return ok(tok.modifier === 'share' ? em(formatMetricValue(Math.round(f.reason.share), 'rate', locale)) : em(f.reason.label))
    }
    const row = all.find((r) => r.id === tok.name)
    if (!row) return gap()
    const v = f.value(row)
    switch (tok.modifier) {
      case undefined:
        return v.value === undefined ? gap() : ok(em(formatMetricValue(v.value, row.kind, locale)))
      case 'typical':
        return v.typical === undefined ? gap() : ok(em(formatMetricValue(row.kind === 'count' ? Math.round(v.typical) : v.typical, row.kind, locale)))
      case 'delta':
        return v.change === undefined ? gap() : ok(deltaWords(f, v.change, row.direction))
      case 'per100':
        return v.value === undefined || row.kind !== 'rate' ? gap() : ok(em(t('metrics.summary.per100', { n: Math.round(v.value) })))
      case 'goal':
        if (!row.goal) return ''
        return v.value === undefined ? gap() : ok(t(`metrics.summary.goalWord.${goalState(row.goal, goalValue(v.value, row.kind, input.range))}`))
      default:
        return gap()
    }
  })
  return { text: parts.join(''), total, missing }
}

/** Whether a rendered template is worth showing: no more than half of its numbers are missing. */
export const templateUsable = (r: RenderedTemplate): boolean => r.missing * 2 <= r.total

/* ---------------------------------------------------------------- rows */

export type SummaryIcon = 'down' | 'up' | 'target' | 'help'
export interface SummaryRow {
  key: string
  icon: SummaryIcon
  tone: Tone
  /** The phrase, with its marks. */
  text: string
}

export type SummaryContent = { kind: 'sentence'; text: string } | { kind: 'rows'; rows: SummaryRow[] } | { kind: 'empty'; text: string }

function movement(v: RangeValue, kind: MetricRow['kind']): number {
  if (!v.change || v.typical === undefined || v.value === undefined) return -1
  if (kind === 'rate') return Math.abs(v.change.value) < MOVER_MIN_POINTS ? -1 : v.typical > 0 ? Math.abs(v.value - v.typical) / v.typical : Math.abs(v.change.value)
  return Math.abs(v.change.value) < MOVER_MIN_PCT ? -1 : Math.abs(v.change.value) / 100
}

/** Three or four one-line insights: the outcome against what is usual, the goals, the biggest mover, the main reason of the drop. */
export function summaryRows(input: SummaryInput): SummaryRow[] {
  const f = facts(input)
  const { t, all, scored } = f
  const { locale, range } = input
  const base = t(range === 'yesterday' ? 'metrics.summary.base.day' : 'metrics.summary.base.week')
  const stepLabels = input.funnel?.steps.map((s) => s.label) ?? []
  const prefixes = strippablePrefixes(input.viewLabel, [...input.rows.map((r) => r.label), ...stepLabels])
  const name = (label: string, mid: boolean) => cleanLabel(label, prefixes, mid)
  const icon = (c: MetricChange | undefined): SummaryIcon => ((c?.value ?? 0) < 0 ? 'down' : 'up')
  const cmp = (c: MetricChange, direction: MetricRow['direction']) =>
    Math.abs(c.value) < SAME_BELOW ? t('metrics.summary.cmp.same', { base }) : t('metrics.summary.cmp.than', { delta: deltaWords(f, c, direction), base })
  const show = (row: MetricRow, v: number) => em(formatMetricValue(Math.round(v * 10) / 10, row.kind, locale))
  /** Candidates with their priority (lower is kept first) and where they sit in the card. */
  const found: { order: number; priority: number; row: SummaryRow }[] = []
  const add = (order: number, priority: number, row: SummaryRow) => found.push({ order, priority, row })

  // 1. The outcome: the funnel's last step, else the view's first metric with a value.
  const lastStep = input.funnel?.steps.at(-1)
  const markerIds = new Set(input.markers ?? [])
  const outcome = lastStep ? all.find((r) => r.id === lastStep.metric && !markerIds.has(r.id)) : undefined
  const head = outcome ?? scored.find((r) => f.value(r).value !== undefined) ?? scored[0]
  if (!head) return []
  const hv = f.value(head)
  const label = name(head === outcome ? (lastStep?.label ?? head.label) : head.label, true)
  if (hv.value === undefined) add(0, 0, { key: 'outcome', icon: 'help', tone: 'neutral', text: t('metrics.summary.row.noValue', { day: f.day(), label }) })
  else {
    const value = em(formatMetricValue(hv.value, head.kind, locale))
    const text = hv.change ? t('metrics.summary.row.outcome', { day: f.day(), label, value, cmp: cmp(hv.change, head.direction) }) : t('metrics.summary.row.outcomeNoCompare', { day: f.day(), label, value })
    add(0, 0, { key: 'outcome', icon: icon(hv.change), tone: toneOf(hv.change, head.direction), text })
  }

  // 2. Goals missed (a few), or met.
  const withGoal = scored.flatMap((r) => {
    const v = f.value(r).value
    if (!r.goal || v === undefined) return []
    const g = goalValue(v, r.kind, range)
    return [{ row: r, shown: g, state: goalState(r.goal, g) }]
  })
  const misses = withGoal.filter((g) => g.state !== 'within')
  const perDay = (r: MetricRow) => range === 'week' && r.kind === 'count'
  const goalText = (key: 'Below' | 'Above' | 'Met', m: (typeof withGoal)[number]) =>
    t(`metrics.summary.goal${key}${perDay(m.row) ? 'PerDay' : ''}` as MessageKey, { label: name(m.row.label, false), value: show(m.row, m.shown), goal: formatGoal(m.row.goal!, m.row.kind, locale) })
  misses.slice(0, SUMMARY_GOAL_MISSES_MAX).forEach((m, i) => add(1 + i * 0.1, i === 0 ? 1 : 4, { key: `goal:${m.row.id}`, icon: 'target', tone: 'bad', text: goalText(m.state === 'below' ? 'Below' : 'Above', m) }))
  if (misses.length > SUMMARY_GOAL_MISSES_MAX) add(1.5, 5, { key: 'goalMore', icon: 'target', tone: 'bad', text: translatePlural(locale, 'metrics.summary.goalMoreMissed', misses.length - SUMMARY_GOAL_MISSES_MAX) })
  if (misses.length === 0 && withGoal.length === 1) add(1, 1, { key: `goal:${withGoal[0]!.row.id}`, icon: 'target', tone: 'good', text: goalText('Met', withGoal[0]!) })
  else if (misses.length === 0 && withGoal.length > 1) add(1, 1, { key: 'goalsMet', icon: 'target', tone: 'good', text: t('metrics.summary.goalsMet', { count: withGoal.length }) })

  // 3. The biggest mover among the others.
  const ranked = scored
    .filter((r) => r.id !== head.id)
    .map((r) => ({ r, v: f.value(r), m: movement(f.value(r), r.kind) }))
    .filter((x) => x.m >= 0)
    .sort((a, b) => b.m - a.m)
  const top = ranked[0]
  if (top) add(2, 3, { key: `mover:${top.r.id}`, icon: icon(top.v.change), tone: toneOf(top.v.change, top.r.direction), text: t('metrics.summary.row.mover', { label: name(top.r.label, true), cmp: cmp(top.v.change!, top.r.direction), value: formatMetricValue(top.v.value, top.r.kind, locale) }) })

  // 4. The main reason of the funnel's biggest drop that has reasons.
  if (f.reason) {
    const r = f.reason
    add(3, 2, { key: 'reason', icon: 'help', tone: 'watch', text: t('metrics.summary.row.reason', { step: name(r.step, true), pct: em(formatMetricValue(Math.round(r.dropPct), 'rate', locale)), reason: em(r.label), share: formatMetricValue(Math.round(r.share), 'rate', locale) }) })
  }

  return found
    .sort((a, b) => a.priority - b.priority)
    .slice(0, SUMMARY_ROWS_MAX)
    .sort((a, b) => a.order - b.order)
    .map((x) => x.row)
}

/** What the summary card says: the view's template when it renders well, else the rows. */
export function buildSummary(template: string | undefined, input: SummaryInput): SummaryContent {
  if (template) {
    const rendered = renderSummaryTemplate(template, input)
    if (templateUsable(rendered)) return { kind: 'sentence', text: rendered.text }
  }
  const rows = summaryRows(input)
  return rows.length > 0 ? { kind: 'rows', rows } : { kind: 'empty', text: translate(input.locale, 'metrics.summary.empty') }
}

/** The lines the card copies (and saves as text): its sentence, or one line per row. */
export function summaryLines(content: SummaryContent): string[] {
  return content.kind === 'rows' ? content.rows.map((r) => r.text) : [content.text]
}
