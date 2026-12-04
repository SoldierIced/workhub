// A view's people funnel in the main process: what `viewsOf` offers, and the read with its range,
// budget and 10 minute memory. Synthetic names only.
import { addDays, MetricConnectionError } from '@workhub/core'
import { describe, expect, it } from 'vitest'
import { DEMO_METRICS_DOCUMENT } from '../src/main/metrics-demo'
import { DAY_DETAIL_CACHE_MS, MetricsInsight } from '../src/main/metrics-insight'
import { METRIC_BUDGETS, viewsOf } from '../src/main/metrics-service'
import { event, mixpanel, MIN, rig, TODAY } from './metrics-main-fixtures'

const SIGN_IN = mixpanel({ settings: { projectId: '1', auth: 'signIn' }, secretRef: undefined })
const YESTERDAY = addDays(TODAY, -1)
const metrics = [event('a'), event('b'), event('c'), { id: 'n', label: 'Orders saved', connection: 'es', query: { type: 'elastic.count', index: 'orders-*', query: '*', timeField: '@timestamp' } }]
const file = (view: object) => JSON.stringify({ format: 'workhub.metrics', version: 1, metrics, views: [{ id: 'v', label: 'View', metrics: ['a', 'b', 'c', 'n'], ...view }] })
const block = (extra: object = {}) => ({ peopleFunnel: { connection: 'analytics', steps: [{ event: 'Signed Up', label: 'Signed up' }, { event: 'Cart Opened' }, { event: 'Order Placed', label: 'Placed' }], savedReport: '1001', ...extra } })

interface Asked {
  steps: readonly { event: string; label?: string }[]
  fromDay: string
  toDay: string
  windowDays: number
}

function setup(view: object = block(), connections = [SIGN_IN]) {
  const r = rig({ text: file(view), connections })
  const insight = new MetricsInsight(r.service.insightAccess())
  const asked: Asked[] = []
  const saved: string[] = []
  const target = r.providers.get('mixpanel') ?? r.provider
  target.peopleFunnel = async (steps, fromDay, toDay, windowDays) => {
    asked.push({ steps, fromDay, toDay, windowDays })
    return { steps: steps.map((s, i) => ({ name: s.event, count: 100 - i * 30 })), url: 'https://mixpanel.example.com/x' }
  }
  target.savedFunnel = async (id) => {
    saved.push(id)
    return { name: 'Saved checkout', steps: [{ name: 'Start', count: 40 }, { name: 'End', count: 10 }] }
  }
  return { r, insight, asked, saved, target }
}
const ask = async (i: MetricsInsight, source: unknown = 'steps', days: unknown = 7, view = 'v') => i.peopleFunnel('work', view, source, days)

