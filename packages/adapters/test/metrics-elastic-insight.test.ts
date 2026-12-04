import { describe, expect, it } from 'vitest'
import { MetricConnectionError, MetricResponseError, type LogSourceSpec, type MetricQuery } from '@workhub/core'
import { ElasticError, type ElasticClient } from '../src/health-elastic'
import { ElasticCountMetricProvider } from '../src/metrics-elastic'

const query: MetricQuery = { type: 'elastic.count', index: 'shop-orders-*', query: 'status:created', timeField: '@timestamp' }
const log: LogSourceSpec = { id: 'api', label: 'API', connection: 'es', index: 'shop-logs-*', query: 'level:error', timeField: '@timestamp', messageField: 'message', levelField: 'level', groupField: 'error.type', userField: 'user.id', fields: ['trace.id', 'http.path'] }
const ZONE = 'UTC'

function fake(result: unknown | (() => never)) {
  const calls: { index: string; body: Record<string, any> }[] = []
  const client = {
    search: async (index: string, body: Record<string, any>) => {
      calls.push({ index, body })
      if (typeof result === 'function') return (result as () => never)()
      return result
    }
  } as unknown as ElasticClient
  return { client, calls, provider: new ElasticCountMetricProvider({ client, timeZone: ZONE }) }
}
const terms = (...pairs: [string, number][]) => ({ buckets: pairs.map(([key, doc_count]) => ({ key, doc_count })), sum_other_doc_count: 0 })

