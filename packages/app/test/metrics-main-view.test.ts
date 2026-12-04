import { addDays, flowMetricErrorText, METRICS_SOURCE, type FlowMap } from '@workhub/core'
import { describe, expect, it } from 'vitest'
import { MetricConnectionError } from '@workhub/core'
import { doc, event, MIN, mixpanel, rig, TODAY } from './metrics-main-fixtures'

const ratio = (id: string, over: object = {}) => ({ id, label: id, query: { type: 'ratio', numerator: 'a', denominator: 'b', ...over }, direction: 'downIsBad' })
const withRatio = (over: object = {}) => doc(event('a'), event('b'), ratio('r', over))

describe('MetricsService.view', () => {
  it('has nothing for a profile without a file and says when Health is off', async () => {
    const r = rig()
    expect(await r.service.view('work')).toEqual({ enabled: true, demo: false, hasDocument: false, metrics: [] })
    r.enabled.delete('work')
    expect((await r.service.view('work')).enabled).toBe(false)
  })

  it('lists the log sources of the file, with or without a userField, for the Elastic page of Settings', async () => {
    const withLogs = JSON.stringify({
      format: 'workhub.metrics',
      version: 1,
      metrics: [event('a')],
      logs: [
        { id: 'api-errors', label: 'API errors', connection: 'es', index: 'logs-*' },
        { id: 'api-people', label: 'API people', connection: 'es', index: 'logs-*', userField: 'user.id' }
      ]
    })
    const r = rig({ text: withLogs })
    expect((await r.service.view('work')).logSources).toEqual([
      { id: 'api-errors', label: 'API errors' },
      { id: 'api-people', label: 'API people' }
    ])
    // A file without log sources leaves the field out.
    expect('logSources' in (await rig({ text: doc(event('a')) }).service.view('work'))).toBe(false)
  })

  it('names the splits each metric can be drawn per day by: its breakdowns, a funnel\'s steps, a campaign\'s platforms and failures; none for a ratio', async () => {
    const text = doc(
      { ...event('a'), breakdowns: ['$os'] },
      event('b'),
      { id: 'f', label: 'F', connection: 'analytics', query: { type: 'mixpanel.funnel', funnelId: '7' } },
      { id: 'c', label: 'C', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'x', stat: 'sent' } },
      ratio('r')
    )
    const rows = (await rig({ text }).service.view('work')).metrics
    expect(Object.fromEntries(rows.map((m) => [m.id, m.breakdowns]))).toEqual({ a: ['$os'], b: undefined, f: ['$steps'], c: ['$platforms', '$failures'], r: undefined })
  })

  it('says which person sources sign in with the user\'s own account', async () => {
    const text = JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [event('a')], users: [{ type: 'mixpanel.user', connection: 'analytics' }] })
    const plain = await rig({ text }).service.view('work')
    expect(plain.personSources?.[0]).not.toHaveProperty('signIn')
    const signedIn = await rig({ text, connections: [mixpanel({ settings: { auth: 'signIn' } })] }).service.view('work')
    expect(signedIn.personSources?.[0]).toMatchObject({ signIn: true })
  })

  it('never asks a source', async () => {
    const r = rig({ text: withRatio() })
    await r.service.view('work')
    await r.service.sourceFor('work').collect('work', r.clock.now)
    await r.service.flowMetrics('work', 'dev', { id: 'm', name: 'M', nodes: [], edges: [], stages: [] } as never)
    expect(r.provider.calls).toHaveLength(0)
  })

  it('shows today, yesterday and every stored day oldest first, with the time of the read', async () => {
    const r = rig({ text: doc(event('a')) })
    r.provider.value = (_q, day) => (day === TODAY ? 5 : day === addDays(TODAY, -1) ? 7 : 3)
    await r.service.read('work')
    const row = (await r.service.view('work')).metrics[0]!
    expect(row).toMatchObject({ id: 'a', today: 5, yesterday: 7, fetchedAt: r.clock.now, type: 'mixpanel.event', connectionId: 'analytics', kind: 'count', direction: 'downIsBad' })
    expect(row.days).toHaveLength(45)
    expect(row.days.at(-1)).toEqual({ day: TODAY, value: 5 })
    expect(row.days[0]!.day < row.days[1]!.day).toBe(true)
    expect((await r.service.view('work')).updatedAt).toBe(r.clock.now)
  })

  it('computes a ratio from the stored days of its members; a day without a denominator has no value', async () => {
    const r = rig({ text: withRatio() })
    r.provider.value = (q, day) => ((q as { event: string }).event === 'Event a' ? 30 : day === TODAY ? 0 : 60)
    await r.service.read('work')
    const row = (await r.service.view('work')).metrics.find((m) => m.id === 'r')!
    expect(row).toMatchObject({ kind: 'rate', type: 'ratio', yesterday: 50 })
    expect(row.today).toBeUndefined()
    expect(row.connectionId).toBeUndefined()
    expect(row.warning).toBeUndefined()
  })

  it('warns when a share passes 100, unless the ratio says over100', async () => {
    const values = (q: { event: string }) => (q.event === 'Event a' ? 90 : 30)
    const plain = rig({ text: withRatio() })
    plain.provider.value = (q) => values(q as never)
    await plain.service.read('work')
    expect((await plain.service.view('work')).metrics.find((m) => m.id === 'r')!.warning).toBe('ratioOver100')
    const over = rig({ text: withRatio({ over100: true }) })
    over.provider.value = (q) => values(q as never)
    await over.service.read('work')
    const row = (await over.service.view('work')).metrics.find((m) => m.id === 'r')!
    expect(row.warning).toBeUndefined()
    // Still a percentage on screen: only the alert rules score it like a count.
    expect(row.kind).toBe('rate')
    expect(row.yesterday).toBe(300)
  })

  it('shows a ratio with no stored members empty, and its member failure as its error', async () => {
    const r = rig({ text: withRatio() })
    r.provider.failWith = () => new MetricConnectionError('refused', 'auth')
    await r.service.read('work')
    const row = (await r.service.view('work')).metrics.find((m) => m.id === 'r')!
    expect(row.days).toEqual([])
    expect(row.error).toMatchObject({ code: 'auth' })
    expect(row.stale).toBe('backoff')
  })

  it('reports a stored file that no longer parses', async () => {
    const r = rig()
    r.sets.put('work', '{"format":"workhub.metrics","version":2,"metrics":[]}')
    const view = await r.service.view('work')
    expect(view).toMatchObject({ hasDocument: true, metrics: [] })
    expect(view.documentErrors?.length).toBeGreaterThan(0)
  })
})

