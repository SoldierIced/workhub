import { addDays, MetricConnectionError, MetricRateLimitError, MetricResponseError, metricHistoryKey, parseMetricsDocument } from '@workhub/core'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { METRIC_BUDGETS, metricErrorOf } from '../src/main/metrics-service'
import { doc, event, FakeProvider, MIN, mixpanel, moengage, rig, TODAY } from './metrics-main-fixtures'

const HOUR = 60 * MIN
const DAY = 24 * HOUR

describe('MetricsService.read', () => {
  it('asks the source for 45 days on the first read and stores them', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(1)
    expect(r.provider.calls[0]).toMatchObject({ fromDay: addDays(TODAY, -44), toDay: TODAY })
    const view = await r.service.view('work')
    // The screen gets every stored day (up to 90): the 45 imported.
    expect(view.metrics[0]!.days).toHaveLength(45)
    expect(view.metrics[0]).toMatchObject({ today: 10, yesterday: 10, connectionName: 'Analytics', provider: 'mixpanel' })
    // The row says where its unbroken run of reads starts: a day from there on without a value had none.
    expect(view.metrics[0]!.readFrom).toBe(addDays(TODAY, -44))
    expect(r.changed).toEqual(['work'])
  })

  it('does not ask again inside the connection refresh interval, and asks again after it', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    r.clock.advance(59 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(1)
    r.clock.advance(2 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
  })

  it('honours the refreshMinutes of the connection', async () => {
    const r = rig({ connections: [mixpanel({ settings: { username: 'svc', projectId: '1', refreshMinutes: '15' } })], text: doc(event('a')) })
    await r.service.read('work')
    r.clock.advance(16 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
  })

  it('asks only for the days that are not final: settled days are never asked again', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    r.clock.advance(DAY * 10)
    await r.service.read('work')
    // The first read left days up to TODAY - 4 final (counts settle 3 days after they end).
    expect(r.provider.calls[1]).toMatchObject({ fromDay: addDays(TODAY, -3), toDay: addDays(TODAY, 10) })
    r.clock.advance(DAY * 10)
    await r.service.read('work')
    expect(r.provider.calls[2]).toMatchObject({ fromDay: addDays(TODAY, 7), toDay: addDays(TODAY, 20) })
    // What was read before is still stored.
    const view = await r.service.view('work')
    expect(view.metrics[0]!.days.length).toBe(65)
  })

  it('a forced read waits 5 minutes, not the refresh interval', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    r.clock.advance(3 * MIN)
    await r.service.read('work', { force: true })
    expect(r.provider.calls).toHaveLength(1)
    r.clock.advance(3 * MIN)
    await r.service.read('work', { force: true })
    expect(r.provider.calls).toHaveLength(2)
    r.clock.advance(3 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
  })

  it('refresh forces and returns the view', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    r.clock.advance(6 * MIN)
    const view = await r.service.refresh('work')
    expect(r.provider.calls).toHaveLength(2)
    expect(view.metrics).toHaveLength(1)
  })

  it('reads one history once at a time, shared by profiles and by metrics with the same query', async () => {
    const r = rig({ profiles: ['work', 'home'], text: doc(event('a'), { ...event('b'), query: event('a').query }) })
    r.sets.put('home', doc(event('a')))
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const original = r.provider.days.bind(r.provider)
    r.provider.days = async (...args) => {
      await gate
      return original(...args)
    }
    const one = r.service.read('work')
    const two = r.service.read('home')
    await new Promise((resolve) => setTimeout(resolve, 5))
    release()
    await Promise.all([one, two])
    expect(r.provider.calls).toHaveLength(1)
    expect(r.changed.sort()).toEqual(['home', 'work'])
  })

  it('starts a new history when the endpoint or the secret changes', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    r.config.connections = [mixpanel({ endpoint: 'https://eu.example.test' })]
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
    expect(r.provider.calls[1]!.fromDay).toBe(addDays(TODAY, -44))
    r.secrets['connection/analytics'] = 'tok-new'
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(3)
    expect(r.provider.calls[2]!.fromDay).toBe(addDays(TODAY, -44))
    expect(r.history.rows.size).toBe(3)
  })

  it('keeps no connection detail or query text in the history keys', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    const parsed = (parseMetricsDocument(JSON.parse(doc(event('a')))) as { ok: true; document: { metrics: { query: unknown }[] } }).document
    const [key] = [...r.history.rows.keys()]
    const [scope, metric] = key!.split('|')
    expect(scope).toMatch(/^[0-9a-f]{64}$/)
    expect(metric).toBe(createHash('sha256').update(metricHistoryKey(parsed.metrics[0]!.query as never)).digest('hex'))
    expect(key).not.toContain('tok-a')
    expect(key).not.toContain('analytics')
  })

  it('skips profiles with Health off and ratios', async () => {
    const r = rig({ text: doc(event('a'), event('b'), { id: 'r', label: 'R', query: { type: 'ratio', numerator: 'a', denominator: 'b' } }) })
    r.enabled.delete('work')
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(0)
    r.enabled.add('work')
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
  })

  it('reads an elastic.count metric through an Elastic health connection every 30 minutes', async () => {
    const r = rig({ text: doc({ id: 'o', label: 'O', connection: 'es', query: { type: 'elastic.count', index: 'orders-*' } }) })
    await r.service.read('work')
    r.clock.advance(31 * MIN)
    await r.service.read('work')
    expect(r.providers.get('elastic-apm')!.calls).toHaveLength(2)
  })
})

