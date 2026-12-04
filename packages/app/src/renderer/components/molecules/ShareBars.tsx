import { cn } from '../../lib/cn'
import { OTHER_KEY } from '../../lib/usageReports'
import { chartClass, HBar, seriesColor, stagger, Swatch, useChartTip } from './charts'
import type { ChartSeries } from './StackedBarChart'

export interface ShareRow extends ChartSeries {
  value: number
  /** Full name for the tooltip (a folder's whole path, a PR's URL). */
  fullLabel?: string
  /** Extra lines for the tooltip (the other metrics). */
  details?: string[]
}

/**
 * Each row's share of the total (0-1) and its bar's length relative to the largest row (0-1). The
 * total is `base` when given (the period's own total, so groups that overlap, a session with two
 * tickets, are not shrunk to fit 100%), else the rows' sum.
 */
export function shareGeometry(rows: readonly Pick<ShareRow, 'value'>[], base?: number): { share: number; length: number }[] {
  const total = base !== undefined && base > 0 ? base : rows.reduce((a, r) => a + Math.max(0, r.value), 0)
  const max = Math.max(0, ...rows.map((r) => r.value))
  return rows.map((r) => ({ share: total > 0 ? Math.max(0, r.value) / total : 0, length: max > 0 ? Math.max(0, r.value) / max : 0 }))
}

/**
 * Each group's share of the period as a ranked horizontal bar (one row per group: swatch, name,
 * bar, exact value and percent), the bars in the same colors as the stacked chart. A list, so
 * every number is text; rows are buttons when `onPick` turns a group into a filter.
 */
export function ShareBars({
  rows,
  total,
  format,
  formatPercent,
  label,
  onPick,
  pickHint,
  onHighlight,
  highlight
}: {
  rows: ShareRow[]
  /** What 100% is: the period's total over every group; the rows' sum when left out. */
  total?: number
  format: (value: number) => string
  formatPercent: (fraction: number) => string
  label: string
  onPick?: (key: string) => void
  pickHint?: string
  onHighlight?: (key: string | null) => void
  highlight?: string | null
}) {
  const geo = shareGeometry(rows, total)
  const { tip, bind } = useChartTip()
  return (
    <ul aria-label={label} className={cn('flex flex-col gap-0.5', chartClass.root)} data-testid="share-bars">
      {rows.map((r, i) => {
        const g = geo[i]!
        const pickable = onPick && r.key !== OTHER_KEY && !r.key.startsWith('\u0000')
        const faded = highlight && highlight !== r.key
        const color = seriesColor(r.slot)
        const hover = bind(
          {
            title: r.fullLabel ?? r.label,
            rows: [{ value: format(r.value), label: formatPercent(g.share), color }, ...(r.details ?? []).map((d) => ({ value: d }))],
            ...(pickable && pickHint ? { note: pickHint } : {})
          },
          { focusable: false, label: false }
        )
        return (
          <li key={r.key} className={cn('transition-opacity', chartClass.mark, faded && 'opacity-40')}>
            <button
              type="button"
              {...hover}
              onClick={pickable ? () => onPick!(r.key) : undefined}
              onMouseEnter={() => onHighlight?.(r.key)}
              onMouseLeave={() => onHighlight?.(null)}
              onFocus={(e) => {
                onHighlight?.(r.key)
                ;(hover.onFocus as (e: unknown) => void)(e)
              }}
              onBlur={() => {
                onHighlight?.(null)
                ;(hover.onBlur as () => void)()
              }}
              aria-disabled={pickable ? undefined : true}
              className={cn('grid w-full grid-cols-[minmax(0,10rem)_minmax(3rem,1fr)_auto] items-center gap-3 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40', !pickable && 'cursor-default')}
              data-testid="share-row"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Swatch color={color} />
                <span className="truncate">{r.label}</span>
              </span>
              <HBar fraction={g.length} color={color} delay={stagger(i, 40, 400)} />
              <span className="text-right text-xs whitespace-nowrap tabular-nums">
                <span className="font-semibold text-text">{format(r.value)}</span>
                <span className="ml-2 inline-block w-10 text-muted">{formatPercent(g.share)}</span>
              </span>
            </button>
          </li>
        )
      })}
      {tip}
    </ul>
  )
}
