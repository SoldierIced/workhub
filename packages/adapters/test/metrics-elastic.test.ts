import { describe, expect, it } from 'vitest'
import { MetricConnectionError, MetricResponseError, type MetricQuery } from '@workhub/core'
import { ElasticError, type ElasticClient } from '../src/health-elastic'
import { ElasticCountMetricProvider } from '../src/metrics-elastic'

const query: MetricQuery = { type: 'elastic.count', index: 'shop-orders-*', query: 'status:created', timeField: '@timestamp' }

function fake(result: unknown | (() => never)) {
  const calls: { index: string; body: Record<string, unknown> }[] = []
  const client = {
    search: async (index: string, body: Record<string, unknown>) => {
      calls.push({ index, body })
      if (typeof result === 'function') return (result as () => never)()
      return result
    },
    info: async () => ({ cluster: 'acme', version: '8.15.0' })
  } as unknown as ElasticClient
  return { client, calls }
}

describe('ElasticCountMetricProvider', () => {
  it('asks one date_histogram per calendar day in the given zone, filtered by the query string and the range', async () => {
    const { client, calls } = fake({ aggregations: { days: { buckets: [{ key_as_string: '2026-11-29', doc_count: 4 }, { key_as_string: '2026-12-01', doc_count: 0 }, { key_as_string: '2026-12-02', doc_count: 9 }] } } })
    const days = await new ElasticCountMetricProvider({ client, timeZone: 'America/Argentina/Buenos_Aires' }).days(query, '2026-12-01', '2026-12-02')
    expect(days).toEqual([
      { day: '2026-12-01', value: 0 },
      { day: '2026-12-02', value: 9 }
    ])
    expect(calls[0]!.index).toBe('shop-orders-*')
    const body = calls[0]!.body as { size: number; query: { bool: { filter: unknown[] } }; aggs: { days: { date_histogram: Record<string, unknown> } } }
    expect(body.size).toBe(0)
    expect(body.aggs.days.date_histogram).toMatchObject({ field: '@timestamp', calendar_interval: 'day', time_zone: 'America/Argentina/Buenos_Aires' })
    expect(body.query.bool.filter).toEqual([
      { query_string: { query: 'status:created', analyze_wildcard: true } },
      { range: { '@timestamp': { gte: '2026-12-01T00:00:00', lt: '2026-12-03T00:00:00', time_zone: 'America/Argentina/Buenos_Aires' } } }
    ])
  })

  it('uses the machine time zone by default and leaves out days without a bucket', async () => {
    const { client, calls } = fake({ aggregations: { days: { buckets: [] } } })
    expect(await new ElasticCountMetricProvider({ client }).days(query, '2026-12-01', '2026-12-02')).toEqual([])
    const zone = (calls[0]!.body as { aggs: { days: { date_histogram: { time_zone: string } } } }).aggs.days.date_histogram.time_zone
    expect(zone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
  })

  it('maps client failures to the port errors', async () => {
    const refused = fake(() => {
      throw new ElasticError('Elasticsearch refused the credentials (HTTP 401)', 'unauthorized', 401)
    })
    const auth = (await new ElasticCountMetricProvider({ client: refused.client }).days(query, '2026-12-01', '2026-12-01').catch((e: unknown) => e)) as MetricConnectionError
    expect(auth).toBeInstanceOf(MetricConnectionError)
    expect(auth.reason).toBe('auth')
    const down = fake(() => {
      throw new ElasticError('unreachable', 'unreachable')
    })
    expect(((await new ElasticCountMetricProvider({ client: down.client }).days(query, '2026-12-01', '2026-12-01').catch((e: unknown) => e)) as MetricConnectionError).reason).toBe('unreachable')
    const bad = fake(() => {
      throw new ElasticError('no such field', 'badResponse', 400)
    })
    await expect(new ElasticCountMetricProvider({ client: bad.client }).days(query, '2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(MetricResponseError)
    await expect(new ElasticCountMetricProvider({ client: fake({ nothing: 1 }).client }).days(query, '2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(MetricResponseError)
  })

  it('tests through the client and never throws', async () => {
    expect(await new ElasticCountMetricProvider({ client: fake({}).client }).test()).toEqual({ ok: true, account: 'cluster acme (8.15.0)' })
    const broken = { info: async () => { throw new Error('boom') } } as unknown as ElasticClient
    expect(await new ElasticCountMetricProvider({ client: broken }).test()).toEqual({ ok: false, error: 'boom' })
  })
})