describe('metric errors as codes', () => {
  const rowOf = async (r: ReturnType<typeof rig>) => (await r.service.view('work')).metrics[0]!

  it('says why a connection cannot be used', async () => {
    const missing = rig({ text: doc(event('a', 'gone')) })
    await missing.service.read('work')
    expect((await rowOf(missing)).error).toEqual({ code: 'noConnection' })
    const mismatch = rig({ text: doc(event('a', 'es')) })
    expect((await rowOf(mismatch)).error).toEqual({ code: 'providerMismatch' })
    const incomplete = rig({ text: doc(event('a')), build: () => ({ missing: 'incomplete', detail: 'secret' }) })
    await incomplete.service.read('work')
    expect((await rowOf(incomplete)).error).toEqual({ code: 'incomplete', detail: 'secret' })
    expect(missing.provider.calls).toHaveLength(0)
  })

  it('maps provider failures', () => {
    expect(metricErrorOf(new MetricConnectionError('refused', 'auth'))).toEqual({ code: 'auth', detail: 'refused' })
    expect(metricErrorOf(new MetricRateLimitError('slow down'))).toEqual({ code: 'rateLimited', detail: 'slow down' })
    expect(metricErrorOf(new MetricConnectionError('no route'))).toEqual({ code: 'unreachable', detail: 'no route' })
    expect(metricErrorOf(new MetricResponseError('unknown event'))).toEqual({ code: 'badResponse', detail: 'unknown event' })
    expect(metricErrorOf(new Error('boom'))).toEqual({ code: 'failed', detail: 'boom' })
    expect(metricErrorOf(new Error('x'.repeat(500))).detail).toHaveLength(200)
  })

  it('never lets the secret reach the shown text', async () => {
    const r = rig({ text: doc(event('a')) })
    r.provider.failWith = () => new Error('bad token tok-a in request')
    await r.service.read('work')
    const row = await rowOf(r)
    expect(row.error).toEqual({ code: 'failed', detail: 'bad token *** in request' })
  })
})

