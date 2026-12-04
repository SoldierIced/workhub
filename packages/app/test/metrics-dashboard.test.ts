import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { addDays } from '@workhub/core'
import type { MetricBreakdownDays, MetricRow, MetricViewFunnel, PersonLookupEvent } from '../src/shared/metrics-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { createBreakdownLoader, BREAKDOWN_KEEP_MS } from '../src/renderer/lib/breakdownLoader'
import { campaignConnections, campaignMetricId, campaignMetricSnippet, vendorWord } from '../src/renderer/lib/campaignPicker'
import {
  biggestDrop,
  coversRange,
  formatGoal,
  funnelSteps,
  goalState,
  lastCompleteDay,
  markerDays,
  rangeValue,
  reasonShares,
  sourceKindOfProvider,
  sourceKindOfType,
  splitRangeFor,
  stackableSplits,
} from '../src/renderer/lib/metricsDashboard'
import { timelineGroups } from '../src/renderer/lib/metricsInsight'
import { idNotesLine, labelledFields, sourceNote } from '../src/renderer/lib/metricsViews'
import { MetricCell } from '../src/renderer/screens/health/MetricCell'
import { MetricCellDetail } from '../src/renderer/screens/health/MetricCellDetail'
import { goalBand } from '../src/renderer/screens/health/MetricChart'
import { reasonStack } from '../src/renderer/screens/health/ReasonsPerDay'

const TODAY = '2026-03-20'
/** `values` are the days up to yesterday, oldest first (the last is yesterday). */
const series = (values: number[], end = addDays(TODAY, -1)) => values.map((value, i) => ({ day: addDays(end, i - values.length + 1), value }))
const row = (over: Partial<MetricRow> & { id: string }): MetricRow => ({ label: over.id, kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: [], ...over })

const signups = row({ id: 'signups', label: 'Signed up', days: series([100, 100, 100, 100, 100, 100, 100, 120]), goal: { min: 90 } })
const pushed = row({ id: 'pushed', label: 'Got the push', type: 'moengage.campaign', days: series([60, 60, 60, 60, 60, 60, 60, 60]) })
const orders = row({ id: 'orders', label: 'Placed an order', type: 'elastic.count', days: series([50, 50, 50, 50, 50, 50, 50, 39]) })
const promo = row({ id: 'promo', label: 'Promo sent', type: 'moengage.campaign', days: series([0, 0, 500, 0, 0, 0, 0, 900]) })
const funnel: MetricViewFunnel = {
  steps: [
    { metric: 'signups', label: 'Signed up' },
    { metric: 'pushed', label: 'Got the push' },
    { metric: 'orders', label: 'Placed an order' }
  ],
  reasons: [{ step: 3, metric: 'orders', by: 'reason', labels: { no_credit: 'no remaining credit' } }]
}
describe('sources in words', () => {
  it('names a metric by where it comes from: the app, the backend, the campaigns, or calculated', () => {
    expect(['mixpanel.event', 'mixpanel.funnel', 'elastic.count', 'moengage.campaign', 'ratio'].map(sourceKindOfType)).toEqual(['app', 'app', 'backend', 'campaigns', 'calculated'])
    // A chart of MoEngage's analytics counts what people do in the app: it is not a campaign.
    expect(sourceKindOfType('moengage.chart')).toBe('app')
    expect(['mixpanel', 'moengage', 'elastic-apm', 'other'].map(sourceKindOfProvider)).toEqual(['app', 'campaigns', 'backend', 'calculated'])
  })
})

describe('range values', () => {
  it('compares the last complete day with a typical day, and a week with the 7 days before it', () => {
    expect(rangeValue(signups, addDays(TODAY, -1), 'yesterday')).toEqual({ value: 120, typical: 100, change: { value: 20, unit: 'pct' } })
    const week = rangeValue(row({ id: 'w', days: series([...Array(7).fill(10), ...Array(7).fill(20)]) }), addDays(TODAY, -1), 'week')
    expect(week).toEqual({ value: 140, typical: 70, change: { value: 100, unit: 'pct' } })
    const rate = rangeValue(row({ id: 'r', kind: 'rate', days: series([...Array(7).fill(20), ...Array(7).fill(25)]) }), addDays(TODAY, -1), 'week')
    expect(rate).toEqual({ value: 25, typical: 20, change: { value: 5, unit: 'pts' } })
  })

  it('has nothing to compare without days before, and no value for a range without days', () => {
    expect(rangeValue(row({ id: 'n', days: series([7]) }), addDays(TODAY, -1), 'yesterday')).toEqual({ value: 7 })
    expect(rangeValue(row({ id: 'e' }), addDays(TODAY, -1), 'week')).toEqual({})
    // The history starts inside the week before: no comparison rather than a jump.
    expect(rangeValue(row({ id: 'p', days: series([10, 10, 10, 10, 10, 10, 10, 10]) }), addDays(TODAY, -1), 'week')).toEqual({ value: 70 })
  })

  it('takes the longest lag of the metrics as the last complete day', () => {
    expect(lastCompleteDay([{ lagDays: 1 }, {}], TODAY)).toBe('2026-03-19')
    expect(lastCompleteDay([{ lagDays: 3 }, { lagDays: 1 }], TODAY)).toBe('2026-03-17')
    expect(lastCompleteDay([], TODAY)).toBe('2026-03-19')
  })
})

