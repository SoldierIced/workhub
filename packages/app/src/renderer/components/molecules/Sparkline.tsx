import { useId } from 'react'
import { cn } from '../../lib/cn'
import { sparklinePoints, sparklineY } from '../../lib/metricAlerts'
import { AreaGradient, chartClass, CHART_INK, smoothArea, smoothPath } from './charts'

export interface SparklineProps {
  values: readonly number[]
  label: string
  width?: number
  height?: number
  /** Its color comes from a `text-*` class here (the series' first color when none is given). */
  className?: string
  /** A range drawn as a grey band behind the line (the usual values), on the same scale. */
  band?: readonly [number, number] | null
  /** Shades the area under the line with a soft wash of its color. */
  fill?: boolean
}

/**
 * A tiny inline line of a few values (oldest left): a smooth 1.75 px line drawn once on mount, a
 * soft gradient under it when `fill`, the last value marked with a dot ringed in the surface color.
 */
export function Sparkline({ values, label, width = 96, height = 24, className, band, fill = false }: SparklineProps) {
  const id = useId()
  const pad = 2.5
  // With a band the line and the band share one scale, so the band reads as "where it usually is".
  const domain: [number, number] | undefined = band && values.length > 0 ? [Math.min(...values, band[0]), Math.max(...values, band[1])] : undefined
  const points = sparklinePoints(values, width, height, pad, domain)
    .split(' ')
    .filter(Boolean)
    .map((p) => p.split(',').map(Number) as [number, number])
  const last = points.at(-1)
  const bandTop = domain && band ? sparklineY(band[1], height, domain, pad) : 0
  const bandBottom = domain && band ? sparklineY(band[0], height, domain, pad) : 0
  const colored = /(^|\s)text-/.test(className ?? '')
  return (
    <svg role="img" aria-label={label} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn('shrink-0 overflow-visible', !colored && 'text-[var(--wh-series-1)]', className)}>
      {fill && (
        <defs>
          <AreaGradient id={`${id}-area`} color="currentColor" from={0.26} to={0.02} />
        </defs>
      )}
      {domain && band && <rect data-testid="sparkline-band" x={0} y={bandTop} width={width} height={Math.max(bandBottom - bandTop, 1.5)} rx={2} className="fill-subtle" opacity={0.16} />}
      {fill && points.length > 1 && <path d={smoothArea(points, height)} fill={`url(#${id}-area)`} className={chartClass.fade} />}
      {points.length > 1 && <path d={smoothPath(points)} pathLength={1} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" className={chartClass.draw} />}
      {last && <circle cx={last[0]} cy={last[1]} r={2.75} fill="currentColor" stroke={CHART_INK.surface} strokeWidth={1.5} />}
    </svg>
  )
}
