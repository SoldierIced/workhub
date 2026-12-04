import { afterEach, describe, expect, it } from 'vitest'
import { MetricRateLimitError, MetricResponseError, type MetricProvider, type MetricQuery, type UserSourceSpec } from '@workhub/core'
import { MixpanelMetricProvider } from '../src/metrics-mixpanel'
import { json, standIn } from './metrics-server'

const SECRET = 'sk-test-secret-value'
const closers: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const c of closers.splice(0)) await c()
})

async function setup(handler: Parameters<typeof standIn>[0]) {
  const server = await standIn(handler)
  closers.push(server.close)
  return { server, provider: new MixpanelMetricProvider({ baseUrl: server.url, username: 'acme-sa', secret: SECRET, projectId: '777' }) }
}

const report = (extra: Partial<Extract<MetricQuery, { type: 'mixpanel.report' }>> = {}): MetricQuery => ({ type: 'mixpanel.report', bookmarkId: '55501', as: 'count', ...extra })
/** The shape of the reference's example: series -> ISO date-time with the project's offset -> number. */
const answer = (series: Record<string, unknown>) => ({
  computed_at: '2026-12-03T10:00:00.000000+00:00',
  date_range: { from_date: '2026-11-29T00:00:00-03:00', to_date: '2026-12-02T23:59:59.999000-03:00' },
  headers: ['$event'],
  series
})
const t = (day: string) => `${day}T00:00:00-03:00`