describe('back-off', () => {
  it('waits 5 minutes after a failure, doubling up to 2 hours, and keeps the error while it waits', async () => {
    const r = rig({ text: doc(event('a')) })
    r.provider.failWith = () => new MetricConnectionError('down')
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(1)
    let row = (await r.service.view('work')).metrics[0]!
    expect(row).toMatchObject({ error: { code: 'unreachable', detail: 'down' }, stale: 'backoff' })
    r.clock.advance(4 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(1)
    r.clock.advance(2 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
    // Second failure: 10 minutes.
    r.clock.advance(9 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
    r.clock.advance(2 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(3)
    // Many failures: never more than 2 hours.
    for (let i = 0; i < 8; i++) {
      r.clock.advance(2 * HOUR + MIN)
      await r.service.read('work')
    }
    const before = r.provider.calls.length
    r.clock.advance(2 * HOUR + MIN)
    await r.service.read('work')
    expect(r.provider.calls.length).toBe(before + 1)
    row = (await r.service.view('work')).metrics[0]!
    expect(row.stale).toBe('backoff')
  })

  it('reads now when the user asks (Refresh), despite the back-off of a failed read, but never despite a rate limit', async () => {
    const r = rig({ text: doc(event('a')) })
    r.provider.failWith = () => new MetricConnectionError('bad answer')
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(1)
    r.clock.advance(1 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(1)
    r.provider.failWith = null
    await r.service.read('work', { force: true })
    expect(r.provider.calls).toHaveLength(2)
    expect((await r.service.view('work')).metrics[0]!.error).toBeUndefined()

    const limited = rig({ text: doc(event('a')) })
    limited.provider.failWith = () => new MetricRateLimitError('slow', 20 * MIN)
    await limited.service.read('work')
    limited.clock.advance(1 * MIN)
    await limited.service.read('work', { force: true })
    expect(limited.provider.calls).toHaveLength(1)
  })

  it('clears the error after a good read, and keeps stored values while failing', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    r.clock.advance(2 * HOUR)
    r.provider.failWith = () => new MetricConnectionError('refused', 'auth')
    await r.service.read('work')
    const failed = (await r.service.view('work')).metrics[0]!
    expect(failed.error?.code).toBe('auth')
    expect(failed.days).toHaveLength(45)
    expect(failed.fetchedAt).toBeLessThan(r.clock.now)
    r.provider.failWith = null
    r.clock.advance(10 * MIN)
    await r.service.read('work')
    const ok = (await r.service.view('work')).metrics[0]!
    expect(ok.error).toBeUndefined()
    expect(ok.stale).toBeUndefined()
  })

  it('waits the Retry-After of a rate limit, an hour without one', async () => {
    const r = rig({ text: doc(event('a')) })
    r.provider.failWith = () => new MetricRateLimitError('slow', 20 * MIN)
    await r.service.read('work')
    expect((await r.service.view('work')).metrics[0]).toMatchObject({ error: { code: 'rateLimited' }, stale: 'backoff' })
    r.clock.advance(19 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(1)
    r.clock.advance(2 * MIN)
    r.provider.failWith = () => new MetricRateLimitError('slow')
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
    r.clock.advance(59 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
    r.clock.advance(2 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(3)
  })
})

describe('budget', () => {
  const many = (n: number) => doc(...Array.from({ length: n }, (_, i) => event(`m${i}`)))

  it('never asks a Mixpanel connection more than 50 queries in any rolling hour (100 metrics, simulated hours)', async () => {
    const r = rig({ connections: [mixpanel({ settings: { username: 'svc', projectId: '1', refreshMinutes: '15' } })], text: many(100) })
    for (let step = 0; step < 36; step++) {
      await r.service.read('work')
      r.clock.advance(5 * MIN)
    }
    const times = r.provider.calls.map((c) => c.at)
    expect(times.length).toBeGreaterThan(50)
    for (const t of times) expect(times.filter((x) => x > t - HOUR && x <= t).length).toBeLessThanOrEqual(METRIC_BUDGETS['mixpanel']!.perHour)
    expect(METRIC_BUDGETS['mixpanel']!.perHour).toBe(50)
  })

  it('marks a metric left out as stale budget and reads the one read longest ago first next round', async () => {
    const r = rig({ connections: [mixpanel({ settings: { username: 'svc', projectId: '1', refreshMinutes: '15' } })], text: many(50) })
    await r.service.read('work')
    // The scheduled reads take 40 of the 50 an hour: 10 stay for what the user opens by hand.
    expect(r.provider.calls).toHaveLength(40)
    const view = await r.service.view('work')
    expect(view.metrics.filter((m) => m.stale === 'budget')).toHaveLength(10)
    expect(view.metrics.filter((m) => m.stale === 'budget').every((m) => m.fetchedAt === undefined)).toBe(true)
    const left = new Set(view.metrics.filter((m) => m.stale === 'budget').map((m) => m.id))
    // An hour later the budget is back and all 50 are due: the ten never read go first, the ten read last wait.
    r.clock.advance(HOUR + MIN)
    await r.service.read('work')
    const next = r.provider.calls.slice(40, 50).map((c) => (c.query as { event: string }).event)
    expect(new Set(next.map((e) => e.replace('Event ', '')))).toEqual(left)
    const after = (await r.service.view('work')).metrics.filter((m) => m.stale === 'budget')
    expect(after).toHaveLength(10)
    expect(after.some((m) => left.has(m.id))).toBe(false)
  })

  it('counts a failed query against the budget and budgets each connection apart', async () => {
    const r = rig({ connections: [mixpanel({ settings: { username: 'svc', projectId: '1', refreshMinutes: '15' } }), moengage()], text: many(55) })
    r.provider.failWith = () => new MetricConnectionError('down')
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(METRIC_BUDGETS['mixpanel']!.perHour - METRIC_BUDGETS['mixpanel']!.kept)
    const m = rig({ text: doc({ id: 'c', label: 'C', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'x', stat: 'sent' } }) })
    await m.service.read('work')
    expect(m.providers.get('moengage')!.calls).toHaveLength(1)
  })

  it('runs at most 3 queries at once on a Mixpanel connection', async () => {
    const r = rig({ text: many(10) })
    let running = 0
    let peak = 0
    const original = r.provider.days.bind(r.provider)
    r.provider.days = async (...args) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((resolve) => setTimeout(resolve, 3))
      running--
      return original(...args)
    }
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(10)
    expect(peak).toBe(3)
  })
})

describe('requests per read and days per read', () => {
  const perDay = (r: ReturnType<typeof rig>) => {
    r.provider.maxDays = 14
    r.provider.requests = (_q, from, to) => {
      let n = 0
      for (let d = from; d <= to; d = addDays(d, 1)) n++
      return n
    }
  }
  const many = (n: number) => doc(...Array.from({ length: n }, (_, i) => event(`m${i}`)))

  it('asks for at most maxDays on the first read and charges the requests it takes', async () => {
    const r = rig({ text: many(1) })
    perDay(r)
    await r.service.read('work')
    expect(r.provider.calls[0]).toMatchObject({ fromDay: addDays(TODAY, -13), toDay: TODAY })
  })

  it('leaves a read that does not fit in the rest of the hour as stale budget, and never splits it', async () => {
    const r = rig({ connections: [moengage()], text: JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, label: `c${i}`, connection: 'engage', query: { type: 'moengage.campaign', campaignId: `x${i}`, stat: 'sent' } })) }) })
    const p = new FakeProvider('moengage', r.clock)
    r.providers.set('moengage', p)
    p.maxDays = 14
    p.requests = () => 14
    await r.service.read('work')
    // 100 requests an hour, 20 of them kept for reads by hand: five reads of 14 fit (70), the other four are left out.
    expect(p.calls).toHaveLength(5)
    expect((await r.service.view('work')).metrics.filter((m) => m.stale === 'budget')).toHaveLength(4)
    r.clock.advance(HOUR + MIN)
    await r.service.read('work')
    expect(p.calls.length).toBeGreaterThan(5)
  })
})

