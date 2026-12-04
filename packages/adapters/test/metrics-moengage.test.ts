import { afterEach, describe, expect, it } from 'vitest'
import { MetricConnectionError, MetricRateLimitError, MetricResponseError, type MetricQuery } from '@workhub/core'
import { MoEngageMetricProvider } from '../src/metrics-moengage'
import { json, standIn, type Seen } from './metrics-server'

const SECRET = 'api-key-test-value'
const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const c of closers.splice(0)) await c()
})

const stats = (performance: Record<string, number>, funnel: Record<string, number> = {}) => ({
  locales: { all_locales: { variations: { all_variations: { performance_stats: performance, delivery_funnel: funnel, failure_breakdown: {} } } } }
})
const answer = (campaign: string, platforms: Record<string, unknown>) => ({ response_id: 'r', total_campaigns: 1, current_page: 1, total_pages: 1, data: { [campaign]: [{ platforms }] } })
const query = (over: Record<string, unknown> = {}): MetricQuery => ({ type: 'moengage.campaign', campaignId: 'cmp1', stat: 'Delivered', count: 'total', ...over }) as MetricQuery
const dayOf = (seen: Seen) => (JSON.parse(seen.body) as { start_date: string }).start_date

async function setup(handler: Parameters<typeof standIn>[0], extra: { timeoutMs?: number } = {}) {
  const server = await standIn(handler)
  closers.push(server.close)
  return { server, provider: new MoEngageMetricProvider({ baseUrl: server.url, workspaceId: 'ws-acme', secret: SECRET, ...extra }) }
}

describe('MoEngageMetricProvider', () => {
  it('asks one day at a time with Basic auth, MOE-APPKEY and the documented body, and sums the platforms', async () => {
    const { server, provider } = await setup((seen, res) => {
      const day = dayOf(seen)
      if (day === '2026-12-02') return json(res, { response_id: 'r', total_campaigns: 0, current_page: 1, total_pages: 1, data: { cmp1: [{ platforms: {} }] } })
      json(res, answer('cmp1', { android: stats({ delivered: day === '2026-12-01' ? 7 : 3 }), ios: stats({ delivered: 5, sent: 9 }) }))
    })
    const days = await provider.days(query(), '2026-11-30', '2026-12-02')
    expect(days).toEqual([
      { day: '2026-11-30', value: 8 },
      { day: '2026-12-01', value: 12 }
    ])
    const first = server.seen[0]!
    expect(first.method).toBe('POST')
    expect(first.path).toBe('/core-services/v1/campaign-stats')
    expect(first.headers.authorization).toBe(`Basic ${Buffer.from(`ws-acme:${SECRET}`).toString('base64')}`)
    expect(first.headers['moe-appkey']).toBe('ws-acme')
    expect(JSON.parse(first.body)).toMatchObject({ campaign_ids: ['cmp1'], start_date: '2026-11-30', end_date: '2026-11-30', metric_type: 'TOTAL' })
    expect(server.seen.map(dayOf)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02'])
  })

  it('narrows to one platform, matches names ignoring case, and asks for unique', async () => {
    const { server, provider } = await setup((_s, res) => json(res, answer('cmp1', { android: stats({ delivered: 3 }), IOS: stats({ delivered: 5 }) })))
    expect(await provider.days(query({ platform: 'ios', stat: 'DELIVERED', count: 'unique' }), '2026-12-01', '2026-12-01')).toEqual([{ day: '2026-12-01', value: 5 }])
    expect(JSON.parse(server.seen[0]!.body).metric_type).toBe('UNIQUE')
  })

  it('finds a statistic of the delivery funnel too', async () => {
    const { provider } = await setup((_s, res) => json(res, answer('cmp1', { android: stats({ sent: 4 }, { active_device_token: 11 }) })))
    expect(await provider.days(query({ stat: 'active_device_token' }), '2026-12-01', '2026-12-01')).toEqual([{ day: '2026-12-01', value: 11 }])
  })

  it('names the statistic it cannot find', async () => {
    const { provider } = await setup((_s, res) => json(res, answer('cmp1', { android: stats({ sent: 4 }) })))
    const error = await provider.days(query({ stat: 'vanished' }), '2026-12-01', '2026-12-01').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MetricResponseError)
    expect((error as Error).message).toContain('vanished')
  })

  it('names the campaign it cannot find', async () => {
    const { provider } = await setup((_s, res) => json(res, { response_id: 'r', total_campaigns: 0, current_page: 1, total_pages: 0, data: {} }))
    const error = await provider.days(query({ campaignId: 'nope' }), '2026-12-01', '2026-12-02').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MetricResponseError)
    expect((error as Error).message).toContain('nope')
  })

  it('tests with one call and never throws', async () => {
    const ok = await setup((_s, res) => json(res, { response_id: 'r', total_campaigns: 0, current_page: 1, total_pages: 0, data: {} }))
    expect(await ok.provider.test()).toEqual({ ok: true, account: 'ws-acme' })
    expect(ok.server.seen).toHaveLength(1)
    const refused = await setup((_s, res) => json(res, { error: { message: `no ${SECRET}` } }, 401))
    const test = await refused.provider.test()
    expect(test.ok).toBe(false)
    expect(JSON.stringify(test)).not.toContain(SECRET)
  })

  it('maps 401 to auth and 429 to a rate limit with Retry-After', async () => {
    const denied = await setup((_s, res) => json(res, {}, 403))
    const auth = (await denied.provider.days(query(), '2026-12-01', '2026-12-01').catch((e: unknown) => e)) as MetricConnectionError
    expect(auth.reason).toBe('auth')
    const slow = await setup((_s, res) => json(res, {}, 429, { 'Retry-After': '12' }))
    const limited = await slow.provider.days(query(), '2026-12-01', '2026-12-01').catch((e: unknown) => e)
    expect(limited).toBeInstanceOf(MetricRateLimitError)
    expect((limited as MetricRateLimitError).retryAfterMs).toBe(12_000)
  })

  it('refuses a 6 MB answer and gives up on silence', async () => {
    const big = await setup((_s, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ pad: 'x'.repeat(6 * 1024 * 1024) }))
    })
    await expect(big.provider.days(query(), '2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(MetricResponseError)
    const mute = await setup(() => undefined, { timeoutMs: 150 })
    const error = (await mute.provider.days(query(), '2026-12-01', '2026-12-01').catch((e: unknown) => e)) as MetricConnectionError
    expect(error).toBeInstanceOf(MetricConnectionError)
    expect(error.reason).toBe('unreachable')
  })
})