describe('MixpanelMetricProvider saved report', () => {
  it('asks the insights endpoint once by bookmark id and reads the first series by day', async () => {
    const { server, provider } = await setup((_s, res) =>
      json(res, answer({ 'Checkout Completed': { [t('2026-11-29')]: 4, [t('2026-11-30')]: 7, [t('2026-12-01')]: 0, [t('2026-12-02')]: 9 }, 'Cart Updated': { [t('2026-11-30')]: 70 } }))
    )
    // Days outside the range asked are dropped; the report's own range decides what came back.
    expect(await provider.days(report(), '2026-11-30', '2026-12-01')).toEqual([
      { day: '2026-11-30', value: 7 },
      { day: '2026-12-01', value: 0 }
    ])
    expect(server.seen).toHaveLength(1)
    const seen = server.seen[0]!
    expect(seen.method).toBe('GET')
    expect(seen.path).toBe('/api/query/insights')
    expect(Object.fromEntries(seen.query)).toEqual({ project_id: '777', bookmark_id: '55501' })
    expect(seen.headers.authorization).toBe(`Basic ${Buffer.from(`acme-sa:${SECRET}`).toString('base64')}`)
    expect((provider as MetricProvider).requests).toBeUndefined()
  })

  it('reads a named series, and plain YYYY-MM-DD keys', async () => {
    const { provider } = await setup((_s, res) => json(res, answer({ A: { '2026-12-01': 1 }, 'Cart Updated': { '2026-12-01': 70, '2026-12-02': 72 } })))
    expect(await provider.days(report({ series: 'Cart Updated' }), '2026-12-01', '2026-12-02')).toEqual([
      { day: '2026-12-01', value: 70 },
      { day: '2026-12-02', value: 72 }
    ])
  })

  it('takes $overall of a breakdown, a named segment, or the sum of the segments', async () => {
    const withOverall = { A: { $overall: { [t('2026-12-01')]: 10, [t('2026-12-02')]: 12 }, iOS: { [t('2026-12-01')]: 6, [t('2026-12-02')]: 5 }, Android: { [t('2026-12-01')]: 4, [t('2026-12-02')]: 7 } } }
    const a = await setup((_s, res) => json(res, answer(withOverall)))
    expect(await a.provider.days(report(), '2026-12-01', '2026-12-02')).toEqual([
      { day: '2026-12-01', value: 10 },
      { day: '2026-12-02', value: 12 }
    ])
    expect(await a.provider.days(report({ segment: 'Android' }), '2026-12-01', '2026-12-02')).toEqual([
      { day: '2026-12-01', value: 4 },
      { day: '2026-12-02', value: 7 }
    ])
    const noOverall = await setup((_s, res) => json(res, answer({ A: { iOS: { [t('2026-12-01')]: 6 }, Android: { [t('2026-12-01')]: 4, [t('2026-12-02')]: 7 } } })))
    expect(await noOverall.provider.days(report(), '2026-12-01', '2026-12-02')).toEqual([
      { day: '2026-12-01', value: 10 },
      { day: '2026-12-02', value: 7 }
    ])
    // Rates do not add up: a rate report with a breakdown and no $overall names its segment.
    await expect(noOverall.provider.days(report({ as: 'rate' }), '2026-12-01', '2026-12-02')).rejects.toThrow(/needs a "segment"/)
  })

  it('skips a total next to the days and keeps a rate as the percentage it is', async () => {
    const { provider } = await setup((_s, res) => json(res, answer({ Conversion: { $overall: 41.5, [t('2026-12-01')]: 40.123, [t('2026-12-02')]: 43 } })))
    expect(await provider.days(report({ as: 'rate' }), '2026-12-01', '2026-12-02')).toEqual([
      { day: '2026-12-01', value: 40.12 },
      { day: '2026-12-02', value: 43 }
    ])
  })

  it('refuses a report that is not by day', async () => {
    const weekly = await setup((_s, res) => json(res, answer({ A: { '2020-08-31T00:00:00-07:00': 9852, '2020-09-07T00:00:00-07:00': 4325 } })))
    await expect(weekly.provider.days(report(), '2020-08-31', '2020-09-12')).rejects.toThrow(/must be by day: its values are 7 days apart/)
    const hourly = await setup((_s, res) => json(res, answer({ A: { '2026-12-01T00:00:00-03:00': 1, '2026-12-01T01:00:00-03:00': 2 } })))
    await expect(hourly.provider.days(report(), '2026-12-01', '2026-12-01')).rejects.toThrow(/must be by day: it has more than one value per day/)
  })

  it('lists what the report has when a series or segment is unknown', async () => {
    const { provider } = await setup((_s, res) => json(res, answer({ A: { iOS: { [t('2026-12-01')]: 1 } }, B: { [t('2026-12-01')]: 2 } })))
    const unknownSeries = await provider.days(report({ series: 'C' }), '2026-12-01', '2026-12-01').catch((e: unknown) => e)
    expect(unknownSeries).toBeInstanceOf(MetricResponseError)
    expect((unknownSeries as Error).message).toBe('The report has no series "C"; it has "A", "B"')
    await expect(provider.days(report({ segment: 'Web' }), '2026-12-01', '2026-12-01')).rejects.toThrow('The report has no segment "Web"; it has "iOS"')
    await expect(provider.days(report({ series: 'B', segment: 'iOS' }), '2026-12-01', '2026-12-01')).rejects.toThrow(/has no breakdown/)
  })

  it('caps the names it lists', async () => {
    const many = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`S${i}`, { '2026-12-01': i }]))
    const { provider } = await setup((_s, res) => json(res, answer(many)))
    await expect(provider.days(report({ series: 'nope' }), '2026-12-01', '2026-12-01')).rejects.toThrow(/"S9" and 4 more$/)
  })

  it('reads no days from a report without series, and refuses an answer without series or with a deeper split', async () => {
    const empty = await setup((_s, res) => json(res, answer({})))
    expect(await empty.provider.days(report(), '2026-12-01', '2026-12-01')).toEqual([])
    const none = await setup((_s, res) => json(res, { computed_at: 'x' }))
    await expect(none.provider.days(report(), '2026-12-01', '2026-12-01')).rejects.toThrow(/without series/)
    const deep = await setup((_s, res) => json(res, answer({ A: { iOS: { 'v1.0': { '2026-12-01': 1 } } } })))
    await expect(deep.provider.days(report({ segment: 'iOS' }), '2026-12-01', '2026-12-01')).rejects.toThrow(/more than one breakdown/)
    const text = await setup((_s, res) => json(res, answer({ A: { '2026-12-01': 'many' } })))
    await expect(text.provider.days(report(), '2026-12-01', '2026-12-01')).rejects.toThrow(/not a number/)
  })

  it('stops on a rate limit like the other reads', async () => {
    const { provider } = await setup((_s, res) => json(res, {}, 429, { 'Retry-After': '30' }))
    await expect(provider.days(report(), '2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(MetricRateLimitError)
  })
})