describe('ElasticCountMetricProvider breakdowns', () => {
  it('asks one search with a terms sub-aggregation per field', async () => {
    const { provider, calls } = fake({
      aggregations: {
        days: {
          buckets: [
            { key_as_string: '2026-12-01', doc_count: 9, by_0: terms(['checkout-api', 6], ['catalog', 3]), by_1: terms(['eu', 9]) },
            { key_as_string: '2026-12-02', doc_count: 4, by_0: terms(['checkout-api', 4]), by_1: { ...terms(['eu', 4]), sum_other_doc_count: 2 } }
          ]
        }
      }
    })
    const out = await provider.breakdowns(query, ['service.name', 'region'], '2026-12-01', '2026-12-02')
    expect(provider.breakdownRequests()).toBe(1)
    expect(calls).toHaveLength(1)
    const body = calls[0]!.body
    expect(body.size).toBe(0)
    expect(body.query.bool.filter[0]).toEqual({ query_string: { query: 'status:created', analyze_wildcard: true } })
    expect(body.query.bool.filter[1]).toEqual({ range: { '@timestamp': { gte: '2026-12-01T00:00:00', lt: '2026-12-03T00:00:00', time_zone: ZONE } } })
    expect(body.aggs.days.date_histogram).toMatchObject({ field: '@timestamp', calendar_interval: 'day', time_zone: ZONE })
    expect(body.aggs.days.aggs).toEqual({ by_0: { terms: { field: 'service.name', size: 24 } }, by_1: { terms: { field: 'region', size: 24 } } })
    expect(out.map((b) => [b.by, b.kind, b.truncated])).toEqual([['service.name', 'count', false], ['region', 'count', true]])
    expect(out[0]!.segments).toEqual([
      { segment: 'checkout-api', days: [{ day: '2026-12-01', value: 6 }, { day: '2026-12-02', value: 4 }] },
      { segment: 'catalog', days: [{ day: '2026-12-01', value: 3 }, { day: '2026-12-02', value: 0 }] }
    ])
  })

  it('maps client failures like days does', async () => {
    const auth = fake(() => {
      throw new ElasticError('Elasticsearch refused the credentials (HTTP 401)', 'unauthorized', 401)
    })
    const e = (await auth.provider.breakdowns(query, ['a'], '2026-12-01', '2026-12-01').catch((x: unknown) => x)) as MetricConnectionError
    expect(e.reason).toBe('auth')
    const bad = fake(() => {
      throw new ElasticError('Elasticsearch answered HTTP 400', 'badResponse', 400)
    })
    await expect(bad.provider.logDays(log, '2026-12-01', '2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(MetricResponseError)
  })
})

describe('ElasticCountMetricProvider logDays', () => {
  it('reads the total per day, the groups and the people of one day from one search', async () => {
    const { provider, calls } = fake({
      aggregations: {
        days: {
          buckets: [
            { key_as_string: '2026-12-01', doc_count: 5, groups: terms(['TimeoutError', 5]) },
            { key_as_string: '2026-12-02', doc_count: 12, groups: { ...terms(['TimeoutError', 8], ['PaymentDeclined', 4]), sum_other_doc_count: 1 } }
          ]
        },
        people: { doc_count: 12, users: terms(['user-1001', 7], ['user-1002', 5]) }
      }
    })
    const out = await provider.logDays(log, '2026-12-01', '2026-12-02', '2026-12-02')
    expect(calls).toHaveLength(1)
    const body = calls[0]!.body
    expect(body.size).toBe(0)
    expect(body.query.bool.filter[0]).toEqual({ query_string: { query: 'level:error', analyze_wildcard: true } })
    expect(body.aggs.days.aggs.groups).toEqual({ terms: { field: 'error.type', size: 24 } })
    expect(body.aggs.people.filter).toEqual({ range: { '@timestamp': { gte: '2026-12-02T00:00:00', lt: '2026-12-03T00:00:00', time_zone: ZONE } } })
    expect(body.aggs.people.aggs.users).toEqual({ terms: { field: 'user.id', size: 20 } })
    expect(out.total).toEqual([{ day: '2026-12-01', value: 5 }, { day: '2026-12-02', value: 12 }])
    expect(out.groups.map((g) => g.segment)).toEqual(['TimeoutError', 'PaymentDeclined'])
    expect(out.groups[1]!.days).toEqual([{ day: '2026-12-01', value: 0 }, { day: '2026-12-02', value: 4 }])
    expect(out.people).toEqual([{ id: 'user-1001', count: 7 }, { id: 'user-1002', count: 5 }])
    expect(out.truncated).toBe(true)
  })

  it('leaves out the group and people aggregations when the fields are not set', async () => {
    const { provider, calls } = fake({ aggregations: { days: { buckets: [{ key_as_string: '2026-12-01', doc_count: 2 }] } } })
    const out = await provider.logDays({ ...log, groupField: undefined, userField: undefined }, '2026-12-01', '2026-12-01', '2026-12-01')
    expect(Object.keys(calls[0]!.body.aggs)).toEqual(['days'])
    expect(calls[0]!.body.aggs.days.aggs).toBeUndefined()
    expect(out).toEqual({ total: [{ day: '2026-12-01', value: 2 }], groups: [], people: [], truncated: false })
  })
})

describe('ElasticCountMetricProvider logPerson', () => {
  const from = Date.parse('2026-12-01T00:00:00Z')
  const to = Date.parse('2026-12-02T00:00:00Z')

  it('filters by a term on the user field, never by the query string, and reads nested and flat fields', async () => {
    const { provider, calls } = fake({
      hits: {
        hits: [
          { _source: { '@timestamp': '2026-12-01T10:00:00Z', message: 'GET   /cart ok', level: 'INFO', 'trace.id': 't-1' } },
          { _source: { '@timestamp': '2026-12-01T11:00:00Z', message: '', level: 'Fatal', error: { type: 'TimeoutError' }, http: { path: '/pay' } } },
          { _source: { '@timestamp': '2026-12-01T12:00:00Z', level: 'warning', error: { type: 'Slow' } } },
          { _source: { message: 'no time' } }
        ]
      }
    })
    const out = await provider.logPerson(log, 'user-1001 OR *', from, to)
    const body = calls[0]!.body
    expect(body.size).toBe(301)
    expect(body.sort).toEqual([{ '@timestamp': { order: 'desc', unmapped_type: 'date' } }])
    expect(body.query.bool.filter).toEqual([
      { query_string: { query: 'level:error', analyze_wildcard: true } },
      { term: { 'user.id': 'user-1001 OR *' } },
      { range: { '@timestamp': { gte: from, lte: to, format: 'epoch_millis' } } }
    ])
    expect(JSON.stringify(body.query.bool.filter[0])).not.toContain('user-1001')
    expect(body._source).toEqual(['@timestamp', 'message', 'level', 'error.type', 'user.id', 'trace.id', 'http.path'])
    expect(out.events.map((e) => e.title)).toEqual(['Slow', 'TimeoutError', 'GET /cart ok'])
    expect(out.events.map((e) => e.level)).toEqual(['warning', 'error', 'info'])
    expect(out.events[1]!.properties).toEqual({ 'error.type': 'TimeoutError', 'http.path': '/pay' })
    expect(out.events[2]!.properties).toEqual({ 'trace.id': 't-1' })
    expect(out.events[2]!.at).toBe(Date.parse('2026-12-01T10:00:00Z'))
    expect(out.truncated).toBe(false)
  })

  it('titles a document without message or group "(no message)" and flags truncation at 301 hits', async () => {
    const hit = (i: number) => ({ _source: { '@timestamp': from + i * 1000 } })
    const { provider } = fake({ hits: { hits: Array.from({ length: 301 }, (_, i) => hit(i)) } })
    const out = await provider.logPerson({ ...log, levelField: undefined, groupField: undefined }, 'u', from, to)
    expect(out.events).toHaveLength(300)
    expect(out.truncated).toBe(true)
    expect(out.events[0]!.title).toBe('(no message)')
    expect(out.events[0]!.at).toBe(from + 300 * 1000)
    expect(out.events[0]!.level).toBeUndefined()
  })

  it('tells each document by the story with labeled values, keeps the line as its detail, and reads the story fields', async () => {
    const storied: LogSourceSpec = {
      ...log,
      messageField: ['error.message', 'message'],
      story: 'Asked {request.amount} → {result.reason}',
      valueLabels: { 'result.reason': { LOW_SCORE: 'Score too low' }, 'error.type': { TimeoutError: 'The bank did not answer' } }
    }
    const { provider, calls } = fake({
      hits: {
        hits: [
          { _source: { '@timestamp': '2026-12-01T12:00:00Z', request: { amount: 5000 }, result: { reason: 'LOW_SCORE' }, message: 'credit check done' } },
          { _source: { '@timestamp': '2026-12-01T11:00:00Z', result: { reason: 'OTHER' }, 'error.message': 'bad input', message: 'line' } },
          { _source: { '@timestamp': '2026-12-01T10:00:00Z', 'error.message': 'boom', message: 'line', error: { type: 'TimeoutError' } } },
          { _source: { '@timestamp': '2026-12-01T09:00:00Z', error: { type: 'TimeoutError' } } }
        ]
      }
    })
    const out = await provider.logPerson(storied, 'user-1001', from, to)
    expect(calls[0]!.body._source).toEqual(['@timestamp', 'error.message', 'message', 'request.amount', 'result.reason', 'level', 'error.type', 'user.id', 'trace.id', 'http.path'])
    expect(out.events.map((e) => [e.title, e.detail])).toEqual([
      ['Asked 5000 → Score too low', 'credit check done'],
      ['Asked — → OTHER', 'bad input'],
      ['boom', undefined],
      ['The bank did not answer', undefined]
    ])
    expect(out.events[2]!.properties).toEqual({ 'error.type': 'The bank did not answer' })
  })

  it('keeps a single messageField as before', async () => {
    const { provider } = fake({ hits: { hits: [{ _source: { '@timestamp': '2026-12-01T10:00:00Z', 'event.original': 'raw' } }] } })
    const out = await provider.logPerson({ ...log, messageField: 'event.original' }, 'u', from, to)
    expect(out.events[0]!.title).toBe('raw')
  })

  it('needs a userField', async () => {
    const { provider, calls } = fake({})
    await expect(provider.logPerson({ ...log, userField: undefined }, 'u', from, to)).rejects.toBeInstanceOf(MetricResponseError)
    expect(calls).toHaveLength(0)
  })
})
