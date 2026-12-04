// The view dashboard's charts (Health → Metrics with a view): the geometry of the funnel as columns,
// rings and a flow, the "out of every 100" grid, the trend and its goal, the 100 % columns per day,
// the remembered chart per view, and the dashboard as rendered. Synthetic names only.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@workhub/core'
import { BREAKDOWN_OTHER, type MetricRow, type MetricViewInfo } from '../src/shared/metrics-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import {
  arcPath,
  bandOn,
  COLUMN_MIN,
  FLOW_LOST,
  FLOW_TOTAL,
  flowLayout,
  foldShares,
  funnelChartKey,
  funnelChartPref,
  funnelChartShown,
  funnelChartsFor,
  funnelColumns,
  nearestIndex,
  niceScale,
  parseFunnelChartPrefs,
  percentColumns,
  radialBars,
  RADIAL_TRACK,
  reasonSlots,
  ringsLayout,
  scaledGoal,
  smoothPath,
  splitByPass,
  trendLayout,
  waffleCounts
} from '../src/renderer/lib/dashboardCharts'
import { lostShares, plainSentence, summaryParts, summaryText, type ReasonShare } from '../src/renderer/lib/metricsDashboard'
import { buildSummary, summaryLines } from '../src/renderer/lib/metricsSummary'
import { DEFAULT_PREFS, parsePrefs } from '../src/renderer/lib/prefs'
import { ViewDashboard } from '../src/renderer/screens/health/ViewDashboard'

const share = (segment: string, value: number, total: number): ReasonShare => ({ segment, label: segment, value, share: (value / total) * 100 })

describe('the funnel chart choice', () => {
  it('offers rings up to five steps and the flow only with reasons; shows the remembered one when it can, Columns otherwise', () => {
    expect(funnelChartsFor(3, true)).toEqual(['columns', 'rings', 'flow'])
    expect(funnelChartsFor(6, true)).toEqual(['columns', 'flow'])
    expect(funnelChartsFor(3, false)).toEqual(['columns', 'rings'])
    expect(funnelChartShown('flow', ['columns', 'rings'])).toBe('columns')
    expect(funnelChartShown('rings', ['columns', 'rings'])).toBe('rings')
    expect(funnelChartShown(undefined, ['columns', 'rings', 'flow'])).toBe('columns')
  })

  it('remembers a choice per profile and view, forgets Columns (the default), and reads back only known charts', () => {
    const key = funnelChartKey('work', 'onboarding')
    const one = funnelChartPref({}, key, 'rings')
    expect(one).toEqual({ 'work/onboarding': 'rings' })
    expect(funnelChartPref({ ...one, 'work/other': 'flow' }, key, 'columns')).toEqual({ 'work/other': 'flow' })
    expect(parseFunnelChartPrefs({ a: 'rings', b: 'pie', c: 'columns', d: 7 })).toEqual({ a: 'rings' })
    expect(parseFunnelChartPrefs(['rings'])).toEqual({})
    expect(parsePrefs(JSON.stringify({ metricsFunnelChart: { 'work/onboarding': 'flow' } })).metricsFunnelChart).toEqual({ 'work/onboarding': 'flow' })
    expect(DEFAULT_PREFS.metricsFunnelChart).toEqual({})
  })

  afterEach(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage
  })

  it('persists the switch in the saved preferences', async () => {
    const store = new Map<string, string>()
    ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) }
    const { rememberFunnelChart } = await import('../src/renderer/lib/prefs')
    rememberFunnelChart('work/onboarding', 'flow')
    expect(parsePrefs(store.get('workhub.prefs')!).metricsFunnelChart).toEqual({ 'work/onboarding': 'flow' })
    rememberFunnelChart('work/onboarding', 'columns')
    expect(parsePrefs(store.get('workhub.prefs')!).metricsFunnelChart).toEqual({})
  })
})

