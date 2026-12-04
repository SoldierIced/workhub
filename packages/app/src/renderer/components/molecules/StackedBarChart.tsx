import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { OTHER_KEY, type StackBucket } from '../../lib/usageReports'
import { AXIS_TEXT, chartClass, GridY, MAX_BAR, niceCountScale, niceScale, seriesColor, stagger, SURFACE_GAP, Swatch, topRoundedPath, useChartTip, useWidth, type TipContent } from './charts'

export { MAX_BAR, seriesColor, topRoundedPath }

export interface ChartSeries {
  key: string
  slot: number
  label: string
}

/** The surface gap between stacked segments. */
export const SEGMENT_GAP = SURFACE_GAP
const PAD = { top: 8, right: 8, bottom: 22, left: 56 }

export interface SegmentBox {
  series: number
  x: number
  y: number
  width: number
  height: number
  /** The top segment of its bar: drawn with rounded top corners. */
  top: boolean
}

export interface BarColumn {
  /** The column's hit area: the whole band, full height. */
  x: number
  width: number
  segments: SegmentBox[]
}

/**
 * Where every bar and segment goes: one band per bucket, the bar centered in it and at most
 * `MAX_BAR` wide, segments stacked from the baseline in series order with a `SEGMENT_GAP` of
 * surface between them. Segments too thin to survive the gap are dropped (they stay in the tooltip
 * and the table).
 */
export function stackGeometry(buckets: readonly StackBucket[], width: number, height: number, max: number): { columns: BarColumn[]; plot: { x: number; y: number; width: number; height: number } } {
  const plot = { x: PAD.left, y: PAD.top, width: Math.max(1, width - PAD.left - PAD.right), height: Math.max(1, height - PAD.top - PAD.bottom) }
  const band = plot.width / Math.max(1, buckets.length)
  const barW = Math.max(2, Math.min(MAX_BAR, band * 0.7))
  const scale = max > 0 ? plot.height / max : 0
  const baseline = plot.y + plot.height
  const columns = buckets.map((b, i) => {
    const x = plot.x + i * band
    const barX = x + (band - barW) / 2
    let y = baseline
    const segments: SegmentBox[] = []
    b.values.forEach((v, series) => {
      const h = v * scale
      if (h <= 0) return
      const gap = segments.length > 0 ? SEGMENT_GAP : 0
      const drawn = h - gap
      if (drawn >= 0.75) segments.push({ series, x: barX, y: y - h, width: barW, height: drawn, top: false })
      y -= h
    })
    const last = segments.at(-1)
    if (last) last.top = true
    return { x, width: band, segments }
  })
  return { columns, plot }
}

export interface StackedBarChartProps {
  buckets: StackBucket[]
  series: ChartSeries[]
  /** The bucket's axis label ("Mon 3", "Nov 3"). */
  tick: (start: number) => string
  /** The bucket's tooltip title (full date, or the week's range). */
  title: (start: number) => string
  format: (value: number) => string
  /** One-sentence summary for screen readers (the label of the chart's group). */
  summary: string
  /** Caption of the hidden data table and its first column. */
  tableCaption: string
  bucketHeader: string
  totalLabel: string
  height?: number
  /** A series to stress (hover or focus in a legend); the others fade. */
  highlight?: string | null
}

/** The bar that holds the chart's tab stop: the last focused one, kept within the bars there are. */
export function activeBar(focused: number, count: number): number {
  return Math.max(0, Math.min(count - 1, focused))
}

/** The chart's scale: whole steps when every value is whole (counts), else round steps. */
export function stackScale(buckets: readonly StackBucket[]): { top: number; ticks: number[] } {
  const max = Math.max(0, ...buckets.map((b) => b.total))
  return buckets.every((b) => b.values.every((v) => Number.isInteger(v))) ? niceCountScale(max) : niceScale(max)
}

/** What a bar's tooltip says: its total, then each series largest first ("Other" last), empty ones left out. */
export function stackTip(bucket: StackBucket, series: readonly ChartSeries[], title: string, format: (v: number) => string, totalLabel: string): TipContent {
  const rows = series
    .map((s, i) => ({ s, v: bucket.values[i] ?? 0 }))
    .filter((r) => r.v > 0)
    .sort((a, b) => (a.s.key === OTHER_KEY ? 1 : b.s.key === OTHER_KEY ? -1 : b.v - a.v))
  return { title, rows: [{ value: format(bucket.total), label: totalLabel }, ...rows.map(({ s, v }) => ({ value: format(v), label: s.label, color: seriesColor(s.slot) }))] }
}

/**
 * Bars of one metric per bucket, stacked by group with a surface gap between segments and a rounded
 * top, on a recessive grid. Each bar rises once on mount; hovering or focusing one dims the others
 * and shows the dark tooltip (one tab stop; arrow keys move between bars). The same numbers are in a
 * visually hidden table for screen readers.
 */
