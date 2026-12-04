import { describe, expect, it } from 'vitest'
import type { MetricQuery } from '@workhub/core'
import { DemoMetricProvider } from '../src/metrics-demo'

const event: MetricQuery = { type: 'mixpanel.event', event: 'Order Placed', count: 'total' }
const funnel: MetricQuery = { type: 'mixpanel.funnel', funnelId: '1' }

describe('DemoMetricProvider', () => {
  it('is deterministic, covers every day of the range and differs between queries', async () => {
    const demo = new DemoMetricProvider()
    const a = await demo.days(event, '2026-11-01', '2026-12-02')
    expect(a).toHaveLength(32)
    expect(await demo.days(event, '2026-11-01', '2026-12-02')).toEqual(a)
    expect(await demo.days({ ...event, event: 'Other' } as MetricQuery, '2026-11-01', '2026-12-02')).not.toEqual(a)
    // A shorter range is a slice of the longer one.
    expect(await demo.days(event, '2026-12-01', '2026-12-02')).toEqual(a.slice(-2))
    expect(a.every((d) => Number.isInteger(d.value) && d.value > 0)).toBe(true)
  })

  it('has a weekday shape: weekends are quieter', async () => {
    const days = await new DemoMetricProvider().days(event, '2026-11-02', '2026-11-29')
    const dow = (d: string) => new Date(`${d}T12:00:00`).getDay()
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
    const weekend = mean(days.filter((d) => [0, 6].includes(dow(d.day))).map((d) => d.value))
    const weekday = mean(days.filter((d) => ![0, 6].includes(dow(d.day))).map((d) => d.value))
    expect(weekend).toBeLessThan(weekday)
  })

  it('returns a rate with a base for a funnel, and tests ok', async () => {
    const demo = new DemoMetricProvider()
    const days = await demo.days(funnel, '2026-11-20', '2026-12-02')
    for (const d of days) {
      expect(d.value).toBeGreaterThanOrEqual(0)
      expect(d.value).toBeLessThanOrEqual(100)
      expect(d.base).toBeGreaterThan(0)
    }
    expect(await demo.test()).toEqual({ ok: true, account: 'demo' })
  })
})

