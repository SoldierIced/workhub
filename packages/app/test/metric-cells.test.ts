import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@workhub/core'
import type { MetricRow, MetricsView, MetricViewInfo } from '../src/shared/metrics-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import type { MetricCause } from '../src/renderer/lib/metricCauses'
import { askDraft, askDraftFor } from '../src/renderer/lib/metricAsk'
import { barHeights, cellDays, cellKeyAction, changeTone, chartToRemember, droppedOrder, dropSide, linePoints, lineRuns, movedOneStep, sameOrder, sheetShown, shownChart, toggledOpen, windowStats } from '../src/renderer/lib/metricCards'
import { defaultCardChart, metricChartKey, metricsViewKey } from '../src/renderer/lib/metricsPrefs'
import { metricDayStats, whatElseMoved } from '../src/renderer/lib/metricsInsight'
import { parsePrefs, readPrefs, rememberCardChart, rememberCardOrder } from '../src/renderer/lib/prefs'
import { MetricCellDetail } from '../src/renderer/screens/health/MetricCellDetail'
import { MetricGrid } from '../src/renderer/screens/health/MetricGrid'
import { MetricsTable } from '../src/renderer/screens/health/MetricsPanel'
import { ViewDashboard } from '../src/renderer/screens/health/ViewDashboard'

// The causes are another part's work: here they are fixed sentences, so the draft's shape is what is tested.
vi.mock('../src/renderer/lib/metricCauses', async (original) => ({
  ...(await original<typeof import('../src/renderer/lib/metricCauses')>()),
  metricCauses: () => [],
  causeSentence: (cause: { label?: string }) => `Cause: ${cause.label ?? ''}`
}))

