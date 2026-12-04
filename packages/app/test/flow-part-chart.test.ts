import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { worstHour, type FlowHourPoint } from '@workhub/core'
import { boxesOverlap } from '../src/renderer/components/molecules/charts'
import { PartChart, partChartLayout } from '../src/renderer/screens/flowMaps/FlowSplitParts'

const HOUR = 3_600_000
/** A day of hours called only now and then: runs of three, two and one, as a quiet part has. */
const CALLED = new Set([0, 1, 2, 7, 12, 13, 17, 18, 19, 20])
const sparse: FlowHourPoint[] = Array.from({ length: 24 }, (_, i) =>
  CALLED.has(i) ? { at: i * HOUR, count: 5 + i, p50Ms: 20, p95Ms: 40 + ((i * 7) % 5) * 5 } : { at: i * HOUR, count: 0, p50Ms: 0, p95Ms: 0 }
)
const timing = { count: 200, p50Ms: 20, p95Ms: 50, hourly: sparse }
const layout = (over: Partial<Parameters<typeof partChartLayout>[1]> = {}) => {
  const worst = worstHour(timing)!
  return partChartLayout(timing, { width: 760, worstIndex: sparse.indexOf(worst), title: 'p95 per hour', worstText: `${worst.p95Ms} ms`, ...over })
}

describe('part chart, hour by hour', () => {
  it('draws every hour with calls as a dot, bridges the gaps and fills only runs of three hours or more', () => {
    const g = layout()
    expect(g.sparse.runs.map((r) => r.points.length)).toEqual([3, 1, 2, 4])
    expect(g.sparse.runs.map((r) => r.area)).toEqual([true, false, false, true])
    expect(g.sparse.bridges).toHaveLength(3)
    expect(g.dots).toHaveLength(CALLED.size)
  })

  it('keeps a dot only on short fragments when the hours are too close for one each', () => {
    const week: FlowHourPoint[] = Array.from({ length: 168 }, (_, i) => (CALLED.has(i % 24) ? sparse[i % 24]! : { at: i * HOUR, count: 0, p50Ms: 0, p95Ms: 0 }))
    const g = partChartLayout({ hourly: week }, { width: 600, worstIndex: -1, title: 'p95 per hour', worstText: '' })
    expect(g.step).toBeLessThan(9)
    // Per day: the lone hour and the pair keep their dots; the runs of three and four are lines.
    expect(g.dots).toHaveLength(7 * 3)
  })

  it('places the slowest hour label clear of the title and of the usual and limit lines', () => {
    for (const usual of [40, 45, 50, 60]) {
      const g = layout({ usual, limit: usual + 4 })
      const label = g.worstLabel!
      expect(label).not.toBeNull()
      const title = { x: g.L, y: 0, width: 80, height: g.titleY + 4 }
      expect(boxesOverlap(label, title)).toBe(false)
      for (const ms of [usual, usual + 4]) expect(boxesOverlap(label, { x: g.L, y: g.yP(ms) - 2, width: g.plotW, height: 4 })).toBe(false)
      expect(label.x).toBeGreaterThanOrEqual(g.L)
      expect(label.x + label.width).toBeLessThanOrEqual(g.L + g.plotW)
    }
  })

  it('names the usual and the limit in the right gutter, apart when they are close, and keeps the axis labels off the titles', () => {
    const g = layout({ usual: 45, limit: 46 })
    expect(g.R).toBeGreaterThan(40)
    expect(Math.abs(g.refLabels[0]!.y - g.refLabels[1]!.y)).toBeGreaterThanOrEqual(12)
    // The top tick label (centered on the top of the plot) starts below the title's line.
    expect(g.line.y - 6).toBeGreaterThan(g.titleY + 2)
    // The calls axis label sits at the top of the bars, below the calls title.
    expect(g.bars.y - 6).toBeGreaterThan(g.callsTitleY + 2)
  })

  it('draws no column for an hour without calls, and the markup carries dots, bridges and areas', () => {
    const html = renderToStaticMarkup(createElement(PartChart, { timing, usual: 45, tone: 'ok', hours: 24 }))
    expect(html.match(/data-testid="flow-chart-calls"/g)).toHaveLength(CALLED.size)
    expect(html.match(/data-testid="flow-chart-dot"/g)).toHaveLength(CALLED.size)
    expect(html.match(/data-testid="flow-chart-bridge"/g)).toHaveLength(3)
    expect(html.match(/data-testid="flow-chart-area"/g)).toHaveLength(2)
    expect(html).toContain('data-testid="flow-chart-worst"')
    expect(html).toContain('data-testid="flow-chart-worst-label"')
    expect(html).toContain('data-testid="flow-chart-usual-label"')
  })
})
