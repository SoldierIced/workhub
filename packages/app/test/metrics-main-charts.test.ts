// What the Metrics screens draw for people who did not set the metrics up: a split per day over a
// range (stacked "reasons per day"), the campaigns to pick from, each metric's traffic light, a
// view's funnel and markers, and the labels of log groups and fields. Synthetic names only.
import { addDays, MetricConnectionError, type CampaignDetail, type MetricBreakdown, type MetricQuery } from '@workhub/core'
import { describe, expect, it } from 'vitest'
import { registerMetricsIpc } from '../src/main/metrics-ipc'
import { CAMPAIGN_FRESH_GAP_MS, CAMPAIGNS_STORED_MAX, campaignIsOver, campaignStoreKey, DAY_DETAIL_CACHE_MS, MetricsInsight, rangeSegments, storedCampaignOf, type CampaignsStored } from '../src/main/metrics-insight'
import { METRIC_BUDGETS } from '../src/main/metrics-service'
import { event, FakeProvider, MIN, moengage, NOON, rig, TODAY, type Rig } from './metrics-main-fixtures'

const file = (extra: object = {}, metrics: object[] = [{ ...event('a'), breakdowns: ['reason'] }, event('b')]) => JSON.stringify({ format: 'workhub.metrics', version: 1, metrics, ...extra })
const provider = (r: Rig, id: string): FakeProvider => {
  let p = r.providers.get(id)
  if (!p) r.providers.set(id, (p = new FakeProvider(id, r.clock)))
  return p
}
/** `n` segments, segment i worth i+1 on each day of the range. */
const many = (n: number, fromDay: string, toDay: string) => {
  const days: string[] = []
  for (let d = fromDay; d <= toDay; d = addDays(d, 1)) days.push(d)
  return Array.from({ length: n }, (_, i) => ({ segment: `R${i}`, days: days.map((day) => ({ day, value: i + 1 })) }))
}

function setup(text = file()) {
  const r = rig({ text })
  const insight = new MetricsInsight(r.service.insightAccess())
  const asked: { by: readonly string[]; fromDay: string; toDay: string }[] = []
  let segments = 10
  r.provider.breakdowns = async (_q: MetricQuery, by: readonly string[], fromDay: string, toDay: string): Promise<MetricBreakdown[]> => {
    asked.push({ by, fromDay, toDay })
    return by.map((b) => ({ by: b, kind: 'count', segments: many(segments, fromDay, toDay), truncated: false }))
  }
  r.provider.breakdownRequests = (_q, by) => by.length
  return { r, insight, asked, setSegments: (n: number) => (segments = n) }
}

