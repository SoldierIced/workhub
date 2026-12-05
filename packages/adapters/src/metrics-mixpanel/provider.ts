import {
  addDays,
  BREAKDOWN_STEPS,
  MetricRateLimitError,
  INSIGHT_SEGMENTS_MAX,
  isDay,
  localDay,
  MetricResponseError,
  newestEvents,
  type ConnectionTest,
  type KeptIds,
  type MetricBreakdown,
  type MetricDay,
  type MetricProvider,
  type MetricQuery,
  type PersonActivity,
  type PersonEvent,
  type SegmentDays,
  type UserSourceSpec
} from '@workhub/core'
import { basicAuth, isRecord, metricRequest, trimTrailingSlashes, type MetricHttpOptions } from '../shared/metric-http'

export interface MixpanelMetricOptions extends MetricHttpOptions {
  /** `https://mixpanel.com`, or the EU (`https://eu.mixpanel.com`) or India (`https://in.mixpanel.com`) host. */
  baseUrl: string
  /** The service account user name. */
  username: string
  /** The service account secret. */
  secret: string
  /** The project (a number); required with a service account. */
  projectId: string
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

const PROFILE_KEYS_MAX = 40
const EVENT_PROPERTIES_MAX = 30
const VALUE_MAX = 200
const FAILURE_NAME = /\b(error|fail(ed|ure)?|crash(ed)?|exception)\b/i

/** A property value as short text; null for what has none (null, undefined). */
function text(v: unknown): string | null {
  if (v === null || v === undefined) return null
  const raw = typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)
  return raw.length > VALUE_MAX ? `${raw.slice(0, VALUE_MAX - 1)}…` : raw
}

/** The entries of a property bag as strings, at most `max`, skipping the keys in `skip`. */
function flatten(bag: unknown, max: number, skip: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isRecord(bag)) return out
  for (const [k, v] of Object.entries(bag)) {
    if (Object.keys(out).length >= max) break
    if (skip.includes(k)) continue
    const t = text(v)
    if (t !== null) out[k] = t
  }
  return out
}

const round2 = (n: number): number => Math.round(n * 100) / 100

/** An id as another source knows it: a string or a number, whole; empty for anything else. */
const idText = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '')

/** The day of a report key: `2026-12-01`, or an ISO date-time such as `2026-12-01T00:00:00-03:00` (its date part). */
function dayOfKey(key: string): string | undefined {
  const m = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/.exec(key)
  return m && isDay(m[1]!) ? m[1] : undefined
}

/** Names for an error message: quoted, at most 10. */
function listed(names: readonly string[]): string {
  if (names.length === 0) return 'none'
  const shown = names.slice(0, 10).map((n) => JSON.stringify(n.length > 60 ? `${n.slice(0, 59)}…` : n))
  return names.length > 10 ? `${shown.join(', ')} and ${names.length - 10} more` : shown.join(', ')
}

/**
 * One day map of a saved report (`<date-time>` -> number) as day -> value. Keys that are not a
 * date (a `$overall` total next to the days) are skipped; a day twice (an hourly report) or days
 * further apart than one (a weekly or monthly report) are refused: the metric is one value per day.
 */
function reportDayMap(map: Record<string, unknown>): Map<string, number> {
  const out = new Map<string, number>()
  for (const [key, value] of Object.entries(map)) {
    const day = dayOfKey(key)
    if (!day || value === null) continue
    const n = num(value)
    if (n === undefined) throw new MetricResponseError(`Mixpanel answered a report value that is not a number for ${key}`)
    if (out.has(day)) throw new MetricResponseError('The report must be by day: it has more than one value per day (by hour?)')
    out.set(day, n)
  }
  if (out.size === 0 && Object.keys(map).some((k) => !k.startsWith('$'))) throw new MetricResponseError('Mixpanel answered a report series without days')
  const days = [...out.keys()].sort()
  for (let i = 1; i < days.length; i++) {
    if (addDays(days[i - 1]!, 1) < days[i]!) {
      const gap = Math.round((Date.parse(`${days[i]}T00:00:00Z`) - Date.parse(`${days[i - 1]}T00:00:00Z`)) / 86_400_000)
      throw new MetricResponseError(`The report must be by day: its values are ${gap} days apart (by week or month?)`)
    }
  }
  return out
}

/**
 * The days of one series of a saved report. A series without a breakdown is a day map; with one
 * it is a segment map (segment -> day map), often with `$overall`. `segment` picks one; unset, it
 * is `$overall` when there is one, otherwise the sum of the segments (a count only: rates do not add).
 */
