import { useState, type KeyboardEvent, type ReactNode } from 'react'
import type { MetricGoal } from '@workhub/core'
import { AXIS_TEXT, chartClass, CHART_INK, seriesColor, stagger, topRoundedPath, useChartTip, useWidth } from '../../components/molecules/charts'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { formatGoal } from '../../lib/metricsDashboard'
import { barHeights, linePoints, lineRuns, type CellDay, type LinePoint } from '../../lib/metricCards'
import type { MetricCardChart } from '../../lib/metricsPrefs'
import { formatMetricAxis, formatMetricTypical, formatMetricValue, type MetricChartDay, type MetricValueKind } from '../../lib/metricsUi'

export interface MetricChartProps {
  /** Consecutive calendar days, oldest first; the last is today (still counting). */
  days: readonly MetricChartDay[]
  kind: MetricValueKind
  /** The typical day, drawn as a dashed line. */
  typical?: number
  /** The chart's accessible name. */
  label: string
  height?: number
  className?: string
  /** Looks into a day: a click on its column, Enter or Space on the focused chart, or the readout's button. */
  onPick?: (day: string) => void
  /** Where the value should be: drawn as a shaded band (from 0 for a goal with only a maximum, to the top for one with only a minimum). */
  goal?: MetricGoal
  /** Days with a marker (a campaign that went out), with the markers' labels: a small flag over the day. */
  markers?: ReadonlyMap<string, readonly string[]>
}

/** The band a goal shades, in values: [low, high], open ends taken from 0 and the chart's top. */
export function goalBand(goal: MetricGoal | undefined, top: number): [number, number] | null {
  if (!goal || (goal.min === undefined && goal.max === undefined)) return null
  const low = Math.max(0, goal.min ?? 0)
  const high = Math.min(top, goal.max ?? top)
  return high > low ? [low, high] : null
}

/** What a key does to the chart's picked column: the new one (null clears it) and whether the day is looked into. */
export function chartKey(key: string, picked: number | null, count: number, shown: number | null): { picked: number | null; look?: number } | null {
  if (count === 0) return null
  const from = picked ?? count - 1
  if (key === 'ArrowLeft') return { picked: Math.max(0, from - 1) }
  if (key === 'ArrowRight') return { picked: Math.min(count - 1, from + 1) }
  if (key === 'Escape') return { picked: null }
  if ((key === 'Enter' || key === ' ') && (picked ?? shown) !== null) return { picked, look: (picked ?? shown)! }
  return null
}

const TOP = 14
const BOTTOM = 16
const BAR_MAX = 24
const GAP = 2

/**
 * A metric's value per day as columns on one baseline (rounded tops, a surface gap, one rise on
 * mount): complete days in the series color, today (still counting) faint with a dashed outline, a
 * day without a value left as a gap, and a dashed line at the typical day. Hovering shows the dark
 * tooltip; hovering or moving with the arrow keys also names a day and its value above the plot, so
 * a bar is never read from its height alone.
 */
