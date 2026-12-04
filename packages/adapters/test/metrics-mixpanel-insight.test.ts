import { afterEach, describe, expect, it } from 'vitest'
import { addDays, localDay, MetricConnectionError, MetricRateLimitError, type MetricQuery, type UserSourceSpec } from '@workhub/core'
import { MixpanelMetricProvider } from '../src/metrics-mixpanel'
import { json, standIn } from './metrics-server'

const SECRET = 'sk-test-secret-value'
const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const c of closers.splice(0)) await c()
})

const event: MetricQuery = { type: 'mixpanel.event', event: 'Order Placed', count: 'unique' }
const funnel: MetricQuery = { type: 'mixpanel.funnel', funnelId: '4242' }
const source: UserSourceSpec = { type: 'mixpanel.user', connection: 'mp' }

async function setup(handler: Parameters<typeof standIn>[0]) {
  const server = await standIn(handler)
  closers.push(server.close)
  return { server, provider: new MixpanelMetricProvider({ baseUrl: server.url, username: 'acme-sa', secret: SECRET, projectId: '777' }) }
}

describe('MixpanelMetricProvider breakdowns', () => {
  it('asks one segmentation per property with the on expression and reads a missing day as 0', async () => {
    const { server, provider } = await setup((_s, res) => json(res, { data: { series: [], values: { iOS: { '2026-12-01': 5, '2026-12-02': 3 }, Android: { '2026-12-02': 9 } } }, legend_size: 2 }))
    const out = await provider.breakdowns(event, ['$os', 'plan "x"'], '2026-12-01', '2026-12-02')
    expect(provider.breakdownRequests(event, ['$os', 'plan "x"'])).toBe(2)
    expect(server.seen).toHaveLength(2)
    expect(server.seen[0]!.path).toBe('/api/query/segmentation')
    expect(server.seen[0]!.query.get('on')).toBe('properties["$os"]')
    expect(server.seen[1]!.query.get('on')).toBe('properties["plan \\"x\\""]')
    expect(server.seen[0]!.query.get('limit')).toBe('24')
    expect(server.seen[0]!.query.get('type')).toBe('unique')
    expect(server.seen[0]!.query.get('project_id')).toBe('777')
    expect(out[0]).toEqual({
      by: '$os',
      kind: 'count',
      truncated: false,
      segments: [
        { segment: 'Android', days: [{ day: '2026-12-01', value: 0 }, { day: '2026-12-02', value: 9 }] },
        { segment: 'iOS', days: [{ day: '2026-12-01', value: 5 }, { day: '2026-12-02', value: 3 }] }
      ]
    })
  })

  it('keeps the top segments by total and says so when the answer was full', async () => {
    const values = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`v${i}`, { '2026-12-02': i }]))
    const { provider } = await setup((_s, res) => json(res, { data: { values } }))
    const [b] = await provider.breakdowns(event, ['plan'], '2026-12-02', '2026-12-02')
    expect(b!.truncated).toBe(true)
    expect(b!.segments).toHaveLength(24)
    expect(b!.segments[0]!.segment).toBe('v23')
  })

  it('leaves out a funnel day nobody entered, instead of reading its steps as 0', async () => {
    const step = (name: string, count: number, ratio: number) => ({ count, step_conv_ratio: ratio, goal: name, event: name })
    const { provider } = await setup((_s, res) =>
      json(res, { data: { '2026-12-01': { steps: [step('Open', 0, 0), step('Buy', 0, 0)] }, '2026-12-02': { steps: [step('Open', 10, 1), step('Buy', 4, 0.4)] } } })
    )
    const [steps] = await provider.breakdowns(funnel, [], '2026-12-01', '2026-12-02')
    expect(steps!.segments).toEqual([{ segment: '2. Buy', days: [{ day: '2026-12-02', value: 40 }] }])
  })

  it('turns a funnel into one rate segment per step from the second, from step_conv_ratio', async () => {
    const step = (name: string, ratio: number) => ({ count: 1, step_conv_ratio: ratio, goal: name, event: name })
    const { server, provider } = await setup((_s, res) =>
      json(res, {
        meta: { dates: [] },
        data: {
          '2026-12-01': { steps: [step('App Open', 1), { ...step('x', 0.6278), step_label: 'Game Played' }, step('Purchase', 0.5)] },
          '2026-12-02': { steps: [step('App Open', 1), { ...step('x', 0.31), step_label: 'Game Played' }, step('Purchase', 0.5)] }
        }
      })
    )
    const out = await provider.breakdowns(funnel, ['ignored'], '2026-12-01', '2026-12-02')
    expect(provider.breakdownRequests(funnel, ['a', 'b'])).toBe(1)
    expect(server.seen).toHaveLength(1)
    expect(server.seen[0]!.query.get('funnel_id')).toBe('4242')
    expect(out).toEqual([
      {
        by: '$steps',
        kind: 'rate',
        truncated: false,
        segments: [
          { segment: '2. Game Played', days: [{ day: '2026-12-01', value: 62.78 }, { day: '2026-12-02', value: 31 }] },
          { segment: '3. Purchase', days: [{ day: '2026-12-01', value: 50 }, { day: '2026-12-02', value: 50 }] }
        ]
      }
    ])
  })

  it('maps 429 to a rate limit and 401 to auth, without the secret', async () => {
    const limited = await setup((_s, res) => json(res, {}, 429, { 'Retry-After': '30' }))
    const e1 = (await limited.provider.breakdowns(event, ['plan'], '2026-12-01', '2026-12-02').catch((e: unknown) => e)) as MetricRateLimitError
    expect(e1).toBeInstanceOf(MetricRateLimitError)
    expect(e1.retryAfterMs).toBe(30_000)
    const refused = await setup((_s, res) => json(res, { error: SECRET }, 401))
    const e2 = (await refused.provider.breakdowns(funnel, [], '2026-12-01', '2026-12-02').catch((e: unknown) => e)) as MetricConnectionError
    expect(e2.reason).toBe('auth')
    expect(e2.message).not.toContain(SECRET)
  })
})