describe('DemoMetricProvider insight', () => {
  const demo = new DemoMetricProvider()
  const last = (s: { days: { day: string; value: number }[] }) => s.days[s.days.length - 1]!.value
  const typical = (s: { days: { day: string; value: number }[] }) => s.days.slice(0, -1).reduce((a, d) => a + d.value, 0) / (s.days.length - 1)

  it('is deterministic and drops one segment of every split on the day looked into', async () => {
    const a = await demo.breakdowns(event, ['$os', 'app_version', 'service.name', 'plan'], '2026-11-25', '2026-12-02')
    expect(await demo.breakdowns(event, ['$os', 'app_version', 'service.name', 'plan'], '2026-11-25', '2026-12-02')).toEqual(a)
    expect(a.map((b) => b.segments.map((s) => s.segment))).toEqual([
      ['iOS', 'Android', 'Web'],
      ['2.4.0', '2.3.1', '2.2.0'],
      ['checkout-api', 'catalog-service', 'notifier-worker'],
      ['a', 'b', 'c']
    ])
    for (const b of a) {
      // The weekday shape moves every segment alike; the story is the one that moved against the others.
      const raw = b.segments.map((s) => last(s) / typical(s))
      const mid = [...raw].sort((x, y) => x - y)[1]!
      const ratios = raw.map((r) => r / mid)
      expect(ratios.filter((r) => r < 0.75)).toHaveLength(1)
      expect(ratios.filter((r) => r > 0.85)).toHaveLength(2)
      for (const s of b.segments) expect(s.days).toHaveLength(8)
    }
    expect(demo.breakdownRequests()).toBe(1)
  })

  it("drops a funnel's third step", async () => {
    const [b] = await demo.breakdowns(funnel, [], '2026-11-25', '2026-12-02')
    expect(b!.by).toBe('$steps')
    expect(b!.kind).toBe('rate')
    expect(b!.segments.map((s) => s.segment)).toEqual(['2. Product Viewed', '3. Cart Updated', '4. Checkout Completed'])
    const ratios = b!.segments.map((s) => last(s) / typical(s))
    expect(ratios[1]).toBeLessThan(0.7)
    expect(ratios[0]).toBeGreaterThan(0.9)
    expect(ratios[2]).toBeGreaterThan(0.9)
  })

  it('gives a campaign platforms and failure reasons, one of which spikes', async () => {
    const campaign: MetricQuery = { type: 'moengage.campaign', campaignId: 'c1', stat: 'Delivered', count: 'total' }
    const out = await demo.breakdowns(campaign, [], '2026-11-25', '2026-12-02')
    expect(out.map((b) => b.by)).toEqual(['$platforms', '$failures'])
    expect(out[0]!.segments.map((s) => s.segment)).toEqual(['android', 'ios', 'web'])
    expect(out[1]!.segments.map((s) => s.segment)).toEqual(['token_expired', 'rate_limited', 'invalid_device'])
    const spike = out[1]!.segments.find((s) => s.segment === 'rate_limited')!
    expect(last(spike) / typical(spike)).toBeGreaterThan(2.5)
  })

  it('has log groups with a spike and twelve people', async () => {
    const source = { id: 'api', label: 'API', connection: 'x', index: 'i', query: '*', timeField: '@timestamp', messageField: 'message', groupField: 'error.type', userField: 'user.id' }
    const out = await demo.logDays(source, '2026-11-25', '2026-12-02', '2026-12-02')
    expect(await demo.logDays(source, '2026-11-25', '2026-12-02', '2026-12-02')).toEqual(out)
    expect(out.total).toHaveLength(8)
    expect(out.groups.map((g) => g.segment)).toEqual(['TimeoutError', 'PaymentDeclined', 'NullReferenceError'])
    expect(last(out.groups[0]!) / typical(out.groups[0]!)).toBeGreaterThan(2.5)
    expect(out.people.map((p) => p.id)).toEqual(Array.from({ length: 12 }, (_, i) => `user-${1001 + i}`))
    const bare = await demo.logDays({ ...source, groupField: undefined, userField: undefined }, '2026-11-25', '2026-12-02', '2026-12-02')
    expect(bare.groups).toEqual([])
    expect(bare.people).toEqual([])
  })

  it('tells a deterministic story per person inside the range, and not found for unknown ids', async () => {
    const from = Date.parse('2026-12-01T00:00:00Z')
    const to = Date.parse('2026-12-02T00:00:00Z')
    const mp = { type: 'mixpanel.user' as const, connection: 'x' }
    const a = await demo.person(mp, 'user-1001', from, to)
    expect(await demo.person(mp, 'user-1001', from, to)).toEqual(a)
    expect((await demo.person(mp, 'user-1002', from, to)).profile).not.toEqual(a.profile)
    expect(a.events.every((e) => e.at >= from && e.at <= to)).toBe(true)
    expect(a.events.map((e) => e.at)).toEqual([...a.events.map((e) => e.at)].sort((x, y) => y - x))
    expect(a.events[0]).toMatchObject({ title: 'Payment Error', level: 'error' })
    expect(a.events.map((e) => e.title)).toEqual(expect.arrayContaining(['App Open', 'Screen Viewed', 'Checkout Started', 'Push Received']))
    expect(await demo.person(mp, 'unknown-9', from, to)).toEqual({ events: [], truncated: false, notFound: true })
    const moe = await demo.person({ type: 'moengage.user', connection: 'x' }, 'user-1001', from, to)
    expect(moe.events).toEqual([])
    expect(Object.keys(moe.profile!)).toEqual(['plan', 'platform', 'push_opt_in', 'last_seen'])
    const source = { id: 'api', label: 'API', connection: 'x', index: 'i', query: '*', timeField: '@timestamp', messageField: 'message', userField: 'user.id' }
    const docs = await demo.logPerson(source, 'user-1001', from, to)
    expect(docs.events[0]).toMatchObject({ level: 'error' })
    expect(docs.events.every((e) => e.at >= from && e.at <= to)).toBe(true)
    expect((await demo.logPerson(source, 'unknown-1', from, to)).notFound).toBe(true)
  })
})

describe('DemoMetricProvider people funnels', () => {
  const steps = [{ event: 'Signed Up' }, { event: 'Cart Opened' }, { event: 'Order Placed' }]

  it('is deterministic, grows with the days asked and keeps a stable share between steps', async () => {
    const demo = new DemoMetricProvider()
    const week = await demo.peopleFunnel(steps, '2026-11-26', '2026-12-02', 7)
    expect(await demo.peopleFunnel(steps, '2026-11-26', '2026-12-02', 7)).toEqual(week)
    expect(week.steps.map((s) => s.name)).toEqual(['Signed Up', 'Cart Opened', 'Order Placed'])
    const month = await demo.peopleFunnel(steps, '2026-11-03', '2026-12-02', 7)
    const day = await demo.peopleFunnel(steps, '2026-12-02', '2026-12-02', 7)
    expect(month.steps[0]!.count).toBeGreaterThan(week.steps[0]!.count)
    expect(week.steps[0]!.count).toBeGreaterThan(day.steps[0]!.count)
    for (const read of [day, week, month]) for (let i = 1; i < 3; i++) expect(read.steps[i]!.count / read.steps[i - 1]!.count).toBeGreaterThanOrEqual(0.3)
    for (let i = 1; i < 3; i++) expect(week.steps[i]!.count / week.steps[i - 1]!.count).toBeLessThanOrEqual(0.9)
  })

  it('has a saved report of four steps with a name and no link', async () => {
    const saved = await new DemoMetricProvider().savedFunnel('1001')
    expect(saved.steps).toHaveLength(4)
    expect(saved.name).toBeTruthy()
    expect(saved.url).toBeUndefined()
    expect(await new DemoMetricProvider().savedFunnel('1001')).toEqual(saved)
  })
})