describe('reasons', () => {
  it('colors segments by the split order, "Other" gray, so a reason keeps its color', () => {
    const slots = reasonSlots([{ segment: 'approved' }, { segment: 'declined' }, { segment: BREAKDOWN_OTHER }, { segment: 'timeout' }])
    expect([...slots]).toEqual([
      ['approved', 1],
      ['declined', 2],
      [BREAKDOWN_OTHER, 0],
      ['timeout', 3]
    ])
  })

  it('splits off the segment that went on and makes the rest shares of the lost', () => {
    const shares = [share('approved', 50, 100), share('declined', 30, 100), share('timeout', 20, 100)]
    const split = splitByPass(shares, 'approved')
    expect(split.total).toBe(100)
    expect(split.pass?.segment).toBe('approved')
    expect(split.lostTotal).toBe(50)
    expect(split.lost.map((s) => [s.segment, s.share])).toEqual([
      ['declined', 60],
      ['timeout', 40]
    ])
    expect(splitByPass(shares, undefined).lost).toHaveLength(3)
    expect(splitByPass(shares, 'missing').pass).toBeUndefined()
    expect(lostShares(shares, 'approved').map((s) => s.share)).toEqual([60, 40])
  })

  it('folds the tail into "Other", adding to an "Other" already there', () => {
    const shares = [share('a', 40, 100), share('b', 25, 100), share('c', 15, 100), share('d', 10, 100), share(BREAKDOWN_OTHER, 10, 100)]
    const folded = foldShares(shares, 3, 'Other')
    expect(folded.map((s) => s.segment)).toEqual(['a', 'b', BREAKDOWN_OTHER])
    expect(folded[2]).toMatchObject({ label: 'Other', value: 35, share: 35 })
    expect(foldShares(shares.slice(0, 3), 3, 'Other')).toHaveLength(3)
  })
})

describe('out of every 100', () => {
  it('always adds up to 100 whole cells, the largest remainders rounded up', () => {
    expect(waffleCounts([1570, 990, 557, 220, 62])).toEqual([46, 29, 16, 7, 2])
    for (const values of [[1, 1, 1], [2, 2, 2, 2, 2, 2, 2], [999, 1], [0.4, 0.4, 99.2], [5, 0, 5]]) expect(waffleCounts(values).reduce((a, b) => a + b, 0)).toBe(100)
    expect(waffleCounts([1, 1, 1])).toEqual([34, 33, 33])
    expect(waffleCounts([5, 0, 5])).toEqual([50, 0, 50])
    expect(waffleCounts([0, 0])).toEqual([0, 0])
  })
})

describe('goals on a chart', () => {
  it('scales a count goal by the days of the range, a rate as it is, and shades only what is on the scale', () => {
    expect(scaledGoal({ min: 300 }, 'count', 7)).toEqual({ min: 2100 })
    expect(scaledGoal({ min: 25, max: 30 }, 'rate', 7)).toEqual({ min: 25, max: 30 })
    expect(scaledGoal(undefined, 'count', 7)).toBeUndefined()
    expect(bandOn({ min: 25, max: 30 }, 40)).toEqual([25, 30])
    expect(bandOn({ min: 300 }, 1000)).toEqual([300, 1000])
    expect(bandOn({ max: 5 }, 10)).toEqual([0, 5])
    expect(bandOn({ min: 50 }, 40)).toBeNull()
  })
})

describe('the funnel as columns', () => {
  const steps = [
    { kind: 'count' as const, value: 1000 },
    { kind: 'count' as const, value: 250, goal: { min: 240, max: 300 } },
    { kind: 'rate' as const, value: 42 },
    { kind: 'count' as const, value: 1 }
  ]

  it('puts the first column at the left edge and the last at the right one, on one scale', () => {
    const l = funnelColumns(steps, 1000, 200)
    expect(l.columns[0]!.x).toBe(0)
    expect(l.columns.at(-1)!.x + l.columns.at(-1)!.width).toBeCloseTo(1000)
    expect(l.max).toBe(1000)
    expect(l.columns[0]!.height).toBe(200)
    expect(l.columns[0]!.y).toBe(0)
    expect(l.columns[1]!.height).toBe(50)
    // A rate is a track only; a tiny count keeps a visible sliver.
    expect(l.columns[2]!.drawn).toBe(false)
    expect(l.columns[3]!.height).toBe(COLUMN_MIN)
    expect(l.columns.every((c) => c.width <= 240)).toBe(true)
  })

  it('joins drawn columns with ribbons, none next to a rate, and centers a chip between each pair', () => {
    const l = funnelColumns(steps, 1000, 200)
    expect(l.ribbons[0]).toMatch(/^M/)
    expect(l.ribbons[1]).toBe('')
    expect(l.ribbons[2]).toBe('')
    expect(l.gaps[0]).toBeCloseTo((l.columns[0]!.x + l.columns[0]!.width + l.columns[1]!.x) / 2)
  })

  it('draws a goal with two ends as a band, one with a single end as a line, and grows the scale to hold it', () => {
    const l = funnelColumns(steps, 1000, 200)
    expect(l.columns[1]!.goal).toEqual({ y: 200 - (300 / 1000) * 200, height: (60 / 1000) * 200 })
    const one = funnelColumns([{ kind: 'count', value: 100, goal: { min: 150 } }, { kind: 'count', value: 50 }], 600, 100)
    expect(one.max).toBe(150)
    expect(one.columns[0]!.goal).toEqual({ y: 0, height: 0 })
  })
})

