import type { MetricGoal } from '@workhub/core'
import { BREAKDOWN_OTHER, type MetricBreakdownDays } from '@shared/metrics-api'
import type { MetricValueKind } from './metricsUi'
import type { ReasonShare } from './metricsDashboard'
import { niceScale, smoothPath } from '../components/molecules/charts/geometry'

/** The scale and path helpers moved to the chart kit; re-exported for the dashboard and its tests. */
export { nearestIndex, niceScale, smoothPath } from '../components/molecules/charts/geometry'

/**
 * The geometry of a view dashboard's charts (Health → Metrics with a view chosen): the funnel as
 * columns, rings or a flow, the trend with its goal, the reasons per day as 100 % columns and the
 * "out of every 100" grid. Pure numbers in pixels; the components only draw them.
 */

/* ---------------------------------------------------------------- the funnel chart choice */

export type FunnelChart = 'columns' | 'rings' | 'flow'
export const FUNNEL_CHARTS: readonly FunnelChart[] = ['columns', 'rings', 'flow']
/** Rings past this many steps get too thin to read: the funnel offers Columns and Flow. */
export const RINGS_MAX_STEPS = 5

/** The charts a funnel can be drawn as: rings up to `RINGS_MAX_STEPS` steps, the flow only with reasons. */
export function funnelChartsFor(steps: number, hasReasons: boolean): FunnelChart[] {
  return FUNNEL_CHARTS.filter((c) => (c === 'rings' ? steps <= RINGS_MAX_STEPS : c === 'flow' ? hasReasons : true))
}

/** The chart shown: the one remembered when the funnel can still be drawn that way, Columns otherwise. */
export function funnelChartShown(saved: FunnelChart | undefined, offered: readonly FunnelChart[]): FunnelChart {
  return saved && offered.includes(saved) ? saved : 'columns'
}

/** The key a view's choice is remembered by: the profile and the view. */
export const funnelChartKey = (profileId: string, viewId: string): string => `${profileId}/${viewId}`

/** How many views keep their choice; the rest fall back to Columns. */
export const FUNNEL_CHART_PREFS_MAX = 200

/** The remembered choices with this view's set: Columns (the default) is not stored. */
export function funnelChartPref(all: Readonly<Record<string, FunnelChart>>, key: string, chart: FunnelChart): Record<string, FunnelChart> {
  const { [key]: _old, ...rest } = all
  if (chart === 'columns') return rest
  const out = { ...rest, [key]: chart }
  const keys = Object.keys(out)
  return keys.length > FUNNEL_CHART_PREFS_MAX ? Object.fromEntries(keys.slice(-FUNNEL_CHART_PREFS_MAX).map((k) => [k, out[k]!])) : out
}

/** The remembered choices read back: known charts only, short keys, at most `FUNNEL_CHART_PREFS_MAX`. */
export function parseFunnelChartPrefs(raw: unknown): Record<string, FunnelChart> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, FunnelChart> = {}
  for (const [k, v] of Object.entries(raw).slice(-FUNNEL_CHART_PREFS_MAX)) if (k.length <= 420 && (v === 'rings' || v === 'flow')) out[k] = v
  return out
}

/* ---------------------------------------------------------------- reasons */

/**
 * The color slot of each segment of a split, in the split's own order (largest first), "Other" in
 * gray (0): a reason keeps its color in every chart of the dashboard, whatever the range.
 */
export function reasonSlots(segments: readonly { segment: string }[]): Map<string, number> {
  const out = new Map<string, number>()
  let next = 1
  for (const s of segments) out.set(s.segment, s.segment === BREAKDOWN_OTHER ? 0 : Math.min(8, next++))
  return out
}

/** The slot of a segment, gray when the split did not name it. */
export const slotOf = (slots: ReadonlyMap<string, number>, segment: string): number => slots.get(segment) ?? 0

/** A split cut in two: the segment that went on (`pass` in the file) and the lost ones, each lost one as a share of the lost. */
export interface PassSplit {
  total: number
  pass?: ReasonShare
  lost: ReasonShare[]
  lostTotal: number
}

