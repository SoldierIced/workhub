// The day chart of a metric's detail and of an alert (q4 detail, q8 A): the days as one smooth line
// over a soft area, the goal as a band, the typical day as a dashed line, three hairlines and the
// first, middle and last day under it. Drawn with the desktop's chart kit.
import { useId } from 'react'
import { AreaGradient, chartClass, CHART_INK, EndDot, GridY, smoothArea, smoothPath, smoothRuns, TONE_COLOR, useWidth } from '../../../renderer/components/molecules/charts'
import { cn } from '../../../renderer/lib/cn'

export interface LineLayout {
  /** One per value: its point, or null for a day without one. */
  points: ([number, number] | null)[]
  /** The y of the band's top and bottom (clamped to the box). */
  band: { top: number; bottom: number } | null
  typicalY: number | null
  /** The y of the three hairlines (top, middle, bottom). */
  grid: number[]
}

/**
 * Where each value, the band and the typical line go in a `width` x `height` box, on a scale from
 * `min` to `max` (top). Pure, so it is tested without a DOM.
 */
export function lineLayout(values: readonly (number | null)[], width: number, height: number, min: number, max: number, band?: readonly [number, number] | null, typical?: number | null, pad = 6): LineLayout {
  const span = max - min || 1
  const y = (v: number) => Math.round((pad + (1 - (Math.min(max, Math.max(min, v)) - min) / span) * (height - pad * 2)) * 10) / 10
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0
  const x = (i: number) => Math.round((values.length > 1 ? pad + i * step : width / 2) * 10) / 10
  return {
    points: values.map((v, i) => (v === null || !Number.isFinite(v) ? null : [x(i), y(v)])),
    band: band ? { top: y(band[1]), bottom: y(band[0]) } : null,
    typicalY: typical === null || typical === undefined ? null : y(typical),
    grid: [pad, height / 2, height - pad]
  }
}

export interface LineChartProps {
  values: readonly (number | null)[]
  min: number
  max: number
  band?: readonly [number, number] | null
  typical?: number | null
  /** The words under the chart: the first, middle and last day. */
  ticks: readonly [string, string, string]
  /** What the chart says, for screen readers. */
  label: string
  tone?: 'info' | 'danger' | 'warning' | 'good'
  height?: number
  testId?: string
}

export function LineChart({ values, min, max, band, typical, ticks, label, tone = 'info', height = 150, testId }: LineChartProps) {
  const id = useId()
  const [ref, width] = useWidth(340, 200)
  const layout = lineLayout(values, width, height, min, max, band, typical)
  const color = tone === 'info' ? 'var(--wh-series-1)' : TONE_COLOR[tone]
  const runs = smoothRuns(layout.points)
  const last = [...layout.points].reverse().find((p) => p !== null) ?? null
  return (
    <div ref={ref} className="w-full" data-testid={testId}>
      <svg role="img" aria-label={label} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn('block overflow-visible', chartClass.root)}>
        <defs>
          <AreaGradient id={`${id}-area`} color={color} from={0.24} to={0.02} />
        </defs>
        <GridY ticks={layout.grid.map((y, i) => ({ y, base: i === 2 }))} x0={0} x1={width} />
        {layout.band && <rect x={0} y={layout.band.top} width={width} height={Math.max(1.5, layout.band.bottom - layout.band.top)} fill={TONE_COLOR.good} opacity={0.14} data-testid="line-chart-band" />}
        {layout.typicalY !== null && <line x1={0} x2={width} y1={layout.typicalY} y2={layout.typicalY} stroke={CHART_INK.label} strokeDasharray="3 3" strokeWidth={1} data-testid="line-chart-typical" />}
        {runs.map((run, i) => (
          <g key={i}>
            {run.length > 2 && <path d={smoothArea(run, height - 6)} fill={`url(#${id}-area)`} className={chartClass.fade} />}
            {run.length > 1 && <path d={smoothPath(run)} pathLength={1} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={chartClass.draw} />}
          </g>
        ))}
        {last && <EndDot cx={last[0]} cy={last[1]} color={color} />}
      </svg>
      <div className="mt-1 flex justify-between text-xs text-subtle tabular-nums" aria-hidden>
        <span>{ticks[0]}</span>
        <span>{ticks[1]}</span>
        <span>{ticks[2]}</span>
      </div>
    </div>
  )
}