export function MetricChart({ days, kind, typical, label, height = 132, className, onPick, goal, markers }: MetricChartProps) {
  const { t, locale, formatDate } = useI18n()
  const { goalText } = useGoalText(goal, kind)
  const [ref, width] = useWidth(320)
  const { tip, bind } = useChartTip()
  // The picked day is kept by date: switching 30 to 90 days keeps it on the same day, or drops it.
  const [pickedDay, setPickedDay] = useState<string | null>(null)
  const pickedAt = pickedDay === null ? -1 : days.findIndex((d) => d.day === pickedDay)
  const picked = pickedAt < 0 ? null : pickedAt
  const setPicked = (i: number | null) => setPickedDay(i === null ? null : (days[i]?.day ?? null))
  const plot = height - TOP - BOTTOM
  const values = days.map((d) => d.value ?? 0)
  const top = Math.max(...values, typical ?? 0, goal?.min ?? 0, goal?.max ?? 0, 1) * 1.1
  const band = goalBand(goal, top)
  const marksShown = markers ? days.filter((d) => markers.has(d.day)) : []
  const slot = days.length > 0 ? width / days.length : width
  const bar = Math.max(2, Math.min(BAR_MAX, slot - GAP))
  const y = (v: number) => TOP + plot - (v / top) * plot
  const dayText = (day: string) => {
    const [yy, mm, dd] = day.split('-').map(Number)
    return formatDate(new Date(yy ?? 1970, (mm ?? 1) - 1, dd ?? 1).getTime(), { weekday: 'short', day: 'numeric', month: 'short' })
  }
  const shown = picked ?? lastWithValue(days)
  const readout = shown === null ? null : days[shown]
  const move = (e: KeyboardEvent) => {
    const action = chartKey(e.key, picked, days.length, shown)
    if (!action) return
    if (action.look !== undefined && !onPick) return
    e.preventDefault()
    if (action.look !== undefined) {
      const day = days[action.look]
      // Today is still counting: compared with complete days it would read as a drop.
      if (day && !day.partial) onPick?.(day.day)
    } else setPicked(action.picked)
  }
  const first = days[0]
  return (
    <div
      className={cn('min-w-0', className)}
      data-testid="metric-chart"
      // The picked day stays while the pointer goes to "Look into" (inside this box), and goes when the
      // pointer leaves the chart without the focus in it, or the focus leaves it.
      onMouseLeave={(e) => {
        if (!e.currentTarget.contains(document.activeElement)) setPicked(null)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPicked(null)
      }}
    >
      <div className="mb-1 flex h-4 items-center gap-3 text-xs tabular-nums">
        <p className="min-w-0 flex-1 truncate text-muted" aria-live="polite" data-testid="metric-chart-readout">
          {readout && (
            <>
              <span className="text-subtle">{readout.partial ? t('metrics.chart.today') : dayText(readout.day)}</span>
              <span className="mx-1 text-subtle">·</span>
              <span className="font-medium text-text">{readout.value !== undefined ? formatMetricValue(readout.value, kind, locale) : t('metrics.chart.noValue')}</span>
              {markers?.get(readout.day) && (
                <span className="ml-1.5 text-subtle" data-testid="metric-chart-readout-marker">
                  · {t('metrics.chart.markerOn', { labels: markers.get(readout.day)!.join(', ') })}
                </span>
              )}
            </>
          )}
        </p>
        {onPick && readout && !readout.partial && (
          <button
            type="button"
            className="shrink-0 rounded text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            onClick={() => onPick(readout.day)}
            data-testid="metric-chart-look"
          >
            {t('metrics.chart.lookInto', { day: dayText(readout.day) })}
          </button>
        )}
      </div>
      <div ref={ref} className="relative w-full" style={{ height }}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={label}
          tabIndex={0}
          onKeyDown={move}
          aria-keyshortcuts={onPick ? 'Enter' : undefined}
          className="block overflow-visible rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          {marksShown.map((d) => {
            const i = days.indexOf(d)
            const x = i * slot + slot / 2
            return (
              <g key={`mark-${d.day}`} data-testid="metric-chart-marker" data-day={d.day} aria-hidden>
                <line x1={x} x2={x} y1={TOP - 10} y2={TOP + plot} className="stroke-accent-2" strokeOpacity={0.45} strokeWidth={1} />
                <path d={`M${x} ${TOP - 2} V${TOP - 12} L${x + 6} ${TOP - 10} L${x} ${TOP - 8}`} className="fill-accent-2 stroke-accent-2" strokeWidth={1.5} strokeLinejoin="round" />
              </g>
            )
          })}
          {/* A halo in the surface color keeps the label readable over a marker's flag. */}
          <text x={0} y={TOP - 4} className={cn(AXIS_TEXT, 'stroke-surface')} strokeWidth={3} paintOrder="stroke">
            {formatMetricAxis(top / 1.1, kind, locale)}
          </text>
          <line x1={0} x2={width} y1={Math.round(y(top / 1.1)) + 0.5} y2={Math.round(y(top / 1.1)) + 0.5} stroke={CHART_INK.grid} strokeWidth={1} />
          {band && (
            <g data-testid="metric-chart-goal" aria-hidden>
              <rect x={0} y={y(band[1])} width={width} height={Math.max(1, y(band[0]) - y(band[1]))} className="fill-success" fillOpacity={0.1} />
              {goal?.max !== undefined && <line x1={0} x2={width} y1={y(band[1])} y2={y(band[1])} className="stroke-success" strokeOpacity={0.55} strokeWidth={1} />}
              {goal?.min !== undefined && goal.min > 0 && <line x1={0} x2={width} y1={y(band[0])} y2={y(band[0])} className="stroke-success" strokeOpacity={0.55} strokeWidth={1} />}
            </g>
          )}
          <line x1={0} x2={width} y1={TOP + plot + 0.5} y2={TOP + plot + 0.5} stroke={CHART_INK.axis} strokeWidth={1} />
          {days.map((d, i) => {
            const x = i * slot + (slot - bar) / 2
            const active = i === picked
            if (d.value === undefined || d.value <= 0) {
              return active ? <line key={d.day} x1={x} x2={x + bar} y1={TOP + plot - 1} y2={TOP + plot - 1} className="stroke-muted" strokeWidth={2} /> : null
            }
            const h = Math.max(1.5, TOP + plot - y(d.value))
            return (
              <path
                key={d.day}
                d={topRoundedPath(x, TOP + plot - h, bar, h, Math.min(4, bar / 2))}
                fill={seriesColor(1)}
                stroke={d.partial ? seriesColor(1) : undefined}
                className={chartClass.rise}
                style={{ animationDelay: stagger(i, 12, 360) }}
                fillOpacity={d.partial ? 0.25 : picked === null || active ? 1 : 0.45}
                strokeWidth={d.partial ? 1 : 0}
                strokeDasharray={d.partial ? '3 2' : undefined}
                data-testid={d.partial ? 'metric-chart-today' : 'metric-chart-bar'}
              />
            )
          })}
          {typical !== undefined && typical > 0 && (
            <>
              <line x1={0} x2={width} y1={y(typical)} y2={y(typical)} stroke="var(--wh-text-muted)" strokeWidth={1} strokeDasharray="4 3" pointerEvents="none" data-testid="metric-chart-typical" />
            </>
          )}
          {first && (
            <text x={0} y={height - 3} className={AXIS_TEXT}>
              {dayText(first.day)}
            </text>
          )}
          {days.length > 1 && (
            <text x={width} y={height - 3} textAnchor="end" className={AXIS_TEXT}>
              {t('metrics.chart.todayShort')}
            </text>
          )}
          {/* Hit areas: the whole column of each day, wider than its bar. */}
          {days.map((d, i) => (
            <rect
              key={`hit-${d.day}`}
              x={i * slot}
              y={TOP}
              width={slot}
              height={plot}
              fill="transparent"
              className={onPick && !d.partial ? 'cursor-pointer' : undefined}
              {...bind(
                {
                  title: d.partial ? t('metrics.chart.today') : dayText(d.day),
                  rows: [{ value: d.value !== undefined ? formatMetricValue(d.value, kind, locale) : t('metrics.chart.noValue'), color: seriesColor(1) }],
                  ...(markers?.get(d.day) ? { note: t('metrics.chart.markerOn', { labels: markers.get(d.day)!.join(', ') }) } : {})
                },
                { focusable: false }
              )}
              data-testid="metric-chart-hit"
              onMouseEnter={() => setPicked(i)}
              onClick={onPick && !d.partial ? () => onPick(d.day) : undefined}
            />
          ))}
        </svg>
        {tip}
      </div>
      {(band || marksShown.length > 0 || (typical !== undefined && typical > 0)) && (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums" data-testid="metric-chart-legend">
            {band && (
              <span className="flex shrink-0 items-center gap-1.5 text-subtle" data-testid="metric-chart-goal-key">
                <span className="h-2.5 w-3.5 rounded-sm border-y border-success/50 bg-success/15" aria-hidden />
                {goalText}
              </span>
            )}
            {marksShown.length > 0 && (
              <span className="flex shrink-0 items-center gap-1 text-subtle" data-testid="metric-chart-marker-key">
                <svg width={8} height={10} aria-hidden className="overflow-visible">
                  <path d="M1 10 V1 L7 3 L1 5" className="fill-accent-2 stroke-accent-2" strokeWidth={1.5} strokeLinejoin="round" />
                </svg>
                {t('metrics.chart.markers')}
              </span>
            )}
            {typical !== undefined && typical > 0 && (
              <span className="flex shrink-0 items-center gap-1.5 text-subtle">
                <svg width={14} height={2} aria-hidden className="overflow-visible">
                  <line x1={0} x2={14} y1={1} y2={1} className="stroke-muted" strokeWidth={1} strokeDasharray="4 3" />
                </svg>
                {t('metrics.chart.typical', { value: formatMetricTypical(typical, kind, locale) })}
              </span>
            )}
        </div>
      )}
    </div>
  )
}