describe('goals', () => {
  it('writes a range, a minimum or a maximum, per language', () => {
    expect(formatGoal({ min: 25, max: 30 }, 'rate', 'en')).toBe('25–30 %')
    expect(formatGoal({ min: 1000 }, 'count', 'en')).toBe('at least 1,000')
    expect(formatGoal({ max: 5 }, 'rate', 'es')).toBe('como mucho 5 %')
    expect(formatGoal({ min: 1000 }, 'count', 'es')).toBe('al menos 1000')
  })

  it('is below, above or within', () => {
    expect(goalState({ min: 10 }, 9)).toBe('below')
    expect(goalState({ max: 10 }, 11)).toBe('above')
    expect(goalState({ min: 10, max: 20 }, 10)).toBe('within')
  })

  it('shades the band between the ends, from 0 or up to the top when one is open, and none without a goal', () => {
    expect(goalBand({ min: 25, max: 30 }, 100)).toEqual([25, 30])
    expect(goalBand({ min: 300 }, 1000)).toEqual([300, 1000])
    expect(goalBand({ max: 5 }, 10)).toEqual([0, 5])
    expect(goalBand(undefined, 10)).toBeNull()
    expect(goalBand({ min: 50 }, 40)).toBeNull()
  })
})

describe('the funnel', () => {
  it('gives each step its total, its share of the first step and the drop from the step before', () => {
    const steps = funnelSteps(funnel, [signups, pushed, orders], addDays(TODAY, -1), 'yesterday')
    expect(steps.map((s) => [s.label, s.source, s.value])).toEqual([
      ['Signed up', 'app', 120],
      ['Got the push', 'campaigns', 60],
      ['Placed an order', 'backend', 39]
    ])
    expect(steps[0]!.ofFirst).toBe(100)
    expect(steps[1]).toMatchObject({ ofFirst: 50, drop: { lost: 60, pct: 50 } })
    expect(steps[2]!.ofFirst).toBeCloseTo(32.5)
    expect(steps[2]!.drop).toEqual({ lost: 21, pct: 35 })
    expect(steps[2]!.reason).toEqual(funnel.reasons[0])
    expect(biggestDrop(steps)).toBe(1)
    expect(biggestDrop(steps, true)).toBe(2)
  })

  it('shows a step larger than the one before as a rise (daily totals from different sources), and leaves rates and missing values out of the math', () => {
    const steps = funnelSteps(funnel, [signups, row({ id: 'pushed', days: series([200]) }), row({ id: 'orders', kind: 'rate', days: series([40]) })], addDays(TODAY, -1), 'yesterday')
    expect(steps[1]!.drop).toEqual({ lost: -80, pct: (-80 / 120) * 100 })
    expect(steps[2]).not.toHaveProperty('ofFirst')
    expect(steps[2]).not.toHaveProperty('drop')
    expect(biggestDrop(steps)).toBeUndefined()
    expect(funnelSteps(funnel, [signups], addDays(TODAY, -1), 'yesterday')[1]).not.toHaveProperty('value')
  })
})

