import type { CSSProperties, ReactNode, SVGProps } from 'react'
import { cn } from '../../../lib/cn'
import { CHART_INK } from './colors'
import { BAR_RADIUS, SURFACE_GAP, topRoundedPath } from './geometry'

/**
 * The classes behind the charts' motion and hover (styles.css): one short ease-out draw or rise on
 * mount (none with reduced motion), and a hovered or focused mark dims its siblings inside `root`.
 */
export const chartClass = {
  /** On the chart's box: hovering a `mark` inside it dims the other marks. */
  root: 'wh-chart',
  mark: 'wh-chart-mark',
  /** A column rising from its baseline. */
  rise: 'wh-chart-rise',
  /** A bar growing from its baseline on the left. */
  grow: 'wh-chart-grow',
  fade: 'wh-chart-fade',
  /** A path with `pathLength={1}` drawn from its start. */
  draw: 'wh-chart-draw'
} as const

/** The type of an axis label: small, recessive, figures aligned. */
export const AXIS_TEXT = 'fill-subtle text-[11px] tabular-nums'

/** A vertical gradient under a line: the series hue fading to nothing at the baseline. */
export function AreaGradient({ id, color, from = 0.22, to = 0 }: { id: string; color: string; from?: number; to?: number }) {
  return (
    <linearGradient id={id} x1={0} x2={0} y1={0} y2={1}>
      <stop offset={0} stopColor={color} stopOpacity={from} />
      <stop offset={1} stopColor={color} stopOpacity={to} />
    </linearGradient>
  )
}

/** Horizontal gridlines with their labels on the left: solid hairlines, the baseline one step stronger. */
export function GridY({ ticks, x0, x1, labelX, testId }: { ticks: readonly { y: number; label?: string; base?: boolean }[]; x0: number; x1: number; labelX?: number; testId?: string }) {
  return (
    <g aria-hidden data-testid={testId}>
      {ticks.map((tk, i) => (
        <g key={i}>
          <line x1={x0} x2={x1} y1={Math.round(tk.y) + 0.5} y2={Math.round(tk.y) + 0.5} stroke={tk.base ? CHART_INK.axis : CHART_INK.grid} strokeWidth={1} />
          {tk.label !== undefined && labelX !== undefined && (
            <text x={labelX} y={tk.y} dy="0.32em" textAnchor="end" className={AXIS_TEXT}>
              {tk.label}
            </text>
          )}
        </g>
      ))}
    </g>
  )
}

export interface ColumnProps extends Omit<SVGProps<SVGPathElement>, 'x' | 'y' | 'width' | 'height'> {
  x: number
  /** The baseline the column stands on. */
  base: number
  width: number
  height: number
  color: string
  radius?: number
  /** A full-height track behind it, from the baseline up to `track`. */
  track?: number
  /** Rises from the baseline on mount (default). */
  rise?: boolean
  /** Its delay in the mount animation. */
  delay?: string
  /** Dims its siblings while hovered (default when it has a tooltip). */
  mark?: boolean
}

/** A column with a rounded data end, square at the baseline, optionally on a light track. */
export function Column({ x, base, width, height, color, radius = BAR_RADIUS, track, rise = true, delay, mark = true, className, style, ...rest }: ColumnProps) {
  const h = Math.max(0, height)
  return (
    <>
      {track !== undefined && <path d={topRoundedPath(x, base - track, width, track, radius)} fill={CHART_INK.track} aria-hidden />}
      {h > 0 && (
        <path
          d={topRoundedPath(x, base - h, width, h, radius)}
          fill={color}
          className={cn(rise && chartClass.rise, mark && chartClass.mark, 'outline-none', className)}
          style={{ ...(delay ? { animationDelay: delay } : {}), ...style }}
          {...rest}
        />
      )}
    </>
  )
}

/**
 * A horizontal bar in a row of a list or table: its length is `fraction` (0-1) of the room it has,
 * on a light full-length track, its data end rounded, square at the baseline on the left.
 */
export function HBar({ fraction, color, height = 8, track = true, delay, className, style, testId }: { fraction: number; color: string; height?: number; track?: boolean; delay?: string; className?: string; style?: CSSProperties; testId?: string }) {
  const f = Math.max(0, Math.min(1, fraction))
  return (
    <span className={cn('relative block min-w-0 overflow-hidden rounded-r-[4px]', className)} style={{ height, background: track ? CHART_INK.track : undefined, ...style }} aria-hidden data-testid={testId}>
      <span className={cn('absolute inset-y-0 left-0 block rounded-r-[4px]', chartClass.grow)} style={{ width: f > 0 ? `max(2px, ${f * 100}%)` : 0, background: color, ...(delay ? { animationDelay: delay } : {}) }} />
    </span>
  )
}

export interface SegmentPart {
  key: string
  value: number
  color: string
  /** Extra props for the part's element (a tooltip's handlers). */
  props?: Record<string, unknown>
  children?: ReactNode
}

/**
 * One whole split into parts: widths proportional to the values, a 2 px surface gap between parts,
 * fully rounded ends when thin. A part at zero draws nothing.
 */
export function SegmentedBar({ parts, height = 8, gap = SURFACE_GAP, className, testId, label }: { parts: readonly SegmentPart[]; height?: number; gap?: number; className?: string; testId?: string; label?: string }) {
  const shown = parts.filter((p) => p.value > 0)
  const total = shown.reduce((a, p) => a + p.value, 0)
  const thin = height <= 8
  return (
    <span className={cn('flex min-w-0', chartClass.root, className)} style={{ height, gap }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} data-testid={testId}>
      {shown.map((p, i) => (
        <span
          key={p.key}
          className={cn('block h-full min-w-[3px] outline-none', thin ? 'rounded-full' : 'rounded-[4px]', chartClass.grow, p.props && chartClass.mark)}
          style={{ flexGrow: p.value / total, flexBasis: 0, background: p.color, animationDelay: `${i * 60}ms` }}
          {...p.props}
        >
          {p.children}
        </span>
      ))}
    </span>
  )
}

/** A dot on a line (the last value, the hovered day): the series fill with a ring in the surface color. */
export function EndDot({ cx, cy, color, r = 4, testId }: { cx: number; cy: number; color: string; r?: number; testId?: string }) {
  return <circle cx={cx} cy={cy} r={r} fill={color} stroke={CHART_INK.surface} strokeWidth={2} pointerEvents="none" data-testid={testId} />
}
