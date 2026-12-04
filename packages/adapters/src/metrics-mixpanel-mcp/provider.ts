import {
  addDays,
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
  type PeopleFunnelRead,
  type PeopleFunnelStepQuery,
  type PersonEvent,
  type SegmentDays,
  type UserSourceSpec
} from '@workhub/core'
import { mcpJson } from '../shared/mcp-answer'
import { isRecord } from '../shared/metric-http'
import type { McpToolAnswer, McpToolCaller } from './session'

export interface MixpanelMcpMetricOptions {
  /** Calls the tools of Mixpanel's MCP server as the signed-in user. */
  caller: McpToolCaller
  /** The project (a number). */
  projectId: string
}

/** The message of a saved funnel in this mode, also used by the docs. */
export const MCP_FUNNEL_UNSUPPORTED =
  'A saved funnel cannot be read per day through "Sign in with Mixpanel": the MCP server runs a funnel from its steps and only reads a saved report by its bookmark id. Read it with a service account, or use a mixpanel.report of a daily Insights report.'
/** The property an Insights breakdown splits "all events" by, one series per event name. */
export const MCP_EVENT_NAME_PROPERTY = '$event_name'
/** The message of a saved report that came back without days. */
export const MCP_REPORT_NOT_DAILY = 'this saved report is not a daily line in the MCP answer; read it with a service account, or use mixpanel.event/funnel'

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined)
const round2 = (n: number): number => Math.round(n * 100) / 100

/** The day of a row's date: `2026-12-01`, or an ISO date-time (its date part). */
function dayOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const m = /^(\d{4}-\d{2}-\d{2})(?:$|[T ])/.exec(value)
  return m && isDay(m[1]!) ? m[1] : undefined
}

/** Names for an error message: quoted, at most 10. */
function listed(names: readonly string[]): string {
  if (names.length === 0) return 'none'
  const shown = names.slice(0, 10).map((n) => JSON.stringify(n.length > 60 ? `${n.slice(0, 59)}…` : n))
  return names.length > 10 ? `${shown.join(', ')} and ${names.length - 10} more` : shown.join(', ')
}

/** The JSON of a tool's answer; a plain-text notice around it is skipped. */
const json = (answer: McpToolAnswer): unknown => mcpJson(answer, 'Mixpanel')

/** One table of a query answer: `{ headers: [...], rows: [[...]] }`. */
interface Table {
  headers: string[]
  rows: unknown[][]
}

function tableOf(value: unknown): Table | undefined {
  if (!isRecord(value) || !Array.isArray(value['headers']) || !Array.isArray(value['rows'])) return undefined
  return { headers: value['headers'].map((h) => String(h)), rows: value['rows'].filter((r): r is unknown[] => Array.isArray(r)) }
}

/** The `results` map of an answer: `{ result: { results } }` (Run-Query) or `{ results }` (Get-Report). */
function resultsOf(answer: unknown): Record<string, unknown> {
  const outer = isRecord(answer) && isRecord(answer['result']) ? answer['result'] : answer
  const results = isRecord(outer) ? outer['results'] : undefined
  if (!isRecord(results)) throw new MetricResponseError('Mixpanel answered without results')
  return results
}

/**
 * The value of each day of one table. A table without a `date` column is a total over the report's
 * range: it has no days. With a third column (a breakdown) `segment` picks its rows; unset, rows of
 * one day add up (a count only: rates do not add).
 */
