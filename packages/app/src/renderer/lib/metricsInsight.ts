import { BREAKDOWN_FAILURES, BREAKDOWN_PLATFORMS, BREAKDOWN_STEPS, INSIGHT_TYPICAL_DAYS, localDay, type SegmentOnDay } from '@workhub/core'
import type { DayBreakdown, DayLogs, MetricDayDetail, MetricErrorCode, MetricRow, PersonLookup, PersonLookupEvent, PersonLookupSource } from '@shared/metrics-api'
import { translate, translatePlural, type Locale, type MessageKey } from '../i18n/translate'
import { formatMetricChange, formatMetricTypical, formatMetricValue, METRIC_ERROR_KEY, type MetricSummary, type MetricValueKind } from './metricsUi'

/**
 * Looking into a metric's day and into one person: what the panels compute from what they were
 * given, and the drafts "Investigate with Claude" leaves in a new session. Nothing here is stored
 * and nothing is ever sent on its own.
 */

export type MetricChange = NonNullable<MetricSummary['change']>

/** Metrics other than the one looked into that "What else moved" lists. */
export const MOVED_MAX = 8
/** People ids a draft may name; above this it says how many there were instead. */
export const DRAFT_PEOPLE_IDS_MAX = 5
/** Profile attributes and timeline events a person's draft carries. */
export const PERSON_DRAFT_ATTRIBUTES_MAX = 20
export const PERSON_DRAFT_EVENTS_MAX = 120

/** A value against its typical day: points for a rate, a percentage for a count (nothing when a count's typical day is 0). */
export function changeOf(value: number, typical: number | undefined, kind: MetricValueKind): MetricChange | undefined {
  if (typical === undefined) return undefined
  if (kind === 'rate') return { value: value - typical, unit: 'pts' }
  return typical > 0 ? { value: ((value - typical) / typical) * 100, unit: 'pct' } : undefined
}

/** How far a value is from its typical day in relative terms, for ordering. A count off a typical day of 0 outranks every ratio. */
function movement(value: number, typical: number, kind: MetricValueKind): number {
  if (typical > 0) return Math.abs(value - typical) / typical
  return kind === 'rate' ? Math.abs(value - typical) : value > 0 ? 1e9 + value : 0
}

/** A metric on one day against its typical day: the mean of the (up to 7) stored days with a value before it. */
export interface DayStats {
  value?: number
  typical?: number
  change?: MetricChange
}

export function metricDayStats(row: Pick<MetricRow, 'days' | 'kind'>, day: string): DayStats {
  const value = row.days.find((d) => d.day === day)?.value
  const before = row.days.filter((d) => d.day < day).slice(-INSIGHT_TYPICAL_DAYS)
  const typical = before.length > 0 ? before.reduce((sum, d) => sum + d.value, 0) / before.length : undefined
  const change = value !== undefined ? changeOf(value, typical, row.kind) : undefined
  return { ...(value !== undefined ? { value } : {}), ...(typical !== undefined ? { typical } : {}), ...(change ? { change } : {}) }
}

export interface DayMover extends DayStats {
  id: string
  label: string
  kind: MetricValueKind
}

/**
 * The other metrics of the view on `day`, the ones that moved most (against their own typical day) first, at
 * most `limit`. A metric with a value but nothing to compare it with comes after the ones that moved, one with no
 * value that day last.
 */
export function whatElseMoved(rows: readonly MetricRow[], metricId: string, day: string, limit = MOVED_MAX): DayMover[] {
  const rank = (m: DayMover) => (m.value === undefined ? -2 : m.typical === undefined ? -1 : movement(m.value, m.typical, m.kind))
  return rows
    .filter((r) => r.id !== metricId)
    .map((r): DayMover => ({ id: r.id, label: r.label, kind: r.kind, ...metricDayStats(r, day) }))
    .sort((a, b) => rank(b) - rank(a) || a.label.localeCompare(b.label))
    .slice(0, limit)
}

/** The same ranking for the segments of a split or a log source, as the sources returned them but with the change worked out. */
export function segmentChange(segment: SegmentOnDay, kind: MetricValueKind): MetricChange | undefined {
  return changeOf(segment.value, segment.typical, kind)
}

