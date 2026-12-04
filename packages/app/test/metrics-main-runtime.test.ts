// What the metric reads must not forget: the hourly count, the waits a source asked for, where each
// metric was read from and the forgets still to do, across a restart of the app.
import { emptyConfig, MetricConnectionError, MetricRateLimitError, type Connection, type MetricQuery, type SecretStore, type StateStore, type WorkhubConfig } from '@workhub/core'
import { describe, expect, it } from 'vitest'
import { METRIC_BUDGETS, MetricsService, type MetricsRuntimeState } from '../src/main/metrics-service'
import { Clock, doc, event, FakeProvider, MemoryHistory, MemorySets, MIN, mixpanel, profile } from './metrics-main-fixtures'

const HOUR = 60 * MIN

/** A data folder that outlives the service: its files, its stored days, its state and its clock. */
function folder(text: string, connections: Connection[] = [mixpanel()]) {
  const clock = new Clock()
  const sets = new MemorySets()
  sets.put('work', text)
  const history = new MemoryHistory()
  const provider = new FakeProvider('mixpanel', clock)
  const config: WorkhubConfig = { ...emptyConfig(), connections, profiles: [profile('work')], activeProfileId: 'work' }
  const secrets: SecretStore = { get: async () => 'tok-a', set: async () => {}, delete: async () => {}, has: async () => true }
  let saved: MetricsRuntimeState | undefined
  const state: StateStore<MetricsRuntimeState> = { load: (fallback) => (saved ? structuredClone(saved) : fallback), save: (value) => void (saved = structuredClone(value)), flush: () => {} }
  const forgotten: string[][] = []
  const forget = { fails: false }
  /** The app starting (again) on the same folder. */
  const start = () =>
    new MetricsService({
      configuration: { current: () => config },
      secrets,
      sets,
      history,
      providerFor: () => ({ provider }),
      enabled: () => true,
      forget: (_profile, ids) => {
        if (forget.fails) throw new Error('the alert state could not be written')
        forgotten.push(ids)
      },
      changed: () => {},
      state,
      now: clock.read
    })
  return { clock, sets, provider, config, forgotten, forget, start, saved: () => saved }
}

describe('what the metric reads keep across a restart', () => {
  it('keeps the hourly count of a connection: a restart does not give the source a new hour', async () => {
    // What the scheduled reads may take of the hour.
    const limit = METRIC_BUDGETS['mixpanel']!.perHour - METRIC_BUDGETS['mixpanel']!.kept
    const f = folder(doc(...Array.from({ length: limit + 10 }, (_, i) => event(`m${i}`))))
    await f.start().read('work')
    expect(f.provider.calls).toHaveLength(limit)
    // Closed and opened ten minutes later: the ten metrics left still wait for the hour to pass.
    f.clock.advance(10 * MIN)
    const again = f.start()
    await again.read('work')
    expect(f.provider.calls).toHaveLength(limit)
    expect((await again.view('work')).metrics.filter((m) => m.stale === 'budget')).toHaveLength(10)
    f.clock.advance(51 * MIN)
    await again.read('work')
    expect(f.provider.calls.length).toBeGreaterThan(limit)
  })

  it('keeps a failed read waiting, with its error, and no secret in what is stored', async () => {
    const f = folder(doc(event('a')))
    f.provider.failWith = () => new MetricConnectionError('down with tok-a in the text')
    await f.start().read('work')
    expect(f.provider.calls).toHaveLength(1)
    f.clock.advance(2 * MIN)
    const again = f.start()
    // The wait is kept across a restart (Refresh may skip it; a scheduled read does not).
    await again.read('work')
    expect(f.provider.calls).toHaveLength(1)
    expect((await again.view('work')).metrics[0]).toMatchObject({ error: { code: 'unreachable' }, stale: 'backoff' })
    expect(JSON.stringify(f.saved())).not.toContain('tok-a')
    f.clock.advance(4 * MIN)
    await again.read('work')
    expect(f.provider.calls).toHaveLength(2)
  })

  it('pauses every metric of a connection that was told to slow down, also after a restart', async () => {
    const f = folder(doc(event('a'), event('b')))
    f.provider.value = (query: MetricQuery) => {
      if (query.type === 'mixpanel.event' && query.event === 'Event a') throw new MetricRateLimitError('slow down', 3 * HOUR)
      return 10
    }
    await f.start().read('work')
    expect(f.provider.calls).toHaveLength(2)
    // An hour later `b` is due again, but the connection is paused for three.
    f.clock.advance(61 * MIN)
    const again = f.start()
    await again.read('work')
    expect(f.provider.calls).toHaveLength(2)
    const rows = (await again.view('work')).metrics
    expect(rows.find((m) => m.id === 'a')).toMatchObject({ error: { code: 'rateLimited' }, stale: 'backoff' })
    expect(rows.find((m) => m.id === 'b')).toMatchObject({ stale: 'backoff', today: 10 })
    f.provider.value = () => 10
    f.clock.advance(2 * HOUR)
    await again.read('work')
    expect(f.provider.calls).toHaveLength(4)
    expect((await again.view('work')).metrics.every((m) => !m.error && !m.stale)).toBe(true)
  })
})

describe('a connection pointed elsewhere', () => {
  const ratio = { id: 'r', label: 'r', query: { type: 'ratio', numerator: 'a', denominator: 'b' } }

  it('makes the alert engine forget the metrics read from it, and the ratios made of them', async () => {
    const f = folder(doc(event('a'), event('b', 'other'), ratio), [mixpanel(), mixpanel({ id: 'other', secretRef: 'connection/other', settings: { username: 'svc', projectId: '2' } })])
    const service = f.start()
    await service.read('work')
    expect(f.forgotten).toEqual([])
    // The same connection id now reads another project: what `a` stored measured the old one.
    f.config.connections[0] = mixpanel({ settings: { username: 'svc', projectId: '999' } })
    f.clock.advance(61 * MIN)
    await f.start().read('work')
    expect(f.forgotten).toEqual([['a', 'r']])
    // Nothing more to forget once it is read from there.
    f.clock.advance(61 * MIN)
    await f.start().read('work')
    expect(f.forgotten).toHaveLength(1)
  })

  it('does not take a connection that cannot be used for a while for one pointed elsewhere', async () => {
    const f = folder(doc(event('a')))
    await f.start().read('work')
    const saved = f.config.connections[0]!
    f.config.connections[0] = mixpanel({ provider: 'moengage' })
    f.clock.advance(61 * MIN)
    await f.start().read('work')
    f.config.connections[0] = saved
    f.clock.advance(61 * MIN)
    await f.start().read('work')
    expect(f.forgotten).toEqual([])
  })
})

describe('a forget the alert engine could not do', () => {
  it('is done again on the next round, also after a restart, instead of leaving the old series under the new file', async () => {
    const f = folder(doc(event('a')))
    const service = f.start()
    await service.read('work')
    f.forget.fails = true
    const changed = doc({ ...event('a'), query: { type: 'mixpanel.event', event: 'Another event' } })
    expect(await service.importDocument('work', changed)).toMatchObject({ ok: true, replaced: true })
    expect(f.forgotten).toEqual([])
    f.forget.fails = false
    f.clock.advance(MIN)
    await f.start().read('work')
    expect(f.forgotten).toEqual([['a']])
    await f.start().read('work')
    expect(f.forgotten).toHaveLength(1)
  })
})
