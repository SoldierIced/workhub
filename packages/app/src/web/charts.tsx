// The phone's small charts, in the desktop's chart look (its kit: series colours, rounded columns,
// smooth line): the sparkline of an alert's 14 days and the bars of a metric card's 14 days.
import { bands, chartClass, CHART_INK, Column, seriesColor, stagger, TONE_COLOR, type ChartTone } from '../renderer/components/molecules/charts'
import { cn } from '../renderer/lib/cn'

/** The desktop's sparkline: a smooth line of a few values, oldest left, the last marked; `band` draws the usual range behind it. */
export { Sparkline, type SparklineProps } from '../renderer/components/molecules/Sparkline'

export interface MiniBarsLayout {
  /** One per value, left to right: where the column stands and how tall it is (0 for a missing day). */
  bars: { x: number; width: number; height: number }[]
  /** The y of the band's top and bottom (the goal or usual range), when one was given and fits. */
  band: { top: number; bottom: number } | null
  /** The baseline the columns stand on. */
  base: number
}

/**
 * Columns for `values` in a `width` x `height` box, on a scale from 0 to the largest of the values
 * and the band's top; a null value is a gap. Pure, so it is tested without a DOM.
 */
export function miniBarsLayout(values: readonly (number | null)[], width: number, height: number, band?: readonly [number, number] | null, gap = 2): MiniBarsLayout {
  const known = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const top = Math.max(0, ...known.map((v) => Math.max(0, v)), ...(band ? [band[1]] : []))
  const base = height
  const scale = (v: number) => (top > 0 ? (Math.max(0, v) / top) * height : 0)
  const b = bands(Math.max(values.length, 1), 0, width, { max: 14, gap })
  const bars = values.map((v, i) => ({ x: b.barAt(i), width: b.bar, height: typeof v === 'number' && Number.isFinite(v) ? Math.max(v > 0 ? 1.5 : 0, scale(v)) : 0 }))
  const shown = band && top > 0 ? { top: base - scale(band[1]), bottom: base - scale(band[0]) } : null
  return { bars, band: shown, base }
}

export interface MiniBarsProps {
  /** Oldest first; null for a day without a value. */
  values: readonly (number | null)[]
  /** What the chart says, for screen readers («Sign-ups, last 14 days»). */
  label: string
  width?: number
  height?: number
  /** The last column's state colour (the card's status); the others take the first series hue, softened. */
  tone?: ChartTone
  /** The goal or usual range, drawn as a soft band behind the columns. */
  band?: readonly [number, number] | null
  className?: string
}

/** A metric card's last days as columns: the past ones in a soft series tint, the last in the card's state colour. */
export function MiniBars({ values, label, width = 84, height = 28, tone = 'info', band, className }: MiniBarsProps) {
  const layout = miniBarsLayout(values, width, height, band)
  const radius = (w: number) => Math.min(2, w / 2)
  return (
    <svg role="img" aria-label={label} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn('block shrink-0 overflow-visible', chartClass.root, className)}>
      {layout.band && <rect x={0} y={layout.band.top} width={width} height={Math.max(1.5, layout.band.bottom - layout.band.top)} rx={2} fill={TONE_COLOR.good} opacity={0.14} data-testid="mini-bars-band" />}
      {layout.bars.length === 0 && <line x1={0} x2={width} y1={layout.base - 0.5} y2={layout.base - 0.5} stroke={CHART_INK.axis} />}
      {layout.bars.map((bar, i) => {
        const last = i === layout.bars.length - 1
        return <Column key={i} x={bar.x} base={layout.base} width={bar.width} height={bar.height} radius={radius(bar.width)} color={last ? TONE_COLOR[tone] : seriesColor(1)} opacity={last ? 1 : 0.55} mark={false} delay={stagger(i, 12)} />
      })}
    </svg>
  )
}