/** Title of a split: the message for the special names, the property otherwise. */
export function breakdownTitle(by: string): { key: MessageKey; params?: { property: string } } {
  if (by === BREAKDOWN_STEPS) return { key: 'metrics.day.by.steps' }
  if (by === BREAKDOWN_PLATFORMS) return { key: 'metrics.day.by.platforms' }
  if (by === BREAKDOWN_FAILURES) return { key: 'metrics.day.by.failures' }
  return { key: 'metrics.day.by.property', params: { property: by } }
}

/** Widths of the bar of one segment and of the tick of its typical day, as fractions of the widest of the split. */
export function segmentBars(segments: readonly SegmentOnDay[]): { max: number; of: (value: number) => number } {
  const max = Math.max(0, ...segments.flatMap((s) => (s.typical !== undefined ? [s.value, s.typical] : [s.value])))
  return { max, of: (value) => (max > 0 ? Math.min(1, Math.max(0, value / max)) : 0) }
}

/** The weekday and date of a calendar day (`2026-03-05`) as the panels write it. */
export function dayLabel(day: string, formatDate: (ms: number, options?: Intl.DateTimeFormatOptions) => string): string {
  const [y, m, d] = day.split('-').map(Number)
  return formatDate(new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime(), { weekday: 'long', day: 'numeric', month: 'long' })
}

/** Local `YYYY-MM-DD` of an epoch ms, for grouping the timeline by day. */
export const timelineDay = (ms: number): string => localDay(ms)

/** The events of a lookup by local day, newest first; `only` keeps one source. */
export function timelineGroups(events: readonly PersonLookupEvent[], only?: string | null): { day: string; events: PersonLookupEvent[] }[] {
  const out: { day: string; events: PersonLookupEvent[] }[] = []
  for (const e of [...events].sort((a, b) => b.at - a.at)) {
    if (only && e.source !== only) continue
    const day = timelineDay(e.at)
    const last = out.at(-1)
    if (last?.day === day) last.events.push(e)
    else out.push({ day, events: [e] })
  }
  return out
}

/** A source's chip text key and count: events, the profile, or nothing found. */
export function sourceSummary(s: PersonLookupSource): 'error' | 'budget' | 'notFound' | 'events' | 'profile' {
  if (s.error) return 'error'
  if (s.stale === 'budget') return 'budget'
  if (s.notFound) return 'notFound'
  return s.kind === 'profile' ? 'profile' : 'events'
}

/* ---------------------------------------------------------------- drafts */

interface Words {
  t: (key: MessageKey, params?: Record<string, string | number>) => string
  n: (count: number) => string
  time: (ms: number) => string
  value: (v: number | undefined, kind: MetricValueKind) => string
  typical: (v: number, kind: MetricValueKind) => string
  change: (c: MetricChange) => string
}

function words(locale: Locale): Words {
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'medium' })
  const numbers = new Intl.NumberFormat(locale)
  return {
    t: (key, params) => translate(locale, key, params),
    n: (count) => numbers.format(count),
    time: (ms) => dates.format(ms),
    value: (v, kind) => formatMetricValue(v, kind, locale),
    typical: (v, kind) => formatMetricTypical(v, kind, locale),
    change: (c) => formatMetricChange(c, locale)
  }
}

/** "- name: 120 against 100 (+20 %)" */
function row(w: Words, name: string, value: number | undefined, typical: number | undefined, kind: MetricValueKind, change: MetricChange | undefined): string {
  if (value === undefined) return w.t('metricsPrompt.rowNoValue', { name })
  if (typical === undefined) return w.t('metricsPrompt.row', { name, value: w.value(value, kind) })
  return change
    ? w.t('metricsPrompt.rowTypical', { name, value: w.value(value, kind), typical: w.typical(typical, kind), change: w.change(change) })
    : w.t('metricsPrompt.rowTypicalFlat', { name, value: w.value(value, kind), typical: w.typical(typical, kind) })
}

function problemText(w: Words, p: { error?: { code: MetricErrorCode; detail?: string }; stale?: 'budget' }): string {
  if (p.error) return w.t(METRIC_ERROR_KEY[p.error.code] ?? METRIC_ERROR_KEY.failed)
  return w.t('metrics.day.budget')
}

