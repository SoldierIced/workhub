// Looking into a metric's day and into one person: what is asked of each source, what it costs of
// the hourly budget, what is kept in memory, and how a source that fails or is missing is shown.
import { addDays, MetricConnectionError, MetricRateLimitError, type LogSourceSpec, type MetricBreakdown, type MetricQuery, type UserSourceSpec } from '@workhub/core'
import { describe, expect, it } from 'vitest'
import { DAY_DETAIL_CACHE_MS, MetricsInsight } from '../src/main/metrics-insight'
import { METRIC_BUDGETS } from '../src/main/metrics-service'
import { doc, event, FakeProvider, MIN, rig, TODAY, type Rig } from './metrics-main-fixtures'

const DAY = addDays(TODAY, -1)
const series = (values: Record<string, number>) => Object.entries(values).map(([day, value]) => ({ day, value }))
/** A week at 100 and the day at `onDay`. */
const week = (onDay: number) => series(Object.fromEntries([...Array.from({ length: 7 }, (_, i) => [addDays(DAY, -(i + 1)), 100]), [DAY, onDay]]))

const logs: LogSourceSpec = { id: 'backend', label: 'Backend errors', connection: 'es', index: 'logs-*', query: 'log.level:error', timeField: '@timestamp', messageField: 'message', groupField: 'error.type', userField: 'user.id' }
const userEvents: UserSourceSpec = { type: 'mixpanel.user', connection: 'analytics' }
const userProfile: UserSourceSpec = { type: 'moengage.user', connection: 'engage', label: 'Campaign profile' }

function setup(text: string) {
  const r = rig({ text })
  const insight = new MetricsInsight(r.service.insightAccess())
  const mixpanel = r.providers.get('mixpanel') ?? r.provider
  const asked: { by: readonly string[]; fromDay: string; toDay: string }[] = []
  mixpanel.breakdowns = async (_q: MetricQuery, by: readonly string[], fromDay: string, toDay: string): Promise<MetricBreakdown[]> => {
    asked.push({ by, fromDay, toDay })
    return by.map((b) => ({ by: b, kind: 'count', segments: [{ segment: 'iOS', days: week(40) }, { segment: 'Android', days: week(100) }], truncated: false }))
  }
  mixpanel.breakdownRequests = (_q, by) => by.length
  return { r, insight, mixpanel, asked }
}
/** The fake provider the rig builds for a provider id, made now so a test can give it answers. */
const provider = (r: Rig, id: string): FakeProvider => {
  let p = r.providers.get(id)
  if (!p) r.providers.set(id, (p = new FakeProvider(id, r.clock)))
  return p
}