function useGoalText(goal: MetricGoal | undefined, kind: MetricValueKind): { goalText: string } {
  const { t, locale } = useI18n()
  return { goalText: goal ? t('metrics.dash.goal', { goal: formatGoal(goal, kind, locale) }) : '' }
}

/** The index of the newest complete day with a value, else of the newest with any. */
function lastWithValue(days: readonly MetricChartDay[]): number | null {
  for (let i = days.length - 1; i >= 0; i--) if (days[i]!.value !== undefined && !days[i]!.partial) return i
  for (let i = days.length - 1; i >= 0; i--) if (days[i]!.value !== undefined) return i
  return null
}

/* ---------------------------------------------------------------- the cell's small chart */

export interface MetricMiniChartProps {
  /** Consecutive calendar days, oldest first; the last is the day the cell speaks of. */
  days: readonly CellDay[]
  kind: MetricValueKind
  chart: MetricCardChart
  /** The metric's name, the tooltip's line. */
  name: string
  className?: string
}

const MINI_LAST_OPACITY = 1
const MINI_OTHER_OPACITY = 0.4

/**
 * A metric's last days as the small chart of its cell, 40 px tall and as wide as the cell: bars
 * (the last day at full strength, the others lighter), a line with a dot on the last day, or the
 * same line over a soft wash. One hue. Hovering a day names it with its value; the chart is
 * decoration for the pointer (the numbers are in the expanded cell), so it takes no focus.
 */