describe('reasons', () => {
  const detail: MetricBreakdownDays = {
    metricId: 'orders',
    by: 'reason',
    kind: 'count',
    days: ['2026-03-18', '2026-03-19', '2026-03-20'],
    segments: [
      { segment: 'no_credit', values: [10, 55, 3], total: 68 },
      { segment: 'expired', values: [5, 30, 1], total: 36 },
      { segment: '$other', values: [1, 15, 0], total: 16 }
    ],
    readAt: 0
  }

  it('sums the days of the range into shares, labels the raw values and keeps "Other" last', () => {
    const shares = reasonShares(detail, ['2026-03-19'], { no_credit: 'no remaining credit' }, 'Other').map((s) => ({ ...s, share: Math.round(s.share * 100) / 100 }))
    expect(shares).toEqual([
      { segment: 'no_credit', label: 'no remaining credit', value: 55, share: 55 },
      { segment: 'expired', label: 'expired', value: 30, share: 30 },
      { segment: '$other', label: 'Other', value: 15, share: 15 }
    ])
    expect(reasonShares(detail, ['2026-03-10'], undefined, 'Other')).toEqual([])
    expect(reasonShares({ ...detail, kind: 'rate' }, ['2026-03-19'], undefined, 'Other')).toEqual([])
    expect(coversRange(detail, ['2026-03-18', '2026-03-19'])).toBe(true)
    expect(coversRange(detail, ['2026-03-17', '2026-03-18'])).toBe(false)
  })

  it('stacks a split per day for "Reasons per day", "Other" in gray', () => {
    const { series: s, buckets } = reasonStack(detail, { expired: 'Expired offer' }, 'Other')
    expect(s).toEqual([
      { key: 'no_credit', slot: 1, label: 'no_credit' },
      { key: 'expired', slot: 2, label: 'Expired offer' },
      { key: '$other', slot: 0, label: 'Other' }
    ])
    expect(buckets.map((b) => b.total)).toEqual([16, 100, 4])
  })

  it('draws per day only count splits, and asks for the shortest range that covers the days, within the source limit', () => {
    expect(stackableSplits({ breakdowns: ['$steps'] })).toEqual([])
    expect(stackableSplits({ breakdowns: ['$platforms', '$failures'] })).toEqual(['$platforms', '$failures'])
    expect(stackableSplits({})).toEqual([])
    expect(splitRangeFor(2)).toBe(7)
    expect(splitRangeFor(8)).toBe(30)
    expect(splitRangeFor(8, 14)).toBe(7)
    expect(splitRangeFor(120)).toBe(90)
  })
})

describe('markers', () => {
  it('marks the days a marker metric is above 0, with its label', () => {
    const marks = markerDays([promo, signups], ['promo', 'missing'])
    expect([...marks.entries()]).toEqual([
      [addDays(TODAY, -6), ['Promo sent']],
      [addDays(TODAY, -1), ['Promo sent']]
    ])
    expect(markerDays([promo], undefined).size).toBe(0)
  })
})