describe('MixpanelMetricProvider person ids for other sources', () => {
  const source: UserSourceSpec = { type: 'mixpanel.user', connection: 'mp' }
  const from = Date.parse('2026-12-01T00:00:00Z')
  const to = from + 86_400_000
  const sec = (ms: number) => Math.floor(ms / 1000)
  const stream = (events: { event: string; at: number; props?: Record<string, unknown> }[]) => ({ results: { events: events.map((e) => ({ event: e.event, properties: { time: sec(e.at), ...e.props } })) } })

  it('takes the whole value from the profile, $distinct_id included, at no extra request', async () => {
    const long = `c-${'9'.repeat(250)}`
    const { server, provider } = await setup((seen, res) =>
      json(res, seen.path === '/api/query/engage' ? { results: [{ $distinct_id: 'device-1', $properties: { customer_id: long, crm_number: 42, flag: true } }] } : stream([{ event: 'Payment Started', at: from + 1000, props: { customer_id: 'from-event' } }]))
    )
    const out = await provider.person(source, 'device-1', from, to, ['customer_id', 'crm_number', '$distinct_id', 'flag', 'absent'])
    expect(out.keep).toEqual({
      ids: { customer_id: { value: long, from: 'profile' }, crm_number: { value: '42', from: 'profile' }, $distinct_id: { value: 'device-1', from: 'profile' } },
      profileRead: true
    })
    expect(server.seen).toHaveLength(2)
  })

  it('falls back to the newest event of the range that carries the property', async () => {
    const { provider } = await setup((seen, res) =>
      json(
        res,
        seen.path === '/api/query/engage'
          ? { results: [{ $distinct_id: 'device-1', $properties: { plan: 'pro' } }] }
          : stream([
              { event: 'Payment Started', at: from + 1000, props: { account_uuid: 'uuid-old' } },
              { event: 'Payment Confirmed', at: from + 5000, props: { account_uuid: 'uuid-new' } },
              { event: 'App Opened', at: from + 9000 },
              // Outside the range: never used, even when newer.
              { event: 'Later', at: to + 60_000, props: { account_uuid: 'uuid-outside' } }
            ])
      )
    )
    const out = await provider.person(source, 'device-1', from, to, ['account_uuid'])
    expect(out.keep).toEqual({ ids: { account_uuid: { value: 'uuid-new', from: 'event', event: 'Payment Confirmed' } }, profileRead: true })
  })

  it('says the profile was not read, and still takes the ids of the events', async () => {
    const broken = await setup((seen, res) => (seen.path === '/api/query/engage' ? json(res, {}, 500) : json(res, stream([{ event: 'Payment Started', at: from + 1000, props: { account_uuid: 'uuid-1' } }]))))
    expect((await broken.provider.person(source, 'u', from, to, ['account_uuid', 'customer_id'])).keep).toEqual({ ids: { account_uuid: { value: 'uuid-1', from: 'event', event: 'Payment Started' } }, profileRead: false })
    const empty = await setup((seen, res) => json(res, seen.path === '/api/query/engage' ? { results: [] } : stream([])))
    expect((await empty.provider.person(source, 'u', from, to, ['customer_id'])).keep).toEqual({ ids: {}, profileRead: true })
    expect((await empty.provider.person(source, 'u', from, to)).keep).toBeUndefined()
  })
})
