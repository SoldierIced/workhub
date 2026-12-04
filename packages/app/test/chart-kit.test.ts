import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  bands,
  boxesOverlap,
  Column,
  endRoundedPath,
  GridY,
  HBar,
  inkOn,
  LegendTable,
  niceCountScale,
  Pill,
  placeLabel,
  rampStep,
  SegmentedBar,
  seriesColor,
  smoothArea,
  smoothPath,
  smoothRuns,
  sparseLine,
  stagger,
  tipLabel
} from '../src/renderer/components/molecules/charts'
import { Sparkline } from '../src/renderer/components/molecules/Sparkline'
import { stackScale, stackTip } from '../src/renderer/components/molecules/StackedBarChart'
import { OTHER_KEY } from '../src/renderer/lib/usageReports'

describe('chart kit geometry', () => {
  it('scales counts in whole steps, never "1.5 pull requests"', () => {
    expect(niceCountScale(3)).toEqual({ top: 3, ticks: [0, 1, 2, 3] })
    expect(niceCountScale(6).ticks.every(Number.isInteger)).toBe(true)
    expect(niceCountScale(6).top).toBeGreaterThanOrEqual(6)
    expect(niceCountScale(0)).toEqual({ top: 1, ticks: [0, 1] })
  })

  it('closes a smooth line down to the baseline for its area, and splits a series with gaps into runs', () => {
    const pts = [[0, 10], [10, 5], [20, 8]] as const
    const area = smoothArea(pts, 30)
    expect(area.startsWith(smoothPath(pts))).toBe(true)
    expect(area.endsWith('L20 30 L0 30 Z')).toBe(true)
    expect(smoothArea([[0, 1]], 30)).toBe('')
    expect(smoothRuns([[0, 1], [1, 2], null, [3, 4], null, null, [6, 1], [7, 2]]).map((r) => r.length)).toEqual([2, 1, 2])
  })

  it('lays out a line with gaps: every point a dot, gaps bridged, an area only under runs of three or more', () => {
    const line = sparseLine([[0, 1], [1, 2], [2, 3], null, [4, 4], null, null, [7, 1], [8, 2]])
    expect(line.runs.map((r) => [r.points.length, r.area])).toEqual([
      [3, true],
      [1, false],
      [2, false]
    ])
    expect(line.bridges).toEqual([
      [[2, 3], [4, 4]],
      [[4, 4], [7, 1]]
    ])
    expect(line.points).toHaveLength(6)
    expect(sparseLine([null, null]).bridges).toEqual([])
    expect(sparseLine([[0, 1], [1, 1]], 2).runs[0]!.area).toBe(true)
  })

  it('places a label above its point, or elsewhere when that would leave the plot or touch what it must avoid', () => {
    const bounds = { x: 0, y: 0, width: 200, height: 100 }
    expect(placeLabel([100, 50], 30, 12, bounds)).toEqual({ x: 85, y: 32, width: 30, height: 12 })
    // At the top edge there is no room above: below.
    expect(placeLabel([100, 5], 30, 12, bounds).y).toBe(11)
    // A reference line right above the point: the label goes beside the point instead of over the line.
    const line = { x: 0, y: 34, width: 200, height: 4 }
    const placed = placeLabel([100, 50], 30, 12, bounds, [line])
    expect(boxesOverlap(placed, line)).toBe(false)
    expect(placed).toEqual({ x: 108, y: 44, width: 30, height: 12 })
    // Beside it is taken too (a wide band at the point's height): below.
    expect(placeLabel([100, 50], 30, 12, bounds, [line, { x: 0, y: 42, width: 200, height: 8 }]).y).toBe(56)
    // Near the right edge it slides left to stay inside.
    expect(placeLabel([198, 50], 30, 12, bounds).x).toBe(170)
  })

  it('rounds only the data end of a horizontal bar, square on its baseline', () => {
    expect(endRoundedPath(0, 0, 20, 8)).toBe('M0,0 H16 Q20,0 20,4 V4 Q20,8 16,8 H0 Z')
  })

  it('centers bars in equal bands, capped and with a surface gap', () => {
    const b = bands(4, 10, 400)
    expect(b.band).toBe(100)
    expect(b.bar).toBe(24)
    expect(b.barAt(1)).toBe(10 + 100 + (100 - 24) / 2)
    expect(bands(10, 0, 100, { max: 24, gap: 2 }).bar).toBe(8)
  })

  it('staggers mount animations, capped', () => {
    expect(stagger(2)).toBe('36ms')
    expect(stagger(1000)).toBe('500ms')
  })
})

describe('chart kit colors', () => {
  it('maps slots to the theme tokens, slot 0 to the neutral gray', () => {
    expect(seriesColor(3)).toBe('var(--wh-series-3)')
    expect(seriesColor(0)).toBe('var(--wh-series-other)')
    // A theme that colors the app says which text reads on each series; without one, near-black on the yellow and white on the rest.
    expect(inkOn(4)).toBe('var(--wh-series-ink-4, #0b0b0b)')
    expect(inkOn(1)).toBe('var(--wh-series-ink-1, #ffffff)')
    expect([0, 1, 2, 3, 4].map((i) => rampStep(i, 5))).toEqual([1, 2, 3, 4, 5])
  })
})