describe('looking into a day of a metric', () => {
  const file = (over: object = {}, extra: object = {}) => JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [{ ...event('a'), breakdowns: ['$os'], logs: ['backend'], ...over }, event('b')], logs: [logs], ...extra })

  it('splits the day by each property against the 7 days before it, the segment that moved first, in one read of 8 days', async () => {
    const { insight, asked } = setup(file())
    const result = await insight.dayDetail('work', 'a', DAY)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(asked).toEqual([{ by: ['$os'], fromDay: addDays(DAY, -7), toDay: DAY }])
    expect(result.detail.breakdowns).toEqual([{ by: '$os', kind: 'count', segments: [{ segment: 'iOS', value: 40, typical: 100 }, { segment: 'Android', value: 100, typical: 100 }] }])
  })

  it('reads the log source of the metric: total, groups and the people of that day', async () => {
    const { r, insight } = setup(file())
    const es = provider(r, 'elastic-apm')
    const peopleOn: string[] = []
    es.logDays = async (source, _from, _to, day) => {
      peopleOn.push(`${source.id}|${day}`)
      return { total: week(300), groups: [{ segment: 'TimeoutError', days: week(250) }], people: [{ id: 'user-1001', count: 7 }], truncated: false }
    }
    const result = await insight.dayDetail('work', 'a', DAY)
    if (!result.ok) throw new Error('not ok')
    expect(peopleOn).toEqual([`backend|${DAY}`])
    expect(result.detail.logs).toEqual([
      { id: 'backend', label: 'Backend errors', hasPeople: true, total: { segment: 'Backend errors', value: 300, typical: 100 }, groups: [{ segment: 'TimeoutError', value: 250, typical: 100 }], people: [{ id: 'user-1001', count: 7 }] }
    ])
  })

  it('answers an opened day from memory for 10 minutes, and asks again afterwards', async () => {
    const { r, insight, asked } = setup(file({ logs: undefined }))
    await insight.dayDetail('work', 'a', DAY)
    await insight.dayDetail('work', 'a', DAY)
    expect(asked).toHaveLength(1)
    r.clock.advance(DAY_DETAIL_CACHE_MS + MIN)
    await insight.dayDetail('work', 'a', DAY)
    expect(asked).toHaveLength(2)
  })

  it('asks again when the connection was pointed elsewhere, instead of answering the old project from memory', async () => {
    const { r, insight, asked } = setup(file({ logs: undefined }))
    await insight.dayDetail('work', 'a', DAY)
    r.config.connections[0] = { ...r.config.connections[0]!, settings: { username: 'svc', projectId: '999' } }
    await insight.dayDetail('work', 'a', DAY)
    expect(asked).toHaveLength(2)
  })

  it('asks again at once after a part failed, instead of keeping the failure', async () => {
    const { insight, mixpanel } = setup(file({ logs: undefined }))
    let fail = true
    const ok = mixpanel.breakdowns!
    mixpanel.breakdowns = async (...args) => {
      if (fail) throw new MetricConnectionError('down', 'unreachable')
      return ok(...args)
    }
    const first = await insight.dayDetail('work', 'a', DAY)
    expect(first.ok && first.detail.breakdowns[0]).toMatchObject({ by: '$os', error: { code: 'unreachable' }, segments: [] })
    fail = false
    const second = await insight.dayDetail('work', 'a', DAY)
    expect(second.ok && second.detail.breakdowns[0]!.segments).toHaveLength(2)
  })

  it('spends the connection hourly budget, and says so instead of asking when it is spent', async () => {
    const { r, insight, asked } = setup(file({ logs: undefined }))
    const limit = METRIC_BUDGETS['mixpanel']!.perHour
    // The daily reads of 1 metric each take 1; fill the rest of the hour with look-ups of other days.
    for (let i = 0; i < limit; i++) await insight.dayDetail('work', 'a', addDays(DAY, -i))
    expect(asked).toHaveLength(limit)
    const spent = await insight.dayDetail('work', 'a', addDays(DAY, -limit))
    expect(spent.ok && spent.detail.breakdowns[0]).toMatchObject({ stale: 'budget' })
    expect(asked).toHaveLength(limit)
    // The daily read waits for the next hour as well: they share one budget.
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(0)
  })

  it('pauses the connection when the source asks to slow down, for the look-ups and the daily reads', async () => {
    const { r, insight, mixpanel } = setup(file({ logs: undefined }))
    mixpanel.breakdowns = async () => {
      throw new MetricRateLimitError('slow down', 30 * MIN)
    }
    const first = await insight.dayDetail('work', 'a', DAY)
    expect(first.ok && first.detail.breakdowns[0]).toMatchObject({ error: { code: 'rateLimited' } })
    const again = await insight.dayDetail('work', 'a', addDays(DAY, -1))
    expect(again.ok && again.detail.breakdowns[0]).toMatchObject({ error: { code: 'rateLimited' } })
    await r.service.read('work')
    expect(r.provider.calls).toHaveLength(0)
  })

  it('shows the splits of both members of a ratio, each named', async () => {
    const text = JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [{ ...event('a'), label: 'Orders', breakdowns: ['$os'] }, { ...event('b'), label: 'Visits', breakdowns: ['$browser'] }, { id: 'r', label: 'Conversion', query: { type: 'ratio', numerator: 'a', denominator: 'b' } }] })
    const { insight } = setup(text)
    const result = await insight.dayDetail('work', 'r', DAY)
    expect(result.ok && result.detail.breakdowns.map((b) => [b.of, b.by])).toEqual([
      ['Orders', '$os'],
      ['Visits', '$browser']
    ])
  })

  it('says why a split cannot be read when the connection is missing, and offers nothing for a metric without splits', async () => {
    const { insight } = setup(file({ connection: 'gone' }))
    const result = await insight.dayDetail('work', 'a', DAY)
    expect(result.ok && result.detail.breakdowns).toEqual([{ by: '$os', kind: 'count', segments: [], error: { code: 'noConnection' } }])
    const plain = await insight.dayDetail('work', 'b', DAY)
    expect(plain.ok && plain.detail).toMatchObject({ breakdowns: [], logs: [] })
  })

  it('refuses a day that is not a day or is outside what is kept, an unknown metric and a profile without a file', async () => {
    const { insight } = setup(file())
    for (const day of ['yesterday', '2026-13-01', addDays(TODAY, 2), addDays(TODAY, -91)]) expect(await insight.dayDetail('work', 'a', day)).toEqual({ ok: false, reason: 'invalid' })
    expect(await insight.dayDetail('work', 'nope', DAY)).toEqual({ ok: false, reason: 'unknown' })
    expect(await insight.dayDetail('other', 'a', DAY)).toEqual({ ok: false, reason: 'noFile' })
  })
})