describe('MetricsService.sourceFor', () => {
  it('describes the file and samples what is stored, only complete days', async () => {
    const r = rig({ text: withRatio() })
    r.provider.value = () => 20
    await r.service.read('work')
    const source = r.service.sourceFor('work')
    expect(source.id).toBe(METRICS_SOURCE)
    expect(source.definitions().map((d) => d.id)).toEqual(['metrics.a', 'metrics.b', 'metrics.r'])
    const got = (await source.collect('work', r.clock.now)) as { samples: { metric: string; day: string; value: number }[]; covered: unknown[] }
    expect(got.samples.some((s) => s.day === TODAY)).toBe(false)
    expect(got.samples.filter((s) => s.metric === 'metrics.a').at(-1)).toMatchObject({ day: addDays(TODAY, -1), value: 20 })
    expect(got.samples.filter((s) => s.metric === 'metrics.r').at(-1)).toMatchObject({ value: 100 })
    expect(got.covered.length).toBeGreaterThan(0)
  })

  it('does not call a metric missing after a pause, and does so a day after its reads start to fail', async () => {
    const HOUR = 60 * MIN
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    const last = async () => ((await r.service.sourceFor('work').collect('work', r.clock.now)) as { samples: { day: string; at: number }[] }).samples.at(-1)!
    // Two mornings later, nothing read in between (the app was closed): the newest scored day is the last
    // one read complete, and its "missing data" clock starts now.
    r.clock.advance(44 * HOUR)
    expect(await last()).toEqual(expect.objectContaining({ day: addDays(TODAY, -1), at: r.clock.now }))
    // The source starts to refuse: the clock is the first failed read, however often it is evaluated or tried again.
    r.provider.failWith = () => new MetricConnectionError('down')
    await r.service.read('work')
    const failedAt = r.clock.now
    for (const wait of [3 * HOUR, 25 * HOUR]) {
      r.clock.advance(wait)
      await r.service.read('work')
      expect(await last()).toEqual(expect.objectContaining({ day: addDays(TODAY, -1), at: failedAt }))
    }
    // It answers again: the days it brings are scored with their own time.
    r.provider.failWith = null
    r.clock.advance(3 * HOUR)
    await r.service.read('work')
    const healed = await last()
    expect(healed.day > addDays(TODAY, -1)).toBe(true)
    expect(healed.at).toBeLessThan(r.clock.now)
  })

  it('has no definitions and no samples without a file', async () => {
    const r = rig()
    expect(r.service.sourceFor('work').definitions()).toEqual([])
    expect(await r.service.sourceFor('work').collect('work', r.clock.now)).toEqual({ samples: [], covered: [] })
  })
})

