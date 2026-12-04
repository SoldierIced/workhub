import {
  addDays,
  documentTitle,
  INSIGHT_PEOPLE_MAX,
  INSIGHT_SEGMENTS_MAX,
  isDay,
  labelValue,
  messageFields,
  MetricConnectionError,
  MetricResponseError,
  newestEvents,
  storyFields,
  USER_EVENTS_MAX,
  type ConnectionTest,
  type LogDays,
  type LogSourceSpec,
  type MetricBreakdown,
  type MetricDay,
  type MetricProvider,
  type MetricQuery,
  type PersonActivity,
  type PersonEvent,
  type SegmentDays
} from '@workhub/core'
import { ElasticError, type ElasticClient } from '../health-elastic/client'
import { at, clip, list, num, str } from '../health-elastic/json'

export interface ElasticCountMetricOptions {
  /** The client of an Elastic health connection (same URL, credential and TLS policy). */
  client: ElasticClient
  /** The IANA zone days are cut in; the machine's by default. */
  timeZone?: string
}

/** The machine's IANA time zone. */
export const machineTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

/**
 * `elastic.count`: documents of an index matching a query string, per calendar day (in the machine's
 * time zone) of a time field, from one `date_histogram`. Read-only: an aggregation-only `_search`.
 */
export class ElasticCountMetricProvider implements MetricProvider {
  readonly provider = 'elastic-apm'
  private readonly client: ElasticClient
  private readonly timeZone: string

  constructor(options: ElasticCountMetricOptions) {
    this.client = options.client
    this.timeZone = options.timeZone ?? machineTimeZone()
  }