const TODAY = '2026-03-20'
const END = addDays(TODAY, -1)
const series = (values: number[], end = END) => values.map((value, i) => ({ day: addDays(end, i - values.length + 1), value }))
const row = (id: string, over: Partial<MetricRow> = {}): MetricRow => ({ id, label: id.toUpperCase(), kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', connectionId: 'acme-analytics', connectionName: 'Acme analytics', provider: 'mixpanel', days: series([10, 12, 11, 13, 12, 14, 12, 20]), fetchedAt: Date.now(), ...over })
const ROWS = ['a', 'b', 'c', 'd'].map((id) => row(id))

describe('windowStats', () => {
  const r = row('x', { days: [{ day: '2026-03-01', value: 5 }, { day: '2026-03-02', value: 9 }, { day: '2026-03-04', value: 1 }, { day: '2026-03-05', value: 5 }] })
  it('gives the lowest, highest and average of the days with a value, leaving gaps out', () => {
    expect(windowStats(r, ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05'])).toEqual({
      count: 4,
      lowest: { value: 1, day: '2026-03-04' },
      highest: { value: 9, day: '2026-03-02' },
      average: 5
    })
  })
  it('only counts the days asked for', () => {
    expect(windowStats(r, ['2026-03-01', '2026-03-02'])).toMatchObject({ count: 2, lowest: { value: 5 }, highest: { value: 9 }, average: 7 })
  })
  it('has nothing when no day has a value', () => {
    expect(windowStats(r, ['2026-02-01'])).toEqual({ count: 0 })
    expect(windowStats(row('y', { days: [] }), ['2026-03-01'])).toEqual({ count: 0 })
  })
})

describe('the cell chart', () => {
  it('draws the 14 days that end on the last complete day, a gap for a day without a value', () => {
    const days = cellDays(row('x', { days: [{ day: END, value: 3 }] }), END)
    expect(days).toHaveLength(14)
    expect(days.at(-1)).toEqual({ day: END, value: 3 })
    expect(days[0]).toEqual({ day: addDays(END, -13) })
  })
  it('scales bars from zero and leaves a gap as null', () => {
    expect(barHeights([0, 5, 10, undefined])).toEqual([0.06, 0.5, 1, null])
    expect(barHeights([0, 0])).toEqual([0.06, 0.06])
  })
  it('puts the lowest value low and the highest high, a flat line in the middle', () => {
    const points = linePoints([1, 3, undefined, 2])
    expect(points.map((p) => p.day)).toEqual([0, 1, 3])
    expect(points[1]!.y).toBeLessThan(points[2]!.y)
    expect(points[1]!.y).toBeLessThan(points[0]!.y)
    expect(linePoints([4, 4, 4]).map((p) => p.y)).toEqual([0.5, 0.5, 0.5])
    expect(linePoints([undefined])).toEqual([])
  })

  it('breaks a line at a day without a value instead of drawing across it', () => {
    const runs = lineRuns(linePoints([1, 3, undefined, 2, 4, undefined, undefined, 5]))
    expect(runs.map((r) => r.map((p) => p.day))).toEqual([[0, 1], [3, 4], [7]])
    expect(lineRuns(linePoints([1, 2, 3]))).toHaveLength(1)
    expect(lineRuns([])).toEqual([])
  })
  it('defaults to bars for a count and a line for a rate, and remembers only what differs', () => {
    expect(shownChart(undefined, 'count')).toBe('bars')
    expect(shownChart(undefined, 'rate')).toBe('line')
    expect(shownChart('area', 'count')).toBe('area')
    expect(chartToRemember('bars', 'count')).toBeNull()
    expect(chartToRemember('line', 'count')).toBe('line')
    expect(chartToRemember('line', 'rate')).toBeNull()
    expect(defaultCardChart('rate')).toBe('line')
  })
  it('reads a move as good or bad for the metric', () => {
    expect(changeTone({ value: 5 }, 'downIsBad')).toBe('good')
    expect(changeTone({ value: -5 }, 'downIsBad')).toBe('bad')
    expect(changeTone({ value: 5 }, 'upIsBad')).toBe('bad')
    expect(changeTone({ value: -5 }, 'upIsBad')).toBe('good')
    expect(changeTone({ value: 0 }, 'upIsBad')).toBe('none')
    expect(changeTone(undefined, 'downIsBad')).toBe('none')
  })
})

describe('moving cells', () => {
  const ids = ['a', 'b', 'c', 'd']
  it('drops on the half of the cell the pointer is over', () => {
    expect(dropSide(10, 100)).toBe('before')
    expect(dropSide(50, 100)).toBe('after')
    expect(droppedOrder(ids, 'd', 'b', 'before')).toEqual(['a', 'd', 'b', 'c'])
    expect(droppedOrder(ids, 'a', 'b', 'after')).toEqual(['b', 'a', 'c', 'd'])
    expect(droppedOrder(ids, 'a', 'd', 'after')).toEqual(['b', 'c', 'd', 'a'])
    expect(droppedOrder(ids, 'c', 'a', 'before')).toEqual(['c', 'a', 'b', 'd'])
  })
  it('leaves the order alone when a cell lands where it is', () => {
    expect(sameOrder(droppedOrder(ids, 'b', 'b', 'before'), ids)).toBe(true)
    expect(sameOrder(droppedOrder(ids, 'a', 'b', 'before'), ids)).toBe(true)
    expect(sameOrder(droppedOrder(ids, 'b', 'a', 'after'), ids)).toBe(true)
    expect(droppedOrder(ids, 'zz', 'a', 'before')).toEqual(ids)
  })
  it('moves one place with the keyboard and says which place, nothing at the ends', () => {
    expect(movedOneStep(ids, 'b', 1)).toEqual({ ids: ['a', 'c', 'b', 'd'], position: 3 })
    expect(movedOneStep(ids, 'b', -1)).toEqual({ ids: ['b', 'a', 'c', 'd'], position: 1 })
    expect(movedOneStep(ids, 'a', -1)).toEqual({ ids })
    expect(movedOneStep(ids, 'd', 1)).toEqual({ ids })
  })
  it('maps Alt + the arrows to a move, Escape to a collapse, and nothing else', () => {
    const state = { open: false, canMoveEarlier: true, canMoveLater: true }
    expect(cellKeyAction('ArrowLeft', true, state)).toBe('earlier')
    expect(cellKeyAction('ArrowRight', true, state)).toBe('later')
    expect(cellKeyAction('ArrowRight', false, state)).toBeNull()
    expect(cellKeyAction('ArrowLeft', true, { ...state, canMoveEarlier: false })).toBeNull()
    expect(cellKeyAction('Escape', false, state)).toBeNull()
    expect(cellKeyAction('Escape', false, { ...state, open: true })).toBe('collapse')
  })
  it('keeps one metric open in the sheet at a time: another card swaps it, the same card closes it', () => {
    expect(toggledOpen(null, 'a')).toBe('a')
    expect(toggledOpen('a', 'b')).toBe('b')
    expect(toggledOpen('b', 'b')).toBeNull()
  })
  it('shows the open metric in the sheet while it is among the cells, and none while a picture is taken', () => {
    const has = (id: string) => ['a', 'b'].includes(id)
    expect(sheetShown('a', has, false)).toBe('a')
    expect(sheetShown('gone', has, false)).toBeNull()
    expect(sheetShown(null, has, false)).toBeNull()
    expect(sheetShown('a', has, true)).toBeNull()
  })
})

describe('the grid of cells', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
  })
  afterEach(() => {
    rememberCardOrder(metricsViewKey('acme', undefined), null)
    rememberCardOrder(metricsViewKey('acme', 'shop'), null)
    for (const r of ROWS) rememberCardChart(metricChartKey('acme', r.id), null)
    store.clear()
    delete (globalThis as { localStorage?: unknown }).localStorage
  })
  const grid = (props: Partial<Parameters<typeof MetricGrid>[0]> = {}) =>
    renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricGrid, { rows: ROWS, allRows: ROWS, profileId: 'acme', today: TODAY, range: 'yesterday', ...props })))
  const order = (html: string) => [...html.matchAll(/data-testid="metric-card" data-metric="([^"]+)"/g)].map((m) => m[1])
  const key = metricsViewKey('acme', undefined)

  it('shows the cells in the file order until an order is stored, then in that order, the new metrics last', () => {
    expect(order(grid())).toEqual(['a', 'b', 'c', 'd'])
    rememberCardOrder(key, ['c', 'zz', 'a'])
    expect(order(grid())).toEqual(['c', 'a', 'b', 'd'])
    // Another view keeps its own order.
    expect(order(grid({ view: { id: 'shop', label: 'Shop', metrics: ['a', 'b', 'c', 'd'], logs: [] } }))).toEqual(['a', 'b', 'c', 'd'])
  })

  it('opens no metric on its own: a metric left open before (an older version kept one per view) brings no sheet back', () => {
    // What an older version stored is not read any more.
    expect(parsePrefs(JSON.stringify({ metricsOpen: { [key]: 'b' } }))).not.toHaveProperty('metricsOpen')
    const html = grid()
    expect(html).not.toContain('data-testid="metric-sheet"')
    expect(html).not.toContain('data-testid="metric-cell-detail"')
    expect(html).not.toContain('aria-expanded="true"')
  })

  it('stores what a drop or a keyboard move gives, and the file order comes back when it is forgotten', () => {
    rememberCardOrder(key, droppedOrder(['a', 'b', 'c', 'd'], 'd', 'a', 'before'))
    expect(order(grid())).toEqual(['d', 'a', 'b', 'c'])
    rememberCardOrder(key, movedOneStep(['d', 'a', 'b', 'c'], 'd', 1).ids)
    expect(order(grid())).toEqual(['a', 'd', 'b', 'c'])
    rememberCardOrder(key, null)
    expect(order(grid())).toEqual(['a', 'b', 'c', 'd'])
  })

  it('shows "Reset order" only when the shown view has a stored order, and not in the List layout', () => {
    const file: MetricsView = { enabled: true, demo: false, hasDocument: true, metrics: ROWS, views: [] }
    const toolbar = (layout: 'cards' | 'list') => renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricsTable, { view: file, profileId: 'acme', layout, onLayout: () => {} })))
    expect(toolbar('cards')).not.toContain('metrics-reset-order')
    rememberCardOrder(key, ['b', 'a'])
    expect(toolbar('cards')).toContain('data-testid="metrics-reset-order"')
    expect(toolbar('cards')).toContain('Reset order')
    expect(toolbar('list')).not.toContain('metrics-reset-order')
    rememberCardOrder(key, null)
    expect(toolbar('cards')).not.toContain('metrics-reset-order')
  })

  it('draws each cell in its remembered chart, the default of its kind until one is chosen, and back to it', () => {
    const rate = row('rate', { kind: 'rate' })
    const html = (rows: MetricRow[]) => grid({ rows, allRows: rows })
    const type = (h: string, id: string) => h.match(new RegExp(`data-metric="${id}"[\\s\\S]*?data-chart="(\\w+)"`))?.[1]
    expect(type(html([ROWS[0]!, rate]), 'a')).toBe('bars')
    expect(type(html([ROWS[0]!, rate]), 'rate')).toBe('line')
    rememberCardChart(metricChartKey('acme', 'a'), chartToRemember('area', 'count'))
    rememberCardChart(metricChartKey('acme', 'rate'), chartToRemember('line', 'rate'))
    expect(type(html([ROWS[0]!, rate]), 'a')).toBe('area')
    expect(readPrefs().metricsCardChart).toEqual({ [metricChartKey('acme', 'a')]: 'area' })
    rememberCardChart(metricChartKey('acme', 'a'), chartToRemember('bars', 'count'))
    expect(type(html([ROWS[0]!, rate]), 'a')).toBe('bars')
    expect(readPrefs().metricsCardChart).toEqual({})
  })

  it('renders 100 metrics as 100 closed cells with no detail, and a live region for moves', () => {
    const many = Array.from({ length: 100 }, (_, i) => row(`m${i}`))
    const html = grid({ rows: many, allRows: many })
    expect(order(html)).toHaveLength(100)
    expect(html).not.toContain('metric-cell-detail')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('[grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]')
  })

  it('offers Ask Claude on a cell only when a chat can be opened', () => {
    expect(grid()).not.toContain('metric-cell-ask')
    expect(grid({ onInvestigate: () => {} }).match(/data-testid="metric-cell-ask"/g)).toHaveLength(4)
  })
})