describe('a split per day over a range', () => {
  it('reads the range in one request and gives the top 8 segments, largest first, and the rest as $other', async () => {
    const { insight, asked } = setup()
    const result = await insight.breakdownDays('work', 'a', 'reason', 7)
    if (!result.ok) throw new Error(result.reason)
    expect(asked).toEqual([{ by: ['reason'], fromDay: addDays(TODAY, -6), toDay: TODAY }])
    const d = result.detail
    expect(d.days).toHaveLength(7)
    expect(d.days[0]).toBe(addDays(TODAY, -6))
    expect(d.segments.map((s) => s.segment)).toEqual(['R9', 'R8', 'R7', 'R6', 'R5', 'R4', 'R3', 'R2', '$other'])
    expect(d.segments[0]).toEqual({ segment: 'R9', values: Array(7).fill(10), total: 70 })
    // R1 (2 a day) and R0 (1 a day) add up into the rest.
    expect(d.segments[8]).toEqual({ segment: '$other', values: Array(7).fill(3), total: 21 })
  })

  it('answers the same range from memory for 10 minutes, then asks again', async () => {
    const { r, insight, asked } = setup()
    await insight.breakdownDays('work', 'a', 'reason', 30)
    await insight.breakdownDays('work', 'a', 'reason', 30)
    expect(asked).toHaveLength(1)
    await insight.breakdownDays('work', 'a', 'reason', 90)
    expect(asked).toHaveLength(2)
    r.clock.advance(DAY_DETAIL_CACHE_MS + MIN)
    await insight.breakdownDays('work', 'a', 'reason', 30)
    expect(asked).toHaveLength(3)
  })

  it('asks again when the connection was pointed elsewhere', async () => {
    const { r, insight, asked } = setup()
    await insight.breakdownDays('work', 'a', 'reason', 7)
    r.config.connections[0] = { ...r.config.connections[0]!, settings: { username: 'svc', projectId: '999' } }
    await insight.breakdownDays('work', 'a', 'reason', 7)
    expect(asked).toHaveLength(2)
  })

  it('spends the connection budget and says so when it is spent, without caching that', async () => {
    const { r, insight, asked } = setup()
    const limit = METRIC_BUDGETS['mixpanel']!.perHour
    for (let i = 0; i < limit; i++) r.service.insightAccess().charge(r.config.connections[0]!, 1)
    const spent = await insight.breakdownDays('work', 'a', 'reason', 7)
    expect(spent.ok && spent.detail).toMatchObject({ stale: 'budget', segments: [] })
    expect(asked).toHaveLength(0)
    r.clock.advance(61 * MIN)
    const again = await insight.breakdownDays('work', 'a', 'reason', 7)
    expect(again.ok && again.detail.segments.length).toBe(9)
  })

  it('shows a failed read as its error and asks again next time', async () => {
    const { r, insight } = setup()
    const ok = r.provider.breakdowns!
    let fail = true
    r.provider.breakdowns = async (...args) => {
      if (fail) throw new MetricConnectionError('down', 'unreachable')
      return ok(...args)
    }
    const first = await insight.breakdownDays('work', 'a', 'reason', 7)
    expect(first.ok && first.detail.error).toMatchObject({ code: 'unreachable' })
    fail = false
    const second = await insight.breakdownDays('work', 'a', 'reason', 7)
    expect(second.ok && second.detail.segments.length).toBe(9)
  })

  it('refuses a range or split it does not have, an unknown metric and a profile without a file', async () => {
    const { insight } = setup()
    expect(await insight.breakdownDays('work', 'a', 'reason', 14)).toEqual({ ok: false, reason: 'invalid' })
    expect(await insight.breakdownDays('work', 'a', '', 7)).toEqual({ ok: false, reason: 'invalid' })
    expect(await insight.breakdownDays('work', 'a', '$os', 7)).toEqual({ ok: false, reason: 'noSplit' })
    expect(await insight.breakdownDays('work', 'b', 'reason', 7)).toEqual({ ok: false, reason: 'noSplit' })
    expect(await insight.breakdownDays('work', 'nope', 'reason', 7)).toEqual({ ok: false, reason: 'unknown' })
    expect(await insight.breakdownDays('other', 'a', 'reason', 7)).toEqual({ ok: false, reason: 'noFile' })
  })

  it('says when the source reads fewer days at once than the range', async () => {
    const text = file({}, [{ id: 'push', label: 'Push', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'cmp-1', stat: 'sent' } }])
    const r = rig({ text })
    const engage = provider(r, 'moengage')
    engage.maxDays = 14
    engage.breakdowns = async () => [{ by: '$platforms', kind: 'count', segments: [], truncated: false }]
    const insight = new MetricsInsight(r.service.insightAccess())
    expect(await insight.breakdownDays('work', 'push', '$platforms', 30)).toEqual({ ok: false, reason: 'tooLong', maxDays: 14 })
    expect((await insight.breakdownDays('work', 'push', '$platforms', 7)).ok).toBe(true)
  })
})