function tableDays(table: Table, segment: string | undefined, as: 'count' | 'rate'): Map<string, number> | 'aggregate' {
  const lower = table.headers.map((h) => h.toLowerCase())
  const dateAt = lower.indexOf('date')
  if (dateAt < 0) return 'aggregate'
  const valueAt = lower.indexOf('value') >= 0 ? lower.indexOf('value') : table.headers.length - 1
  if (valueAt === dateAt) throw new MetricResponseError('Mixpanel answered a table without a value column')
  const others = table.headers.map((_, i) => i).filter((i) => i !== dateAt && i !== valueAt)
  const segmentAt = others[0]
  if (others.length > 1) throw new MetricResponseError('The report is split more than once: a report with more than one breakdown is not supported')
  if (segment !== undefined && segmentAt === undefined) throw new MetricResponseError(`The report has no breakdown, so it has no segment "${segment}"`)
  if (segment === undefined && segmentAt !== undefined && as === 'rate') throw new MetricResponseError('A rate report with a breakdown needs a "segment" (rates do not add up)')
  const out = new Map<string, number>()
  const seen = new Set<string>()
  for (const row of table.rows) {
    if (segmentAt !== undefined) {
      const name = String(row[segmentAt] ?? '')
      seen.add(name)
      if (segment !== undefined && name !== segment) continue
    }
    const day = dayOf(row[dateAt])
    if (!day) continue
    const raw = row[valueAt]
    if (raw === null || raw === undefined) continue
    const n = num(raw)
    if (n === undefined) throw new MetricResponseError(`Mixpanel answered a value that is not a number for ${day}`)
    if (out.has(day) && segmentAt === undefined) throw new MetricResponseError('The report must be by day: it has more than one value per day (by hour?)')
    out.set(day, (out.get(day) ?? 0) + n)
  }
  if (segment !== undefined && !seen.has(segment) && table.rows.length > 0) throw new MetricResponseError(`The report has no segment "${segment}"; it has ${listed([...seen])}`)
  return out
}

/** A project of a Get-Projects answer: an entry whose id (or key) is `projectId`, and its name when it has one. */
function findProject(answer: unknown, projectId: string): { found: boolean; name?: string; listed: boolean } {
  let listedAny = false
  let hit: { name?: string } | undefined
  const visit = (value: unknown, key: string | undefined, depth: number): void => {
    if (hit || depth > 5) return
    if (Array.isArray(value)) return value.forEach((v) => visit(v, undefined, depth + 1))
    if (!isRecord(value)) return
    const id = value['id'] ?? value['project_id'] ?? (key !== undefined && /^\d+$/.test(key) ? key : undefined)
    if ((typeof id === 'number' || (typeof id === 'string' && /^\d+$/.test(id))) && (typeof value['name'] === 'string' || key !== undefined)) {
      listedAny = true
      if (String(id) === projectId) {
        hit = typeof value['name'] === 'string' ? { name: value['name'] } : {}
        return
      }
    }
    for (const [k, v] of Object.entries(value)) visit(v, k, depth + 1)
  }
  visit(answer, undefined, 0)
  return { found: hit !== undefined, ...(hit?.name ? { name: hit.name } : {}), listed: listedAny }
}

type EventQuery = Extract<MetricQuery, { type: 'mixpanel.event' }>
type ReportQuery = Extract<MetricQuery, { type: 'mixpanel.report' }>

/** How an Insights answer names what was counted, after the event's name. */
const MATH_LABEL = { total: 'Total Events', unique: 'Unique Users' } as const

/** A series name without the letter Mixpanel puts before it when several were asked ("B. "). */
const unlettered = (name: string): string => name.replace(/^[A-Z]{1,2}\. /, '')

/**
 * The days of the event asked at place `at` of `asked` in one Insights answer. Alone, its table is
 * the only one or the one named after the event. With others, Mixpanel letters the series by the
 * place asked ("A. <event> [Total Events]", "C. …": checked 2026-12-04) and leaves out an event
 * without data, which has no days. The series is taken by its whole name (the event and what was
 * counted); the letter only finds one whose name Mixpanel shows another way.
 */