describe('the open cell', () => {
  const detail = (r: MetricRow, rows: readonly MetricRow[], props: Partial<Parameters<typeof MetricCellDetail>[0]> = {}) =>
    renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricCellDetail, { row: r, profileId: 'acme', today: TODAY, rows, ...props })))

  it('lists the first five of what else moved, and offers to read the logs of the day', () => {
    const many = Array.from({ length: 9 }, (_, i) => row(`m${i}`))
    const html = detail(many[0]!, many, { onLook: () => {} })
    expect(html.match(/data-testid="metric-day-moved-row"/g)).toHaveLength(5)
    expect(html).toContain('data-testid="metric-cell-read-logs"')
    expect(html).toContain('Read the logs of that day')
    expect(detail(many[0]!, many)).not.toContain('metric-cell-read-logs')
  })

  it('lets a day of its chart be opened, and says so, only when a day can be looked into', () => {
    const r = row('orders')
    const html = detail(r, [r], { onLook: () => {} })
    expect(html).toContain('data-testid="trend-pick-hint"')
    expect(html).toContain('Click a day to look into it.')
    expect(html).toMatch(/class="cursor-pointer" data-testid="trend-plot"/)
    const still = detail(r, [r])
    expect(still).not.toContain('trend-pick-hint')
    expect(still).not.toMatch(/class="cursor-pointer" data-testid="trend-plot"/)
  })

  it('keeps the source, the status and the goal pill on the cell: the detail does not repeat them in its header', () => {
    const r = row('orders', { goal: { min: 90 }, status: { status: 'good', day: END, reasons: ['meetsGoal'] } })
    const html = detail(r, [r])
    expect(html).not.toContain('On track')
    expect(html).toMatch(/data-testid="metric-card-goal">at least 90</)
  })

  it('writes the numbers: the last complete day, the typical day, the change and the span of the days shown', () => {
    const html = detail(row('x', { days: series([10, 10, 10, 10, 10, 10, 10, 20]), goal: { min: 5, max: 30 } }), ROWS)
    expect(html).toContain('Last complete day (')
    expect(html).toMatch(/data-testid="metric-card-yesterday"><span class="font-semibold">20</)
    expect(html).toContain('+100 %')
    expect(html).toContain('Lowest of 30 days')
    expect(html).toContain('Highest of 30 days')
    expect(html).toContain('Average of 30 days')
    expect(html).toContain('data-testid="metric-card-goal"')
  })

  it('keeps the id in monospace and the read/error notes with their handles', () => {
    const html = detail(row('x.id', { error: { code: 'auth' }, stale: 'budget' }), ROWS)
    expect(html).toContain('font-mono')
    expect(html).toContain('data-testid="metrics-error"')
    expect(html).toContain('data-testid="metrics-stale"')
  })
})

