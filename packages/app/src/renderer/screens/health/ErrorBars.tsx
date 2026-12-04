import { bands, chartClass, CHART_INK, Column, seriesColor, stagger, TONE_COLOR, useChartTip, useWidth, type ChartTone } from '../../components/molecules/charts'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { errorBars, errorBarsLayout, type ServiceTone } from '../../lib/healthBoard'

const BAR_TONE: Record<ServiceTone, ChartTone> = { ok: 'good', warn: 'warning', bad: 'danger', unknown: 'neutral' }
/** The complete days: the first series hue, softened, so the last day in its state color stands out. */
const PAST_FILL = seriesColor(1)
const PAST_OPACITY = 0.5

export interface ErrorBarsProps {
  /** Errors per calendar day, oldest first, today last (`TrendStats.daily`); undefined draws an empty baseline. */
  daily?: readonly number[]
  /** The rolling window's count, drawn as the last bar. */
  recent: number
  typicalDay: number
  /** The rolling window, in hours, for the last bar's tooltip. */
  hours: number
  tone: ServiceTone
  /** The whole height, the label row included. */
  height: number
  label: string
  /** Names the dashed line ("typical N") in a row of its own above the plot, right-aligned. */
  showTypical?: boolean
  className?: string
  now?: number
}

/**
 * A service's errors per day as columns on a light track: the complete days in a soft series tint,
 * then the rolling window (the last 24 h) in the card's state color, rounded tops and a surface gap
 * between them, with a thin dashed line at the typical day. The line's label sits above the plot,
 * never over a column. Each day names its date and count on hover (the whole band is the target).
 * It fills the width it is given; without a series it draws only the baseline, so cards keep their
 * height.
 */
export function ErrorBars({ daily, recent, typicalDay, hours, tone, height, label, showTypical = false, className, now = Date.now() }: ErrorBarsProps) {
  const { t, tn, formatDate, formatNumber } = useI18n()
  const [ref, width] = useWidth(140, 40)
  const { tip, bind } = useChartTip()
  const bars = errorBars(daily, recent)
  const layout = errorBarsLayout(bars, typicalDay, height, showTypical)
  const { plot } = layout
  const base = plot
  const b = bands(Math.max(bars.length, 1), 0, width, { max: 14, gap: 2 })
  const radius = Math.min(3, b.bar / 2)
  const dayLabel = (i: number) => formatDate(now - (bars.length - 1 - i) * 86_400_000, { day: 'numeric', month: 'short' })
  return (
    <div ref={ref} className={cn('flex min-w-0 flex-col', className)} style={{ height }} role="img" aria-label={label} data-testid="error-bars">
      {layout.label && (
        <span className="flex shrink-0 items-start justify-end gap-1 text-[10px] leading-none text-subtle tabular-nums" style={{ height: height - plot }} data-testid="error-bars-typical-label">
          <span className="mt-[4px] inline-block w-2.5 border-t border-dashed border-current" aria-hidden />
          {t('health.board.typical', { count: formatNumber(typicalDay) })}
        </span>
      )}
      <svg width={width} height={plot} className={cn('block shrink-0 overflow-visible', chartClass.root)}>
        {bars.length === 0 && <line x1={0} x2={width} y1={base - 0.5} y2={base - 0.5} stroke={CHART_INK.axis} strokeWidth={1} />}
        {bars.map((v, i) => {
          const last = i === bars.length - 1
          const color = last ? TONE_COLOR[BAR_TONE[tone]] : PAST_FILL
          const text = last ? t('health.board.bar.recent', { hours, count: formatNumber(v) }) : `${dayLabel(i)}: ${tn('health.board.bar.day', v, { count: formatNumber(v) })}`
          return (
            <g key={i} className={chartClass.mark} {...bind({ title: '', rows: [{ value: text, color }] }, { focusable: false })} data-testid="error-day">
              <Column
                x={b.barAt(i)}
                base={base}
                width={b.bar}
                height={layout.heights[i]!}
                radius={radius}
                color={color}
                fillOpacity={last ? 1 : PAST_OPACITY}
                track={plot}
                mark={false}
                delay={stagger(i, 16, 300)}
                data-testid="error-bar"
                data-last={last ? '' : undefined}
              />
              {/* The whole band answers the pointer, not only a short column. */}
              <rect x={b.at(i)} y={0} width={b.band} height={plot} fill="transparent" />
            </g>
          )
        })}
        {layout.typicalY !== null && <line x1={0} x2={width} y1={layout.typicalY} y2={layout.typicalY} stroke="var(--wh-text-muted)" strokeWidth={1} strokeDasharray="3 3" pointerEvents="none" data-testid="error-bars-typical" />}
      </svg>
      {tip}
    </div>
  )
}