export function splitByPass(shares: readonly ReasonShare[], pass: string | undefined): PassSplit {
  const total = shares.reduce((a, s) => a + s.value, 0)
  const passed = pass !== undefined ? shares.find((s) => s.segment === pass) : undefined
  const rest = shares.filter((s) => s !== passed)
  const lostTotal = rest.reduce((a, s) => a + s.value, 0)
  return { total, ...(passed ? { pass: passed } : {}), lost: rest.map((s) => ({ ...s, share: lostTotal > 0 ? (s.value / lostTotal) * 100 : 0 })), lostTotal }
}

/** At most `max` parts: the largest `max - 1` and the rest added into "Other" (shares recomputed over the same whole). */
export function foldShares(shares: readonly ReasonShare[], max: number, otherLabel: string): ReasonShare[] {
  const named = shares.filter((s) => s.segment !== BREAKDOWN_OTHER)
  const other = shares.filter((s) => s.segment === BREAKDOWN_OTHER)
  if (named.length + (other.length ? 1 : 0) <= max) return [...shares]
  const keep = named.slice(0, max - 1)
  const rest = [...named.slice(max - 1), ...other]
  const value = rest.reduce((a, s) => a + s.value, 0)
  const share = rest.reduce((a, s) => a + s.share, 0)
  return [...keep, { segment: BREAKDOWN_OTHER, label: otherLabel, value, share }]
}

/* ---------------------------------------------------------------- out of every 100 */

/** Whole cells out of `cells` for each value, adding up to `cells` exactly (largest remainder); all zero when there is nothing. */
export function waffleCounts(values: readonly number[], cells = 100): number[] {
  const total = values.reduce((a, v) => a + Math.max(0, v), 0)
  if (total <= 0) return values.map(() => 0)
  const exact = values.map((v) => (Math.max(0, v) / total) * cells)
  const out = exact.map(Math.floor)
  let left = cells - out.reduce((a, b) => a + b, 0)
  const order = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r || a.i - b.i)
  for (const { i } of order) {
    if (left <= 0) break
    out[i]!++
    left--
  }
  return out
}

/* ---------------------------------------------------------------- goal */

/** A goal in the unit a chart draws: a count's goal is per day, so a week's total compares with it times 7. */
export function scaledGoal(goal: MetricGoal | undefined, kind: MetricValueKind, days: number): MetricGoal | undefined {
  if (!goal || (goal.min === undefined && goal.max === undefined)) return undefined
  const k = kind === 'count' ? days : 1
  return { ...(goal.min !== undefined ? { min: goal.min * k } : {}), ...(goal.max !== undefined ? { max: goal.max * k } : {}) }
}

/** The band a goal covers on a scale from 0 to `top`: its ends, an open end taken from 0 or the top; null when nothing of it is on the scale. */
export function bandOn(goal: MetricGoal | undefined, top: number): [number, number] | null {
  if (!goal || (goal.min === undefined && goal.max === undefined) || top <= 0) return null
  const low = Math.max(0, goal.min ?? 0)
  const high = Math.min(top, goal.max ?? top)
  return high > low ? [low, high] : null
}

/* ---------------------------------------------------------------- columns */

export interface FunnelColumnInput {
  value?: number
  kind: MetricValueKind
  /** The step's goal in the unit drawn (`scaledGoal`). */
  goal?: MetricGoal
}

export interface FunnelColumn {
  x: number
  width: number
  /** From the plot's top; the column ends on the base (`plotHeight`). */
  y: number
  height: number
  /** A count with a value above 0: drawn as a column. A rate or a missing value is a track only. */
  drawn: boolean
  /**
   * The goal, from the plot's top, when this step has one on the scale: a band between both ends,
   * or a line (`height` 0) at its one end (a band from a minimum to the top would cover the track).
   */
  goal?: { y: number; height: number }
}