describe('rangeSegments', () => {
  const days = ['2026-11-01', '2026-11-02']
  it('keeps a rate split in order, without a rest, and unknown days as null', () => {
    const steps = { kind: 'rate' as const, truncated: false, segments: [{ segment: '2. Pay', days: [{ day: '2026-11-01', value: 40 }] }, { segment: '1. Cart', days: [{ day: '2026-11-01', value: 80 }, { day: '2026-11-02', value: 60 }] }] }
    expect(rangeSegments(steps, days).segments).toEqual([
      { segment: '2. Pay', values: [40, null], total: 40 },
      { segment: '1. Cart', values: [80, 60], total: 70 }
    ])
  })
  it('leaves out a count segment that never happened', () => {
    expect(rangeSegments({ kind: 'count', truncated: true, segments: [{ segment: 'x', days: [] }, { segment: 'y', days: [{ day: '2026-11-02', value: 2 }] }] }, days)).toEqual({ segments: [{ segment: 'y', values: [0, 2], total: 2 }], truncated: true })
  })
})

describe('the campaigns of a MoEngage connection', () => {
  function campaigns() {
    const r = rig({ text: file() })
    const engage = provider(r, 'moengage')
    const asked: (string | undefined)[] = []
    engage.campaigns = async (search, page) => {
      asked.push(`${search}|${page}`)
      return { campaigns: [{ id: 'cmp-1', name: 'Promo weekend', channel: 'PUSH', status: 'SENT', sentAt: r.clock.now - 3 * 86_400_000 }], more: false }
    }
    return { r, engage, asked, insight: new MetricsInsight(r.service.insightAccess()) }
  }

  it('lists a page by name, counted against the connection budget', async () => {
    const { insight, asked } = campaigns()
    expect(await insight.moengageCampaigns('engage', ' promo ', 2)).toMatchObject({ ok: true, more: false, campaigns: [{ id: 'cmp-1', name: 'Promo weekend' }] })
    expect(await insight.moengageCampaigns('engage', undefined, undefined)).toMatchObject({ ok: true })
    expect(asked).toEqual(['promo|2', 'undefined|1'])
  })

  it('refuses bad arguments and a connection that is not MoEngage, and says when a source cannot list', async () => {
    const { r, insight } = campaigns()
    expect(await insight.moengageCampaigns('', undefined, 1)).toEqual({ ok: false, reason: 'invalid' })
    expect(await insight.moengageCampaigns('engage', 42, 1)).toEqual({ ok: false, reason: 'invalid' })
    expect(await insight.moengageCampaigns('engage', 'x', 0)).toEqual({ ok: false, reason: 'invalid' })
    expect(await insight.moengageCampaigns('analytics', undefined, 1)).toEqual({ ok: false, reason: 'unsupported' })
    expect(await insight.moengageCampaigns('gone', undefined, 1)).toEqual({ ok: false, reason: 'problem', error: { code: 'noConnection' } })
    provider(r, 'moengage').campaigns = undefined
    expect(await insight.moengageCampaigns('engage', undefined, 1)).toEqual({ ok: false, reason: 'unsupported' })
  })

  it('shows a refused key as an auth problem without the key, and a spent budget as stale', async () => {
    const { r, engage, insight } = campaigns()
    engage.campaigns = async () => {
      throw new MetricConnectionError('MoEngage refused the campaign search (HTTP 401) tok-b', 'auth')
    }
    const refused = await insight.moengageCampaigns('engage', undefined, 1)
    expect(refused).toMatchObject({ ok: false, reason: 'problem', error: { code: 'auth' } })
    expect(JSON.stringify(refused)).not.toContain('tok-b')
    for (let i = 0; i < METRIC_BUDGETS['moengage']!.perHour; i++) r.service.insightAccess().charge(r.config.connections[1]!, 1)
    expect(await insight.moengageCampaigns('engage', undefined, 1)).toEqual({ ok: false, reason: 'problem', stale: 'budget' })
  })

  it('goes through the bridge with its arguments checked there', async () => {
    const { r } = campaigns()
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    registerMetricsIpc({ handle: (channel, listener) => void handlers.set(channel, listener as never), on: () => undefined }, { service: r.service, insight: new MetricsInsight(r.service.insightAccess()), pickFile: async () => null, saveFile: async () => null, saveImage: async () => null })
    expect(await handlers.get('metrics:moengageCampaigns')!({}, 'engage', 'promo', 1)).toMatchObject({ ok: true })
    expect(await handlers.get('metrics:breakdownDays')!({}, 'work', '', 'reason', 7)).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('the Metrics view for people who did not set it up', () => {
  const metrics = [
    { ...event('cart'), label: 'Cart opened', description: 'People who opened the cart.', goal: { min: 5 } },
    { ...event('paid'), label: 'Orders paid', breakdowns: ['reason'] },
    { id: 'promo', label: 'Promo sent', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'cmp-1', stat: 'sent' } }
  ]
  const view = { id: 'checkout', label: 'Checkout', metrics: ['cart', 'paid'], funnel: { steps: [{ metric: 'cart' }, { metric: 'paid', label: 'Paid' }], reasons: [{ step: 2, metric: 'paid', by: 'reason', labels: { LOW: 'Score too low' } }] }, markers: ['promo'] }

  it('gives each metric its description, goal and traffic light, and each view its funnel and markers', async () => {
    const r = rig({ text: file({ views: [view] }, metrics) })
    await r.service.read('work')
    r.clock.advance(24 * 60 * MIN)
    await r.service.read('work', { force: true })
    const v = await r.service.view('work')
    const cart = v.metrics.find((m) => m.id === 'cart')!
    expect(cart).toMatchObject({ description: 'People who opened the cart.', goal: { min: 5 } })
    // Every day reads 10: inside the goal, as on a typical day.
    expect(cart.status).toMatchObject({ status: 'good', day: TODAY, value: 10, typical: 10, reasons: ['meetsGoal', 'lowVolume'] })
    expect(v.metrics.find((m) => m.id === 'paid')!.status).toMatchObject({ status: 'unknown', reasons: ['lowVolume'] })
    expect(v.views![0]).toMatchObject({
      funnel: {
        steps: [
          { metric: 'cart', label: 'Cart opened' },
          { metric: 'paid', label: 'Paid' }
        ],
        reasons: [{ step: 2, metric: 'paid', by: 'reason', labels: { LOW: 'Score too low' } }]
      },
      markers: ['promo']
    })
  })
})

describe('labels of a log source', () => {
  const logs = { id: 'backend', label: 'Backend', connection: 'es', index: 'logs-*', groupField: 'error.code', userField: 'user.id', valueLabels: { 'error.code': { E42: 'The bank did not answer' } }, fieldLabels: { 'trace.id': 'Trace' } }

  it('labels a day’s groups and names the fields of a person’s documents', async () => {
    const r = rig({ text: file({ logs: [logs] }, [{ ...event('a'), logs: ['backend'] }]) })
    const day = addDays(TODAY, -1)
    provider(r, 'elastic-apm').logDays = async () => ({
      total: [{ day, value: 3 }],
      groups: [
        { segment: 'E42', days: [{ day, value: 2 }] },
        { segment: 'E7', days: [{ day, value: 1 }] }
      ],
      people: [],
      truncated: false
    })
    const insight = new MetricsInsight(r.service.insightAccess())
    const detail = await insight.dayDetail('work', 'a', day)
    expect(detail.ok && detail.detail.logs[0]!.groups).toEqual([
      { segment: 'E42', label: 'The bank did not answer', value: 2, typical: 0 },
      { segment: 'E7', value: 1, typical: 0 }
    ])
    const v = await r.service.view('work')
    expect(v.personSources).toEqual([{ id: 'logs:backend', label: 'Backend', kind: 'logs', provider: 'elastic-apm', fieldLabels: { 'trace.id': 'Trace' } }])
  })
})

describe('a query its source cannot split', () => {
  it('is not asked and takes nothing of the budget, on a day and over a range', async () => {
    const { r, insight, asked } = setup()
    // The source says a split of this query takes no request: it has none to make.
    r.provider.breakdownRequests = () => 0
    const access = r.service.insightAccess()
    const day = await insight.dayDetail('work', 'a', TODAY)
    expect(day).toMatchObject({ ok: true, detail: { breakdowns: [] } })
    expect(await insight.breakdownDays('work', 'a', 'reason', 7)).toMatchObject({ ok: true, detail: { segments: [], error: { code: 'providerMismatch' } } })
    expect(asked).toEqual([])
    let left = 0
    while (access.charge(r.config.connections[0]!, 1)) left++
    expect(left).toBe(METRIC_BUDGETS['mixpanel']!.perHour)
  })
})

describe('a campaign in full', () => {
  const campaignFile = JSON.stringify({
    format: 'workhub.metrics',
    version: 1,
    metrics: [event('a'), { id: 'promo', label: 'Promo push', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'cmp-1', stat: 'sent' } }]
  })
  const detail: CampaignDetail = {
    id: 'cmp-1',
    name: 'Weekend promotion',
    channel: 'PUSH',
    title: 'Weekend deals',
    message: 'Pay in installments this weekend.',
    fromDay: '2026-11-08',
    toDay: '2026-11-10',
    attributionHours: 36,
    totals: { sent: 9000, click: 200, unique_click: 190, ctr: 3.1 },
    goals: [{ name: 'Order paid', event: 'Order Paid', primary: true, viewed: { people: 30, times: 45, rate: 0.5 }, clicked: { people: 4, times: 6, rate: 2.1 } }],
    platforms: [{ platform: 'ANDROID', totals: { sent: 7000 } }]
  }
  function setupCampaign() {
    const r = rig({ text: campaignFile })
    const engage = provider(r, 'moengage')
    const asked: string[] = []
    engage.campaignDetail = async (id) => {
      asked.push(id)
      return detail
    }
    engage.campaignDetailRequests = () => 2
    return { r, engage, asked, insight: new MetricsInsight(r.service.insightAccess()) }
  }

  it('reads the campaign of a campaign metric once and keeps it ten minutes in memory', async () => {
    const { r, asked, insight } = setupCampaign()
    const first = await insight.campaignDetail('work', 'promo')
    expect(first).toEqual({ ok: true, detail: { metricId: 'promo', campaign: detail, readAt: r.clock.now } })
    await insight.campaignDetail('work', 'promo')
    expect(asked).toEqual(['cmp-1'])
    r.clock.advance(DAY_DETAIL_CACHE_MS + MIN)
    await insight.campaignDetail('work', 'promo')
    expect(asked).toEqual(['cmp-1', 'cmp-1'])
  })

  it('charges what the source says a read takes, from the whole hour', async () => {
    const { r, insight } = setupCampaign()
    const access = r.service.insightAccess()
    const { perHour } = METRIC_BUDGETS['moengage']!
    for (let i = 0; i < perHour - 2; i++) access.charge(r.config.connections[1]!, 1)
    // The two requests left fit: reads by hand may use the part the scheduled reads leave.
    expect(await insight.campaignDetail('work', 'promo')).toMatchObject({ ok: true, detail: { campaign: { id: 'cmp-1' } } })
    expect(access.charge(r.config.connections[1]!, 1)).toBe(false)
  })

  it('says a spent budget and a failed read without keeping them, and never shows a secret', async () => {
    const { r, engage, asked, insight } = setupCampaign()
    engage.campaignDetail = async () => {
      throw new MetricConnectionError('MoEngage refused the sign-in tok-b', 'auth')
    }
    const refused = await insight.campaignDetail('work', 'promo')
    expect(refused).toMatchObject({ ok: true, detail: { metricId: 'promo', error: { code: 'auth' } } })
    expect(JSON.stringify(refused)).not.toContain('tok-b')
    // A failed read is asked again, not answered from memory.
    engage.campaignDetail = async (id) => {
      asked.push(id)
      return detail
    }
    expect(await insight.campaignDetail('work', 'promo')).toMatchObject({ ok: true, detail: { campaign: { id: 'cmp-1' } } })
    r.clock.advance(DAY_DETAIL_CACHE_MS + MIN)
    for (let i = 0; i < METRIC_BUDGETS['moengage']!.perHour; i++) r.service.insightAccess().charge(r.config.connections[1]!, 1)
    expect(await insight.campaignDetail('work', 'promo')).toEqual({ ok: true, detail: { metricId: 'promo', readAt: r.clock.now, stale: 'budget' } })
  })

  it('refuses a metric that is not a campaign, a profile without a file and a source that cannot read one', async () => {
    const { engage, insight } = setupCampaign()
    expect(await insight.campaignDetail('work', 'a')).toEqual({ ok: false, reason: 'unknown' })
    expect(await insight.campaignDetail('work', 'nope')).toEqual({ ok: false, reason: 'unknown' })
    expect(await insight.campaignDetail('other', 'promo')).toEqual({ ok: false, reason: 'noFile' })
    engage.campaignDetail = undefined
    expect(await insight.campaignDetail('work', 'promo')).toEqual({ ok: false, reason: 'unsupported' })
  })

  it('goes through the bridge with its arguments checked there', async () => {
    const { r, insight, asked } = setupCampaign()
    const handlers = new Map<string, (...args: any[]) => unknown>()
    registerMetricsIpc({ handle: (channel, listener) => void handlers.set(channel, listener), on: () => undefined }, { service: r.service, insight, pickFile: async () => null, saveFile: async () => null, saveImage: async () => null })
    const call = (...args: unknown[]) => handlers.get('metrics:campaignDetail')!({} as never, ...args)
    expect(await call('work', 'promo')).toMatchObject({ ok: true, detail: { campaign: { id: 'cmp-1' } } })
    // `fresh` asks the source again; anything that is not `true` does not.
    await call('work', 'promo', 'yes')
    expect(asked).toEqual(['cmp-1'])
    // Past the gap between two reads asked for: the source is asked again.
    r.clock.advance(CAMPAIGN_FRESH_GAP_MS + MIN)
    await call('work', 'promo', true)
    expect(asked).toEqual(['cmp-1', 'cmp-1'])
    for (const bad of [undefined, 5, '', 'x'.repeat(201)]) expect(await call('work', bad)).toEqual({ ok: false, reason: 'invalid' })
    expect(await call(42, 'promo')).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('the numbers of a campaign that is over', () => {
  const DAY = 24 * 60 * MIN
  const campaignFile = JSON.stringify({
    format: 'workhub.metrics',
    version: 1,
    metrics: [{ id: 'promo', label: 'Promo push', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'cmp-1', stat: 'sent' } }]
  })
  /** A one-time campaign sent `daysAgo` days before the test's clock, read through today. */
  const sent = (daysAgo: number, over: Partial<CampaignDetail> = {}): CampaignDetail => ({
    id: 'cmp-1',
    name: 'Weekend promotion',
    channel: 'PUSH',
    deliveryType: 'ONE_TIME',
    sentAt: NOON - daysAgo * DAY,
    title: 'Weekend deals',
    message: 'Pay in installments this weekend.',
    fromDay: addDays(TODAY, -daysAgo - 1),
    toDay: TODAY,
    totals: { sent: 9000, click: 200 },
    goals: [{ name: 'Order paid', primary: true, viewed: { people: 30, times: 45, rate: 0.5 } }],
    platforms: [{ platform: 'ANDROID', totals: { sent: 7000 } }],
    ...over
  })
  function memoryStore(initial?: CampaignsStored) {
    let saved = initial
    return { load: (fallback: CampaignsStored) => saved ?? fallback, save: (value: CampaignsStored) => void (saved = JSON.parse(JSON.stringify(value)) as CampaignsStored), flush: () => undefined, read: () => saved }
  }
  function setupStored(answer: CampaignDetail, store = memoryStore()) {
    const r = rig({ text: campaignFile })
    const engage = provider(r, 'moengage')
    let asked = 0
    engage.campaignDetail = async () => {
      asked++
      return answer
    }
    engage.campaignDetailRequests = () => 2
    return { r, store, asked: () => asked, insight: new MetricsInsight(r.service.insightAccess(), store), again: () => new MetricsInsight(r.service.insightAccess(), store) }
  }
  const spent = (r: Rig): number => {
    let left = 0
    while (r.service.insightAccess().charge(r.config.connections[1]!, 1)) left++
    return METRIC_BUDGETS['moengage']!.perHour - left
  }

  it('tells a campaign that is over: one-time, three whole days after it went out, with those days read', () => {
    expect(campaignIsOver(sent(4), NOON)).toBe(true)
    expect(campaignIsOver(sent(3), NOON)).toBe(false)
    expect(campaignIsOver(sent(10, { toDay: addDays(TODAY, -9) }), NOON)).toBe(false)
    expect(campaignIsOver(sent(10, { deliveryType: 'PERIODIC' }), NOON)).toBe(false)
    const { sentAt: _sentAt, ...never } = sent(10)
    expect(campaignIsOver(never, NOON)).toBe(false)
    // Only a campaign the source calls one-time: one whose kind is not known keeps being read.
    const { deliveryType: _kind, ...unknown } = sent(10)
    expect(campaignIsOver(unknown, NOON)).toBe(false)
  })

  it('waits for the attribution window and for the metric\'s own settle days when they are longer', () => {
    // A goal counts for 7 days: its counts can still move until the day after the window closes.
    expect(campaignIsOver(sent(8, { attributionHours: 168 }), NOON)).toBe(false)
    expect(campaignIsOver(sent(9, { attributionHours: 168 }), NOON)).toBe(true)
    expect(campaignIsOver(sent(4, { attributionHours: 36 }), NOON)).toBe(true)
    expect(campaignIsOver(sent(6), NOON, 7)).toBe(false)
    expect(campaignIsOver(sent(8), NOON, 7)).toBe(true)
  })

  it('takes a stored campaign back field by field: no text, no part of another shape', () => {
    const back = storedCampaignOf({ ...sent(6), extra: 'x' })
    expect(back).toMatchObject({ id: 'cmp-1', totals: { sent: 9000, click: 200 }, goals: [{ name: 'Order paid', primary: true }], platforms: [{ platform: 'ANDROID', totals: { sent: 7000 } }] })
    expect(back).not.toHaveProperty('title')
    expect(back).not.toHaveProperty('message')
    expect(back).not.toHaveProperty('extra')
    for (const bad of [null, 'x', { id: 'cmp-1' }, { ...sent(6), platforms: [null] }, { ...sent(6), goals: [null] }, { ...sent(6), goals: [{ viewed: {} }] }, { ...sent(6), fromDay: 'soon' }, { ...sent(6), totals: [] }]) expect(storedCampaignOf(bad)).toBeUndefined()
    // A value of another type inside is dropped, not kept.
    expect(storedCampaignOf({ ...sent(6), totals: { sent: 5, click: 'many' } })?.totals).toEqual({ sent: 5 })
  })

  it('stores its numbers without what it said, and answers from there with no request, also after a restart', async () => {
    const { r, store, asked, insight, again } = setupStored(sent(6))
    const first = await insight.campaignDetail('work', 'promo')
    // The read itself still shows what the message said.
    expect(first).toMatchObject({ ok: true, detail: { campaign: { title: 'Weekend deals', totals: { sent: 9000 } } } })
    expect(JSON.stringify(store.read())).not.toContain('Weekend deals')
    expect(JSON.stringify(store.read())).not.toContain('installments')
    r.clock.advance(DAY_DETAIL_CACHE_MS + MIN)
    const later = await insight.campaignDetail('work', 'promo')
    expect(asked()).toBe(1)
    expect(later).toMatchObject({ ok: true, detail: { metricId: 'promo', storedAt: NOON, readAt: NOON, campaign: { id: 'cmp-1', totals: { sent: 9000, click: 200 }, goals: [{ name: 'Order paid' }] } } })
    expect(later.ok && later.detail.campaign?.title).toBeUndefined()
    // The app starts again: nothing is asked, nothing is charged.
    const restarted = await again().campaignDetail('work', 'promo')
    expect(restarted).toMatchObject({ ok: true, detail: { storedAt: NOON } })
    expect(asked()).toBe(1)
    expect(spent(r)).toBe(2)
  })

  it('asks the source again when told to, and stores the new numbers', async () => {
    const { r, asked, insight } = setupStored(sent(6))
    await insight.campaignDetail('work', 'promo')
    r.clock.advance(DAY_DETAIL_CACHE_MS + MIN)
    const fresh = await insight.campaignDetail('work', 'promo', true)
    expect(asked()).toBe(2)
    expect(fresh).toMatchObject({ ok: true, detail: { campaign: { title: 'Weekend deals' } } })
    expect(fresh.ok && fresh.detail.storedAt).toBeUndefined()
    // Asked again inside the ten minutes: the answer just read, not another request.
    await insight.campaignDetail('work', 'promo')
    expect(asked()).toBe(2)
  })

  it('does not store a campaign whose numbers can still change', async () => {
    const { r, store, asked, insight } = setupStored(sent(1))
    await insight.campaignDetail('work', 'promo')
    expect(store.read()).toBeUndefined()
    r.clock.advance(DAY_DETAIL_CACHE_MS + MIN)
    await insight.campaignDetail('work', 'promo')
    expect(asked()).toBe(2)
  })

  it('keeps showing the stored numbers when reading again fails, next to why, and asks at most once every five minutes', async () => {
    const { r, asked, insight } = setupStored(sent(6))
    await insight.campaignDetail('work', 'promo')
    // Read again a moment later: the answer just read, not another request.
    await insight.campaignDetail('work', 'promo', true)
    expect(asked()).toBe(1)
    r.clock.advance(CAMPAIGN_FRESH_GAP_MS + MIN)
    provider(r, 'moengage').campaignDetail = async () => {
      throw new MetricConnectionError('down', 'unreachable')
    }
    const failed = await insight.campaignDetail('work', 'promo', true)
    expect(failed).toMatchObject({ ok: true, detail: { metricId: 'promo', storedAt: NOON, error: { code: 'unreachable' }, campaign: { id: 'cmp-1', totals: { sent: 9000 } } } })
    // The failure is not kept: opened again, the stored numbers show without it.
    const reopened = await insight.campaignDetail('work', 'promo')
    expect(reopened).toMatchObject({ ok: true, detail: { storedAt: NOON, campaign: { id: 'cmp-1' } } })
    expect(reopened.ok && reopened.detail.error).toBeUndefined()
  })

  it('keys a stored campaign by the connection as it is set up, drops entries that are not campaigns and keeps the newest', async () => {
    expect(campaignStoreKey(['a'], 'cmp-1')).not.toBe(campaignStoreKey(['b'], 'cmp-1'))
    expect(campaignStoreKey(['a'], 'cmp-1')).toMatch(/^[0-9a-f]{32}$/)
    // Under the very key the read uses: a damaged row is not answered from, a whole one is.
    const c = moengage()
    const realKey = campaignStoreKey([[c.id, c.provider, c.endpoint, c.settings, c.secretRef]], 'cmp-1')
    const damaged = memoryStore({ campaigns: { [realKey]: { at: 1, campaign: { ...sent(6), platforms: [null] } as never }, y: null as never } })
    const { asked, insight } = setupStored(sent(6), damaged)
    await insight.campaignDetail('work', 'promo')
    expect(asked()).toBe(1)
    const whole = setupStored(sent(6), memoryStore({ campaigns: { [realKey]: { at: 5, campaign: sent(6) } } }))
    expect(await whole.insight.campaignDetail('work', 'promo')).toMatchObject({ ok: true, detail: { storedAt: 5 } })
    expect(whole.asked()).toBe(0)
    const many: CampaignsStored = { campaigns: Object.fromEntries(Array.from({ length: CAMPAIGNS_STORED_MAX }, (_, i) => [`k${i}`, { at: i, campaign: { ...sent(6), id: `old-${i}` } }])) }
    const full = setupStored(sent(6), memoryStore(many))
    await full.insight.campaignDetail('work', 'promo')
    const kept = Object.keys(full.store.read()!.campaigns)
    expect(kept).toHaveLength(CAMPAIGNS_STORED_MAX)
    expect(kept).not.toContain('k0')
    expect(kept).toContain('k1')
  })
})
