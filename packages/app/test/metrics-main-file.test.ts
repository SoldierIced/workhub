import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEMO_METRICS_TEXT } from '../src/main/metrics-demo'
import { METRICS_FIRST_DELAY_MS, METRICS_LOOP_MS } from '../src/main/metrics-service'
import { parseMetricsDocument } from '@workhub/core'
import { doc, event, MIN, mixpanel, rig } from './metrics-main-fixtures'

const ratio = { id: 'r', label: 'R', query: { type: 'ratio', numerator: 'a', denominator: 'b' } }

describe('the metrics file', () => {
  it('imports, exports the text as given, and says whether it replaced one', async () => {
    const r = rig()
    const text = `  ${doc(event('a'))}\n`
    expect(await r.service.importDocument('work', text)).toEqual({ ok: true, metrics: 1, replaced: false })
    expect(r.service.exportDocument('work')).toBe(text)
    expect(r.service.document('work')).toBe(text)
    expect(await r.service.importDocument('work', doc(event('a'), event('b')))).toEqual({ ok: true, metrics: 2, replaced: true })
    expect(r.changed).toEqual(['work', 'work'])
    expect(r.forgotten).toEqual([])
  })

  it('refuses text that is not JSON, not a metrics file, or too big, and keeps the stored file', async () => {
    const r = rig({ text: doc(event('a')) })
    expect(await r.service.importDocument('work', 'nope')).toEqual({ ok: false, reason: 'invalid', errors: ['The file is not valid JSON'] })
    const bad = await r.service.importDocument('work', doc({ id: 'x', label: 'X', query: { type: 'mixpanel.event', event: 'e' } }))
    expect(bad).toMatchObject({ ok: false, reason: 'invalid' })
    expect(await r.service.importDocument('work', ' '.repeat(1_000_001))).toMatchObject({ ok: false })
    expect(r.service.document('work')).toBe(doc(event('a')))
    expect(r.changed).toEqual([])
  })

  it('makes the alert engine forget the metrics that are gone or read something else', async () => {
    const r = rig({ text: doc(event('a'), event('b'), event('c')) })
    const changedQuery = { ...event('b'), query: { type: 'mixpanel.event', event: 'Other' } }
    await r.service.importDocument('work', doc(event('a'), changedQuery))
    expect(r.forgotten).toEqual([{ profileId: 'work', ids: ['b', 'c'] }])
  })

  it('forgets members of a ratio whose own query did not change when a member changes', async () => {
    const r = rig({ text: doc(event('a'), event('b'), ratio) })
    await r.service.importDocument('work', doc({ ...event('a'), query: { type: 'mixpanel.event', event: 'Other' } }, event('b'), ratio))
    expect(r.forgotten[0]!.ids.sort()).toEqual(['a', 'r'])
  })

  it('removes the file and forgets every metric of it', async () => {
    const r = rig({ text: doc(event('a'), event('b')) })
    expect(await r.service.removeDocument('work')).toBe(true)
    expect(r.forgotten).toEqual([{ profileId: 'work', ids: ['a', 'b'] }])
    expect(r.service.document('work')).toBeNull()
    expect((await r.service.view('work')).hasDocument).toBe(false)
    expect(await r.service.removeDocument('work')).toBe(false)
    expect(r.changed).toEqual(['work'])
  })

  it('a forget that throws does not undo the import', async () => {
    const r = rig({ text: doc(event('a')) })
    const service = r.service as unknown as { deps: { forget: () => void } }
    service.deps.forget = () => {
      throw new Error('engine down')
    }
    expect(await r.service.importDocument('work', doc(event('b')))).toMatchObject({ ok: true })
    expect(r.service.document('work')).toBe(doc(event('b')))
  })

  it('removes the files of profiles that no longer exist and forgets their metrics', async () => {
    const r = rig({ profiles: ['work', 'home'], text: doc(event('a')) })
    r.sets.put('home', doc(event('x'), event('y')))
    r.sets.put('gone', doc(event('p'), event('q')))
    await r.service.pruneProfiles(['work', 'home'])
    expect(r.sets.list().sort()).toEqual(['home', 'work'])
    expect(r.forgotten).toEqual([{ profileId: 'gone', ids: ['p', 'q'] }])
  })

  it('does not prune against an empty profile list (a config that failed to load)', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.pruneProfiles([])
    expect(r.sets.list()).toEqual(['work'])
  })

  it('lists which profiles name which connections', () => {
    const r = rig({ profiles: ['work'], text: doc(event('a'), event('b'), event('c', 'engage'), ratio) })
    r.sets.put('home', doc(event('a', 'analytics')))
    r.sets.put('broken', '{')
    expect(r.service.usage()).toEqual([
      { connectionId: 'analytics', profileId: 'home' },
      { connectionId: 'analytics', profileId: 'work' },
      { connectionId: 'engage', profileId: 'work' }
    ])
  })
})