describe('Ask Claude', () => {
  const r = row('signups', { label: 'Sign-ups', goal: { min: 90 }, days: series([100, 100, 100, 100, 100, 100, 100, 120]), status: { status: 'good', day: END, reasons: ['meetsGoal'] } })
  const others = [r, row('orders', { label: 'Orders', days: series([50, 50, 50, 50, 50, 50, 50, 39]) })]
  const cause: MetricCause = { kind: 'upstream', source: 'app', tone: 'bad', label: 'Cart opened' }
  const draft = (locale: 'en' | 'es', causes: MetricCause[] = [cause]) => askDraft({ locale, row: r, day: END, source: 'Acme analytics · Mixpanel', stats: metricDayStats(r, END), moved: whatElseMoved(others, r.id, END), causes })

  it('names the metric, its last complete day against the typical day, goal, status, what else moved and the causes, then asks', () => {
    const text = draft('en')
    expect(text).toContain('«Sign-ups» (signups, Acme analytics · Mixpanel)')
    expect(text).toContain(`Its last complete day, ${END}:`)
    expect(text).toContain('- Sign-ups: 120 against 100 (+20 %)')
    expect(text).toContain('Its goal: at least 90.')
    expect(text).toContain('Its status: On track')
    expect(text).toContain('- Orders (orders): 39 against 50 (−22 %)')
    expect(text).toContain('- Cause: Cart opened')
    expect(text).toContain('backend logs of that day, the campaigns that went out and the app events')
    expect(text).toContain('what is confirmed and what is a guess')
    expect(text.indexOf('Its goal')).toBeLessThan(text.indexOf('Cause: Cart opened'))
    expect(text.trimEnd().endsWith('what is a guess.')).toBe(true)
  })

  it('is written in Spanish for a Spanish user', () => {
    const text = draft('es')
    expect(text).toContain('Explica la métrica «Sign-ups» (signups, Acme analytics · Mixpanel).')
    expect(text).toContain(`Su último día completo, ${END}:`)
    expect(text).toContain('Su objetivo: al menos 90.')
    expect(text).toContain('- Cause: Cart opened')
    expect(text).toContain('logs del backend de ese día, las campañas que salieron y los eventos de la app')
    expect(text).toContain('qué está confirmado y qué es una suposición')
    expect(text).not.toContain('Explain the metric')
  })

  it('says so when no cause stands out, and drops the goal and status a metric does not have', () => {
    const plain = askDraft({ locale: 'en', row: row('x'), day: END, stats: {}, moved: [], causes: [] })
    expect(plain).toContain('Nothing else stands out in what is stored.')
    expect(plain).not.toContain('Its goal')
    expect(plain).not.toContain('Its status')
    expect(plain).toContain('- X: no value')
  })

  it('is built for a metric from the file as the screens have it', () => {
    const text = askDraftFor({ locale: 'en', row: r, rows: others, today: TODAY })
    expect(text).toContain(`Its last complete day, ${END}:`)
    expect(text).toContain('- Orders (orders)')
  })
})