describe('rings and radial bars', () => {
  it('draws arcs clockwise from 12 o\'clock, a whole turn as two halves', () => {
    expect(arcPath(100, 100, 50, 0, 0.25)).toBe('M100 50 A50 50 0 0 1 150 100')
    expect(arcPath(100, 100, 50, 0, 0.75)).toContain(' 0 1 1 ')
    expect(arcPath(100, 100, 50, 0, 1).match(/A/g)).toHaveLength(2)
    expect(arcPath(100, 100, 50, 0.3, 0.3)).toBe('')
  })

  it('makes each step a ring from the outside in, as its share of the first; a larger step fills its ring', () => {
    const l = ringsLayout(
      [
        { kind: 'count', value: 400 },
        { kind: 'count', value: 100, goal: { min: 100, max: 120 } },
        { kind: 'count', value: 600, goal: { min: 50 } },
        { kind: 'rate', value: 10 }
      ],
      240
    )
    expect(l.rings.map((r) => r.fraction)).toEqual([1, 0.25, 1, 0])
    expect(l.rings[2]!.over).toBe(true)
    expect(l.rings[3]!.drawn).toBe(false)
    expect(l.rings[1]!.goal).toEqual([0.25, 0.3])
    expect(l.rings[2]!.goalTick).toBe(0.125)
    expect(l.rings[0]!.r).toBeGreaterThan(l.rings[1]!.r)
    expect(l.inner).toBeGreaterThan(30)
  })

  it('gives the largest radial bar three quarters of a turn and the others their share of it', () => {
    const l = radialBars([200, 100, 0], 220)
    expect(l.bars.map((b) => b.turns)).toEqual([RADIAL_TRACK, RADIAL_TRACK / 2, 0])
    expect(l.bars[0]!.r).toBeGreaterThan(l.bars[1]!.r)
  })
})

describe('the flow', () => {
  const lost = [
    { key: 'declined', value: 990 },
    { key: 'timeout', value: 557 },
    { key: 'limit', value: 220 },
    { key: 'blocked', value: 2 }
  ]

  it('goes from the total to went on and lost, then to each lost reason, inside the height', () => {
    const l = flowLayout({ total: 3339, pass: { key: 'approved', value: 1570 }, lost, width: 1000, height: 240, left: 120, right: 270 })
    expect(l.nodes.map((n) => n.key)).toEqual([FLOW_TOTAL, 'approved', FLOW_LOST, 'declined', 'timeout', 'limit', 'blocked'])
    expect(l.links.map((k) => k.key)).toEqual([`${FLOW_TOTAL}>approved`, `${FLOW_TOTAL}>${FLOW_LOST}`, `${FLOW_LOST}>declined`, `${FLOW_LOST}>timeout`, `${FLOW_LOST}>limit`, `${FLOW_LOST}>blocked`])
    const right = l.nodes.slice(3)
    for (const n of l.nodes) expect(n.y + n.height).toBeLessThanOrEqual(l.height + 0.001)
    // Every reason keeps a visible node and room for its label below the one before.
    for (const [i, n] of right.entries()) {
      expect(n.height).toBeGreaterThanOrEqual(2)
      if (i > 0) expect(n.y - right[i - 1]!.y).toBeGreaterThanOrEqual(18 - 0.001)
    }
    const nodes = new Map(l.nodes.map((n) => [n.key, n]))
    expect(nodes.get(FLOW_TOTAL)!.x).toBe(120)
    expect(nodes.get('declined')!.x + 12).toBe(1000 - 270)
    expect(nodes.get('approved')!.height / nodes.get(FLOW_LOST)!.height).toBeCloseTo(1570 / 1769, 2)
  })

  it('without a segment that went on, goes from the total straight to each reason', () => {
    const l = flowLayout({ total: 1769, lost, width: 800, height: 200, left: 100, right: 200 })
    expect(l.nodes.map((n) => n.key)).toEqual([FLOW_TOTAL, 'declined', 'timeout', 'limit', 'blocked'])
    expect(l.links.every((k) => k.from === FLOW_TOTAL)).toBe(true)
  })
})