function eventDays(results: Record<string, unknown>, query: EventQuery, at: number, asked: number, fromDay: string, toDay: string): MetricDay[] {
  const names = Object.keys(results)
  let name: string | undefined
  if (asked === 1) {
    name = names.length === 1 ? names[0] : (names.find((n) => n.startsWith(`${query.event} [`)) ?? names.find((n) => n.startsWith(query.event)) ?? names[0])
  } else {
    const wanted = `${query.event} [${MATH_LABEL[query.count === 'unique' ? 'unique' : 'total']}]`
    const exact = names.filter((n) => unlettered(n) === wanted)
    if (exact.length > 1) throw new MetricResponseError(`Mixpanel answered more than one series for "${query.event.slice(0, 80)}"`)
    name = exact[0]
    if (name === undefined) {
      // No series with that name. One at the event's letter is this event under a name Mixpanel shows
      // another way, unless it counts something else: then the answer is in an order Workhub does not know.
      const letter = `${String.fromCharCode(65 + at)}. `
      const placed = names.find((n) => n.startsWith(letter))
      if (placed !== undefined) throw new MetricResponseError(`Mixpanel answered "${placed.slice(0, 80)}" where "${wanted.slice(0, 80)}" was asked`)
    }
  }
  if (name === undefined) return []
  const table = tableOf(results[name])
  if (!table) throw new MetricResponseError('Mixpanel answered a series that is not a table')
  const byDay = tableDays(table, undefined, 'count')
  if (byDay === 'aggregate') throw new MetricResponseError('Mixpanel answered a total instead of a value per day')
  return inRange(byDay, fromDay, toDay, (v) => v)
}

/**
 * Daily numbers through Mixpanel's hosted MCP server, as the user who signed in (OAuth): no service
 * account. `mixpanel.event` runs an Insights query by day (Run-Query); `mixpanel.report` reads a
 * saved report (Get-Report) and works only when its answer has a value per day; a saved
 * `mixpanel.funnel` cannot be read per day this way. A people funnel (the same people through
 * events in order, over a range) runs with Run-Query, and a saved funnel report is read whole with
 * Get-Report. One tool call per read, and reads that fit in one go out together: up to `batchMax`
 * events in one Insights query, every series of one saved report in one Get-Report. A `mixpanel.event`
 * can be split by event properties, one Run-Query per property; saved reports and funnels have no splits.
 * Workhub calls the tools itself: no agent or model is involved.
 */
export class MixpanelMcpMetricProvider implements MetricProvider {
  /** The same provider id as the service account one: the same hourly budget applies. */
  readonly provider = 'mixpanel'
  private readonly projectId: number

  constructor(private readonly options: MixpanelMcpMetricOptions) {
    if (!/^\d{1,20}$/.test(options.projectId)) throw new MetricResponseError('The Mixpanel project id is a number')
    this.projectId = Number(options.projectId)
  }

  async test(): Promise<ConnectionTest> {
    try {
      const answer = json(await this.options.caller.call('Get-Projects', {}))
      const project = findProject(answer, this.options.projectId)
      if (project.listed && !project.found) return { ok: false, error: `Your Mixpanel user cannot see project ${this.options.projectId}` }
      return { ok: true, account: project.name ? `${project.name} (project ${this.options.projectId})` : `Mixpanel project ${this.options.projectId}` }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Mixpanel could not be reached' }
    }
  }

  requests(): number {
    return 1
  }

  /** The events one Insights query asks for at most: its series come back lettered in the order asked, A to T. */
  readonly batchMax = 20

  /** Every event of the project goes in one Insights query; every series of one saved report in one Get-Report. */
  batchKey(query: MetricQuery): string | undefined {
    if (query.type === 'mixpanel.event') return 'events'
    if (query.type === 'mixpanel.report') return `report:${query.bookmarkId}`
    return undefined
  }

  async days(query: MetricQuery, fromDay: string, toDay: string): Promise<MetricDay[]> {
    if (query.type === 'mixpanel.event') return this.event(query, fromDay, toDay)
    if (query.type === 'mixpanel.funnel') throw new MetricResponseError(MCP_FUNNEL_UNSUPPORTED)
    if (query.type === 'mixpanel.report') return this.reportDays(await this.readReport(query.bookmarkId), query, fromDay, toDay)
    throw new MetricResponseError(`Mixpanel cannot answer a ${query.type} query`)
  }