function breakdownLines(w: Words, b: DayBreakdown): string[] {
  const title = breakdownTitle(b.by)
  const text = w.t(title.key, title.params)
  const head = w.t('metricsPrompt.split', { title: b.of ? w.t('metrics.day.byOf', { title: text, of: b.of }) : text })
  if (b.error || b.stale) return [head, w.t('metricsPrompt.couldNotRead', { reason: problemText(w, b) })]
  if (b.segments.length === 0) return [head, w.t('metricsPrompt.splitEmpty')]
  return [head, ...b.segments.map((s) => row(w, s.segment, s.value, s.typical, b.kind, segmentChange(s, b.kind))), ...(b.truncated ? [w.t('metricsPrompt.truncated')] : [])]
}

function logLines(w: Words, l: DayLogs): string[] {
  const head = w.t('metricsPrompt.logs', { label: l.label })
  if (l.error || l.stale) return [head, w.t('metricsPrompt.couldNotRead', { reason: problemText(w, l) })]
  const lines = [head]
  if (l.total) lines.push(row(w, w.t('metricsPrompt.logTotal'), l.total.value, l.total.typical, 'count', segmentChange(l.total, 'count')))
  for (const g of l.groups) lines.push(row(w, g.segment, g.value, g.typical, 'count', segmentChange(g, 'count')))
  if (l.truncated) lines.push(w.t('metricsPrompt.truncated'))
  if (l.hasPeople && l.people.length > 0) {
    lines.push(
      l.people.length <= DRAFT_PEOPLE_IDS_MAX
        ? w.t('metricsPrompt.peopleIds', { ids: l.people.map((p) => `${p.id} (${w.n(p.count)})`).join(', ') })
        : w.t('metricsPrompt.peopleCount', { count: l.people.length })
    )
  }
  return lines
}

export interface DayDraftInput {
  locale: Locale
  row: MetricRow
  day: string
  /** The source as the card names it ("Acme analytics · Mixpanel"), or nothing for a ratio. */
  source?: string
  stats: DayStats
  moved: readonly DayMover[]
  detail?: MetricDayDetail
}

/** The draft "Investigate with Claude" leaves for a day of a metric. */
export function dayDraft(input: DayDraftInput): string {
  const { locale, row: metric, day, stats, moved, detail } = input
  const w = words(locale)
  const out: string[] = [w.t('metricsPrompt.dayIntro', { label: metric.label, id: metric.id, source: input.source ?? w.t('metrics.panel.ratio'), day })]
  out.push(row(w, w.t('metricsPrompt.thatDay'), stats.value, stats.typical, metric.kind, stats.change))
  if (stats.typical !== undefined) out.push(w.t('metricsPrompt.typicalNote', { days: INSIGHT_TYPICAL_DAYS }))
  if (moved.length > 0) {
    out.push('', w.t('metricsPrompt.moved'))
    for (const m of moved) out.push(row(w, `${m.label} (${m.id})`, m.value, m.typical, m.kind, m.change))
  }
  if (detail && (detail.breakdowns.length > 0 || detail.logs.length > 0)) {
    for (const b of detail.breakdowns) out.push('', ...breakdownLines(w, b))
    for (const l of detail.logs) out.push('', ...logLines(w, l))
  } else {
    out.push('', w.t(detail ? 'metricsPrompt.noSplits' : 'metricsPrompt.noDetail'))
  }
  out.push('', w.t('metricsPrompt.dayAsk'))
  return out.join('\n')
}

export interface PersonDraftInput {
  locale: Locale
  lookup: PersonLookup
}

/** Words of an attribute's name that make it identify, locate or reach a person on their own. */
const PERSONAL_WORDS = new Set([
  'email', 'mail', 'phone', 'telephone', 'tel', 'whatsapp', 'msisdn', 'address', 'street', 'city', 'region', 'zip', 'zipcode',
  'postal', 'postcode', 'ip', 'latitude', 'longitude', 'lat', 'lng', 'lon', 'geo', 'location', 'avatar', 'photo', 'picture',
  'birthday', 'birthdate', 'dob', 'ssn', 'dni', 'passport', 'firstname', 'lastname', 'fullname', 'surname', 'username',
  'nickname', 'devices', 'token'
])
/** Words that, before `name`, make it a person's name (and not `plan_name` or `app_name`). */
const NAME_OWNERS = new Set(['first', 'last', 'full', 'given', 'family', 'middle', 'sur', 'user', 'nick', 'display', 'real', 'legal', 'contact', 'customer'])
/** Short keys some vendors use for contact fields (email, mobile, first, last and full name, birthday). */
const SHORT_PERSONAL_KEYS = new Set(['u_em', 'u_mb', 'u_fn', 'u_ln', 'u_n', 'u_bd'])