describe('looking up a person', () => {
  const file = (extra: object = { users: [userEvents, userProfile], logs: [logs] }) => JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [event('a')], ...extra })
  const HOUR = 60 * MIN

  async function people(text = file()) {
    const r = rig({ text })
    const insight = new MetricsInsight(r.service.insightAccess())
    const mixpanel = r.provider
    const asked: string[] = []
    mixpanel.person = async (source, id, fromMs, toMs) => {
      asked.push(`${source.type}|${id}|${toMs - fromMs}`)
      return { events: [{ at: r.clock.now - HOUR, title: 'Checkout Completed' }, { at: r.clock.now - 3 * HOUR, title: 'App Opened' }, { at: r.clock.now - 40 * 24 * HOUR, title: 'Too old' }], profile: { plan: 'pro' }, truncated: false }
    }
    mixpanel.personRequests = () => 2
    provider(r, 'moengage').person = async () => ({ events: [], profile: { push_opt_in: 'true' }, truncated: false })
    provider(r, 'elastic-apm').logPerson = async (_s, id) => ({ events: [{ at: r.clock.now - 2 * HOUR, title: `Payment failed for ${id}`, level: 'error' }], truncated: true })
    const view = await r.service.view('work')
    return { r, insight, asked, view }
  }

  it('lists where a person can be looked up in the Metrics view', async () => {
    const { view } = await people()
    expect(view.personSources).toEqual([
      { id: 'users:mixpanel.user:analytics', label: 'Analytics', kind: 'events', provider: 'mixpanel' },
      { id: 'users:moengage.user:engage', label: 'Campaign profile', kind: 'profile', provider: 'moengage' },
      { id: 'logs:backend', label: 'Backend errors', kind: 'logs', provider: 'elastic-apm' }
    ])
  })

  it('merges every source into one timeline, newest first, inside the range, with each source counted', async () => {
    const { insight, asked } = await people()
    const result = await insight.lookupPerson('work', '  user-1001 ', 7)
    if (!result.ok) throw new Error('not ok')
    expect(asked).toEqual([`mixpanel.user|user-1001|${7 * 24 * HOUR}`])
    expect(result.lookup.events.map((e) => [e.title, e.source])).toEqual([
      ['Checkout Completed', 'users:mixpanel.user:analytics'],
      ['Payment failed for user-1001', 'logs:backend'],
      ['App Opened', 'users:mixpanel.user:analytics']
    ])
    expect(result.lookup.sources.map((s) => [s.id, s.count, s.profile, s.truncated])).toEqual([
      ['users:mixpanel.user:analytics', 2, { plan: 'pro' }, undefined],
      ['users:moengage.user:engage', 0, { push_opt_in: 'true' }, undefined],
      ['logs:backend', 1, undefined, true]
    ])
  })

  it('keeps the sources that answered when one fails, and never stores what it found', async () => {
    const { r, insight } = await people()
    provider(r, 'moengage').person = async () => {
      throw new MetricConnectionError('refused (HTTP 401) tok-b', 'auth')
    }
    const before = JSON.stringify([...r.history.rows.entries()])
    const result = await insight.lookupPerson('work', 'user-1001', 1)
    if (!result.ok) throw new Error('not ok')
    const engage = result.lookup.sources.find((s) => s.provider === 'moengage')!
    expect(engage.error).toMatchObject({ code: 'auth' })
    expect(engage.error?.detail).not.toContain('tok-b')
    expect(result.lookup.events.length).toBeGreaterThan(0)
    expect(JSON.stringify([...r.history.rows.entries()])).toBe(before)
  })

  it('refuses an empty or odd id or range, a profile without a file, and a file that names no person source', async () => {
    const { insight } = await people()
    for (const [id, days] of [['', 7], ['   ', 7], ['a\u0000b', 7], ['x'.repeat(201), 7], ['user-1', 3], ['user-1', '7'], [42, 7]] as const) expect(await insight.lookupPerson('work', id, days)).toEqual({ ok: false, reason: 'invalid' })
    expect(await insight.lookupPerson('other', 'user-1', 7)).toEqual({ ok: false, reason: 'noFile' })
    const none = new MetricsInsight(rig({ text: file({}) }).service.insightAccess())
    expect(await none.lookupPerson('work', 'user-1', 7)).toEqual({ ok: false, reason: 'noSources' })
  })
})