function reportSeriesDays(series: unknown, segment: string | undefined, as: 'count' | 'rate'): Map<string, number> {
  if (!isRecord(series)) throw new MetricResponseError('Mixpanel answered a report series that is not a day map')
  const nested = Object.values(series).some(isRecord)
  if (!nested) {
    if (segment !== undefined) throw new MetricResponseError(`The report has no breakdown, so it has no segment "${segment}"`)
    return reportDayMap(series)
  }
  const segments = Object.entries(series).filter((e): e is [string, Record<string, unknown>] => isRecord(e[1]))
  const dayMapOf = (name: string, map: Record<string, unknown>): Map<string, number> => {
    if (Object.values(map).some(isRecord)) throw new MetricResponseError(`The report's segment "${name}" is split again: a report with more than one breakdown is not supported`)
    return reportDayMap(map)
  }
  const pick = segment ?? (isRecord(series['$overall']) ? '$overall' : undefined)
  if (pick !== undefined) {
    const map = Object.hasOwn(series, pick) ? series[pick] : undefined
    if (!isRecord(map)) throw new MetricResponseError(`The report has no segment "${pick}"; it has ${listed(segments.map(([n]) => n))}`)
    return dayMapOf(pick, map)
  }
  if (as === 'rate') throw new MetricResponseError(`A rate report with a breakdown needs a "segment" (rates do not add up); it has ${listed(segments.map(([n]) => n))}`)
  const sum = new Map<string, number>()
  for (const [name, map] of segments) for (const [day, n] of dayMapOf(name, map)) sum.set(day, (sum.get(day) ?? 0) + n)
  return sum
}

/** Every day from `from` to `to`, both included. */
function eachDay(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d)
  return out
}

/**
 * Daily numbers from the Mixpanel Query API: `mixpanel.event` through segmentation, `mixpanel.funnel`
 * through funnels, `mixpanel.report` through a saved Insights report. Both need a service account (HTTP Basic) and the `project_id`. A day is the
 * project's own calendar day, taken as the local day of the same date.
 */
export class MixpanelMetricProvider implements MetricProvider {
  readonly provider = 'mixpanel'
  private readonly base: string
  private readonly header: string

  constructor(private readonly options: MixpanelMetricOptions) {
    this.base = trimTrailingSlashes(options.baseUrl.trim())
    this.header = basicAuth(options.username, options.secret)
  }

  async test(): Promise<ConnectionTest> {
    try {
      // The saved-funnels list: one small authenticated call that needs no event or funnel name.
      await this.get('/api/query/funnels/list', {})
      return { ok: true, account: `${this.options.username} (project ${this.options.projectId})` }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Mixpanel could not be reached' }
    }
  }

  async days(query: MetricQuery, fromDay: string, toDay: string): Promise<MetricDay[]> {
    if (query.type === 'mixpanel.event') return this.event(query, fromDay, toDay)
    if (query.type === 'mixpanel.funnel') return this.funnel(query, fromDay, toDay)
    if (query.type === 'mixpanel.report') return this.report(query, fromDay, toDay)
    throw new MetricResponseError(`Mixpanel cannot answer a ${query.type} query`)
  }

  // Reference: https://docs.mixpanel.com/reference/segmentation-query (read 2026-12-02)
  // GET {host}/api/query/segmentation?project_id&event&from_date&to_date&unit=day&type=general|unique,
  // HTTP Basic with a service account. Answer: { data: { series: [dates], values: { "<event>": { "<date>": n } } } }.
  private async event(query: Extract<MetricQuery, { type: 'mixpanel.event' }>, fromDay: string, toDay: string): Promise<MetricDay[]> {
    const answer = await this.get('/api/query/segmentation', { event: query.event, from_date: fromDay, to_date: toDay, unit: 'day', type: query.count === 'unique' ? 'unique' : 'general' })
    const values = isRecord(answer) && isRecord(answer['data']) ? answer['data']['values'] : undefined
    if (!isRecord(values)) throw new MetricResponseError('Mixpanel answered without data.values for the event')
    // One event was asked for: its series is the only (or the one named like it) entry.
    const series = values[query.event] ?? Object.values(values)[0]
    const out: MetricDay[] = []
    if (series === undefined) return out
    if (!isRecord(series)) throw new MetricResponseError('Mixpanel answered a series that is not a day map')
    for (const [day, value] of Object.entries(series)) {
      const n = num(value)
      if (!isDay(day) || day < fromDay || day > toDay) continue
      if (n === undefined) throw new MetricResponseError(`Mixpanel answered a value that is not a number for ${day}`)
      out.push({ day, value: n })
    }
    return out.sort((a, b) => (a.day < b.day ? -1 : 1))
  }