/**
 * Whether a profile attribute identifies, locates or reaches a person (email, phone, name, address,
 * place, IP, birth date, document number, push tokens): such attributes are never copied into a
 * draft. Matched by the words of the name, so `plan_name`, `mobile_app_version` or
 * `document_status` stay; a yes/no value (`has_push_token: true`) says nothing about who it is.
 */
export function isPersonalAttribute(key: string, value?: string): boolean {
  if (value !== undefined && /^(true|false)$/i.test(value.trim())) return false
  const lower = key.toLowerCase()
  if (SHORT_PERSONAL_KEYS.has(lower)) return true
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
  if (words.length === 0) return false
  if (words.some((w) => PERSONAL_WORDS.has(w) || w.includes('email'))) return true
  if (words.length === 1 && ['name', 'mobile', 'document', 'number'].includes(words[0]!)) return true
  return words.some((w, i) => {
    const prev = words[i - 1]
    const next = words[i + 1]
    if (w === 'name') return prev !== undefined && NAME_OWNERS.has(prev)
    if (w === 'mobile') return next === 'number' || next === 'no'
    if (w === 'document' || w === 'national' || w === 'tax') return next === 'id' || next === 'number' || next === 'no'
    return false
  })
}

/** The draft "Investigate with Claude" leaves for what the sources hold about one person. */
export function personDraft({ locale, lookup }: PersonDraftInput): string {
  const w = words(locale)
  const out: string[] = [w.t('metricsPrompt.personIntro', { id: lookup.personId, range: translatePlural(locale, 'metrics.people.rangeDays', lookup.days) }), '']
  out.push(w.t('metricsPrompt.sources'))
  for (const s of lookup.sources) {
    const state = sourceSummary(s)
    const what =
      state === 'error' ? w.t('metricsPrompt.couldNotRead', { reason: problemText(w, s) })
      : state === 'budget' ? w.t('metricsPrompt.couldNotRead', { reason: problemText(w, s) })
      : state === 'notFound' ? w.t('metricsPrompt.notFound')
      : s.kind === 'profile' ? w.t('metricsPrompt.profileFound', { count: Object.keys(s.profile ?? {}).length })
      : translatePlural(locale, 'metricsPrompt.eventsFound', s.count, { count: w.n(s.count) })
    out.push(w.t('metricsPrompt.sourceLine', { label: s.label, provider: s.provider, what }) + (s.truncated ? ` ${w.t('metricsPrompt.truncated')}` : ''))
    // Contact details stay out: the draft is saved with the chat like any draft.
    const attrs = Object.entries(s.profile ?? {})
      .filter(([k, v]) => !isPersonalAttribute(k, v))
      .slice(0, PERSON_DRAFT_ATTRIBUTES_MAX)
    for (const [k, v] of attrs) out.push(`  ${k}: ${v}`)
  }
  const label = new Map(lookup.sources.map((s) => [s.id, s.label]))
  const events = [...lookup.events].sort((a, b) => b.at - a.at).slice(0, PERSON_DRAFT_EVENTS_MAX)
  out.push('')
  if (events.length === 0) out.push(w.t('metricsPrompt.noEvents'))
  else {
    out.push(lookup.events.length > events.length ? w.t('metricsPrompt.timelineNewest', { count: events.length, total: lookup.events.length }) : w.t('metricsPrompt.timeline'))
    for (const e of events) out.push(w.t('metricsPrompt.eventLine', { time: w.time(e.at), source: label.get(e.source) ?? e.source, level: e.level ? w.t(`metrics.people.level.${e.level}`) : '', title: e.title }).replace(/ {2}/g, ' '))
  }
  out.push('', w.t('metricsPrompt.personAsk'))
  return out.join('\n')
}