describe('MixpanelMetricProvider person', () => {
  const from = Date.parse('2026-12-01T00:00:00Z')
  const to = Date.parse('2026-12-02T12:00:00Z')
  const sec = (ms: number) => Math.floor(ms / 1000)

  it('reads the profile and the events of the range, newest first, error names flagged', async () => {
    const { server, provider } = await setup((seen, res) => {
      if (seen.path === '/api/query/engage') return json(res, { status: 'ok', total: 1, results: [{ $distinct_id: 'user-1001', $properties: { $email: 'a@example.com', plan: 'pro', nested: { a: 1 }, long: 'x'.repeat(300), gone: null } }] })
      json(res, {
        status: 'ok',
        results: {
          events: [
            { event: 'App Open', properties: { time: sec(from + 1000), $distinct_id: 'user-1001', $browser: 'Chrome' } },
            { event: 'Payment Failed', properties: { time: sec(to - 1000), $distinct_id: 'user-1001', distinct_id: 'user-1001' } },
            { event: 'Too Old', properties: { time: sec(from - 86_400_000) } },
            { event: 'Too New', properties: { time: sec(to + 86_400_000) } }
          ]
        }
      })
    })
    const out = await provider.person(source, 'user-1001', from, to)
    expect(provider.personRequests()).toBe(2)
    const engage = server.seen.find((s) => s.path === '/api/query/engage')!
    expect(engage.method).toBe('POST')
    expect(engage.query.get('project_id')).toBe('777')
    expect(engage.headers['content-type']).toBe('application/x-www-form-urlencoded')
    expect(new URLSearchParams(engage.body).get('distinct_id')).toBe('user-1001')
    const stream = server.seen.find((s) => s.path === '/api/query/stream/query')!
    expect(JSON.parse(stream.query.get('distinct_ids')!)).toEqual(['user-1001'])
    expect(stream.query.get('from_date')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(out.events.map((e) => e.title)).toEqual(['Payment Failed', 'App Open'])
    expect(out.events[0]).toMatchObject({ level: 'error' })
    expect(out.events[1]).toMatchObject({ at: from + 1000, properties: { $browser: 'Chrome' } })
    expect(out.events[1]!.level).toBeUndefined()
    expect(out.profile!['$email']).toBe('a@example.com')
    expect(out.profile!['nested']).toBe('{"a":1}')
    expect(out.profile!['long']).toHaveLength(200)
    expect(out.profile).not.toHaveProperty('gone')
    expect(out.truncated).toBe(false)
    expect(out.notFound).toBeUndefined()
  })

  it('never says not found: a project may keep no profiles, and the person may just be quiet in the range', async () => {
    const { provider } = await setup((seen, res) => json(res, seen.path === '/api/query/engage' ? { status: 'ok', results: [], total: 0 } : { status: 'ok', results: { events: [] } }))
    expect(await provider.person(source, 'nobody', from, to)).toEqual({ events: [], truncated: false })
  })

  it('asks the activity one day more on each side (the project may be in another time zone) and keeps only the range', async () => {
    const { server, provider } = await setup((seen, res) =>
      json(res, seen.path === '/api/query/engage' ? { results: [] } : { results: { events: [{ event: 'Before', properties: { time: sec(from - 60_000) } }, { event: 'Inside', properties: { time: sec(from + 60_000) } }, { event: 'After', properties: { time: sec(to + 60_000) } }] } })
    )
    const out = await provider.person(source, 'u', from, to)
    const stream = server.seen.find((s) => s.path === '/api/query/stream/query')!
    expect(stream.query.get('from_date')).toBe(addDays(localDay(from), -1))
    expect(stream.query.get('to_date')).toBe(addDays(localDay(to), 1))
    expect(out.events.map((e) => e.title)).toEqual(['Inside'])
  })

  it('fails when the profile was refused for going too fast, so the connection pauses', async () => {
    const { provider } = await setup((seen, res) => (seen.path === '/api/query/engage' ? json(res, {}, 429) : json(res, { results: { events: [] } })))
    await expect(provider.person(source, 'u', from, to)).rejects.toBeInstanceOf(MetricRateLimitError)
  })

  it('keeps the events when the profile fails, and fails when the events fail (the person would read as idle)', async () => {
    const half = await setup((seen, res) => (seen.path === '/api/query/engage' ? json(res, {}, 500) : json(res, { results: { events: [{ event: 'App Open', properties: { time: sec(from + 5000) } }] } })))
    const out = await half.provider.person(source, 'u', from, to)
    expect(out.events).toHaveLength(1)
    expect(out.profile).toBeUndefined()
    expect(out.notFound).toBeUndefined()
    const noEvents = await setup((seen, res) => (seen.path === '/api/query/engage' ? json(res, { results: [{ $properties: { plan: 'pro' } }] }) : json(res, {}, 500)))
    await expect(noEvents.provider.person(source, 'u', from, to)).rejects.toThrow()
    const both = await setup((_s, res) => json(res, { error: SECRET }, 401))
    const err = (await both.provider.person(source, 'u', from, to).catch((e: unknown) => e)) as MetricConnectionError
    expect(err.reason).toBe('auth')
    expect(err.message).not.toContain(SECRET)
  })
})