  async test(): Promise<ConnectionTest> {
    try {
      const info = await this.client.info()
      return { ok: true, account: `cluster ${info.cluster} (${info.version})` }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async days(query: MetricQuery, fromDay: string, toDay: string): Promise<MetricDay[]> {
    if (query.type !== 'elastic.count') throw new MetricResponseError(`Elasticsearch cannot answer a ${query.type} query`)
    const body = {
      size: 0,
      track_total_hits: false,
      query: {
        bool: {
          filter: [
            { query_string: { query: query.query || '*', analyze_wildcard: true } },
            { range: { [query.timeField]: { gte: `${fromDay}T00:00:00`, lt: `${addDays(toDay, 1)}T00:00:00`, time_zone: this.timeZone } } }
          ]
        }
      },
      aggs: { days: { date_histogram: { field: query.timeField, calendar_interval: 'day', time_zone: this.timeZone, format: 'yyyy-MM-dd' } } }
    }
    const result = await this.search(query.index, body)
    const buckets = at(result, 'aggregations', 'days', 'buckets')
    if (!Array.isArray(buckets)) throw new MetricResponseError('Elasticsearch answered without the daily buckets')
    const out: MetricDay[] = []
    for (const bucket of list(buckets)) {
      const day = str(at(bucket, 'key_as_string'))
      const count = num(at(bucket, 'doc_count'))
      if (day === undefined || count === undefined) throw new MetricResponseError('Elasticsearch answered a bucket without a day or a count')
      if (!isDay(day) || day < fromDay || day > toDay) continue
      out.push({ day, value: count })
    }
    return out
  }

  /** `_search` with the client's failures mapped to the port errors. */
  private async search(index: string, body: Record<string, unknown>): Promise<unknown> {
    try {
      return await this.client.search(index, body)
    } catch (error) {
      if (error instanceof ElasticError) {
        if (error.kind === 'badResponse') throw new MetricResponseError(error.message)
        throw new MetricConnectionError(error.message, error.kind === 'unauthorized' ? 'auth' : 'unreachable')
      }
      throw error
    }
  }

  private range(timeField: string, fromDay: string, toDay: string): Record<string, unknown> {
    return { range: { [timeField]: { gte: `${fromDay}T00:00:00`, lt: `${addDays(toDay, 1)}T00:00:00`, time_zone: this.timeZone } } }
  }

  breakdownRequests(): number {
    return 1
  }

  /** One `_search`: a `date_histogram` per day with one `terms` sub-aggregation per field of `by`. */
  async breakdowns(query: MetricQuery, by: readonly string[], fromDay: string, toDay: string): Promise<MetricBreakdown[]> {
    if (query.type !== 'elastic.count') throw new MetricResponseError(`Elasticsearch cannot answer a ${query.type} query`)
    if (by.length === 0) return []
    const keep = INSIGHT_SEGMENTS_MAX * 2
    const subs: Record<string, unknown> = {}
    by.forEach((field, i) => {
      subs[`by_${i}`] = { terms: { field, size: keep } }
    })
    const result = await this.search(query.index, {
      size: 0,
      track_total_hits: false,
      query: { bool: { filter: [{ query_string: { query: query.query || '*', analyze_wildcard: true } }, this.range(query.timeField, fromDay, toDay)] } },
      aggs: { days: { date_histogram: { field: query.timeField, calendar_interval: 'day', time_zone: this.timeZone, format: 'yyyy-MM-dd' }, aggs: subs } }
    })
    const buckets = at(result, 'aggregations', 'days', 'buckets')
    if (!Array.isArray(buckets)) throw new MetricResponseError('Elasticsearch answered without the daily buckets')
    const days = this.dayBuckets(buckets, fromDay, toDay)
    return by.map((field, i) => {
      const { segments, truncated } = this.segmentsOf(days, `by_${i}`, keep)
      return { by: field, kind: 'count' as const, segments, truncated }
    })
  }

  /** The buckets of the daily histogram that fall in the range, as a day and the bucket. */
  private dayBuckets(buckets: unknown[], fromDay: string, toDay: string): { day: string; bucket: unknown }[] {
    const out: { day: string; bucket: unknown }[] = []
    for (const bucket of buckets) {
      const day = str(at(bucket, 'key_as_string'))
      if (day === undefined) throw new MetricResponseError('Elasticsearch answered a bucket without a day')
      if (!isDay(day) || day < fromDay || day > toDay) continue
      out.push({ day, bucket })
    }
    return out
  }

  /** The top `keep` values of the `terms` sub-aggregation `name` over the days; a value missing on a day is 0 there. */
  private segmentsOf(days: { day: string; bucket: unknown }[], name: string, keep: number): { segments: SegmentDays[]; truncated: boolean } {
    const totals = new Map<string, Map<string, number>>()
    let truncated = false
    for (const { day, bucket } of days) {
      if ((num(at(bucket, name, 'sum_other_doc_count')) ?? 0) > 0) truncated = true
      for (const term of list(at(bucket, name, 'buckets'))) {
        const key = at(term, 'key_as_string') ?? at(term, 'key')
        const count = num(at(term, 'doc_count'))
        if (key === undefined || key === null || count === undefined) throw new MetricResponseError('Elasticsearch answered a term without a key or a count')
        const segment = String(key)
        const perDay = totals.get(segment) ?? new Map<string, number>()
        perDay.set(day, count)
        totals.set(segment, perDay)
      }
    }
    const all = [...totals.entries()].map(([segment, perDay]) => ({ segment, total: [...perDay.values()].reduce((a, b) => a + b, 0), perDay }))
    all.sort((a, b) => b.total - a.total)
    if (all.length > keep) truncated = true
    const segments = all.slice(0, keep).map(({ segment, perDay }) => ({ segment, days: days.map(({ day }) => ({ day, value: perDay.get(day) ?? 0 })) }))
    return { segments, truncated }
  }

  /** One `_search`: documents per day, per group, and the people of the day `peopleOn`. */
  async logDays(source: LogSourceSpec, fromDay: string, toDay: string, peopleOn: string): Promise<LogDays> {
    const keep = INSIGHT_SEGMENTS_MAX * 2
    const aggs: Record<string, unknown> = {
      days: {
        date_histogram: { field: source.timeField, calendar_interval: 'day', time_zone: this.timeZone, format: 'yyyy-MM-dd' },
        ...(source.groupField ? { aggs: { groups: { terms: { field: source.groupField, size: keep } } } } : {})
      }
    }
    if (source.userField) {
      aggs['people'] = { filter: this.range(source.timeField, peopleOn, peopleOn), aggs: { users: { terms: { field: source.userField, size: INSIGHT_PEOPLE_MAX } } } }
    }
    const result = await this.search(source.index, {
      size: 0,
      track_total_hits: false,
      query: { bool: { filter: [{ query_string: { query: source.query || '*', analyze_wildcard: true } }, this.range(source.timeField, fromDay, toDay)] } },
      aggs
    })
    const buckets = at(result, 'aggregations', 'days', 'buckets')
    if (!Array.isArray(buckets)) throw new MetricResponseError('Elasticsearch answered without the daily buckets')
    const days = this.dayBuckets(buckets, fromDay, toDay)
    const total = days.map(({ day, bucket }) => {
      const value = num(at(bucket, 'doc_count'))
      if (value === undefined) throw new MetricResponseError('Elasticsearch answered a bucket without a count')
      return { day, value }
    })
    const grouped = source.groupField ? this.segmentsOf(days, 'groups', keep) : { segments: [], truncated: false }
    const people: { id: string; count: number }[] = []
    let truncated = grouped.truncated
    if (source.userField) {
      const users = at(result, 'aggregations', 'people', 'users')
      if ((num(at(users, 'sum_other_doc_count')) ?? 0) > 0) truncated = true
      for (const term of list(at(users, 'buckets'))) {
        const key = at(term, 'key')
        const count = num(at(term, 'doc_count'))
        if ((typeof key !== 'string' && typeof key !== 'number') || count === undefined) continue
        people.push({ id: String(key), count })
      }
    }
    return { total, groups: grouped.segments, people, truncated }
  }

  /**
   * One `_search` for the documents about one person, newest first. The id goes in a `term` filter,
   * never in a query string. A document is titled by the source's `story` (its values labeled), else
   * its first `messageField` present, else its group; the fields shown carry their labeled values.
   */
  async logPerson(source: LogSourceSpec, personId: string, fromMs: number, toMs: number): Promise<PersonActivity> {
    if (!source.userField) throw new MetricResponseError(`The log source "${source.label}" has no userField, so it cannot be searched by person`)
    const messages = messageFields(source)
    const story = source.story ? storyFields(source.story) : []
    const shown = [source.timeField, ...messages, ...story, source.levelField, source.groupField, source.userField, ...(source.fields ?? [])].filter((f): f is string => !!f)
    const result = await this.search(source.index, {
      size: USER_EVENTS_MAX + 1,
      track_total_hits: false,
      sort: [{ [source.timeField]: { order: 'desc', unmapped_type: 'date' } }],
      _source: [...new Set(shown)],
      query: {
        bool: {
          filter: [
            { query_string: { query: source.query || '*', analyze_wildcard: true } },
            { term: { [source.userField]: personId } },
            { range: { [source.timeField]: { gte: fromMs, lte: toMs, format: 'epoch_millis' } } }
          ]
        }
      }
    })
    const hits = at(result, 'hits', 'hits')
    if (!Array.isArray(hits)) throw new MetricResponseError('Elasticsearch answered without hits')
    const events: PersonEvent[] = []
    for (const hit of hits) {
      const doc = at(hit, '_source')
      const time = read(doc, source.timeField)
      const atMs = typeof time === 'number' ? time : typeof time === 'string' ? (/^\d+$/.test(time) ? Number(time) : Date.parse(time)) : NaN
      if (!Number.isFinite(atMs)) continue
      const value = (field: string): string | undefined => scalar(read(doc, field))
      const group = source.groupField ? value(source.groupField) : undefined
      const told = documentTitle(source, value, group === undefined ? undefined : labelValue(source, source.groupField!, group))
      const properties: Record<string, string> = {}
      for (const f of [...(source.groupField ? [source.groupField] : []), ...(source.fields ?? [])]) {
        const v = value(f)
        const shownValue = v === undefined ? undefined : clip(labelValue(source, f, v), 200)
        if (shownValue !== undefined) properties[f] = shownValue
      }
      const level = source.levelField ? levelOf(value(source.levelField)) : undefined
      // A story replaces the raw line as the title; the line stays as its detail.
      const detail = told.fromStory ? clip(told.message, 300) : undefined
      events.push({ at: atMs, title: clip(told.title, 300) ?? '(no message)', ...(detail ? { detail } : {}), ...(level ? { level } : {}), ...(Object.keys(properties).length ? { properties } : {}) })
    }
    const { events: newest, truncated } = newestEvents(events)
    return { events: newest, truncated: truncated || hits.length > USER_EVENTS_MAX }
  }
}

/** A field of a `_source` document, by a flat key (`a.b`) or a nested path; the first value of an array. */
function read(doc: unknown, path: string): unknown {
  if (doc === null || typeof doc !== 'object') return undefined
  const flat = (doc as Record<string, unknown>)[path]
  const value = flat !== undefined ? flat : path.split('.').reduce<unknown>((cur, key) => (cur !== null && typeof cur === 'object' ? (cur as Record<string, unknown>)[key] : undefined), doc)
  return Array.isArray(value) ? value[0] : value
}

/** A value as text; undefined for what has none. */
function scalar(v: unknown): string | undefined {
  if (v === null || v === undefined) return undefined
  return typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)
}

function levelOf(raw: string | undefined): PersonEvent['level'] {
  const level = raw?.trim().toLowerCase()
  if (!level) return undefined
  if (['error', 'err', 'fatal', 'critical', 'severe'].includes(level)) return 'error'
  if (['warn', 'warning'].includes(level)) return 'warning'
  return 'info'
}