describe('demo', () => {
  it('reads every metric from the demo provider with no connection and no budget', async () => {
    const r = rig({ demo: true, connections: [] })
    await r.service.read('work')
    const view = await r.service.view('work')
    expect(view.demo).toBe(true)
    expect(view.metrics.map((m) => m.id)).toEqual(['demo.signups', 'demo.funnel', 'demo.push', 'demo.orders', 'demo.checks', 'demo.logins', 'demo.carts', 'demo.pay-tapped', 'demo.refunds', 'demo.push-per-order', 'demo.promo'])
    expect(view.metrics.every((m) => !m.error)).toBe(true)
    expect(r.built).toHaveLength(0)
    expect(r.providers.get('demo')!.calls).toHaveLength(10)
    expect(view.metrics.at(-1)!.days.length).toBeGreaterThan(0)
    expect(await r.service.importDocument('work', doc(event('a')))).toMatchObject({ ok: false })
  })
})

describe('reads that share a request', () => {
  const many = (n: number) => doc(...Array.from({ length: n }, (_, i) => event(`m${i}`)))

  it('sends the events of one connection as one request, charged once, and stores each metric', async () => {
    const r = rig({ text: many(12) })
    r.provider.shareEvents()
    r.provider.value = (query) => Number((query as { event: string }).event.replace('Event m', '')) + 1
    await r.service.read('work')
    expect(r.provider.sharedCalls).toHaveLength(1)
    expect(r.provider.sharedCalls[0]!.queries).toHaveLength(12)
    expect(r.provider.calls).toHaveLength(0)
    const view = await r.service.view('work')
    expect(view.metrics.map((m) => m.today)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1))
    expect(view.metrics.every((m) => !m.error && !m.stale)).toBe(true)
    // One request was taken from the hour: 39 more scheduled reads still fit, the 40th does not.
    const access = r.service.insightAccess()
    const spent = (): number => {
      let n = 0
      while (access.charge(r.config.connections[0]!, 1)) n++
      return n
    }
    expect(spent()).toBe(METRIC_BUDGETS['mixpanel']!.perHour - 1)
  })

  it('splits what one request cannot take into further requests', async () => {
    const r = rig({ text: many(7) })
    r.provider.shareEvents(3)
    await r.service.read('work')
    expect(r.provider.sharedCalls.map((c) => c.queries.length)).toEqual([3, 3])
    // The seventh is alone in its request: it is read as one metric.
    expect(r.provider.calls).toHaveLength(1)
  })

  it('reads a single due metric on its own', async () => {
    const r = rig({ text: many(1) })
    r.provider.shareEvents()
    await r.service.read('work')
    expect(r.provider.sharedCalls).toHaveLength(0)
    expect(r.provider.calls).toHaveLength(1)
  })

  it('fails only the metric whose part of the answer failed', async () => {
    const r = rig({ text: many(3) })
    r.provider.shareEvents(undefined, (query) => ((query as { event: string }).event === 'Event m1' ? new MetricResponseError('no such series') : undefined))
    await r.service.read('work')
    const view = await r.service.view('work')
    expect(view.metrics.map((m) => m.error?.code)).toEqual([undefined, 'badResponse', undefined])
    expect(view.metrics[0]!.today).toBe(10)
    expect(view.metrics[2]!.today).toBe(10)
  })

  it('fails every metric of a request that could not be sent, for the price of one', async () => {
    const r = rig({ text: many(18) })
    r.provider.shareEvents()
    r.provider.failWith = () => new MetricConnectionError('down', 'unreachable')
    await r.service.read('work')
    expect(r.provider.sharedCalls).toHaveLength(1)
    const view = await r.service.view('work')
    expect(view.metrics.every((m) => m.error?.code === 'unreachable')).toBe(true)
    // Each waits its own back-off; the retry is again one request.
    r.provider.failWith = null
    r.clock.advance(6 * MIN)
    await r.service.read('work')
    expect(r.provider.sharedCalls).toHaveLength(2)
    expect((await r.service.view('work')).metrics.every((m) => !m.error)).toBe(true)
  })

  it('makes the reads of a failed request wait the same time, so they come due together', async () => {
    const r = rig({ text: many(3) })
    // One metric failed twice on its own before the others shared a request with it.
    r.provider.failWith = () => new MetricConnectionError('down', 'unreachable')
    r.sets.put('work', many(1))
    await r.service.read('work')
    r.clock.advance(6 * MIN)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(2)
    r.sets.put('work', many(3))
    r.provider.shareEvents()
    r.clock.advance(11 * MIN)
    await r.service.read('work')
    expect(r.provider.sharedCalls).toHaveLength(1)
    // All three wait the first failure's five minutes, not m0's longer wait: the next request has the three again.
    r.provider.failWith = null
    r.clock.advance(6 * MIN)
    await r.service.read('work')
    expect(r.provider.sharedCalls).toHaveLength(2)
    expect(r.provider.sharedCalls[1]!.queries).toHaveLength(3)
    expect(r.provider.calls).toHaveLength(2)
  })

  it('does not put metrics that ask for different days in one request', async () => {
    const r = rig({ text: many(2) })
    r.provider.shareEvents()
    await r.service.read('work')
    expect(r.provider.sharedCalls).toHaveLength(1)
    // A third metric joins the file: its first read imports 45 days, the others ask only for their gap.
    r.sets.put('work', many(3))
    r.clock.advance(61 * MIN)
    await r.service.read('work')
    expect(r.provider.sharedCalls).toHaveLength(2)
    expect(r.provider.sharedCalls[1]!.queries).toHaveLength(2)
    expect(r.provider.calls).toHaveLength(1)
    expect(r.provider.calls[0]).toMatchObject({ fromDay: addDays(TODAY, -44) })
  })
})