export interface FunnelColumnsLayout {
  columns: FunnelColumn[]
  /** The value the full track stands for. */
  max: number
  /** The soft ribbon from each column to the next (`''` when one of them is not drawn). */
  ribbons: string[]
  /** The center x of the space between each column and the next, for its loss chip. */
  gaps: number[]
}

/** A column's height never goes under this many pixels when its value is above 0. */
export const COLUMN_MIN = 3

/**
 * The funnel as columns over full-height tracks: the first column at the left edge, the last at
 * the right one, joined by ribbons that fall from each column's top to the next. One scale for all:
 * the largest count (or goal end) fills the track.
 */
export function funnelColumns(steps: readonly FunnelColumnInput[], width: number, plotHeight: number, maxColumn = 240): FunnelColumnsLayout {
  const n = steps.length
  const counts = steps.flatMap((s) => (s.kind === 'count' && s.value !== undefined && s.value > 0 ? [s.value] : []))
  const goalEnds = steps.flatMap((s) => (s.kind === 'count' && s.goal ? [s.goal.min ?? 0, s.goal.max ?? 0] : []))
  const max = Math.max(1, ...counts, ...goalEnds)
  const colW = n <= 1 ? Math.min(maxColumn, width) : Math.max(12, Math.min(maxColumn, (width / n) * 0.62))
  const step = n <= 1 ? 0 : (width - colW) / (n - 1)
  const y = (v: number) => plotHeight - (v / max) * plotHeight
  const columns = steps.map((s, i): FunnelColumn => {
    const drawn = s.kind === 'count' && s.value !== undefined && s.value > 0
    const h = drawn ? Math.max(COLUMN_MIN, (s.value! / max) * plotHeight) : 0
    const both = s.goal?.min !== undefined && s.goal.max !== undefined
    const band = s.kind === 'count' && both ? bandOn(s.goal, max) : null
    const end = s.kind === 'count' && !both ? (s.goal?.min ?? s.goal?.max) : undefined
    const goal = band ? { y: y(band[1]), height: Math.max(2, y(band[0]) - y(band[1])) } : end !== undefined && end >= 0 && end <= max ? { y: y(end), height: 0 } : undefined
    return { x: i * step, width: colW, y: plotHeight - h, height: h, drawn, ...(goal ? { goal } : {}) }
  })
  const ribbons = columns.slice(0, -1).map((c, i) => {
    const next = columns[i + 1]!
    if (!c.drawn || !next.drawn) return ''
    const x0 = c.x + c.width
    const x1 = next.x
    const k = (x1 - x0) * 0.55
    return `M${x0} ${c.y} C${x0 + k} ${c.y},${x1 - k} ${next.y},${x1} ${next.y} L${x1} ${plotHeight} L${x0} ${plotHeight} Z`
  })
  const gaps = columns.slice(0, -1).map((c, i) => (c.x + c.width + columns[i + 1]!.x) / 2)
  return { columns, max, ribbons, gaps }
}

/* ---------------------------------------------------------------- rings and radial bars */

/**
 * An arc of a circle centered on (cx, cy), from `from` to `to` in turns (0 is 12 o'clock, going
 * clockwise). A whole turn or more is drawn as two halves, so it closes.
 */
export function arcPath(cx: number, cy: number, r: number, from: number, to: number): string {
  const at = (t: number) => [cx + r * Math.sin(t * 2 * Math.PI), cy - r * Math.cos(t * 2 * Math.PI)] as const
  const span = to - from
  if (span <= 0) return ''
  if (span >= 1) {
    const [ax, ay] = at(from)
    const [bx, by] = at(from + 0.5)
    return `M${ax} ${ay} A${r} ${r} 0 1 1 ${bx} ${by} A${r} ${r} 0 1 1 ${ax} ${ay}`
  }
  const [ax, ay] = at(from)
  const [bx, by] = at(to)
  return `M${ax} ${ay} A${r} ${r} 0 ${span > 0.5 ? 1 : 0} 1 ${bx} ${by}`
}