  // Reference: https://docs.mixpanel.com/reference/funnels-query (read 2026-12-02)
  // GET {host}/api/query/funnels?project_id&funnel_id&from_date&to_date&unit=day, HTTP Basic.
  // Answer: { meta: { dates }, data: { "<date>": { steps: [{ count, overall_conv_ratio }], analysis: { starting_amount, completion } } } }.
  private async funnel(query: Extract<MetricQuery, { type: 'mixpanel.funnel' }>, fromDay: string, toDay: string): Promise<MetricDay[]> {
    const answer = await this.get('/api/query/funnels', { funnel_id: query.funnelId, from_date: fromDay, to_date: toDay, unit: 'day' })
    const data = isRecord(answer) ? answer['data'] : undefined
    if (!isRecord(data)) throw new MetricResponseError('Mixpanel answered without data for the funnel')
    const out: MetricDay[] = []
    for (const [day, entry] of Object.entries(data)) {
      if (!isDay(day) || day < fromDay || day > toDay || !isRecord(entry)) continue
      const steps = Array.isArray(entry['steps']) ? entry['steps'] : []
      const first = steps[0]
      const last = steps[steps.length - 1]
      const analysis = isRecord(entry['analysis']) ? entry['analysis'] : {}
      const entering = num(analysis['starting_amount']) ?? (isRecord(first) ? num(first['count']) : undefined)
      // Nobody entered that day: there is no rate to report.
      if (!entering) continue
      const ratio = isRecord(last) ? num(last['overall_conv_ratio']) : undefined
      const completed = num(analysis['completion']) ?? (isRecord(last) ? num(last['count']) : undefined)
      // The rate comes from the two counts, which have one meaning. `overall_conv_ratio` is only the
      // fallback: the reference does not say its scale, so a value up to 1 is read as a fraction.
      const rate = completed !== undefined ? (completed / entering) * 100 : ratio !== undefined ? (ratio <= 1 ? ratio * 100 : ratio) : undefined
      if (rate === undefined) throw new MetricResponseError(`Mixpanel answered a funnel step without a conversion for ${day}`)
      out.push({ day, value: Math.round(Math.min(100, Math.max(0, rate)) * 100) / 100, base: entering })
    }
    return out.sort((a, b) => (a.day < b.day ? -1 : 1))
  }

  // Reference: Query API "Query Saved Report", https://github.com/mixpanel/docs/blob/main/openapi/query.openapi.yaml
  // (GET /insights; read 2026-12-03 through Context7). GET {host}/api/query/insights?project_id&bookmark_id, HTTP Basic.
  // Answer: { computed_at, date_range: { from_date, to_date }, headers: ["$event"], series: { "<series>": { "<ISO date-time>": n } } },
  // the keys with the project's offset (`2020-08-31T00:00:00-07:00`). With a breakdown a series is one level deeper
  // (segment -> date-time -> n), with `$overall` when the report shows it: Mixpanel's convention, not in the reference.
  // The report's own date range and unit decide what comes back; the days asked for only filter it.
  private async report(query: Extract<MetricQuery, { type: 'mixpanel.report' }>, fromDay: string, toDay: string): Promise<MetricDay[]> {
    const answer = await this.get('/api/query/insights', { bookmark_id: query.bookmarkId })
    const all = isRecord(answer) ? answer['series'] : undefined
    if (!isRecord(all)) throw new MetricResponseError('Mixpanel answered the report without series')
    const names = Object.keys(all)
    const name = query.series ?? names[0]
    // A report with nothing in its range has no series: no day has a value.
    if (name === undefined) return []
    if (!Object.hasOwn(all, name)) throw new MetricResponseError(`The report has no series "${name}"; it has ${listed(names)}`)
    const byDay = reportSeriesDays(all[name], query.segment, query.as)
    const out: MetricDay[] = []
    for (const [day, value] of byDay) if (day >= fromDay && day <= toDay) out.push({ day, value: query.as === 'rate' ? round2(value) : value })
    return out.sort((a, b) => (a.day < b.day ? -1 : 1))
  }

  breakdownRequests(query: MetricQuery, by: readonly string[]): number {
    return query.type === 'mixpanel.funnel' ? 1 : by.length
  }

  async breakdowns(query: MetricQuery, by: readonly string[], fromDay: string, toDay: string): Promise<MetricBreakdown[]> {
    if (query.type === 'mixpanel.funnel') return [await this.funnelSteps(query, fromDay, toDay)]
    if (query.type !== 'mixpanel.event') throw new MetricResponseError(`Mixpanel cannot answer a ${query.type} query`)
    const out: MetricBreakdown[] = []
    for (const property of by) out.push(await this.eventBy(query, property, fromDay, toDay))
    return out
  }