describe('what the scheduled reads leave for reads by hand', () => {
  const many = (n: number) => doc(...Array.from({ length: n }, (_, i) => event(`m${i}`)))

  it('leaves the kept part of the hour to what the user opens, and takes none of it on Refresh', async () => {
    const { perHour, kept } = METRIC_BUDGETS['mixpanel']!
    const r = rig({ text: many(perHour + 5) })
    await r.service.read('work', { force: true })
    expect(r.provider.calls).toHaveLength(perHour - kept)
    const access = r.service.insightAccess()
    // What a day, a person or a people funnel asks for still fits: exactly the part kept.
    for (let i = 0; i < kept; i++) expect(access.charge(r.config.connections[0]!, 1)).toBe(true)
    expect(access.charge(r.config.connections[0]!, 1)).toBe(false)
  })

  it('counts reads by hand in the hour the scheduled reads see', async () => {
    const { perHour, kept } = METRIC_BUDGETS['mixpanel']!
    const r = rig({ text: many(perHour) })
    const access = r.service.insightAccess()
    for (let i = 0; i < 15; i++) access.charge(r.config.connections[0]!, 1)
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(perHour - kept - 15)
  })
})

describe('a dashboard chart with its own period', () => {
  const chartFile = doc({ id: 'c', label: 'Chart', connection: 'engage', query: { type: 'moengage.chart', dashboardId: 'a'.repeat(24), chartId: 'b'.repeat(24), series: 'A' } })

  it('does not tell the screen its days without a value are zeros, nor scores them as such', async () => {
    const r = rig({ text: chartFile, connections: [mixpanel(), moengage()] })
    const engage = new FakeProvider('moengage', r.clock)
    r.providers.set('moengage', engage)
    // The chart covers the last three days only; the reader asked for 45.
    engage.value = (_q, day) => (day >= addDays(TODAY, -2) ? 20 : undefined)
    await r.service.read('work')
    const row = (await r.service.view('work')).metrics[0]!
    expect(row.days.map((d) => d.day)).toEqual([addDays(TODAY, -2), addDays(TODAY, -1), TODAY])
    // No `readFrom`: the screen fills a count's missing days with 0 only from that day on.
    expect(row.readFrom).toBeUndefined()
    expect(row.yesterday).toBe(20)
  })
})

describe('reads the user waits for', () => {
  it('are not held back by a round of background reads that takes every place', async () => {
    const r = rig({ text: doc(...Array.from({ length: 6 }, (_, i) => event(`m${i}`))) })
    const releases: (() => void)[] = []
    const original = r.provider.days.bind(r.provider)
    r.provider.days = async (...args) => {
      await new Promise<void>((resolve) => releases.push(resolve))
      return original(...args)
    }
    const round = r.service.read('work')
    await new Promise((res) => setTimeout(res, 0))
    // The three places of the connection are taken by background reads.
    expect(releases).toHaveLength(3)
    let ran = false
    await r.service.insightAccess().limited(r.config.connections[0]!, async () => {
      ran = true
    })
    expect(ran).toBe(true)
    while (releases.length) releases.shift()!()
    for (let i = 0; i < 10 && releases.length === 0; i++) await new Promise((res) => setTimeout(res, 0))
    while (releases.length) releases.shift()!()
    await round
  })
})