describe('splits are asked for only on demand', () => {
  const answer = (metricId: string) => ({ ok: true as const, detail: { metricId, by: 'reason', kind: 'count' as const, days: [], segments: [], readAt: 0 } })

  it('asks nothing until loaded, joins asks that overlap and keeps the answer a few minutes', async () => {
    let now = 0
    const fetch = vi.fn(async (_p: string, metricId: string) => answer(metricId))
    const loader = createBreakdownLoader(fetch, () => now)
    expect(loader.peek('p', 'm', 'reason', 30)).toEqual({ status: 'idle' })
    expect(fetch).not.toHaveBeenCalled()
    const [a, b] = await Promise.all([loader.load('p', 'm', 'reason', 30), loader.load('p', 'm', 'reason', 30)])
    expect(a).toEqual(b)
    expect(fetch).toHaveBeenCalledTimes(1)
    await loader.load('p', 'm', 'reason', 30)
    expect(fetch).toHaveBeenCalledTimes(1)
    await loader.load('p', 'm', 'reason', 90)
    expect(fetch).toHaveBeenCalledTimes(2)
    now = BREAKDOWN_KEEP_MS + 1
    await loader.load('p', 'm', 'reason', 30)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('does not keep a failed read, a spent budget or a thrown error, and says why a split is refused', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, detail: { ...answer('m').detail, stale: 'budget' } })
      .mockRejectedValueOnce(new Error('gone'))
      .mockResolvedValueOnce({ ok: false, reason: 'tooLong', maxDays: 14 })
    const loader = createBreakdownLoader(fetch)
    expect((await loader.load('p', 'm', 'r', 30)).status).toBe('ready')
    expect(await loader.load('p', 'm', 'r', 30)).toEqual({ status: 'failed', reason: 'error', message: 'gone' })
    expect(await loader.load('p', 'm', 'r', 30)).toEqual({ status: 'failed', reason: 'tooLong', maxDays: 14 })
    expect(await loader.load('p', 'm', 'r', 30)).toEqual({ status: 'failed', reason: 'tooLong', maxDays: 14 })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('an open cell with splits renders its "Reasons per day" button closed and asks the source nothing', () => {
    const breakdownDays = vi.fn()
    ;(globalThis as { window?: unknown }).window = { hub: { metrics: { breakdownDays } } }
    try {
      const withSplit = { ...signups, breakdowns: ['$os'], status: { status: 'good' as const, day: '2026-03-19', reasons: ['meetsGoal' as const, 'asTypical' as const] } }
      const split = { metric: 'signups', metricLabel: 'Signed up', by: '$os', split: 'By OS' }
      const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricCellDetail, { row: withSplit, profileId: 'p', today: TODAY, rows: [withSplit], split, onCollapse: () => {}, menu: null, now: new Date(`${TODAY}T12:00:00`).getTime() })))
      expect(html).toContain('data-testid="trend-reasons-show"')
      expect(html).not.toContain('data-testid="trend-reasons-chart"')
      // The status and the source stay on the cell above; the detail lists the goal with the numbers.
      expect(html).toMatch(/data-testid="metric-card-goal">at least 90</)
      expect(breakdownDays).not.toHaveBeenCalled()
    } finally {
      delete (globalThis as { window?: unknown }).window
    }
  })

  it('an open cell of a metric split more than one way lets the split be picked, and of one split only does not', () => {
    const breakdownDays = vi.fn(async () => ({ ok: false as const, reason: 'noFile' as const }))
    ;(globalThis as { window?: unknown }).window = { hub: { metrics: { breakdownDays } } }
    try {
      const open = (breakdowns: string[], extra: Record<string, unknown> = {}) =>
        renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricCellDetail, { row: { ...signups, breakdowns }, profileId: 'p', today: TODAY, rows: [signups], onCollapse: () => {}, menu: null, now: new Date(`${TODAY}T12:00:00`).getTime(), ...extra })))
      const two = open(['$os', 'country'])
      expect(two).toContain('data-testid="reasons-split"')
      expect(two.match(/role="radio"[^>]*aria-checked="true"/g)!.length).toBeGreaterThanOrEqual(1)
      expect(two).toContain('country')
      // One way to split it: nothing to pick.
      expect(open(['$os'])).not.toContain('data-testid="reasons-split"')
      // The split handed down (a funnel's reason of this metric) is offered first, then the metric's own ones, without repeats.
      const handed = open(['$os', 'country'], { split: { metric: 'signups', metricLabel: 'Signed up', by: 'country', split: 'By country' } })
      expect(handed.indexOf('By country')).toBeLessThan(handed.lastIndexOf('$os'))
      expect(handed.match(/data-testid="reasons-split"/g)).toHaveLength(1)
      expect(breakdownDays).not.toHaveBeenCalled()
    } finally {
      delete (globalThis as { window?: unknown }).window
    }
  })

  it('a marker metric cell has no traffic light; the open cell flags the marker days and shades the goal', () => {
    const now = new Date(`${TODAY}T12:00:00`).getTime()
    const marks = markerDays([promo], ['promo'])
    const cell = (row: MetricRow, isMarker: boolean) => renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricCell, { row, profileId: 'p', today: TODAY, range: 'yesterday', chart: 'bars', open: false, onToggle: () => {}, isMarker, rows: [row], now })))
    const marker = cell({ ...promo, status: { status: 'bad', day: '2026-03-19', reasons: ['belowGoal'] } }, true)
    expect(marker).toContain('data-testid="kpi-marker"')
    expect(marker).not.toContain('data-testid="status-light"')
    const open = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricCellDetail, { row: signups, profileId: 'p', today: TODAY, rows: [signups], markers: marks, onCollapse: () => {}, menu: null, now })))
    expect(open.match(/data-testid="trend-marker"/g)).toHaveLength(2)
    expect(open).toContain('data-testid="trend-goal"')
    expect(open).toContain('Campaign sent')
  })
})