describe('MoEngageMetricProvider request count', () => {
  it('asks once per day, so it says so and refuses a range over maxDays without any request', async () => {
    const { server, provider } = await setup((_s, res) => json(res, answer('cmp1', { android: stats({ delivered: 1 }) })))
    expect(provider.maxDays).toBe(14)
    // One per day, and one more in case the campaign shows in none of them.
    expect(provider.requests(query(), '2026-12-01', '2026-12-01')).toBe(2)
    expect(provider.requests(query(), '2026-11-19', '2026-12-02')).toBe(15)
    expect(provider.requests(query(), '2026-12-02', '2026-12-01')).toBe(0)
    // A dashboard chart is refused by a key (it is read as the signed-in user): it is never sent, so it costs the least.
    const chart = { type: 'moengage.chart', dashboardId: 'a'.repeat(24), chartId: 'b'.repeat(24) } as const
    expect(provider.requests(chart, '2026-11-19', '2026-12-02')).toBe(1)
    await expect(provider.days(chart, '2026-11-19', '2026-12-02')).rejects.toThrow(/signs in/)
    const error = await provider.days(query(), '2026-11-18', '2026-12-02').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MetricResponseError)
    expect(server.seen).toHaveLength(0)
    expect(await provider.days(query(), '2026-11-19', '2026-12-02')).toHaveLength(14)
    expect(server.seen).toHaveLength(14)
  })

  it('reads a campaign that sent nothing on the days asked as days with nothing, not as an error', async () => {
    // The campaign has statistics only in the wide range: it exists, and was quiet on the days asked.
    const range = (seen: Seen) => JSON.parse(seen.body) as { start_date: string; end_date: string }
    const { server, provider } = await setup((seen, res) => {
      const { start_date, end_date } = range(seen)
      json(res, start_date === end_date ? { data: {} } : answer('cmp1', { android: stats({ delivered: 40 }) }))
    })
    expect(await provider.days(query(), '2026-12-01', '2026-12-02')).toEqual([])
    expect(server.seen).toHaveLength(3)
    expect(range(server.seen[2]!)).toEqual(expect.objectContaining({ start_date: '2026-11-03', end_date: '2026-12-02' }))
  })

  it('says so when the campaign shows nowhere in the last 30 days', async () => {
    const { provider } = await setup((_s, res) => json(res, { data: {} }))
    const error = (await provider.days(query(), '2026-12-01', '2026-12-02').catch((e: unknown) => e)) as Error
    expect(error).toBeInstanceOf(MetricResponseError)
    expect(error.message).toContain('in the last 30 days')
  })
})