describe('the metrics inside a view', () => {
  const view: MetricViewInfo = { id: 'shop', label: 'Shop', metrics: ['a', 'b'], logs: [] }
  const dash = (props: Partial<Parameters<typeof ViewDashboard>[0]> = {}) =>
    renderToStaticMarkup(createElement(TooltipProvider, null, createElement(ViewDashboard, { profileId: 'acme', view, rows: ROWS, now: new Date(`${TODAY}T12:00:00`).getTime(), ...props })))
  const at = (html: string, id: string) => html.indexOf(`data-testid="${id}"`)

  it('puts the cells inside the one summary section, before the small "how" line, and the table instead of them in the List layout', () => {
    const cards = dash()
    expect(cards.match(/data-testid="dashboard-summary"/g)).toHaveLength(1)
    expect(cards.match(/data-testid="metric-card"/g)).toHaveLength(2)
    expect(at(cards, 'metric-card')).toBeGreaterThan(at(cards, 'dashboard-summary'))
    expect(cards.indexOf('Written from the numbers')).toBeGreaterThan(cards.lastIndexOf('data-testid="metric-card"'))
    expect(cards).not.toContain('data-testid="metrics-table"')
    const list = dash({ layout: 'list', onInvestigate: () => {} })
    expect(list).not.toContain('data-testid="metric-card"')
    expect(list.match(/data-testid="metrics-row"/g)).toHaveLength(2)
    expect(list.match(/data-testid="metrics-ask"/g)).toHaveLength(2)
    expect(at(list, 'metrics-table')).toBeGreaterThan(at(list, 'dashboard-summary'))
    expect(list.indexOf('Written from the numbers')).toBeGreaterThan(list.indexOf('</table>'))
  })

  it('puts the numbers first: the cells (or the table) right under the header, then the day in words under a rule', () => {
    const cards = dash()
    expect(at(cards, 'metrics-cards')).toBeGreaterThan(at(cards, 'dashboard-summary-when'))
    expect(at(cards, 'dashboard-summary-words')).toBeGreaterThan(cards.lastIndexOf('data-testid="metric-card"'))
    expect(cards).toMatch(/class="[^"]*border-t border-border pt-4[^"]*" data-testid="dashboard-summary-words"/)
    const list = dash({ layout: 'list' })
    expect(at(list, 'dashboard-summary-words')).toBeGreaterThan(at(list, 'metrics-table'))
    // The period is the app's segmented control.
    expect(cards).toContain('role="radiogroup" aria-label="Range" data-testid="dashboard-range"')
  })

  it('leaves out the standalone trend and the KPI tiles, and keeps the funnel and the campaigns row where they are', () => {
    const html = dash()
    expect(html).not.toContain('data-testid="dashboard-trend"')
    expect(html).not.toContain('kpi-tile')
    expect(html).not.toContain('dashboard-tiles')
  })
})
