/**
 * The geometry every chart of the app shares: clean scales, smooth lines and their areas, bars with
 * a rounded data end on a square baseline, bands and the hover column. Pure functions, no DOM.
 */

/** Thicker bars stop reading as marks; the band's leftover is air. */
export const MAX_BAR = 24
/** The surface gap between touching fills: stacked segments, adjacent bars, parts of a segmented bar. */
export const SURFACE_GAP = 2
/** The radius of a bar's data end. */
export const BAR_RADIUS = 4

/** A scale from 0 with round steps that holds `max`: its top and its ticks (0 first). */
export function niceScale(max: number, count = 4): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] }
  const raw = max / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow
  const top = Math.ceil(max / step - 1e-9) * step
  const ticks: number[] = []
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6)
  return { top, ticks }
}

/** Like `niceScale`, for counts: whole steps only (no "1.5 pull requests"). */
export function niceCountScale(max: number, count = 4): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] }
  if (max <= count) {
    const top = Math.max(1, Math.ceil(max))
    return { top, ticks: Array.from({ length: top + 1 }, (_, i) => i) }
  }
  const s = niceScale(max, count)
  const step = s.ticks[1] ?? s.top
  if (Number.isInteger(step)) return s
  const whole = Math.ceil(step)
  const top = Math.ceil(max / whole) * whole
  return { top, ticks: Array.from({ length: top / whole + 1 }, (_, i) => i * whole) }
}

/**
 * A smooth line through points (x increasing) that never overshoots between two of them
 * (monotone cubic, Fritsch–Carlson): a day between two values is never drawn above or below both.
 */
export function smoothPath(points: readonly (readonly [number, number])[]): string {
  const n = points.length
  if (n === 0) return ''
  if (n === 1) return `M${points[0]![0]} ${points[0]![1]}`
  const dx = points.slice(1).map((p, i) => p[0] - points[i]![0])
  const slope = points.slice(1).map((p, i) => (dx[i]! === 0 ? 0 : (p[1] - points[i]![1]) / dx[i]!))
  const m = points.map((_, i) => {
    if (i === 0) return slope[0]!
    if (i === n - 1) return slope[n - 2]!
    const a = slope[i - 1]!
    const b = slope[i]!
    if (a * b <= 0) return 0
    const w1 = 2 * dx[i]! + dx[i - 1]!
    const w2 = dx[i]! + 2 * dx[i - 1]!
    return (w1 + w2) / (w1 / a + w2 / b)
  })
  let d = `M${points[0]![0]} ${points[0]![1]}`
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i]!
    const [x1, y1] = points[i + 1]!
    const h = dx[i]! / 3
    d += ` C${x0 + h} ${y0 + m[i]! * h},${x1 - h} ${y1 - m[i + 1]! * h},${x1} ${y1}`
  }
  return d
}

/** The area under a smooth line, closed down to the baseline at `baseline` (empty under two points). */
export function smoothArea(points: readonly (readonly [number, number])[], baseline: number): string {
  if (points.length < 2) return ''
  return `${smoothPath(points)} L${points.at(-1)![0]} ${baseline} L${points[0]![0]} ${baseline} Z`
}

/**
 * The runs of a series that has gaps (a missing value breaks the line): each run of two or more
 * points becomes its own smooth line; a lone point is left to a marker.
 */
export function smoothRuns(points: readonly (readonly [number, number] | null)[]): (readonly [number, number])[][] {
  const runs: (readonly [number, number])[][] = []
  let run: (readonly [number, number])[] = []
  for (const p of points) {
    if (p) run.push(p)
    else {
      if (run.length) runs.push(run)
      run = []
    }
  }
  if (run.length) runs.push(run)
  return runs
}

export type Point = readonly [number, number]

export interface SparseLine {
  /** Runs of consecutive points: each of two or more is drawn as a smooth line. */
  runs: { points: Point[]; area: boolean }[]
  /** The gaps between runs: a faint dashed connector from the end of one run to the start of the next. */
  bridges: [Point, Point][]
  /** Every point with a value, in order: each is drawn as a visible dot. */
  points: Point[]
}