export interface Ring {
  r: number
  /** The step as a share of the first, 0 to 1 (a step larger than the first fills its ring: `over`). */
  fraction: number
  drawn: boolean
  over: boolean
  /** A goal with both ends, as turns of this ring. */
  goal?: [number, number]
  /** A goal with one end (at least, at most): a tick at that turn. */
  goalTick?: number
}

export interface RingsLayout {
  size: number
  stroke: number
  rings: Ring[]
  /** The radius left free in the middle, for the center label. */
  inner: number
}

/** Concentric rings, one per step from the outside in, each the step's share of the first step. */
export function ringsLayout(steps: readonly FunnelColumnInput[], size: number): RingsLayout {
  const n = Math.max(1, steps.length)
  const stroke = n <= 3 ? 15 : n === 4 ? 12 : 10
  const gap = n <= 3 ? 6 : 5
  const outer = size / 2 - stroke / 2 - 4
  const first = steps[0]?.kind === 'count' ? (steps[0].value ?? 0) : 0
  const rings = steps.map((s, i): Ring => {
    const r = outer - i * (stroke + gap)
    const drawn = first > 0 && s.kind === 'count' && s.value !== undefined && s.value > 0
    const raw = drawn ? s.value! / first : 0
    const g = drawn ? s.goal : undefined
    const both = g?.min !== undefined && g.max !== undefined
    const band = both ? bandOn(g, Math.max(first, g!.max!)) : null
    const end = !both ? (g?.min ?? g?.max) : undefined
    return {
      r,
      fraction: Math.min(1, raw),
      drawn,
      over: raw > 1,
      ...(band && band[0] < first ? { goal: [band[0] / first, Math.min(1, band[1] / first)] as [number, number] } : {}),
      ...(end !== undefined && end > 0 && end <= first ? { goalTick: end / first } : {})
    }
  })
  const last = rings.at(-1)?.r ?? outer
  return { size, stroke, rings, inner: Math.max(0, last - stroke / 2) }
}

export interface RadialBar {
  r: number
  /** The bar's length in turns: the largest reaches three quarters of a turn (the track). */
  turns: number
}

/** The track of a radial bar: three quarters of a turn. */
export const RADIAL_TRACK = 0.75

/** Radial bars from the outside in, largest first: each part against the largest, on a 270° track. */
export function radialBars(values: readonly number[], size: number): { stroke: number; bars: RadialBar[]; inner: number } {
  const n = Math.max(1, values.length)
  const stroke = n <= 4 ? 11 : 8
  const gap = n <= 4 ? 6 : 5
  const outer = size / 2 - stroke / 2 - 4
  const max = Math.max(0, ...values)
  const bars = values.map((v, i) => ({ r: outer - i * (stroke + gap), turns: max > 0 && v > 0 ? Math.max(0.012, (v / max) * RADIAL_TRACK) : 0 }))
  return { stroke, bars, inner: Math.max(0, (bars.at(-1)?.r ?? outer) - stroke / 2) }
}

/* ---------------------------------------------------------------- the flow */

export interface FlowPart {
  key: string
  value: number
}

export interface FlowNode {
  key: string
  x: number
  y: number
  width: number
  height: number
  value: number
}

export interface FlowLink {
  /** `from>to` by node keys. */
  key: string
  from: string
  to: string
  value: number
  d: string
}

export interface FlowLayout {
  nodes: FlowNode[]
  links: FlowLink[]
  /** The height the flow takes. */
  height: number
}

export const FLOW_NODE_WIDTH = 12
/** The total's node, the went-on and lost nodes, and the lost by reason. */
export const FLOW_TOTAL = '$total'
export const FLOW_LOST = '$lost'
/** Vertical room each reason's label needs, in pixels. */
const FLOW_LABEL_ROOM = 18