  async daysOfMany(queries: readonly MetricQuery[], fromDay: string, toDay: string): Promise<(MetricDay[] | Error)[]> {
    const own = <T>(read: () => T): T | Error => {
      try {
        return read()
      } catch (error) {
        return error instanceof Error ? error : new MetricResponseError(String(error))
      }
    }
    const events = queries.filter((q): q is EventQuery => q.type === 'mixpanel.event')
    if (events.length === queries.length && events.length > 0) {
      const results = await this.runEvents(events, fromDay, toDay)
      return events.map((query, at) => own(() => eventDays(results, query, at, events.length, fromDay, toDay)))
    }
    const first = queries[0]
    if (first?.type === 'mixpanel.report' && queries.every((q) => q.type === 'mixpanel.report' && q.bookmarkId === first.bookmarkId)) {
      const answer = await this.readReport(first.bookmarkId)
      return (queries as ReportQuery[]).map((query) => own(() => this.reportDays(answer, query, fromDay, toDay)))
    }
    // Queries that do not share a request (never sent together by the reader): each on its own.
    return Promise.all(queries.map((query) => this.days(query, fromDay, toDay).catch((error: unknown) => (error instanceof Error ? error : new MetricResponseError(String(error))))))
  }

  private async event(query: EventQuery, fromDay: string, toDay: string): Promise<MetricDay[]> {
    return eventDays(await this.runEvents([query], fromDay, toDay), query, 0, 1, fromDay, toDay)
  }

  // Run-Query, report_type "insights": a line by day per event over the absolute range asked for.
  // Answer (the tool's text) for one event: { result: { results: { "<event> [Total Events]": { headers: ["date", "value"], rows: [["2026-11-30", 677]] } }, query_id, report_url } }.
  // For several (checked 2026-12-04) the series are lettered in the order asked, and an event without
  // data in the range has no series: { "A. <event> [Total Events]": …, "B. <event> [Unique Users]": …, "D. <other> [Total Events]": … }.
  private async runEvents(queries: readonly EventQuery[], fromDay: string, toDay: string): Promise<Record<string, unknown>> {
    const report = {
      name: (queries.length === 1 ? `Workhub: ${queries[0]!.event}` : 'Workhub: daily numbers').slice(0, 50),
      metrics: queries.map((query) => ({ eventName: query.event, measurement: { type: 'basic', math: query.count === 'unique' ? 'unique' : 'total' } })),
      chartType: 'line',
      unit: 'day',
      dateRange: { type: 'absolute', from: fromDay, to: toDay }
    }
    return resultsOf(json(await this.options.caller.call('Run-Query', { project_id: this.projectId, report_type: 'insights', report })))
  }

  /** One Run-Query per property of a `mixpanel.event`; no other query can be split here. */
  breakdownRequests(query: MetricQuery, by: readonly string[]): number {
    return query.type === 'mixpanel.event' ? by.length : 0
  }

  async breakdowns(query: MetricQuery, by: readonly string[], fromDay: string, toDay: string): Promise<MetricBreakdown[]> {
    if (query.type !== 'mixpanel.event') return []
    const out: MetricBreakdown[] = []
    for (const property of by) out.push(await this.eventBy(query, property, fromDay, toDay))
    return out
  }