/**
 * A series with gaps (a missing value is `null`) laid out so it reads as one trend without hiding
 * the gaps: consecutive points join in runs, a gap between two runs becomes a bridge (drawn faint
 * and dashed), and every point stays visible as a dot. Only a run of `minArea` points or more gets
 * an area under it, so a fragment never looks like a filled shape.
 */
export function sparseLine(values: readonly (Point | null)[], minArea = 3): SparseLine {
  const runs = smoothRuns(values).map((points) => ({ points, area: points.length >= minArea }))
  const bridges: [Point, Point][] = []
  for (let i = 1; i < runs.length; i++) bridges.push([runs[i - 1]!.points.at(-1)!, runs[i]!.points[0]!])
  return { runs, bridges, points: runs.flatMap((r) => r.points) }
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const inside = (a: Box, b: Box): boolean => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height

/**
 * Where a label of `width` x `height` goes next to a point: above it, else right, left or below,
 * the first place that stays inside `bounds` and touches none of `avoid` (other labels, a
 * reference line). Slid sideways to stay inside when it must; above as a last resort.
 */
export function placeLabel(at: Point, width: number, height: number, bounds: Box, avoid: readonly Box[] = [], gap = 6): Box {
  const [x, y] = at
  const clampX = (left: number) => Math.min(Math.max(left, bounds.x), bounds.x + bounds.width - width)
  const candidates: Box[] = [
    { x: clampX(x - width / 2), y: y - gap - height, width, height },
    { x: x + gap + 2, y: y - height / 2, width, height },
    { x: x - gap - 2 - width, y: y - height / 2, width, height },
    { x: clampX(x - width / 2), y: y + gap, width, height }
  ]
  return candidates.find((c) => inside(c, bounds) && !avoid.some((a) => overlaps(c, a))) ?? candidates.find((c) => inside(c, bounds)) ?? candidates[0]!
}

/** Whether two boxes touch: for tests and for callers that place more than one label. */
export const boxesOverlap = overlaps

/** The index of the x nearest to `x` (the hover column). */
export function nearestIndex(xs: readonly number[], x: number): number {
  let best = 0
  xs.forEach((v, i) => {
    if (Math.abs(v - x) < Math.abs(xs[best]! - x)) best = i
  })
  return best
}

/** A rectangle with its top corners rounded by `r` (a column's data end), square at the baseline. */
export function topRoundedPath(x: number, y: number, w: number, h: number, r = BAR_RADIUS): string {
  const rr = Math.max(0, Math.min(r, w / 2, h))
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`
}

/** A rectangle with its right corners rounded by `r` (a horizontal bar's data end), square at the baseline on the left. */
export function endRoundedPath(x: number, y: number, w: number, h: number, r = BAR_RADIUS): string {
  const rr = Math.max(0, Math.min(r, h / 2, w))
  return `M${x},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h - rr} Q${x + w},${y + h} ${x + w - rr},${y + h} H${x} Z`
}

export interface Bands {
  /** The width of each band (the hover column). */
  band: number
  /** The bar's width: at most `max`, with at least `gap` of surface between neighbors. */
  bar: number
  /** The left edge of band `i`. */
  at: (i: number) => number
  /** The left edge of the bar in band `i`. */
  barAt: (i: number) => number
  /** The center of band `i`. */
  center: (i: number) => number
}

/** `count` equal bands over `[x, x + width]`, each with a bar centered in it. */
export function bands(count: number, x: number, width: number, opts: { max?: number; gap?: number; fill?: number } = {}): Bands {
  const max = opts.max ?? MAX_BAR
  const gap = opts.gap ?? SURFACE_GAP
  const band = width / Math.max(1, count)
  const bar = Math.max(1, Math.min(max, band * (opts.fill ?? 1) - gap))
  return { band, bar, at: (i) => x + i * band, barAt: (i) => x + i * band + (band - bar) / 2, center: (i) => x + i * band + band / 2 }
}

/** A short stagger for marks that animate in on mount, capped so a long series is not slow to appear. */
export function stagger(i: number, step = 18, max = 500): string {
  return `${Math.min(max, Math.max(0, i) * step)}ms`
}