describe('MetricsService.test', () => {
  it('uses the typed secret, or the saved one for keep, and builds the provider from the typed connection', async () => {
    const r = rig()
    const probe = mixpanel({ endpoint: 'https://typed.example.test' })
    expect(await r.service.test(probe, { action: 'set', value: 'typed' })).toEqual({ ok: true, account: 'acme' })
    expect(r.built.at(-1)).toMatchObject({ secret: 'typed', connection: { endpoint: 'https://typed.example.test' } })
    // The saved endpoint differs: the saved secret is not sent to another host.
    expect(await r.service.test(probe, { action: 'keep' })).toMatchObject({ ok: false })
    await r.service.test(mixpanel(), { action: 'keep' })
    expect(r.built.at(-1)).toMatchObject({ secret: 'tok-a' })
    await r.service.test(mixpanel(), { action: 'clear' })
    expect(r.built.at(-1)).toMatchObject({ secret: null })
  })

  it('says what is missing, and never throws', async () => {
    const r = rig({ build: () => ({ missing: 'incomplete', detail: 'project' }) })
    expect(await r.service.test(mixpanel(), { action: 'keep' })).toEqual({ ok: false, error: 'The project is missing or invalid' })
    const t = rig({ build: () => ({ provider: { provider: 'x', test: async () => Promise.reject(new Error('x token tok-a')), days: async () => [] } }) })
    expect(await t.service.test(mixpanel(), { action: 'keep' })).toEqual({ ok: false, error: 'x token ***' })
  })
})

describe('the built-in demo file', () => {
  it('is a valid metrics file with one metric per query type and a ratio', () => {
    const parsed = parseMetricsDocument(JSON.parse(DEMO_METRICS_TEXT))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(new Set(parsed.document.metrics.map((m) => m.query.type))).toEqual(new Set(['mixpanel.event', 'mixpanel.funnel', 'moengage.campaign', 'elastic.count', 'ratio']))
  })
})

describe('the loop', () => {
  afterEach(() => vi.useRealTimers())

  it('reads what is due 45 s after start and every 5 minutes, for every profile', async () => {
    vi.useFakeTimers()
    const r = rig({ profiles: ['work', 'home'], text: doc(event('a')) })
    r.sets.put('home', doc(event('z')))
    r.service.start()
    r.service.start()
    expect(r.provider.calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(METRICS_FIRST_DELAY_MS - 1)
    expect(r.provider.calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(r.provider.calls).toHaveLength(2)
    // Nothing is due five minutes later (the interval is an hour): the loop makes no call.
    await vi.advanceTimersByTimeAsync(METRICS_LOOP_MS)
    expect(r.provider.calls).toHaveLength(2)
    // Time of the service is injected: move it past the interval and the next round reads.
    r.clock.advance(61 * MIN)
    await vi.advanceTimersByTimeAsync(METRICS_LOOP_MS)
    expect(r.provider.calls).toHaveLength(4)
    r.service.stop()
    r.clock.advance(61 * MIN)
    await vi.advanceTimersByTimeAsync(METRICS_LOOP_MS * 3)
    expect(r.provider.calls).toHaveLength(4)
  })
})