  // Run-Query, report_type "insights", broken down by an event property: a row per value and a column per day
  // (checked 2026-12-04): { result: { results: { "Checkout Failed [Total Events]": { headers: ["breakdown", "2026-12-02", "2026-12-03"],
  // rows: [["$overall", 15, 21], ["Card declined", 9, 14]] } } } }. `$overall` is the sum of the other rows. A property
  // without values has only that row, or no table.
  private async eventBy(query: EventQuery, property: string, fromDay: string, toDay: string): Promise<MetricBreakdown> {
    const report = {
      name: 'Workhub: split',
      metrics: [{ eventName: query.event, measurement: { type: 'basic', math: query.count === 'unique' ? 'unique' : 'total' } }],
      breakdowns: [{ metric: { type: 'property', propertyName: property, resource: 'event' } }],
      chartType: 'line',
      unit: 'day',
      dateRange: { type: 'absolute', from: fromDay, to: toDay }
    }
    const results = resultsOf(json(await this.options.caller.call('Run-Query', { project_id: this.projectId, report_type: 'insights', report })))
    const names = Object.keys(results)
    const name = names.length === 1 ? names[0] : names.find((n) => n.startsWith(query.event))
    const keep = INSIGHT_SEGMENTS_MAX * 2
    if (name === undefined) return { by: property, kind: 'count', segments: [], truncated: false }
    const table = tableOf(results[name])
    if (!table) throw new MetricResponseError('Mixpanel answered a series that is not a table')
    const dayColumns = table.headers.flatMap((h, i) => {
      const day = i > 0 ? dayOf(h) : undefined
      return day !== undefined && day >= fromDay && day <= toDay ? [{ day, at: i }] : []
    })
    if (table.headers[0]?.toLowerCase() !== 'breakdown' || !table.headers.slice(1).some((h) => dayOf(h) !== undefined)) {
      throw new MetricResponseError('Mixpanel answered a table that is not a split by day')
    }
    const segments: (SegmentDays & { total: number })[] = []
    for (const row of table.rows) {
      const segment = String(row[0] ?? '')
      if (segment === OVERALL_ROW) continue
      const byDay = new Map<string, number>()
      let total = 0
      for (const { day, at } of dayColumns) {
        const raw = row[at]
        const n = raw === null || raw === undefined ? 0 : num(raw)
        if (n === undefined) throw new MetricResponseError(`Mixpanel answered a value that is not a number for ${day}`)
        byDay.set(day, (byDay.get(day) ?? 0) + n)
        total += n
      }
      const days = [...byDay].map(([day, value]) => ({ day, value })).sort((a, b) => (a.day < b.day ? -1 : 1))
      segments.push({ segment, days, total })
    }
    segments.sort((a, b) => b.total - a.total)
    // Like the service account read: an answer with as many segments as are kept may have had more.
    const truncated = segments.length >= keep
    return { by: property, kind: 'count', segments: segments.slice(0, keep).map(({ segment, days }) => ({ segment, days })), truncated }
  }

  peopleFunnelRequests(): number {
    return 1
  }

  // Run-Query, report_type "funnels": unique people through the events in order, within `windowDays` of the first.
  // Answer (checked 2026-12-03): { result: { results: { "<A> through <B>": { headers: ["step","property_sum","count",...], rows: [["1. <A>",null,248,...]] } }, report_url } }.
  // The columns are found by header name: their order differs between this tool and Get-Report.
  async peopleFunnel(steps: readonly PeopleFunnelStepQuery[], fromDay: string, toDay: string, windowDays: number): Promise<PeopleFunnelRead> {
    const report = {
      name: 'Workhub: people funnel',
      metrics: steps.map((s) => ({ eventName: s.event })),
      chartType: 'steps',
      countType: 'unique',
      conversionTime: { unit: 'day', value: windowDays },
      dateRange: { type: 'absolute', from: fromDay, to: toDay }
    }
    const answer = json(await this.options.caller.call('Run-Query', { project_id: this.projectId, report_type: 'funnels', report }))
    const outer = isRecord(answer) && isRecord(answer['result']) ? answer['result'] : answer
    const url = isRecord(outer) ? httpsUrl(outer['report_url']) : undefined
    return { steps: funnelSteps(resultsOf(answer)), ...(url ? { url } : {}) }
  }