describe('MoEngageMetricProvider campaigns', () => {
  it('searches one page of campaigns by name with Basic auth and MOE-APPKEY, and reads id, name, channel, status and dates', async () => {
    const { server, provider } = await setup((_s, res) =>
      json(res, [
        { campaign_id: 'cmp-1', channel: 'PUSH', status: 'SENT', campaign_delivery_type: 'ONE_TIME', created_at: '2026-11-30T10:00:00', sent_time: '2026-12-01T09:30:00Z', basic_details: { name: 'Promo weekend' } },
        { campaign_id: 'cmp-2', channel: 'EMAIL', status: 'ACTIVE', scheduling_details: { delivery_type: 'PERIODIC' }, basic_details: { name: 'Weekly digest' } },
        { channel: 'SMS' }
      ])
    )
    const page = await provider.campaigns('  promo ', 1)
    const seen = server.seen[0]!
    expect(seen.method).toBe('POST')
    expect(seen.path).toBe('/core-services/v1/campaigns/search')
    expect(seen.headers.authorization).toBe(`Basic ${Buffer.from(`ws-acme:${SECRET}`).toString('base64')}`)
    expect(seen.headers['moe-appkey']).toBe('ws-acme')
    expect(JSON.parse(seen.body)).toEqual({ request_id: 'workhub-search-1', limit: 15, page: 1, campaign_fields: { name: 'promo' } })
    expect(page).toEqual({
      more: false,
      campaigns: [
        { id: 'cmp-1', name: 'Promo weekend', channel: 'PUSH', status: 'SENT', deliveryType: 'ONE_TIME', sentAt: Date.parse('2026-12-01T09:30:00Z'), createdAt: Date.parse('2026-11-30T10:00:00Z') },
        { id: 'cmp-2', name: 'Weekly digest', channel: 'EMAIL', status: 'ACTIVE', deliveryType: 'PERIODIC' }
      ]
    })
  })

  it('asks without a filter when nothing is typed, and says a full page may have more', async () => {
    const { server, provider } = await setup((_s, res) => json(res, { data: Array.from({ length: 15 }, (_, i) => ({ campaign_id: `c${i}`, basic_details: { name: `C ${i}` } })) }))
    const page = await provider.campaigns(undefined, 2)
    expect(JSON.parse(server.seen[0]!.body)).toEqual({ request_id: 'workhub-search-2', limit: 15, page: 2 })
    expect(page.more).toBe(true)
    expect(page.campaigns).toHaveLength(15)
  })

  it('maps 401 to an auth error that says what to ask MoEngage for, without the key', async () => {
    const { provider } = await setup((_s, res) => json(res, { error: { code: '401', message: 'Invalid APP_SECRET_KEY is provided.' } }, 401))
    const e = (await provider.campaigns('x', 1).catch((x: unknown) => x)) as MetricConnectionError
    expect(e).toBeInstanceOf(MetricConnectionError)
    expect(e.reason).toBe('auth')
    expect(e.message).toContain('Search Campaigns API must be enabled')
    expect(e.message).toContain('Campaign report')
    expect(e.message).not.toContain(SECRET)
  })

  it('refuses an answer without a list', async () => {
    const { provider } = await setup((_s, res) => json(res, { status: 'ok' }))
    await expect(provider.campaigns(undefined, 1)).rejects.toBeInstanceOf(MetricResponseError)
  })
})