  // Segmentation with `on` (a property expression) and `limit` (top segment values). By Mixpanel's convention
  // `data.values` is then keyed by segment value, each a day -> count map (the reference does not show it).
  private async eventBy(query: Extract<MetricQuery, { type: 'mixpanel.event' }>, property: string, fromDay: string, toDay: string): Promise<MetricBreakdown> {
    const keep = INSIGHT_SEGMENTS_MAX * 2
    const answer = await this.get('/api/query/segmentation', {
      event: query.event,
      from_date: fromDay,
      to_date: toDay,
      unit: 'day',
      type: query.count === 'unique' ? 'unique' : 'general',
      on: `properties[${JSON.stringify(property)}]`,
      limit: String(keep)
    })
    const values = isRecord(answer) && isRecord(answer['data']) ? answer['data']['values'] : undefined
    if (!isRecord(values)) throw new MetricResponseError('Mixpanel answered without data.values for the split')
    const days = eachDay(fromDay, toDay)
    const segments: (SegmentDays & { total: number })[] = []
    for (const [segment, series] of Object.entries(values)) {
      if (!isRecord(series)) throw new MetricResponseError('Mixpanel answered a segment that is not a day map')
      let total = 0
      const perDay = days.map((day) => {
        const v = series[day]
        const n = v === undefined ? 0 : num(v)
        if (n === undefined) throw new MetricResponseError(`Mixpanel answered a value that is not a number for ${day}`)
        total += n
        return { day, value: n }
      })
      segments.push({ segment, days: perDay, total })
    }
    segments.sort((a, b) => b.total - a.total)
    // The answer is cut at `limit`: a full answer may have had more.
    const truncated = segments.length >= keep
    return { by: property, kind: 'count', segments: segments.slice(0, keep).map(({ segment, days: d }) => ({ segment, days: d })), truncated }
  }

  // Funnels: one step per segment from the second on, its conversion from the previous step as a percentage.
  private async funnelSteps(query: Extract<MetricQuery, { type: 'mixpanel.funnel' }>, fromDay: string, toDay: string): Promise<MetricBreakdown> {
    const answer = await this.get('/api/query/funnels', { funnel_id: query.funnelId, from_date: fromDay, to_date: toDay, unit: 'day' })
    const data = isRecord(answer) ? answer['data'] : undefined
    if (!isRecord(data)) throw new MetricResponseError('Mixpanel answered without data for the funnel')
    const byStep = new Map<number, { name: string; days: { day: string; value: number }[] }>()
    for (const day of eachDay(fromDay, toDay)) {
      const entry = data[day]
      const steps = isRecord(entry) && Array.isArray(entry['steps']) ? entry['steps'] : []
      // Nobody entered that day: its steps convert nothing, and a 0 would read as a drop.
      if (!(isRecord(steps[0]) && (num(steps[0]['count']) ?? 0) > 0)) continue
      steps.forEach((step, i) => {
        if (i === 0 || !isRecord(step)) return
        const ratio = num(step['step_conv_ratio'])
        if (ratio === undefined) return
        const name = [step['step_label'], step['goal'], step['event']].find((n): n is string => typeof n === 'string' && n.length > 0) ?? `step ${i + 1}`
        const slot = byStep.get(i) ?? { name: `${i + 1}. ${name}`, days: [] }
        slot.days.push({ day, value: round2(ratio * 100) })
        byStep.set(i, slot)
      })
    }
    const segments = [...byStep.entries()].sort((a, b) => a[0] - b[0]).map(([, s]) => ({ segment: s.name, days: s.days }))
    return { by: BREAKDOWN_STEPS, kind: 'rate', segments, truncated: false }
  }

  personRequests(): number {
    return 2
  }

  // Engage (profile) and the activity stream (events), asked together. A profile that fails is left
  // out; events that fail are an error, or the person would read as someone who did nothing.
  async person(source: UserSourceSpec, personId: string, fromMs: number, toMs: number, keep: readonly string[] = []): Promise<PersonActivity> {
    if (source.type !== 'mixpanel.user') throw new MetricResponseError(`Mixpanel cannot look up a ${source.type} person`)
    const [profile, stream] = await Promise.allSettled([this.engage(personId, keep), this.activity(personId, fromMs, toMs, keep)])
    if (stream.status === 'rejected') throw stream.reason
    // A source that asked to slow down is not quietly left out: the connection must pause.
    if (profile.status === 'rejected' && profile.reason instanceof MetricRateLimitError) throw profile.reason
    const { events: newest, truncated } = newestEvents(stream.value.events)
    const found = profile.status === 'fulfilled' ? profile.value : undefined
    // An id is taken from the profile when it has it, otherwise from the newest event of the range carrying it.
    const ids: KeptIds['ids'] = {}
    for (const key of keep) {
      const own = found?.keep[key]
      const seen = stream.value.kept[key]
      if (own) ids[key] = { value: own, from: 'profile' }
      else if (seen) ids[key] = { value: seen.value, from: 'event', event: seen.event }
    }
    return {
      events: newest,
      ...(found?.profile ? { profile: found.profile } : {}),
      ...(keep.length > 0 ? { keep: { ids, profileRead: found !== undefined } } : {}),
      truncated
    }
  }