  // Get-Report { project_id, bookmark_id, skip_results: false } of a funnel report: its own steps, period and name.
  // Answer: { id, type: "funnels", name, url, results: { "... - All Steps": { headers: ["step","property_sum","avg_time_from_start","avg_time","count",...], rows } } }.
  async savedFunnel(reportId: string): Promise<PeopleFunnelRead> {
    if (!/^\d{1,20}$/.test(reportId)) throw new MetricResponseError('A report id is a number')
    const answer = json(await this.options.caller.call('Get-Report', { project_id: this.projectId, bookmark_id: Number(reportId), skip_results: false }))
    const outer = isRecord(answer) && isRecord(answer['result']) && !('results' in answer) ? answer['result'] : answer
    const type = isRecord(outer) ? outer['type'] : undefined
    if (type !== undefined && type !== 'funnels') throw new MetricResponseError(`Report ${reportId} is not a funnel (it is a ${String(type)} report)`)
    const name = isRecord(outer) && typeof outer['name'] === 'string' && outer['name'].trim() ? outer['name'].trim() : undefined
    const url = isRecord(outer) ? httpsUrl(outer['url']) : undefined
    return { steps: funnelSteps(resultsOf(outer)), ...(name ? { name } : {}), ...(url ? { url } : {}) }
  }

  /** A person's events: one Run-Query. */
  personRequests(): number {
    return 1
  }

  // Run-Query, report_type "insights" (schema read from the MCP tool Get-Query-Schema, 2026-12-03): every event
  // ("$all_events") of the person (an event filter on "$distinct_id"), broken down by event name, by hour. There is
  // no event stream through MCP: the timeline has one entry per event name and hour, with its count. Profile
  // properties cannot be read either, so of `keep` only `$distinct_id` is answered (the id asked for, when it has events).
  // Answer (wide, as the service really sends it): { result: { results: { "All Events [Total Events]": { headers: ["breakdown", "2026-12-01", "2026-12-01T01:00", …], rows: [["$overall", 3, 0, …], ["App Opened", 2, 0, …]] } } } };
  // a table with a `date` column (one row per event and hour) is read too.
  async person(source: UserSourceSpec, personId: string, fromMs: number, toMs: number, keep: readonly string[] = []): Promise<PersonActivity> {
    if (source.type !== 'mixpanel.user') throw new MetricResponseError(`Mixpanel cannot look up a ${source.type} person`)
    const report = {
      name: 'Workhub: person lookup',
      metrics: [{ eventName: '$all_events', measurement: { type: 'basic', math: 'total' } }],
      filters: [{ type: 'string', propertyName: '$distinct_id', propertyType: 'string', resource: 'event', operator: 'equals', value: personId }],
      breakdowns: [{ metric: { type: 'property', propertyName: MCP_EVENT_NAME_PROPERTY, propertyType: 'string', resource: 'event' } }],
      chartType: 'line',
      unit: 'hour',
      // The project's days may start before or after this computer's: one day more on each side (the service answers up to its own today).
      // The hours come without an offset, on the project's clock, and are read as this computer's: when the two differ, an entry
      // shows shifted by that difference, and the newest hours of a project that is ahead show at the end of the range.
      dateRange: { type: 'absolute', from: addDays(localDay(fromMs), -1), to: addDays(localDay(toMs), 1) }
    }
    const results = resultsOf(json(await this.options.caller.call('Run-Query', { project_id: this.projectId, report_type: 'insights', report })))
    const events: PersonEvent[] = []
    const add = (event: string | undefined, hour: unknown, raw: unknown): void => {
      const at = hourOf(hour)
      const n = num(raw)
      if (!event || at === undefined || n === undefined || n <= 0) return
      // An hour that began before `fromMs` still holds events of the range. An hour without an offset is on the
      // project's clock: when that clock is ahead of this computer's, its newest hours read as later than `toMs`.
      // Up to a day past it they are kept, at the end of the range, instead of being lost.
      const ahead = typeof hour === 'string' && !HAS_OFFSET.test(hour.trim()) ? DAY_MS : 0
      if (at + HOUR_MS <= fromMs || at > toMs + ahead) return
      // Hours kept past the range sit in its last second, the later one last, so they still read newest first.
      const shown = at > toMs ? toMs - Math.round(((toMs + DAY_MS - at) / DAY_MS) * 1000) : Math.max(at, fromMs)
      events.push({ at: shown, title: `${event} ×${n}`, ...(FAILURE_NAME.test(event) ? { level: 'error' as const } : {}), properties: { event, count: String(n) } })
    }
    const readTable = (series: string, value: unknown, depth: number): void => {
      const table = tableOf(value)
      if (!table) {
        // A breakdown answered as one table per event: { "<event>": { headers, rows } }.
        if (isRecord(value) && depth < 2) for (const [k, v] of Object.entries(value)) readTable(k, v, depth + 1)
        return
      }
      const lower = table.headers.map((h) => h.toLowerCase())
      const dateAt = lower.indexOf('date')
      if (dateAt < 0) {
        // A breakdown over time comes wide: a row per value and a column per period (seen from the real service, 2026-12-03):
        // headers ["breakdown", "2026-12-01", "2026-12-01T01:00", …], rows [["$overall", 3, 0, …], ["App Opened", 2, 0, …]].
        if (lower[0] !== 'breakdown' || !table.headers.slice(1).some((h) => hourOf(h) !== undefined)) return
        for (const row of table.rows) {
          const name = typeof row[0] === 'string' ? row[0] : undefined
          // `$overall` is the sum of the other rows.
          if (!name || name === OVERALL_ROW) continue
          for (let i = 1; i < table.headers.length; i++) add(name, table.headers[i], row[i])
        }
        return
      }
      const valueAt = lower.indexOf('value') >= 0 ? lower.indexOf('value') : table.headers.length - 1
      const segmentAt = table.headers.map((_, i) => i).find((i) => i !== dateAt && i !== valueAt)
      for (const row of table.rows) add(segmentAt !== undefined ? (typeof row[segmentAt] === 'string' ? (row[segmentAt] as string) : undefined) : eventOfSeries(series), row[dateAt], row[valueAt])
    }
    for (const [series, value] of Object.entries(results)) readTable(series, value, 0)
    const { events: newest, truncated } = newestEvents(events)
    const ids: KeptIds['ids'] = {}
    const latest = newest[0]
    if (keep.includes('$distinct_id') && latest) ids['$distinct_id'] = { value: personId, from: 'event', event: latest.properties?.['event'] ?? latest.title }
    return { events: newest, truncated, ...(keep.length > 0 ? { keep: { ids, profileRead: false } } : {}) }
  }