const map = (measure: object, id = 'checkout'): FlowMap => ({ id: 'f', name: 'F', nodes: [{ id, label: 'N', measure }], edges: [], stages: [] }) as never

describe('MetricsService.flowMetrics', () => {
  it('answers each metric part from what is stored, by part key', async () => {
    const r = rig({ text: doc(event('a')) })
    r.provider.value = () => 4
    await r.service.read('work')
    const out = await r.service.flowMetrics('work', 'dev', map({ type: 'metric', id: 'a' }))
    expect(out.errors).toEqual({})
    expect(out.metrics['checkout']).toMatchObject({ id: 'a', label: 'a', kind: 'count', today: 4, yesterday: 4 })
    expect(out.metrics['checkout']!.days).toHaveLength(14)
  })

  it('leaves out maps without metric parts', async () => {
    const r = rig({ text: doc(event('a')) })
    expect(await r.service.flowMetrics('work', 'dev', map({ type: 'apm.transaction', service: 's', name: 't' }))).toEqual({ metrics: {}, errors: {} })
  })

  it('names why a part has no reading', async () => {
    const r = rig({ text: doc(event('a'), { ...event('b'), environments: ['prod'] }, event('c', 'gone')) })
    const nodes = ['a', 'b', 'c', 'zzz'].map((id) => ({ id: `n-${id}`, label: id, measure: { type: 'metric', id } }))
    const m = { id: 'f', name: 'F', nodes, edges: [], stages: [] } as never
    const before = await r.service.flowMetrics('work', 'dev', m)
    expect(before.errors).toEqual({
      'n-a': flowMetricErrorText('notRead'),
      'n-b': flowMetricErrorText('notInEnvironment'),
      // No connection: it cannot be read at all, which is a failure, not "not read yet".
      'n-c': flowMetricErrorText('failed'),
      'n-zzz': flowMetricErrorText('unknownMetric')
    })
    r.provider.failWith = () => new Error('boom')
    await r.service.read('work')
    r.clock.advance(MIN)
    const after = await r.service.flowMetrics('work', 'dev', m)
    expect(after.errors['n-a']).toBe(flowMetricErrorText('failed'))
    expect(after.errors['n-c']).toBe(flowMetricErrorText('failed'))
    const prod = await r.service.flowMetrics('work', 'prod', m)
    expect(prod.errors['n-b']).toBe(flowMetricErrorText('failed'))
  })

  it('answers unknownMetric for every part when the profile has no file', async () => {
    const r = rig()
    expect((await r.service.flowMetrics('work', 'dev', map({ type: 'metric', id: 'a' }))).errors).toEqual({ checkout: flowMetricErrorText('unknownMetric') })
  })

  it('shows a stored reading with its values even when the last read failed', async () => {
    const r = rig({ text: doc(event('a')) })
    await r.service.read('work')
    r.clock.advance(3 * 60 * MIN)
    r.provider.failWith = () => new Error('boom')
    await r.service.read('work')
    const out = await r.service.flowMetrics('work', 'dev', map({ type: 'metric', id: 'a' }))
    expect(out.errors).toEqual({})
    expect(out.metrics['checkout']!.fetchedAt).toBeLessThan(r.clock.now)
  })
})