describe('the trend', () => {
  it('picks a nice top and ticks from 0', () => {
    expect(niceScale(3633)).toEqual({ top: 4000, ticks: [0, 1000, 2000, 3000, 4000] })
    expect(niceScale(37.5)).toEqual({ top: 40, ticks: [0, 10, 20, 30, 40] })
    expect(niceScale(0)).toEqual({ top: 1, ticks: [0, 1] })
  })

  it('draws a smooth line that never overshoots between two days', () => {
    const pts = [
      [0, 10],
      [10, 10],
      [20, 50],
      [30, 50],
      [40, 0]
    ] as const
    const d = smoothPath(pts)
    expect(d.startsWith('M0 10')).toBe(true)
    const ys = [...d.matchAll(/C[\d.-]+ ([\d.-]+),[\d.-]+ ([\d.-]+),/g)].flatMap((m) => [Number(m[1]), Number(m[2])])
    for (const y of ys) {
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(50)
    }
    expect(smoothPath([])).toBe('')
  })

  it('places days across the width, skips days without a value, and shades the goal on the same scale', () => {
    const days = [{ day: '2026-03-01', value: 20 }, { day: '2026-03-02' }, { day: '2026-03-03', value: 30 }]
    const l = trendLayout(days, { width: 400, height: 200, left: 40, right: 10, goal: { min: 25, max: 30 } })
    expect(l.xs).toEqual([40, 215, 390])
    expect(l.points.map((p) => p.day)).toEqual(['2026-03-01', '2026-03-03'])
    expect(l.top).toBe(40)
    expect(l.band).toEqual([200 - (30 / 40) * 200, 200 - (25 / 40) * 200])
    expect(l.area.endsWith('Z')).toBe(true)
    expect(nearestIndex(l.xs, 200)).toBe(1)
  })
})