describe('what a view offers', () => {
  const viewOf = (view: object, connections: ReturnType<typeof mixpanel>[], demo = false) => {
    const document = JSON.parse(file(view)) as never
    return viewsOf(document, { connections }, demo)[0]!
  }

  it('lists an explicit block with its labels, usable on a connection that signs in', () => {
    expect(viewOf(block(), [SIGN_IN]).peopleFunnel).toEqual({ steps: true, saved: true, windowDays: 7, labels: ['Signed up', 'Cart Opened', 'Placed'] })
    expect(viewOf(block({ steps: undefined, windowDays: 14 }), [SIGN_IN]).peopleFunnel).toEqual({ steps: false, saved: true, windowDays: 14, labels: [] })
  })

  it('asks to sign in only when the connection of an explicit block is a Mixpanel one that does not', () => {
    const labels = ['Signed up', 'Cart Opened', 'Placed']
    expect(viewOf(block(), [mixpanel()]).peopleFunnel).toEqual({ steps: false, saved: false, needsSignIn: true, windowDays: 7, labels })
    // No such connection, or one of another provider: signing in would not fix it, so the tabs stay and the read says what is wrong.
    const offered = { steps: true, saved: true, windowDays: 7, labels }
    expect(viewOf(block(), []).peopleFunnel).toEqual(offered)
    expect(viewOf(block(), [mixpanel({ provider: 'moengage', settings: { auth: 'signIn' } })]).peopleFunnel).toEqual(offered)
  })

  it('answers a block on a missing connection with the connection problem, not with numbers', async () => {
    const { insight, asked } = setup(block(), [])
    const read = await insight.peopleFunnel('work', 'v', 'steps', 7)
    expect(read.ok && read.funnel.steps).toEqual([])
    expect(read.ok && read.funnel.error?.code).toBe('noConnection')
    expect(asked).toEqual([])
  })

  it('says a campaign tool is connected whether or not the file reads it', async () => {
    const view = async (connections: ReturnType<typeof mixpanel>[]) => (await rig({ text: file(block()), connections }).service.view('work')).campaignConnection
    expect(await view([SIGN_IN, mixpanel({ id: 'engage', provider: 'moengage' })])).toBe(true)
    expect(await view([SIGN_IN])).toBeUndefined()
  })

  it('offers the implicit funnel only on a connection that signs in, and lists the steps it left out', () => {
    const implicit = { funnel: { steps: [{ metric: 'a' }, { metric: 'n', label: 'Saved in the backend' }, { metric: 'b', label: 'Second' }] } }
    expect(viewOf(implicit, [SIGN_IN]).peopleFunnel).toEqual({ steps: true, saved: false, windowDays: 7, labels: ['a', 'Second'], skipped: ['Saved in the backend'] })
    expect(viewOf(implicit, [mixpanel()]).peopleFunnel).toBeUndefined()
    expect(viewOf(implicit, []).peopleFunnel).toBeUndefined()
    expect(viewOf({}, [SIGN_IN]).peopleFunnel).toBeUndefined()
  })

  it('offers everything in the demo, whatever the connections', () => {
    expect(viewOf(block(), [], true).peopleFunnel).toMatchObject({ steps: true, saved: true })
    expect(viewOf({ funnel: { steps: [{ metric: 'a' }, { metric: 'b' }] } }, [], true).peopleFunnel).toMatchObject({ steps: true, saved: false })
  })

  it('reaches the screen through the service view, as its connection allows', async () => {
    const open = async (connections: ReturnType<typeof mixpanel>[]) => (await rig({ text: file(block()), connections }).service.view('work')).views![0]!.peopleFunnel
    expect(await open([SIGN_IN])).toMatchObject({ steps: true, saved: true })
    expect(await open([mixpanel()])).toMatchObject({ steps: false, saved: false, needsSignIn: true })
  })

  it('shows the demo with an explicit block on Onboarding and an implicit one with a skipped step on Checkout', () => {
    const list = viewsOf(DEMO_METRICS_DOCUMENT, { connections: [] }, true)
    expect(list.find((v) => v.id === 'demo.onboarding')!.peopleFunnel).toEqual({
      steps: true,
      saved: true,
      savedReports: [
        { id: '1001', label: 'Checkout conversion' },
        { id: '1002', label: 'Registration steps' }
      ],
      windowDays: 7,
      labels: ['Signed up', 'Opened the cart', 'Placed an order']
    })
    expect(list.find((v) => v.id === 'demo.checkout')!.peopleFunnel).toEqual({ steps: true, saved: false, windowDays: 7, labels: ['Opened the cart', 'Pay tapped'], skipped: ['Payment checked', 'Order saved'] })
  })
})

describe('a view with several saved reports', () => {
  const several = () => ({ peopleFunnel: { connection: 'analytics', savedReports: [{ id: '20', label: 'Registration' }, { id: '10' }] } })

  it('lists them for the screen only when there is more than one', () => {
    const viewOf = (view: object) => viewsOf(JSON.parse(file(view)) as never, { connections: [SIGN_IN] }, false)[0]!
    expect(viewOf(several()).peopleFunnel).toEqual({ steps: false, saved: true, savedReports: [{ id: '20', label: 'Registration' }, { id: '10' }], windowDays: 7, labels: [] })
    expect(viewOf({ peopleFunnel: { connection: 'analytics', savedReports: [{ id: '20' }] } }).peopleFunnel).toEqual({ steps: false, saved: true, windowDays: 7, labels: [] })
  })

  it('reads the report asked for, the first one without a choice, and each once', async () => {
    const { insight, saved } = setup(several())
    const first = await insight.peopleFunnel('work', 'v', 'saved', undefined)
    expect(first).toMatchObject({ ok: true, funnel: { source: 'saved', ownRange: true, reportId: '20' } })
    const second = await insight.peopleFunnel('work', 'v', 'saved', undefined, '10')
    expect(second).toMatchObject({ ok: true, funnel: { reportId: '10' } })
    await insight.peopleFunnel('work', 'v', 'saved', undefined, '20')
    await insight.peopleFunnel('work', 'v', 'saved', undefined, '10')
    // One read per report: the answers are kept apart.
    expect(saved).toEqual(['20', '10'])
  })

  it('does not read a report the view does not name, nor an id that is not a number', async () => {
    const { insight, saved } = setup(several())
    expect(await insight.peopleFunnel('work', 'v', 'saved', undefined, '99')).toEqual({ ok: false, reason: 'noFunnel' })
    for (const bad of ['abc', '', 5, {}, '1'.repeat(21)]) expect(await insight.peopleFunnel('work', 'v', 'saved', undefined, bad)).toEqual({ ok: false, reason: 'invalid' })
    expect(saved).toEqual([])
  })
})