export function StackedBarChart({ buckets, series, tick, title, format, summary, tableCaption, bucketHeader, totalLabel, height = 220, highlight }: StackedBarChartProps) {
  const [ref, width] = useWidth(720, 240)
  const [focused, setFocused] = useState(0)
  // The tab stop stays on a bar when the period shrinks under it.
  const active = activeBar(focused, buckets.length)
  const scale = stackScale(buckets)
  const max = scale.top
  const { columns, plot } = stackGeometry(buckets, width, height, max)
  const baseline = plot.y + plot.height
  const { tip, bind } = useChartTip()
  // At most about one label per 56px, always the first.
  const every = Math.max(1, Math.ceil(buckets.length / Math.max(1, Math.floor(plot.width / 56))))
  const colRefs = useRef<(SVGRectElement | null)[]>([])
  const onKey = (e: KeyboardEvent<SVGRectElement>, i: number) => {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? buckets.length - 1 : null
    if (next === null) return
    e.preventDefault()
    const to = Math.max(0, Math.min(buckets.length - 1, next))
    setFocused(to)
    colRefs.current[to]?.focus()
  }
  const y = (v: number) => baseline - (max > 0 ? (v / max) * plot.height : 0)
  return (
    <div ref={ref} className={cn('relative w-full', chartClass.root)} data-testid="stacked-bar-chart">
      <svg role="group" aria-label={summary} width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full overflow-visible">
        <GridY ticks={scale.ticks.map((v) => ({ y: y(v), label: format(v), base: v === 0 }))} x0={plot.x} x1={plot.x + plot.width} labelX={plot.x - 8} />
        {columns.map((c, i) => {
          const b = buckets[i]!
          const hover = bind(stackTip(b, series, title(b.start), format, totalLabel), { focusable: false, label: false }) as { onFocus: (e: unknown) => void }
          return (
            <g key={b.start} className={chartClass.mark}>
              <g className={chartClass.rise} style={{ animationDelay: stagger(i, 14, 420) }} aria-hidden>
                {c.segments.map((s) => {
                  const key = series[s.series]?.key
                  const faded = highlight && key !== highlight
                  const fill = seriesColor(series[s.series]?.slot ?? 0)
                  return s.top ? (
                    <path key={s.series} d={topRoundedPath(s.x, s.y, s.width, s.height)} fill={fill} opacity={faded ? 0.25 : 1} />
                  ) : (
                    <rect key={s.series} x={s.x} y={s.y} width={s.width} height={s.height} fill={fill} opacity={faded ? 0.25 : 1} />
                  )
                })}
              </g>
              <rect
                ref={(el) => {
                  colRefs.current[i] = el
                }}
                x={c.x}
                y={plot.y}
                width={c.width}
                height={plot.height}
                fill="transparent"
                {...hover}
                tabIndex={i === active ? 0 : -1}
                role="img"
                aria-label={`${title(b.start)}: ${format(b.total)}`}
                onFocus={(e) => {
                  setFocused(i)
                  hover.onFocus(e)
                }}
                onKeyDown={(e) => onKey(e, i)}
                className="cursor-default outline-none"
                data-testid="chart-column"
              />
            </g>
          )
        })}
        {columns.map((c, i) =>
          i % every === 0 ? (
            <text key={`t-${buckets[i]!.start}`} x={c.x + c.width / 2} y={height - 5} textAnchor="middle" className={AXIS_TEXT} aria-hidden>
              {tick(buckets[i]!.start)}
            </text>
          ) : null
        )}
      </svg>
      {tip}
      <table className="sr-only">
        <caption>{tableCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{bucketHeader}</th>
            {series.map((s) => (
              <th key={s.key} scope="col">
                {s.label}
              </th>
            ))}
            <th scope="col">{totalLabel}</th>
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.start}>
              <th scope="row">{title(b.start)}</th>
              {b.values.map((v, i) => (
                <td key={series[i]?.key ?? i}>{format(v)}</td>
              ))}
              <td>{format(b.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The chart's legend: a swatch and name per series; hover or focus stresses that series, a click picks it (as a filter). */
export function ChartLegend({ series, onHighlight, onPick, pickHint }: { series: ChartSeries[]; onHighlight?: (key: string | null) => void; onPick?: (key: string) => void; pickHint?: string }): ReactNode {
  if (series.length < 2) return null
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1" data-testid="chart-legend">
      {series.map((s) => {
        const pickable = onPick && s.key !== OTHER_KEY && !s.key.startsWith('\u0000')
        return (
          <li key={s.key} className="min-w-0">
            <button
              type="button"
              className={cn('inline-flex max-w-56 items-center gap-1.5 rounded px-1 py-0.5 text-xs text-muted hover:bg-surface-hover hover:text-text', !pickable && 'cursor-default')}
              onMouseEnter={() => onHighlight?.(s.key)}
              onMouseLeave={() => onHighlight?.(null)}
              onFocus={() => onHighlight?.(s.key)}
              onBlur={() => onHighlight?.(null)}
              onClick={pickable ? () => onPick!(s.key) : undefined}
              title={pickable ? pickHint : undefined}
              aria-disabled={pickable ? undefined : true}
            >
              <Swatch color={seriesColor(s.slot)} />
              <span className="truncate">{s.label}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