/** A ribbon between two vertical bands: from x0 (a0 to a1) to x1 (b0 to b1), as a soft S. */
export function ribbonPath(x0: number, a0: number, a1: number, x1: number, b0: number, b1: number): string {
  const mx = (x0 + x1) / 2
  return `M${x0} ${a0} C${mx} ${a0},${mx} ${b0},${x1} ${b0} L${x1} ${b1} C${mx} ${b1},${mx} ${a1},${x0} ${a1} Z`
}

/**
 * A flow (Sankey) of a split: the total → the segment that went on and the lost → each lost reason;
 * without a segment that went on, the total → each reason. Ribbons have the width of their count;
 * a reason too small to see keeps a thin node and room for its label.
 */
export function flowLayout(input: { total: number; pass?: FlowPart; lost: readonly FlowPart[]; width: number; height: number; left: number; right: number }): FlowLayout {
  const { width, left, right } = input
  const lostTotal = input.lost.reduce((a, p) => a + p.value, 0)
  const total = input.total > 0 ? input.total : lostTotal + (input.pass?.value ?? 0)
  const nodeW = FLOW_NODE_WIDTH
  const midGap = input.pass ? 14 : 0
  const k = input.lost.length
  const height = Math.max(input.height, k * FLOW_LABEL_ROOM + midGap + 24)
  const xs = [left, (left + width - right - nodeW) / 2, width - right - nodeW]
  // The scale: everything (the middle column with its gap, the reasons with their label room) fits the height.
  let scale = total > 0 ? (height - midGap) / total : 0
  const rightExtent = (s: number) => input.lost.reduce((a, p) => a + Math.max(2, p.value * s), 0) + input.lost.reduce((a, p, i) => a + (i ? Math.max(6, FLOW_LABEL_ROOM - Math.max(2, p.value * s)) : 0), 0)
  for (let i = 0; i < 4 && rightExtent(scale) > height; i++) scale *= height / rightExtent(scale)
  const nodes: FlowNode[] = []
  const links: FlowLink[] = []
  const link = (from: FlowNode, to: FlowNode, a0: number, b0: number, value: number) => {
    const h = value * scale
    links.push({ key: `${from.key}>${to.key}`, from: from.key, to: to.key, value, d: ribbonPath(from.x + from.width, a0, a0 + h, to.x, b0, b0 + h) })
  }
  const source: FlowNode = { key: FLOW_TOTAL, x: xs[0]!, y: 0, width: nodeW, height: Math.max(2, total * scale), value: total }
  nodes.push(source)
  // The node the reasons come out of: the lost node in the middle, or the total itself.
  let from = source
  let fromY = 0
  if (input.pass) {
    const passNode: FlowNode = { key: input.pass.key, x: xs[1]!, y: 0, width: nodeW, height: Math.max(2, input.pass.value * scale), value: input.pass.value }
    const lostNode: FlowNode = { key: FLOW_LOST, x: xs[1]!, y: input.pass.value * scale + midGap, width: nodeW, height: Math.max(2, lostTotal * scale), value: lostTotal }
    nodes.push(passNode, lostNode)
    link(source, passNode, 0, 0, input.pass.value)
    link(source, lostNode, input.pass.value * scale, lostNode.y, lostTotal)
    from = lostNode
    fromY = lostNode.y
  }
  // The reasons, centered on what they come out of, kept inside the height.
  const extent = rightExtent(scale)
  let y = Math.min(Math.max(0, from.y + from.height / 2 - extent / 2), Math.max(0, height - extent))
  let out = fromY
  input.lost.forEach((p, i) => {
    const h = Math.max(2, p.value * scale)
    const node: FlowNode = { key: p.key, x: xs[2]!, y, width: nodeW, height: h, value: p.value }
    nodes.push(node)
    links.push({ key: `${from.key}>${p.key}`, from: from.key, to: p.key, value: p.value, d: ribbonPath(from.x + from.width, out, out + p.value * scale, node.x, y, y + h) })
    out += p.value * scale
    const next = input.lost[i + 1]
    y += h + (next ? Math.max(6, FLOW_LABEL_ROOM - Math.max(2, next.value * scale)) : 0)
  })
  return { nodes, links, height }
}

