import { afterEach, describe, expect, it } from 'vitest'
import { MetricConnectionError, MetricRateLimitError, type MetricQuery, type UserSourceSpec } from '@workhub/core'
import { MoEngageMetricProvider } from '../src/metrics-moengage'
import { json, standIn, type Seen } from './metrics-server'

const SECRET = 'api-key-test-value'
const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const c of closers.splice(0)) await c()
})

const query: MetricQuery = { type: 'moengage.campaign', campaignId: 'cmp1', stat: 'Delivered', count: 'total' }
const user: UserSourceSpec = { type: 'moengage.user', connection: 'moe' }
const row = (delivered: number, failures: Record<string, number>) => ({ locales: { all_locales: { variations: { all_variations: { performance_stats: { delivered }, failure_breakdown: failures } } } } })

async function setup(handler: (seen: Seen, res: Parameters<typeof json>[0]) => void) {
  const server = await standIn(handler)
  closers.push(server.close)
  return { server, provider: new MoEngageMetricProvider({ baseUrl: server.url, workspaceId: 'ws-acme', secret: SECRET }) }
}

describe('MoEngageMetricProvider breakdowns', () => {
  it('asks one request per day and splits the statistic by platform and the failures by reason', async () => {
    const { server, provider } = await setup((seen, res) => {
      const day = (JSON.parse(seen.body) as { start_date: string }).start_date
      const d = day === '2026-12-02'
      json(res, { data: { cmp1: [{ platforms: { android: row(d ? 4 : 10, { token_expired: 1, rate_limited: d ? 9 : 0 }), ios: row(6, { token_expired: 2 }) } }] } })
    })
    const out = await provider.breakdowns(query, ['ignored'], '2026-12-01', '2026-12-02')
    expect(provider.breakdownRequests(query, [], '2026-12-01', '2026-12-02')).toBe(2)
    expect(server.seen).toHaveLength(2)
    const platforms = out.find((b) => b.by === '$platforms')!
    const failures = out.find((b) => b.by === '$failures')!
    expect(platforms.kind).toBe('count')
    expect(platforms.segments.find((s) => s.segment === 'android')!.days).toEqual([{ day: '2026-12-01', value: 10 }, { day: '2026-12-02', value: 4 }])
    expect(failures.segments.find((s) => s.segment === 'token_expired')!.days).toEqual([{ day: '2026-12-01', value: 3 }, { day: '2026-12-02', value: 3 }])
    expect(failures.segments.find((s) => s.segment === 'rate_limited')!.days).toEqual([{ day: '2026-12-01', value: 0 }, { day: '2026-12-02', value: 9 }])
  })

  it('splits a metric of one platform within that platform only', async () => {
    const { provider } = await setup((_seen, res) => json(res, { data: { cmp1: [{ platforms: { android: row(10, { token_expired: 1 }), ios: row(900, { apns_refused: 50 }) } }] } }))
    const out = await provider.breakdowns({ ...query, platform: 'android' } as typeof query, [], '2026-12-01', '2026-12-01')
    expect(out.find((b) => b.by === '$platforms')!.segments.map((s) => s.segment)).toEqual(['android'])
    expect(out.find((b) => b.by === '$failures')!.segments.map((s) => s.segment)).toEqual(['token_expired'])
  })

  it('maps 429 to a rate limit', async () => {
    const { provider } = await setup((_s, res) => json(res, {}, 429))
    await expect(provider.breakdowns(query, [], '2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(MetricRateLimitError)
  })
})

describe('MoEngageMetricProvider person', () => {
  it('posts the identifier to Get User and returns the attributes as a profile', async () => {
    const { server, provider } = await setup((_s, res) =>
      json(res, { status: 'success', data: { users: [{ user_attributes: { plan: 'pro', n: 3, nested: { a: 1 }, long: 'y'.repeat(300), gone: null } }], users_not_found: [] } })
    )
    const out = await provider.person(user, 'user-1001', 0, 1)
    expect(provider.personRequests()).toBe(1)
    const seen = server.seen[0]!
    expect(seen.method).toBe('POST')
    expect(seen.path).toBe('/v1/customers/export')
    expect(seen.query.get('app_id')).toBe('ws-acme')
    expect(seen.headers.authorization).toBe(`Basic ${Buffer.from(`ws-acme:${SECRET}`).toString('base64')}`)
    expect(JSON.parse(seen.body)).toEqual({ data: { identifiers: [{ identifier_type: 'customer_id', identifier: 'user-1001' }] } })
    expect(out.events).toEqual([])
    expect(out.truncated).toBe(false)
    expect(out.profile).toMatchObject({ plan: 'pro', n: '3', nested: '{"a":1}' })
    expect(out.profile!['long']).toHaveLength(200)
    expect(out.profile).not.toHaveProperty('gone')
  })

  it('keeps at most 40 attributes', async () => {
    const attrs = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`k${i}`, 'v']))
    const { provider } = await setup((_s, res) => json(res, { status: 'success', data: { users: [{ user_attributes: attrs }] } }))
    expect(Object.keys((await provider.person(user, 'u', 0, 1)).profile!)).toHaveLength(40)
  })

  it('is not found when the user is not in the answer', async () => {
    const { provider } = await setup((_s, res) => json(res, { status: 'success', data: { users: [], users_not_found: ['nobody'] } }))
    expect(await provider.person(user, 'nobody', 0, 1)).toEqual({ events: [], truncated: false, notFound: true })
  })

  it('explains a refused key in plain words, without the secret', async () => {
    const { provider } = await setup((_s, res) => json(res, { status: 'fail', error: { message: SECRET, type: 'auth', request_id: 'r' } }, 401))
    const err = (await provider.person(user, 'u', 0, 1).catch((e: unknown) => e)) as MetricConnectionError
    expect(err).toBeInstanceOf(MetricConnectionError)
    expect(err.reason).toBe('auth')
    expect(err.message).toContain('Get User')
    expect(err.message).toContain('MoEngage support')
    expect(err.message).not.toContain(SECRET)
  })

  it('maps 429 to a rate limit and a failed status to a response error', async () => {
    const limited = await setup((_s, res) => json(res, {}, 429, { 'Retry-After': '5' }))
    await expect(limited.provider.person(user, 'u', 0, 1)).rejects.toBeInstanceOf(MetricRateLimitError)
    const failed = await setup((_s, res) => json(res, { status: 'fail', error: { message: 'bad id' } }))
    await expect(failed.provider.person(user, 'u', 0, 1)).rejects.toThrow('bad id')
  })
})