  // Get-Report { project_id, bookmark_id, skip_results: false }. Its results are the saved report's own:
  // a table per series, with a `date` column only when the report is a line by day.
  private async readReport(bookmarkId: string): Promise<unknown> {
    return json(await this.options.caller.call('Get-Report', { project_id: this.projectId, bookmark_id: Number(bookmarkId), skip_results: false }))
  }

  /** The days of one series of a saved report's answer. */
  private reportDays(answer: unknown, query: ReportQuery, fromDay: string, toDay: string): MetricDay[] {
    const results = resultsOf(answer)
    const names = Object.keys(results)
    const name = query.series ?? names[0]
    if (name === undefined) return []
    if (!Object.hasOwn(results, name)) throw new MetricResponseError(`The report has no series "${name}"; it has ${listed(names)}`)
    const table = tableOf(results[name])
    if (!table) throw new MetricResponseError(MCP_REPORT_NOT_DAILY)
    const byDay = tableDays(table, query.segment, query.as)
    if (byDay === 'aggregate') throw new MetricResponseError(MCP_REPORT_NOT_DAILY)
    // A saved funnel gives its conversion as a fraction (0.26); Workhub's rates are percentages (26).
    const fraction = query.as === 'rate' && isRecord(answer) && answer['type'] === 'funnels'
    return inRange(byDay, fromDay, toDay, (v) => (query.as === 'rate' ? round2(fraction ? v * 100 : v) : v))
  }
}

/** The row that sums a breakdown's values. */
const OVERALL_ROW = '$overall'