/* ---------------------------------------------------------------- the trend */

export interface TrendPoint {
  day: string
  x: number
  y: number
  value: number
}

export interface TrendLayout {
  /** The days, each with its x (a day without a value has no point). */
  xs: number[]
  points: TrendPoint[]
  top: number
  ticks: { value: number; y: number }[]
  /** The goal band from the plot's top: [y of its high end, y of its low end]. */
  band: [number, number] | null
  line: string
  area: string
}

/** The trend of a metric: x across the days, one nice scale from 0 that holds the values, the typical day and the goal. */
export function trendLayout(days: readonly { day: string; value?: number }[], opts: { width: number; height: number; left: number; right: number; goal?: MetricGoal; typical?: number }): TrendLayout {
  const { width, height, left, right } = opts
  const values = days.flatMap((d) => (d.value !== undefined ? [d.value] : []))
  const { top, ticks } = niceScale(Math.max(...values, opts.typical ?? 0, opts.goal?.min ?? 0, opts.goal?.max ?? 0, 0) * 1.05)
  const span = width - left - right
  const xs = days.map((_, i) => left + (days.length > 1 ? (i / (days.length - 1)) * span : span / 2))
  const y = (v: number) => height - (v / top) * height
  const points = days.flatMap((d, i) => (d.value !== undefined ? [{ day: d.day, x: xs[i]!, y: y(d.value), value: d.value }] : []))
  const line = smoothPath(points.map((p) => [p.x, p.y] as const))
  const area = points.length > 1 ? `${line} L${points.at(-1)!.x} ${height} L${points[0]!.x} ${height} Z` : ''
  const b = bandOn(opts.goal, top)
  return { xs, points, top, ticks: ticks.map((v) => ({ value: v, y: y(v) })), band: b ? [y(b[1]), y(b[0])] : null, line, area }
}


/* ---------------------------------------------------------------- 100 % columns per day */

export interface PercentSegment {
  segment: string
  slot: number
  value: number
  /** Percent of the day. */
  pct: number
  y: number
  height: number
}

export interface PercentColumn {
  day: string
  x: number
  width: number
  total: number
  segments: PercentSegment[]
}

/** Columns are never wider than this: the rest of the slot is air. */
export const PERCENT_COLUMN_MAX = 44
/** A share is printed inside its block only when the block is at least this tall and the column this wide. */
export const PERCENT_LABEL_MIN_HEIGHT = 18
export const PERCENT_LABEL_MIN_WIDTH = 28

/**
 * A split per day as 100 % columns: each day's segments stacked in the split's order from the base,
 * a 2 px surface gap between blocks. A day without any count has no blocks.
 */
export function percentColumns(detail: Pick<MetricBreakdownDays, 'days' | 'segments'>, days: readonly string[], slots: ReadonlyMap<string, number>, width: number, height: number, gap = 2): PercentColumn[] {
  const slot = days.length > 0 ? width / days.length : width
  const colW = Math.max(3, Math.min(PERCENT_COLUMN_MAX, slot * 0.66))
  return days.map((day, i) => {
    const at = detail.days.indexOf(day)
    const values = detail.segments.map((s) => (at >= 0 ? Math.max(0, s.values[at] ?? 0) : 0))
    const total = values.reduce((a, b) => a + b, 0)
    const shown = detail.segments.flatMap((s, j) => (values[j]! > 0 ? [{ segment: s.segment, value: values[j]! }] : []))
    const room = height - gap * Math.max(0, shown.length - 1)
    let base = height
    const segments = shown.map((s): PercentSegment => {
      const h = total > 0 ? (s.value / total) * room : 0
      const seg = { segment: s.segment, slot: slotOf(slots, s.segment), value: s.value, pct: total > 0 ? (s.value / total) * 100 : 0, y: base - h, height: h }
      base -= h + gap
      return seg
    })
    return { day, x: i * slot + (slot - colW) / 2, width: colW, total, segments }
  })
}