describe('chart kit marks', () => {
  it('draws a column on its baseline with a light track behind it, rising on mount', () => {
    const html = renderToStaticMarkup(createElement('svg', null, createElement(Column, { x: 0, base: 100, width: 10, height: 40, color: 'var(--wh-series-1)', track: 100 })))
    expect(html.match(/<path/g)).toHaveLength(2)
    expect(html).toContain('fill="var(--wh-chart-track)"')
    expect(html).toContain('wh-chart-rise')
    expect(html).toContain('d="M0,100 V64 Q0,60 4,60 H6 Q10,60 10,64 V100 Z"')
    // Nothing to draw at zero: the track stays, the column does not.
    expect(renderToStaticMarkup(createElement('svg', null, createElement(Column, { x: 0, base: 100, width: 10, height: 0, color: 'red' }))).match(/<path/g)).toBeNull()
  })

  it('draws a bar in a row on a full-length track, at least 2 px when it has a value', () => {
    const html = renderToStaticMarkup(createElement(HBar, { fraction: 0.25, color: 'var(--wh-series-2)' }))
    expect(html).toContain('background:var(--wh-chart-track)')
    expect(html).toContain('width:max(2px, 25%)')
    expect(renderToStaticMarkup(createElement(HBar, { fraction: 0, color: 'red' }))).toContain('width:0')
  })

  it('splits a whole into parts with surface gaps and leaves out a part at zero', () => {
    const html = renderToStaticMarkup(
      createElement(SegmentedBar, {
        parts: [
          { key: 'a', value: 3, color: 'var(--wh-series-1)' },
          { key: 'b', value: 0, color: 'var(--wh-series-2)' },
          { key: 'c', value: 1, color: 'var(--wh-series-3)' }
        ]
      })
    )
    expect(html).toContain('gap:2px')
    expect(html).toContain('flex-grow:0.75')
    expect(html).toContain('flex-grow:0.25')
    expect(html).not.toContain('var(--wh-series-2)')
  })

  it('draws solid hairline gridlines, the baseline one step stronger, labels with aligned figures', () => {
    const html = renderToStaticMarkup(createElement('svg', null, createElement(GridY, { ticks: [{ y: 10, label: '10' }, { y: 50, label: '0', base: true }], x0: 0, x1: 100, labelX: -4 })))
    expect(html).not.toContain('stroke-dasharray')
    expect(html).toContain('stroke="var(--wh-border)"')
    expect(html).toContain('stroke="var(--wh-border-strong)"')
    expect(html).toContain('tabular-nums')
  })

  it('shows a legend as a table: swatch, name, value and share', () => {
    const html = renderToStaticMarkup(createElement(LegendTable, { label: 'Reasons', rows: [{ key: 'a', color: 'var(--wh-series-1)', label: 'Approved', value: '168', pct: '28.9 %' }] }))
    expect(html).toContain('aria-label="Reasons"')
    expect(html).toContain('>Approved<')
    expect(html).toContain('>168<')
    expect(html).toContain('>28.9 %<')
    expect(html).toContain('background:var(--wh-series-1)')
  })

  it('says a state with a drawn icon and words, never the color alone', () => {
    const html = renderToStaticMarkup(createElement(Pill, { tone: 'danger', testId: 'p', data: { 'data-state': 'below' }, children: 'Below its goal' }))
    expect(html).toContain('<svg')
    expect(html).toContain('Below its goal')
    expect(html).toContain('bg-danger-soft text-danger')
    expect(html).toContain('data-state="below"')
    expect(renderToStaticMarkup(createElement(Pill, { tone: 'good', icon: null, children: 'Fine' }))).not.toContain('<svg')
  })

  it('names a tooltip in reading order, without an empty title', () => {
    expect(tipLabel({ title: 'Mon 3', rows: [{ value: '12', label: 'errors' }], note: 'click to filter' })).toBe('Mon 3, 12 errors, click to filter')
    expect(tipLabel({ title: '', rows: [{ value: 'Last 24 h: 9 errors' }] })).toBe('Last 24 h: 9 errors')
  })
})

describe('charts drawn with the kit', () => {
  it('draws a sparkline as a smooth line drawn on mount, a soft area when asked, the last value ringed', () => {
    const plain = renderToStaticMarkup(createElement(Sparkline, { values: [1, 3, 2], label: 'x' }))
    expect(plain).toContain('wh-chart-draw')
    expect(plain).toContain(' C')
    expect(plain).not.toContain('linearGradient')
    expect(plain).toContain('stroke="var(--wh-surface)"')
    // Its color is the first series' unless a text color is given.
    expect(plain).toContain('text-[var(--wh-series-1)]')
    const filled = renderToStaticMarkup(createElement(Sparkline, { values: [1, 3, 2], label: 'x', fill: true, className: 'text-danger' }))
    expect(filled).toContain('linearGradient')
    expect(filled).not.toContain('text-[var(--wh-series-1)]')
  })

  it('scales a stacked chart of counts in whole steps and lists a bar\'s series largest first, Other last', () => {
    expect(stackScale([{ start: 1, values: [1, 2], total: 3 }]).ticks).toEqual([0, 1, 2, 3])
    expect(stackScale([{ start: 1, values: [0.2, 0.3], total: 0.5 }]).ticks.some((v) => !Number.isInteger(v))).toBe(true)
    const tip = stackTip(
      { start: 1, values: [1, 5, 9], total: 15 },
      [
        { key: 'a', slot: 1, label: 'A' },
        { key: 'b', slot: 2, label: 'B' },
        { key: OTHER_KEY, slot: 0, label: 'Other' }
      ],
      'Mon 3',
      String,
      'total'
    )
    expect(tip.rows.map((r) => r.label)).toEqual(['total', 'B', 'A', 'Other'])
    expect(tip.rows[1]!.color).toBe('var(--wh-series-2)')
  })
})