describe('the metrics file: log sources, person sources and splits', () => {
  it('is checked: unknown log sources, splits on a metric that has none, repeated sources', async () => {
    const r = rig()
    const bad = JSON.stringify({
      format: 'workhub.metrics',
      version: 1,
      metrics: [{ ...event('a'), logs: ['nope'] }, { id: 'f', label: 'f', connection: 'analytics', query: { type: 'mixpanel.funnel', funnelId: '1' }, breakdowns: ['$os'] }],
      logs: [logs, logs],
      users: [userEvents, userEvents]
    })
    const result = await r.service.importDocument('work', bad)
    expect(result).toMatchObject({ ok: false, reason: 'invalid' })
    const errors = (result as { errors: string[] }).errors.join('\n')
    expect(errors).toContain('unknown log source "nope"')
    expect(errors).toContain('only a mixpanel.event or an elastic.count metric has "breakdowns"')
    expect(errors).toContain('log source "backend" is defined twice')
    expect(errors).toContain('is listed twice')
  })

  it('refuses a split name that would end the expression it goes in, and a field name with spaces', async () => {
    const r = rig()
    const quote = JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [{ ...event('a'), breakdowns: ['a"]) or 1 ("'] }] })
    expect(await r.service.importDocument('work', quote)).toMatchObject({ ok: false, reason: 'invalid' })
    const field = JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [event('a')], logs: [{ ...logs, userField: 'user id' }] })
    expect(await r.service.importDocument('work', field)).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('counts the connections named by log and user sources as used by the profile', async () => {
    const r = rig({ text: JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [event('a')], logs: [logs], users: [userProfile] }) })
    expect(r.service.usage()).toEqual([
      { connectionId: 'analytics', profileId: 'work' },
      { connectionId: 'engage', profileId: 'work' },
      { connectionId: 'es', profileId: 'work' }
    ])
  })

  it('keeps the stored days of a metric when only its splits or log sources change', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    const withMore = JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [{ ...event('a'), breakdowns: ['$os'], logs: ['backend'] }], logs: [logs] })
    expect(await r.service.importDocument('work', withMore)).toMatchObject({ ok: true })
    expect(r.forgotten).toEqual([])
    expect((await r.service.view('work')).metrics[0]!.days.length).toBeGreaterThan(0)
  })
})