describe('reasons per day as 100 % columns', () => {
  it('stacks each day to the full height with 2 px gaps, colors by segment, and leaves a day without counts empty', () => {
    const detail = { days: ['2026-03-01', '2026-03-02', '2026-03-03'], segments: [{ segment: 'a', values: [30, 0, 0], total: 30 }, { segment: 'b', values: [10, 5, 0], total: 15 }] }
    const slots = reasonSlots(detail.segments)
    const cols = percentColumns(detail, ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04'], slots, 400, 100)
    const [first, second, third, fourth] = cols
    expect(first!.segments.map((s) => [s.segment, s.slot, s.pct])).toEqual([
      ['a', 1, 75],
      ['b', 2, 25]
    ])
    expect(first!.segments.reduce((a, s) => a + s.height, 0) + 2).toBeCloseTo(100)
    expect(first!.segments[0]!.y + first!.segments[0]!.height).toBeCloseTo(100)
    expect(second!.segments).toHaveLength(1)
    expect(second!.segments[0]!.height).toBeCloseTo(100)
    expect(third!.segments).toEqual([])
    expect(fourth!.total).toBe(0)
    expect(first!.width).toBeLessThanOrEqual(44)
  })
})

describe('the summary headline', () => {
  const TODAY = '2026-03-20'
  const series = (values: number[]) => values.map((value, i) => ({ day: addDays(TODAY, i - values.length), value }))
  const row = (over: Partial<MetricRow> & { id: string }): MetricRow => ({ label: over.id, kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: [], ...over })
  const signups = row({ id: 'signups', label: 'Signed up', days: series([100, 100, 100, 100, 100, 100, 100, 120]) })
  const orders = row({ id: 'orders', label: 'Placed an order', type: 'elastic.count', days: series([50, 50, 50, 50, 50, 50, 50, 39]) })
  const funnel = { steps: [{ metric: 'signups', label: 'Signed up' }, { metric: 'orders', label: 'Placed an order' }], reasons: [{ step: 2, metric: 'orders', by: 'result', pass: 'ok' }] }
  const reasons = new Map([[2, [share('ok', 60, 100), share('declined', 30, 100), share('timeout', 10, 100)]]])

  it('marks the key numbers and the main reason, which is never the segment that went on; copies without the marks', () => {
    const content = buildSummary(undefined, { locale: 'en', range: 'yesterday', today: TODAY, viewLabel: 'Orders', rows: [signups, orders], funnel, reasons })
    expect(content.kind).toBe('rows')
    const lines = summaryLines(content)
    const plain = lines.map(plainSentence)
    expect(plain[0]).toBe('Yesterday, placed an order: 39, 22 % less than a typical day.')
    expect(plain.at(-1)).toBe('Biggest drop before placed an order: 68 % lost. Main reason: declined (75 % of the loss).')
    expect(summaryParts(lines[0]!)).toEqual([
      { text: 'Yesterday, placed an order: ', strong: false },
      { text: '39', strong: true },
      { text: ', ', strong: false },
      { text: '22 % less', strong: true, tone: 'bad' },
      { text: ' than a typical day.', strong: false }
    ])
    expect(summaryText('Title', lines)).toBe(['Title', ...plain].join('\n'))
  })
})

describe('the dashboard', () => {
  const now = new Date('2026-03-20T12:00:00').getTime()
  const days = (level: number) => Array.from({ length: 40 }, (_, i) => ({ day: addDays('2026-03-19', i - 39), value: level + (i % 7) * 10 }))
  const rows: MetricRow[] = [
    { id: 'signups', label: 'Signed up', kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: days(300), goal: { min: 250, max: 400 }, status: { status: 'good', day: '2026-03-19', reasons: ['meetsGoal'] } },
    { id: 'orders', label: 'Placed an order', kind: 'count', direction: 'downIsBad', type: 'elastic.count', days: days(100) },
    { id: 'checks', label: 'Payment checks', kind: 'count', direction: 'downIsBad', type: 'elastic.count', days: days(120), breakdowns: ['result'] }
  ]
  const view: MetricViewInfo = {
    id: 'shop',
    label: 'Shop',
    metrics: ['signups', 'orders'],
    logs: [],
    funnel: { steps: [{ metric: 'signups', label: 'Signed up' }, { metric: 'orders', label: 'Placed an order' }], reasons: [{ step: 2, metric: 'checks', by: 'result', pass: 'ok' }] }
  }

  afterEach(() => {
    delete (globalThis as { window?: unknown }).window
  })

  it('leads with the summary section holding one cell per metric, then the funnel as columns (the default); asks nothing while rendering', () => {
    const breakdownDays = vi.fn()
    ;(globalThis as { window?: unknown }).window = { hub: { metrics: { breakdownDays } } }
    const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(ViewDashboard, { profileId: 'p', view, rows, now })))
    const at = (id: string) => html.indexOf(`data-testid="${id}"`)
    expect(at('dashboard-summary')).toBeGreaterThan(-1)
    expect(at('dashboard-summary')).toBeLessThan(at('dashboard-funnel'))
    // The cells live inside the summary section, before the funnel; the standalone trend and the KPI tiles are gone.
    expect(at('metric-card')).toBeGreaterThan(at('dashboard-summary'))
    expect(at('metric-card')).toBeLessThan(at('dashboard-funnel'))
    expect(html).not.toContain('data-testid="dashboard-trend"')
    expect(html).toContain('data-chart="columns"')
    expect(html.match(/data-testid="metric-card"/g)).toHaveLength(2)
    expect(html).not.toContain('kpi-tile')
    expect(html.match(/data-testid="funnel-step"/g)).toHaveLength(2)
    expect(html.match(/data-testid="funnel-column"/g)).toHaveLength(2)
    expect(html).toContain('data-testid="funnel-goal"')
    expect(html).toContain('data-testid="funnel-chart-switch"')
    expect(html).toContain('data-testid="status-light"')
    // The reasons are not read yet: no grid "out of every 100"; a cell opens closed, so nothing of its trend is drawn.
    expect(html).not.toContain('data-testid="dashboard-waffle"')
    expect(html).not.toContain('data-testid="metric-cell-detail"')
    expect(breakdownDays).not.toHaveBeenCalled()
  })
})