/**
 * Event names that read as a failure, in English or Spanish: a word of the name, whatever joins the
 * words (`Payment Failed`, `checkout_error`, `pantalla_pago_erroneo`, `PaymentFailed`).
 */
const FAILURE_WORD = /(?:^|[^a-z])(?:errors?|errores|err[oó]ne[oa]s?|fail(?:ed|ure|ures|s)|fall[aoó]s?|fallid[oa]s?|crash(?:ed|es)|exceptions?|rejected|rechazad[oa]s?|denied|denegad[oa]s?)(?:[^a-z]|$)/i
/**
 * The bare words `fail` and `crash` say a failure when they end the name (`Payment Fail`, `App Crash`) or
 * are followed by what happened to it (`Crash Reported`); before another word they name a thing (`FailSafe`, `crashReportOptIn`).
 */
const FAILURE_END = /(?:^|[^a-z])(?:fail|crash)(?:[^a-z]+(?:detected|reported|occurred))?$/i
/** The name with its camelCase words apart (`PaymentFailed`, `APIError`), then a word that reads as a failure. */
const FAILURE_NAME = {
  test(name: string): boolean {
    const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').trim()
    return FAILURE_WORD.test(words) || FAILURE_END.test(words)
  }
}
const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
/** A date-time that says its own offset (`Z`, `-03:00`). */
const HAS_OFFSET = /(?:z|[+-]\d{2}:?\d{2})$/i

/** The epoch ms of a row's hour: an ISO date-time with its offset, or one without (this computer's time). */
function hourOf(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const plain = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2}))?(?::\d{2}(?:\.\d+)?)?)?$/.exec(value.trim())
  if (plain) return new Date(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3]), Number(plain[4] ?? 0), Number(plain[5] ?? 0)).getTime()
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : undefined
}

/** The event of a series name: `Checkout Completed [Total Events]` → `Checkout Completed`; nothing for all events. */
function eventOfSeries(name: string): string | undefined {
  const bare = name.replace(/\s*\[[^\]]*\]\s*$/, '').trim()
  return bare && bare !== '$all_events' && bare.toLowerCase() !== 'all events' ? bare : undefined
}

function inRange(byDay: Map<string, number>, fromDay: string, toDay: string, shape: (v: number) => number): MetricDay[] {
  const out: MetricDay[] = []
  for (const [day, value] of byDay) if (day >= fromDay && day <= toDay) out.push({ day, value: shape(value) })
  return out.sort((a, b) => (a.day < b.day ? -1 : 1))
}

const httpsUrl = (v: unknown): string | undefined => (typeof v === 'string' && v.startsWith('https://') ? v : undefined)

/**
 * The steps of a funnel answer: the table whose key ends with `- All Steps` (a report also lists
 * the conversion of each step pair), else the first one with `step` and `count` columns. Columns
 * are found by header; the `avg_time` ones are not used (their unit is not confirmed).
 */
function funnelSteps(results: Record<string, unknown>): { name: string; count: number }[] {
  const tables = Object.entries(results).flatMap(([key, value]) => {
    const table = tableOf(value)
    return table ? [{ key, table }] : []
  })
  const has = (t: Table): boolean => t.headers.includes('step') && t.headers.includes('count')
  const picked = tables.find((t) => t.key.endsWith('- All Steps') && has(t.table)) ?? tables.find((t) => has(t.table))
  if (!picked) throw new MetricResponseError('Mixpanel answered a funnel without a table of steps and counts')
  const stepAt = picked.table.headers.indexOf('step')
  const countAt = picked.table.headers.indexOf('count')
  const steps = picked.table.rows.map((row, i) => {
    const count = row[countAt]
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) throw new MetricResponseError(`Mixpanel answered a count that is not a number for step ${i + 1}`)
    const name = String(row[stepAt] ?? '').replace(/^\s*\d+\.\s*/, '').trim()
    return { name: name || `Step ${i + 1}`, count }
  })
  if (steps.length < 2) throw new MetricResponseError('Mixpanel answered a funnel with fewer than two steps')
  return steps
}
