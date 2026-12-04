import { afterEach, describe, expect, it } from 'vitest'
import { MetricConnectionError, MetricRateLimitError, MetricResponseError, type MetricQuery } from '@workhub/core'
import { MixpanelMetricProvider } from '../src/metrics-mixpanel'
import { json, standIn } from './metrics-server'

const SECRET = 'sk-test-secret-value'
const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const c of closers.splice(0)) await c()
})

const event: MetricQuery = { type: 'mixpanel.event', event: 'Order Placed', count: 'total' }
const funnel: MetricQuery = { type: 'mixpanel.funnel', funnelId: '4242' }

async function setup(handler: Parameters<typeof standIn>[0], extra: { timeoutMs?: number } = {}) {
  const server = await standIn(handler)
  closers.push(server.close)
  const provider = new MixpanelMetricProvider({ baseUrl: server.url, username: 'acme-sa', secret: SECRET, projectId: '777', ...extra })
  return { server, provider }
}

describe('MixpanelMetricProvider', () => {
  it('reads an event per day with Basic auth and the documented query', async () => {
    const { server, provider } = await setup((_seen, res) =>
      json(res, { data: { series: ['2026-11-30', '2026-12-01', '2026-12-02'], values: { 'Order Placed': { '2026-11-29': 9, '2026-11-30': 0, '2026-12-01': 12, '2026-12-03': 5 } } }, legend_size: 1 })
    )
    const days = await provider.days(event, '2026-11-30', '2026-12-02')
    // 11-29 and 12-03 are outside the range and dropped; a reported 0 is kept.
    expect(days).toEqual([
      { day: '2026-11-30', value: 0 },
      { day: '2026-12-01', value: 12 }
    ])
    const seen = server.seen[0]!
    expect(seen.path).toBe('/api/query/segmentation')
    expect(seen.headers.authorization).toBe(`Basic ${Buffer.from(`acme-sa:${SECRET}`).toString('base64')}`)
    expect(Object.fromEntries(seen.query)).toEqual({ project_id: '777', event: 'Order Placed', from_date: '2026-11-30', to_date: '2026-12-02', unit: 'day', type: 'general' })
  })

  it('asks for unique people with type=unique', async () => {
    const { server, provider } = await setup((_s, res) => json(res, { data: { series: [], values: {} } }))
    expect(await provider.days({ ...event, count: 'unique' } as MetricQuery, '2026-12-01', '2026-12-02')).toEqual([])
    expect(server.seen[0]!.query.get('type')).toBe('unique')
  })

  it('reads a funnel as an overall conversion (0 to 100) with the people entering as base', async () => {
    const step = (count: number, overall: number) => ({ count, step_conv_ratio: 1, overall_conv_ratio: overall })
    const { server, provider } = await setup((_s, res) =>
      json(res, {
        meta: { dates: ['2026-12-01', '2026-12-02'] },
        data: {
          '2026-12-01': { steps: [step(200, 1), step(50, 0.25)], analysis: { completion: 50, starting_amount: 200, steps: 2, worst: 1 } },
          '2026-12-02': { steps: [step(0, 0), step(0, 0)], analysis: { completion: 0, starting_amount: 0, steps: 2, worst: 0 } }
        }
      })
    )
    expect(await provider.days(funnel, '2026-12-01', '2026-12-02')).toEqual([{ day: '2026-12-01', value: 25, base: 200 }])
    // The rate comes from the two counts, so it does not depend on the scale the ratio field is sent in.
    const percent = await setup((_s, res) => json(res, { data: { '2026-12-01': { steps: [step(200, 100), step(50, 25)], analysis: { completion: 50, starting_amount: 200 } } } }))
    expect(await percent.provider.days(funnel, '2026-12-01', '2026-12-01')).toEqual([{ day: '2026-12-01', value: 25, base: 200 }])
    expect(server.seen[0]!.path).toBe('/api/query/funnels')
    expect(server.seen[0]!.query.get('funnel_id')).toBe('4242')
    expect(server.seen[0]!.query.get('unit')).toBe('day')
  })

  it('tests with one authenticated call and names the account', async () => {
    const { server, provider } = await setup((_s, res) => json(res, [{ funnel_id: 1, name: 'x' }]))
    expect(await provider.test()).toEqual({ ok: true, account: 'acme-sa (project 777)' })
    expect(server.seen).toHaveLength(1)
  })

  it('maps 401 to an auth error that does not echo the secret, and test() never throws', async () => {
    const { provider } = await setup((_s, res) => json(res, { error: `bad credentials ${SECRET}` }, 401))
    const error = await provider.days(event, '2026-12-01', '2026-12-02').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MetricConnectionError)
    expect((error as MetricConnectionError).reason).toBe('auth')
    expect(String((error as Error).message)).not.toContain(SECRET)
    const test = await provider.test()
    expect(test.ok).toBe(false)
    expect(JSON.stringify(test)).not.toContain(SECRET)
  })

  it('maps 429 to a rate-limit error with Retry-After in seconds or as a date', async () => {
    let header = '30'
    const { provider } = await setup((_s, res) => json(res, {}, 429, { 'Retry-After': header }))
    const seconds = await provider.days(event, '2026-12-01', '2026-12-02').catch((e: unknown) => e)
    expect(seconds).toBeInstanceOf(MetricRateLimitError)
    expect((seconds as MetricRateLimitError).retryAfterMs).toBe(30_000)
    header = new Date(Date.now() + 90_000).toUTCString()
    const date = (await provider.days(event, '2026-12-01', '2026-12-02').catch((e: unknown) => e)) as MetricRateLimitError
    expect(date.retryAfterMs).toBeGreaterThan(60_000)
    expect(date.retryAfterMs).toBeLessThanOrEqual(90_000)
  })

  it('treats a 5xx as unreachable and a 400 as a response that does not fit', async () => {
    let status = 503
    const { provider } = await setup((_s, res) => json(res, { error: 'no such funnel' }, status))
    const down = (await provider.days(funnel, '2026-12-01', '2026-12-02').catch((e: unknown) => e)) as MetricConnectionError
    expect(down).toBeInstanceOf(MetricConnectionError)
    expect(down.reason).toBe('unreachable')
    status = 400
    const bad = await provider.days(funnel, '2026-12-01', '2026-12-02').catch((e: unknown) => e)
    expect(bad).toBeInstanceOf(MetricResponseError)
    expect((bad as Error).message).toContain('no such funnel')
  })

  it('refuses an answer of 6 MB', async () => {
    const { provider } = await setup((_s, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ pad: 'x'.repeat(6 * 1024 * 1024) }))
    })
    await expect(provider.days(event, '2026-12-01', '2026-12-02')).rejects.toBeInstanceOf(MetricResponseError)
  })

  it('gives up on a source that does not answer', async () => {
    const { provider } = await setup(() => undefined, { timeoutMs: 150 })
    const error = (await provider.days(event, '2026-12-01', '2026-12-02').catch((e: unknown) => e)) as MetricConnectionError
    expect(error).toBeInstanceOf(MetricConnectionError)
    expect(error.reason).toBe('unreachable')
  })

  it('reports a source that is not there as unreachable, without the secret', async () => {
    const provider = new MixpanelMetricProvider({ baseUrl: 'http://127.0.0.1:1', username: 'u', secret: SECRET, projectId: '1' })
    const error = (await provider.days(event, '2026-12-01', '2026-12-02').catch((e: unknown) => e)) as MetricConnectionError
    expect(error.reason).toBe('unreachable')
    expect(error.message).not.toContain(SECRET)
  })

  it('refuses an answer in another shape', async () => {
    const { provider } = await setup((_s, res) => json(res, { nothing: true }))
    await expect(provider.days(event, '2026-12-01', '2026-12-02')).rejects.toBeInstanceOf(MetricResponseError)
  })
})