  // POST /api/query/engage?project_id, form body `distinct_id`. Answer: { results: [{ $distinct_id, $properties }] }; none = not found.
  // `keep` properties are taken whole (a string or a number), not shortened like the profile shown.
  private async engage(personId: string, keep: readonly string[]): Promise<{ profile?: Record<string, string>; keep: Record<string, string> }> {
    const url = new URL(`${this.base}/api/query/engage`)
    url.searchParams.set('project_id', this.options.projectId)
    const answer = await metricRequest(
      {
        vendor: 'Mixpanel',
        method: 'POST',
        url: url.toString(),
        headers: { Authorization: this.header, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ distinct_id: personId }).toString(),
        hide: [this.options.secret, this.header]
      },
      this.options
    )
    const results = isRecord(answer) ? answer['results'] : undefined
    if (!Array.isArray(results)) throw new MetricResponseError('Mixpanel answered the profile without results')
    const first = results[0]
    if (!isRecord(first)) return { keep: {} }
    const properties = isRecord(first['$properties']) ? first['$properties'] : {}
    const kept: Record<string, string> = {}
    for (const key of keep) {
      const value = key === '$distinct_id' ? (first['$distinct_id'] ?? properties['$distinct_id']) : properties[key]
      const id = idText(value)
      if (id) kept[key] = id
    }
    return { profile: flatten(properties, PROFILE_KEYS_MAX), keep: kept }
  }

  // GET /api/query/stream/query?distinct_ids=["id"]&from_date&to_date. Answer: { results: { events: [{ event, properties: { time (epoch s) } }] } }.
  // `keep`: the value of each of those properties on the newest event of the range that carries it, taken whole.
  private async activity(personId: string, fromMs: number, toMs: number, keep: readonly string[]): Promise<{ events: PersonEvent[]; kept: Record<string, { value: string; event: string; at: number }> }> {
    // Mixpanel reads the dates in the project's time zone, which may be a day ahead of or behind this
    // computer's: ask one day more on each side and keep what falls in [fromMs, toMs].
    const answer = await this.get('/api/query/stream/query', { distinct_ids: JSON.stringify([personId]), from_date: addDays(localDay(fromMs), -1), to_date: addDays(localDay(toMs), 1) })
    const results = isRecord(answer) ? answer['results'] : undefined
    const events = isRecord(results) ? results['events'] : undefined
    if (!Array.isArray(events)) throw new MetricResponseError('Mixpanel answered the activity without events')
    const out: PersonEvent[] = []
    const kept: Record<string, { value: string; event: string; at: number }> = {}
    for (const e of events) {
      if (!isRecord(e) || typeof e['event'] !== 'string') continue
      const props = isRecord(e['properties']) ? e['properties'] : {}
      const seconds = num(props['time'])
      if (seconds === undefined) continue
      const at = seconds * 1000
      if (at < fromMs || at > toMs) continue
      for (const key of keep) {
        const id = idText(key === '$distinct_id' ? (props['$distinct_id'] ?? props['distinct_id']) : props[key])
        if (id && (kept[key]?.at ?? -Infinity) < at) kept[key] = { value: id, event: e['event'], at }
      }
      const properties = flatten(props, EVENT_PROPERTIES_MAX, ['time', '$distinct_id', 'distinct_id'])
      out.push({ at, title: e['event'], ...(FAILURE_NAME.test(e['event']) ? { level: 'error' as const } : {}), ...(Object.keys(properties).length ? { properties } : {}) })
    }
    return { events: out, kept }
  }

  private get(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(`${this.base}${path}`)
    url.searchParams.set('project_id', this.options.projectId)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
    return metricRequest(
      { vendor: 'Mixpanel', method: 'GET', url: url.toString(), headers: { Authorization: this.header, Accept: 'application/json' }, hide: [this.options.secret, this.header] },
      this.options
    )
  }
}