export function MetricMiniChart({ days, kind, chart, name, className }: MetricMiniChartProps) {
  const { t, locale, formatDate } = useI18n()
  const { tip, bind } = useChartTip()
  const color = seriesColor(1)
  const tipOf = (d: CellDay) => ({
    title: formatDate(new Date(`${d.day}T12:00:00`).getTime(), { weekday: 'short', day: 'numeric', month: 'short' }),
    rows: [{ value: d.value !== undefined ? formatMetricValue(d.value, kind, locale) : t('metrics.chart.noValue'), label: name, color }]
  })
  const hit = (d: CellDay) => bind(tipOf(d), { focusable: false, label: false })
  const lastIndex = days.length - 1
  let body: ReactNode
  if (chart === 'bars') {
    const heights = barHeights(days.map((d) => d.value))
    body = (
      <div className="flex h-full items-end gap-[3px]">
        {days.map((d, i) => (
          <div key={d.day} className="flex h-full min-w-0 flex-1 items-end" {...hit(d)} data-testid="metric-cell-bar">
            {heights[i] !== null && <div className="w-full rounded-t-[3px]" style={{ height: `${heights[i]! * 100}%`, background: color, opacity: i === lastIndex ? MINI_LAST_OPACITY : MINI_OTHER_OPACITY }} />}
          </div>
        ))}
      </div>
    )
  } else {
    const points = linePoints(days.map((d) => d.value))
    const last = points.at(-1)
    body = (
      <>
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" data-testid="metric-cell-line">
          {lineRuns(points).map((run) => {
            // A day alone between gaps is a short stroke: the chart is stretched, so a circle would be an oval.
            const path = run.length > 1 ? run.map((p) => `${p.x * 100},${p.y * 40}`).join(' ') : `${run[0]!.x * 100 - 0.6},${run[0]!.y * 40} ${run[0]!.x * 100 + 0.6},${run[0]!.y * 40}`
            return (
              <g key={run[0]!.day} data-testid="metric-cell-run">
                {chart === 'area' && run.length > 1 && <polygon points={`${run[0]!.x * 100},40 ${path} ${run.at(-1)!.x * 100},40`} fill={color} fillOpacity={0.14} />}
                <polyline points={path} fill="none" stroke={color} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </g>
            )
          })}
        </svg>
        {last && isLastDay(last, lastIndex) && <span className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${last.x * 100}%`, top: `${last.y * 100}%`, background: color }} data-testid="metric-cell-dot" />}
        <div className="absolute inset-0 flex">
          {days.map((d) => (
            <div key={d.day} className="h-full min-w-0 flex-1" {...hit(d)} />
          ))}
        </div>
      </>
    )
  }
  return (
    <div className={cn('relative h-10 w-full', className)} aria-hidden data-testid="metric-cell-chart" data-chart={chart}>
      {body}
      {tip}
    </div>
  )
}

/** The dot marks the last day only when that day has a value (else the line ends earlier and no dot is drawn). */
const isLastDay = (point: LinePoint, lastIndex: number): boolean => point.day === lastIndex