describe('the People story', () => {
  const ev = (at: string, source: string, title: string): PersonLookupEvent => ({ at: new Date(at).getTime(), source, title })

  it('groups app and backend events by day, newest first, interleaved by time', () => {
    const groups = timelineGroups([ev('2026-03-18T09:00:00', 'users:app', 'App Open'), ev('2026-03-19T10:00:00', 'logs:backend', 'Checkout stopped'), ev('2026-03-19T11:00:00', 'users:app', 'Payment Error'), ev('2026-03-19T09:00:00', 'users:app', 'Checkout Started')])
    expect(groups.map((g) => [g.day, g.events.map((e) => e.title)])).toEqual([
      ['2026-03-19', ['Payment Error', 'Checkout stopped', 'Checkout Started']],
      ['2026-03-18', ['App Open']]
    ])
  })

  it('shows the fields by their labels, the raw name when none', () => {
    expect(labelledFields({ 'service.name': 'checkout-api', 'error.type': 'TimeoutError' }, { 'service.name': 'Service' })).toEqual([
      { key: 'service.name', label: 'Service', value: 'checkout-api' },
      { key: 'error.type', label: 'error.type', value: 'TimeoutError' }
    ])
    expect(labelledFields(undefined, undefined)).toEqual([])
  })

  it('folds the id notes into one line, and hides it when events were found', () => {
    const found = { label: 'Backend errors', idFound: { property: 'customer_id', from: 'profile' as const } }
    const typed = { label: 'Campaign profile', noId: { property: 'customer_id', reason: 'missing' as const } }
    expect(idNotesLine([found, typed], true)).toBeNull()
    expect(idNotesLine([{ label: 'App events' }], false)).toBeNull()
    expect(idNotesLine([found], false)).toEqual({ key: 'metrics.people.idLine.found', params: { sources: 'Backend errors' } })
    expect(idNotesLine([typed], false)).toEqual({ key: 'metrics.people.idLine.typed', params: { sources: 'Campaign profile', property: 'customer_id' } })
    expect(idNotesLine([found, typed], false)).toEqual({ key: 'metrics.people.idLine.both', params: { found: 'Backend errors', typed: 'Campaign profile' } })
  })

  it('gives a source chip a human message: the real error, the spent budget, or the hourly counts of a signed-in Mixpanel', () => {
    expect(sourceNote({ kind: 'events', provider: 'mixpanel', error: { code: 'auth', detail: 'HTTP 401' } })).toEqual({ key: 'metrics.error.auth', detail: 'HTTP 401', tone: 'danger' })
    expect(sourceNote({ kind: 'logs', provider: 'elastic-apm', stale: 'budget' })).toEqual({ key: 'metrics.day.budget', tone: 'warning' })
    expect(sourceNote({ kind: 'events', provider: 'mixpanel', signIn: true })).toEqual({ key: 'metrics.people.signInHourly', tone: 'info' })
    expect(sourceNote({ kind: 'events', provider: 'mixpanel' })).toBeNull()
  })
})

describe('the campaign picker', () => {
  it('copies a metric for the file with a clean id, the campaign id and the connection', () => {
    expect(campaignMetricId({ id: 'c1', name: 'Weekend Promoción!' })).toBe('campaign.weekend-promocion')
    expect(campaignMetricId({ id: 'c1', name: '!!!' })).toBe('campaign.campaign')
    expect(JSON.parse(campaignMetricSnippet({ id: 'promo-weekend', name: 'Weekend promotion' }, 'acme-engage'))).toEqual({
      id: 'campaign.weekend-promotion',
      label: 'Weekend promotion',
      connection: 'acme-engage',
      query: { type: 'moengage.campaign', campaignId: 'promo-weekend', stat: 'sent', count: 'total' },
      direction: 'downIsBad'
    })
  })

  it('lists the saved MoEngage connections, and in the demo also the ones its file names', () => {
    const saved = [
      { id: 'engage', name: 'Acme engage', provider: 'moengage', kind: 'metrics' },
      { id: 'mp', provider: 'mixpanel', kind: 'metrics' }
    ]
    const metrics = [row({ id: 'p', type: 'moengage.campaign', connectionId: 'demo-engage' }), row({ id: 'q', type: 'mixpanel.event', connectionId: 'demo-analytics' })]
    expect(campaignConnections(saved, { demo: false, metrics })).toEqual([{ id: 'engage', name: 'Acme engage' }])
    expect(campaignConnections(saved, { demo: true, metrics })).toEqual([
      { id: 'engage', name: 'Acme engage' },
      { id: 'demo-engage', name: 'demo-engage' }
    ])
    expect(campaignConnections([], null)).toEqual([])
  })

  it('writes a vendor word as a reader does', () => {
    expect(['PUSH', 'EVENT_TRIGGERED', 'sent'].map(vendorWord)).toEqual(['Push', 'Event triggered', 'Sent'])
  })
})