describe('reading a people funnel', () => {
  it('reads the days of each range, complete and ending yesterday, with the window and the labels', async () => {
    const { insight, asked } = setup()
    const out = await ask(insight, 'steps', 7)
    if (!out.ok) throw new Error(out.reason)
    expect(asked[0]).toMatchObject({ fromDay: addDays(YESTERDAY, -6), toDay: YESTERDAY, windowDays: 7 })
    expect(out.funnel).toMatchObject({ viewId: 'v', source: 'steps', fromDay: addDays(YESTERDAY, -6), toDay: YESTERDAY, windowDays: 7, url: 'https://mixpanel.example.com/x' })
    expect(out.funnel.steps).toEqual([
      { label: 'Signed up', event: 'Signed Up', count: 100 },
      { label: 'Cart Opened', event: 'Cart Opened', count: 70, ofPrevious: 70, ofFirst: 70, lost: 30 },
      { label: 'Placed', event: 'Order Placed', count: 40, ofPrevious: 57.1, ofFirst: 40, lost: 30 }
    ])
    await ask(insight, 'steps', 1)
    expect(asked[1]).toMatchObject({ fromDay: YESTERDAY, toDay: YESTERDAY })
    await ask(insight, 'steps', 30)
    expect(asked[2]).toMatchObject({ fromDay: addDays(YESTERDAY, -29), toDay: YESTERDAY })
  })

  it('runs 8 steps', async () => {
    const steps = Array.from({ length: 8 }, (_, i) => ({ event: `Step ${i}` }))
    const { insight, asked } = setup(block({ steps }))
    const out = await ask(insight)
    expect(asked[0]!.steps).toHaveLength(8)
    expect(out.ok && out.funnel.steps).toHaveLength(8)
  })

  it('answers the same read from memory for 10 minutes and asks again after', async () => {
    const { r, insight, asked } = setup()
    await ask(insight, 'steps', 7)
    await ask(insight, 'steps', 7)
    expect(asked).toHaveLength(1)
    await ask(insight, 'steps', 30)
    expect(asked).toHaveLength(2)
    r.clock.advance(DAY_DETAIL_CACHE_MS + MIN)
    await ask(insight, 'steps', 7)
    expect(asked).toHaveLength(3)
  })

  it('reads a saved report as it is: days are ignored and are not part of the key', async () => {
    const { insight, saved, asked } = setup()
    const out = await ask(insight, 'saved', 30)
    if (!out.ok) throw new Error(out.reason)
    expect(out.funnel).toMatchObject({ source: 'saved', ownRange: true, name: 'Saved checkout' })
    expect(out.funnel).not.toHaveProperty('fromDay')
    expect(out.funnel).not.toHaveProperty('toDay')
    expect(out.funnel).not.toHaveProperty('windowDays')
    expect(out.funnel.steps.map((s) => s.label)).toEqual(['Start', 'End'])
    expect(out.funnel.steps[1]).toEqual({ label: 'End', count: 10, ofPrevious: 25, ofFirst: 25, lost: 30 })
    await ask(insight, 'saved', 1)
    await ask(insight, 'saved', undefined)
    expect(saved).toEqual(['1001'])
    expect(asked).toHaveLength(0)
  })

  it('shows a failed read as its error, with no steps, and asks again next time', async () => {
    const { target, insight, asked } = setup()
    const good = target.peopleFunnel!
    let fail = true
    target.peopleFunnel = async (...args) => {
      if (fail) throw new MetricConnectionError('down', 'unreachable')
      return good(...args)
    }
    const failed = await ask(insight)
    expect(failed.ok && failed.funnel).toMatchObject({ steps: [], error: { code: expect.any(String) } })
    fail = false
    const again = await ask(insight)
    expect(again.ok && again.funnel.steps).toHaveLength(3)
    expect(asked).toHaveLength(1)
  })

  it('spends one request of the budget, or the provider\'s own count, and says it is spent without keeping that', async () => {
    const { r, insight, asked, target } = setup()
    const limit = METRIC_BUDGETS['mixpanel']!.perHour
    const conn = r.config.connections[0]!
    for (let i = 0; i < limit; i++) r.service.insightAccess().charge(conn, 1)
    const spent = await ask(insight)
    expect(spent.ok && spent.funnel).toMatchObject({ stale: 'budget', steps: [] })
    expect(asked).toHaveLength(0)
    r.clock.advance(61 * MIN)
    const again = await ask(insight)
    expect(again.ok && again.funnel.steps).toHaveLength(3)
    target.peopleFunnelRequests = () => limit + 5
    r.clock.advance(61 * MIN)
    const huge = await ask(insight, 'steps', 30)
    expect(huge.ok && huge.funnel).toMatchObject({ stale: 'budget' })
  })

  it('says unsupported when the connection\'s provider lacks the method', async () => {
    const { target, insight } = setup()
    delete target.peopleFunnel
    expect(await ask(insight, 'steps')).toEqual({ ok: false, reason: 'unsupported' })
    expect(await ask(insight, 'saved')).toMatchObject({ ok: true })
    delete target.savedFunnel
    expect(await ask(insight, 'saved')).toEqual({ ok: false, reason: 'unsupported' })
  })

  it('says noFunnel when the view has none of that source, unknown for another view and noFile without a file', async () => {
    const onlySaved = setup(block({ steps: undefined })).insight
    expect(await ask(onlySaved, 'steps')).toEqual({ ok: false, reason: 'noFunnel' })
    expect(await ask(onlySaved, 'saved')).toMatchObject({ ok: true })
    const implicit = setup({ funnel: { steps: [{ metric: 'a' }, { metric: 'b' }] } }).insight
    expect(await ask(implicit, 'steps')).toMatchObject({ ok: true })
    expect(await ask(implicit, 'saved')).toEqual({ ok: false, reason: 'noFunnel' })
    expect(await ask(setup({}).insight, 'steps')).toEqual({ ok: false, reason: 'noFunnel' })
    expect(await ask(implicit, 'steps', 7, 'nope')).toEqual({ ok: false, reason: 'unknown' })
    const empty = new MetricsInsight(rig({ connections: [SIGN_IN] }).service.insightAccess())
    expect(await ask(empty)).toEqual({ ok: false, reason: 'noFile' })
  })

  it('refuses a bad source and, for steps, a range that is not 1, 7 or 30, before reading', async () => {
    const { insight, asked, saved } = setup()
    for (const [source, days] of [['other', 7], [undefined, 7], ['steps', 2], ['steps', 90], ['steps', '7'], ['steps', undefined], ['steps', null]] as [unknown, unknown][]) {
      expect(await insight.peopleFunnel('work', 'v', source, days), `${String(source)} ${String(days)}`).toEqual({ ok: false, reason: 'invalid' })
    }
    expect(asked).toHaveLength(0)
    expect(saved).toHaveLength(0)
  })

  it('reports a connection that is gone as the funnel\'s error', async () => {
    const { insight } = setup(block(), [])
    const out = await ask(insight)
    expect(out.ok && out.funnel).toMatchObject({ steps: [], error: { code: 'noConnection' } })
  })

  it('reads again when the connection was pointed elsewhere', async () => {
    const { r, insight, asked } = setup()
    await ask(insight)
    r.config.connections[0] = { ...r.config.connections[0]!, settings: { projectId: '2', auth: 'signIn' } }
    await ask(insight)
    expect(asked).toHaveLength(2)
  })
})

describe('in the demo', () => {
  it('runs the Onboarding steps and its saved report, and the implicit Checkout funnel', async () => {
    const r = rig({ demo: true, connections: [] })
    const demo = r.providers.get('demo')!
    const asked: string[][] = []
    demo.peopleFunnel = async (steps) => (asked.push(steps.map((s) => s.event)), { steps: steps.map((s, i) => ({ name: s.event, count: 50 - i })) })
    demo.savedFunnel = async () => ({ name: 'Demo report', steps: [{ name: 'A', count: 2 }, { name: 'B', count: 1 }] })
    const insight = new MetricsInsight(r.service.insightAccess())
    expect((await insight.peopleFunnel('work', 'demo.onboarding', 'steps', 7)).ok).toBe(true)
    expect((await insight.peopleFunnel('work', 'demo.onboarding', 'saved', undefined)).ok).toBe(true)
    expect((await insight.peopleFunnel('work', 'demo.checkout', 'steps', 30)).ok).toBe(true)
    expect(asked).toEqual([['Signed Up', 'Cart Opened', 'Order Placed'], ['Cart Opened', 'Pay Tapped']])
  })
})
