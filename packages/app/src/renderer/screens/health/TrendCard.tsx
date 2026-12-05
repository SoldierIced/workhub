import { BarChart3 } from 'lucide-react'
import { useId, useMemo, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import type { MetricGoal } from '@workhub/core'
import type { BreakdownRangeDays, MetricRow } from '@shared/metrics-api'
import { Button, Spinner } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { breakdownLoader } from '../../lib/breakdownLoader'
import { nearestIndex, PERCENT_LABEL_MIN_HEIGHT, PERCENT_LABEL_MIN_WIDTH, percentColumns, reasonSlots, slotOf, trendLayout } from '../../lib/dashboardCharts'
import { formatGoal, lastCompleteDay, rangeDays, reasonLabel, rangeValue, splitRangeFor } from '../../lib/metricsDashboard'
import { formatMetricAxis, formatMetricTypical, formatMetricValue } from '../../lib/metricsUi'
import { inkOn } from '../../components/molecules/charts'
import { seriesColor, useChartTip, useWidth } from './chartKit'
import { BreakdownProblem, useBreakdownDays } from './ReasonsPerDay'
import { SegmentedControl } from '../../components/molecules'

/** The days the trend can show, from the days already stored (no source is asked). */
export const TREND_RANGES = [7, 30, 90] as const
export type TrendRange = (typeof TREND_RANGES)[number]

/** The split drawn per day under the trend: a funnel's reason, or a split of the metric itself. */
export interface TrendSplit {
  metric: string
  metricLabel: string
  by: string
  split: string
  labels?: Readonly<Record<string, string>>
  /** The shortest range already asked for this split (by the funnel), reused when it covers the days. */
  asked?: BreakdownRangeDays
  /** The colors the funnel gave its segments, kept here. */
  slots?: ReadonlyMap<string, number>
}

/** The splits a metric offers for "Reasons per day": the one shown (its `by`) and the others. */
export interface SplitChoice {
  value: string
  options: readonly { value: string; text: string }[]
  onChange: (by: string) => void
}

export interface TrendCardProps {
  profileId: string
  row: MetricRow
  today: string
  /** Days with a marker (a campaign that went out), with the markers' labels. */
  markers?: ReadonlyMap<string, readonly string[]>
  split?: TrendSplit
  /** The metric is split more than one way: which one is drawn, and how to pick another. */
  splitChoice?: SplitChoice
  /** Drawn bare, for an expanded metric cell: no border, padding or title of its own, only the range switch. */
  bare?: boolean
  /** The days shown, when the caller needs them (the stats beside the chart); else the card keeps its own. */
  range?: TrendRange
  onRange?: (range: TrendRange) => void
  /** Looks into a day: a click on it, or Enter on the day the arrow keys reached. */
  onPick?: (day: string) => void
}

const PLOT = 210
const AXIS = 26
const LEFT = 46
const RIGHT = 14

/**
 * A metric over 7, 30 or 90 days as a smooth area line, with its goal as a shaded band, a hover
 * column per day, the last day called out against a typical day, and the campaign markers. Under it,
 * on request, the reasons per day as 100 % columns.
 */
export function TrendCard({ profileId, row, today, markers, split, splitChoice, bare = false, range: rangeProp, onRange, onPick }: TrendCardProps) {
  const { t, locale, formatDate } = useI18n()
  const [own, setOwn] = useState<TrendRange>(30)
  const range = rangeProp ?? own
  const setRange = (r: TrendRange) => (setOwn(r), onRange?.(r))
  const id = useId()
  const [ref, width] = useWidth(900, 280)
  const { tip, show, hide } = useChartTip()
  const [hover, setHover] = useState<number | null>(null)
  const end = lastCompleteDay([row], today)
  const shownDays = useMemo(() => rangeDays(end, range), [end, range])
  const byDay = useMemo(() => new Map(row.days.map((d) => [d.day, d.value])), [row.days])
  const days = shownDays.map((day) => ({ day, ...(byDay.has(day) ? { value: byDay.get(day)! } : {}) }))
  const typical = rangeValue(row, end, 'yesterday').typical
  const goal: MetricGoal | undefined = row.goal
  const layout = trendLayout(days, { width, height: PLOT, left: LEFT, right: RIGHT, ...(goal ? { goal } : {}) })
  const dayText = (day: string, long = false) => formatDate(new Date(`${day}T12:00:00`).getTime(), long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' })
  const value = (v: number | undefined) => formatMetricValue(v, row.kind, locale)
  const last = layout.points.at(-1)
  const marks = markers ? shownDays.filter((d) => markers.has(d)) : []
  const tipFor = (i: number) => {
    const d = days[i]!
    const flags = markers?.get(d.day)
    return { title: dayText(d.day, true), rows: [{ value: d.value !== undefined ? value(d.value) : t('metrics.chart.noValue'), label: row.label, color: seriesColor(1) }, ...(flags ? [{ value: t('metrics.chart.markerOn', { labels: flags.join(', ') }) }] : [])] }
  }
  const pick = (i: number, box: DOMRect) => {
    setHover(i)
    const p = layout.points.find((q) => q.day === days[i]!.day)
    show(tipFor(i), box.left + layout.xs[i]!, box.top + (p?.y ?? PLOT / 2))
  }
  const move = (e: PointerEvent<SVGRectElement>) => {
    const box = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect()
    pick(nearestIndex(layout.xs, e.clientX - box.left), box)
  }
  const click = (e: MouseEvent<SVGRectElement>) => {
    if (!onPick) return
    const box = (e.currentTarget.ownerSVGElement ?? e.currentTarget).getBoundingClientRect()
    const d = days[nearestIndex(layout.xs, e.clientX - box.left)]
    if (d) onPick(d.day)
  }
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'Enter' && onPick && hover !== null && days[hover]) {
      e.preventDefault()
      return onPick(days[hover]!.day)
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Escape') return
    // Escape with a day pointed at lets it go; with none it is left to whatever holds the chart (an open cell closes).
    if (e.key === 'Escape' && hover === null) return
    e.preventDefault()
    if (e.key === 'Escape') return (e.stopPropagation(), setHover(null), hide())
    const from = hover ?? days.length - 1
    pick(Math.max(0, Math.min(days.length - 1, from + (e.key === 'ArrowLeft' ? -1 : 1))), e.currentTarget.getBoundingClientRect())
  }
  const ticks = [0, Math.round((days.length - 1) / 4), Math.round((days.length - 1) / 2), Math.round(((days.length - 1) * 3) / 4), days.length - 1].filter((v, i, a) => a.indexOf(v) === i)
  // The callout of the last day sits left of it, above the line unless that is the top.
  const callout = last ? { right: width - last.x + 12, top: last.y < 56 ? last.y + 12 : last.y - 54 } : null
  return (
    <section className={cn('flex min-w-0 flex-col gap-3', !bare && 'rounded-[12px] border border-border bg-surface px-5 py-4')} data-testid="dashboard-trend" aria-labelledby={`${id}-title`}>
      <header className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-title`} className={bare ? 'sr-only' : 'text-[15px] font-semibold text-text'}>
            {t('metrics.trend.title', { metric: row.label })}
          </h3>
          {!bare && <p className="text-xs text-muted">{t('metrics.trend.note')}</p>}
        </div>
        <SegmentedControl label={t('metrics.trend.range')} value={range} options={TREND_RANGES.map((r) => ({ value: r, label: t('metrics.trend.days', { count: r }) }))} onChange={setRange} testId="trend-range" />
      </header>
      <div ref={ref} className="wh-chart relative w-full" style={{ height: PLOT + AXIS }}>
        <svg width={width} height={PLOT + AXIS} role="img" aria-label={t('metrics.trend.label', { metric: row.label, count: range })} tabIndex={0} onKeyDown={key} onBlur={() => (setHover(null), hide())} className="block overflow-visible rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-accent/40" data-testid="trend-chart">
          <defs>
            <linearGradient id={`${id}-area`} x1={0} x2={0} y1={0} y2={1}>
              <stop offset={0} stopColor={seriesColor(1)} stopOpacity={0.22} />
              <stop offset={1} stopColor={seriesColor(1)} stopOpacity={0} />
            </linearGradient>
          </defs>
          {layout.ticks.map((tk) => (
            <g key={tk.value}>
              <line x1={LEFT} x2={width - RIGHT} y1={tk.y + 0.5} y2={tk.y + 0.5} className={tk.value === 0 ? 'stroke-border-strong' : 'stroke-border'} strokeWidth={1} />
              <text x={LEFT - 8} y={tk.y + 4} textAnchor="end" className="fill-subtle text-[11px] tabular-nums">
                {formatMetricAxis(tk.value, row.kind, locale)}
              </text>
            </g>
          ))}
          {layout.band && goal && (
            <g data-testid="trend-goal" pointerEvents="none">
              <rect x={LEFT} y={layout.band[0]} width={width - LEFT - RIGHT} height={Math.max(2, layout.band[1] - layout.band[0])} className="fill-success" fillOpacity={0.12} />
              <text x={LEFT + 8} y={Math.max(11, layout.band[0] - 6)} className="fill-success text-[11px] font-semibold">
                {t('metrics.dash.goal', { goal: formatGoal(goal, row.kind, locale) })}
              </text>
            </g>
          )}
          {marks.map((d) => {
            const x = layout.xs[shownDays.indexOf(d)]!
            return <line key={`m-${d}`} x1={x} x2={x} y1={4} y2={PLOT} className="stroke-accent-2" strokeOpacity={0.5} strokeWidth={1} data-testid="trend-marker" />
          })}
          {layout.area && <path d={layout.area} fill={`url(#${id}-area)`} className="wh-chart-fade" />}
          {layout.line && <path d={layout.line} pathLength={1} fill="none" stroke={seriesColor(1)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="wh-chart-draw" data-testid="trend-line" />}
          {hover !== null && (
            <line x1={layout.xs[hover]} x2={layout.xs[hover]} y1={0} y2={PLOT} className="stroke-border-strong" strokeWidth={1} pointerEvents="none" />
          )}
          {hover !== null && layout.points.find((p) => p.day === days[hover]?.day) && (
            <circle cx={layout.xs[hover]} cy={layout.points.find((p) => p.day === days[hover]!.day)!.y} r={4.5} strokeWidth={2} stroke={seriesColor(1)} className="fill-surface" pointerEvents="none" />
          )}
          {last && <circle cx={last.x} cy={last.y} r={5} strokeWidth={2.5} stroke={seriesColor(1)} className="fill-surface" data-testid="trend-last" />}
          {ticks.map((i) => (
            <text key={`x-${i}`} x={layout.xs[i]} y={PLOT + 18} textAnchor={i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle'} className="fill-subtle text-[11px]">
              {dayText(days[i]!.day)}
            </text>
          ))}
          <rect x={LEFT} y={0} width={Math.max(0, width - LEFT - RIGHT)} height={PLOT} fill="transparent" onPointerMove={move} onPointerLeave={() => (setHover(null), hide())} onClick={click} className={onPick ? 'cursor-pointer' : undefined} data-testid="trend-plot" />
        </svg>
        {callout && last && hover === null && (
          <div className="pointer-events-none absolute rounded-[9px] px-2.5 py-1.5 text-[12px] leading-snug shadow-md" style={{ right: callout.right, top: callout.top, background: 'var(--wh-chart-tip)', color: 'var(--wh-chart-tip-text)' }} data-testid="trend-callout">
            <p className="whitespace-nowrap font-semibold tabular-nums">{t('metrics.trend.last', { day: dayText(last.day), value: value(last.value) })}</p>
            {typical !== undefined && (
              <p className="whitespace-nowrap tabular-nums" style={{ color: 'var(--wh-chart-tip-muted)' }}>
                {t('metrics.trend.typical', { value: formatMetricTypical(typical, row.kind, locale) })}
              </p>
            )}
          </div>
        )}
        {tip}
      </div>
      <table className="sr-only">
        <caption>{t('metrics.trend.label', { metric: row.label, count: range })}</caption>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}>
              <th scope="row">{dayText(d.day, true)}</th>
              <td>{d.value !== undefined ? value(d.value) : t('metrics.chart.noValue')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(marks.length > 0 || onPick) && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-subtle">
          {marks.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-3 w-px bg-accent-2" aria-hidden />
              {t('metrics.chart.markers')}
            </span>
          )}
          {onPick && <span data-testid="trend-pick-hint">{t('metrics.trend.pickHint')}</span>}
        </p>
      )}
      {/* Keyed by the split: one that was not read yet waits for its own button. */}
      {split && <ReasonsPercent key={`${split.metric}|${split.by}`} profileId={profileId} split={split} days={shownDays} {...(splitChoice ? { choice: splitChoice } : {})} />}
    </section>
  )
}

/**
 * A split per day as 100 % columns over the trend's days. Read only when asked, unless the funnel
 * already read it for a range that covers these days (then it is drawn at once, nothing asked).
 */
function ReasonsPercent({ profileId, split, days, choice }: { profileId: string; split: TrendSplit; days: readonly string[]; choice?: SplitChoice }) {
  const { t, locale, formatDate } = useI18n()
  const want = splitRangeFor(days.length) ?? 90
  const range: BreakdownRangeDays = split.asked && split.asked >= want ? split.asked : want
  const cached = breakdownLoader().peek(profileId, split.metric, split.by, range).status !== 'idle'
  const [asked, setAsked] = useState(false)
  const open = asked || cached
  const { state, retry } = useBreakdownDays(profileId, split.metric, split.by, range, open)
  const [ref, width] = useWidth(900, 240)
  const { tip, bind } = useChartTip()
  const other = t('metrics.reasons.otherLabel')
  const detail = state.status === 'ready' && !state.detail.error ? state.detail : undefined
  const slots = useMemo(() => {
    if (!detail) return new Map<string, number>()
    const own = reasonSlots(detail.segments)
    return split.slots && detail.segments.every((s) => split.slots!.has(s.segment)) ? split.slots : own
  }, [detail, split.slots])
  const shown = detail ? days.filter((d) => detail.days.includes(d)) : []
  const H = 170
  const columns = detail ? percentColumns(detail, shown, slots, width, H) : []
  const dayText = (day: string) => formatDate(new Date(`${day}T12:00:00`).getTime(), { day: 'numeric', month: 'short' })
  const labelOf = (segment: string) => reasonLabel(segment, split.labels, other)
  const every = Math.max(1, Math.ceil(shown.length / 8))
  return (
    <section className="mt-2 flex min-w-0 flex-col gap-2 border-t border-border pt-4" data-testid="trend-reasons" aria-label={t('metrics.reasons.title', { name: split.metricLabel })}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="text-base font-semibold text-text">{t('metrics.reasons.heading')}</h4>
          <p className="text-xs text-muted">{t('metrics.trend.reasonsSub', { metric: split.metricLabel, split: split.split })}</p>
        </div>
        {choice && choice.options.length > 1 && <SegmentedControl label={t('metrics.reasons.split')} value={choice.value} options={choice.options.map((o) => ({ value: o.value, label: o.text }))} onChange={choice.onChange} testId="reasons-split" />}
        {!open && (
          <Button size="sm" variant="secondary" icon={<BarChart3 className="size-3.5" aria-hidden />} onClick={() => setAsked(true)} title={t('metrics.reasons.costHint')} data-testid="trend-reasons-show">
            {t('metrics.reasons.show')}
          </Button>
        )}
      </div>
      {open && state.status === 'loading' && (
        <p className="flex items-center gap-2 py-4 text-xs text-muted" role="status">
          <Spinner /> {t('metrics.reasons.loading')}
        </p>
      )}
      {open && <BreakdownProblem state={state} onRetry={retry} />}
      {detail && detail.segments.length === 0 && <p className="text-xs text-muted">{t('metrics.reasons.empty')}</p>}
      {detail && detail.segments.length > 0 && (
        <>
          <div ref={ref} className="wh-chart relative w-full" style={{ height: H + 22 }}>
            <svg width={width} height={H + 22} role="img" aria-label={t('metrics.reasons.title', { name: split.metricLabel })} className="block overflow-visible" data-testid="trend-reasons-chart">
              {columns.map((c, i) => (
                <g key={c.day}>
                  {c.segments.map((s, j) => {
                    const label = `${Math.round(s.pct)}%`
                    return (
                      <g key={s.segment}>
                        <rect
                          x={c.x}
                          y={s.y}
                          width={c.width}
                          height={Math.max(1, s.height)}
                          rx={Math.min(4, s.height / 2, c.width / 2)}
                          fill={seriesColor(s.slot)}
                          className="wh-chart-rise wh-chart-mark outline-none"
                          style={{ animationDelay: `${Math.min(600, i * 18 + j * 25)}ms` }}
                          {...bind({ title: `${dayText(c.day)} · ${labelOf(s.segment)}`, rows: [{ value: formatMetricValue(Math.round(s.pct * 10) / 10, 'rate', locale), label: t('metrics.trend.ofDay', { count: formatMetricValue(s.value, 'count', locale), total: formatMetricValue(c.total, 'count', locale) }), color: seriesColor(s.slot) }] })}
                          data-testid="trend-reasons-block"
                        />
                        {s.height >= PERCENT_LABEL_MIN_HEIGHT && c.width >= PERCENT_LABEL_MIN_WIDTH + (label.length > 3 ? 4 : 0) && (
                          <text x={c.x + c.width / 2} y={s.y + s.height / 2 + 4} textAnchor="middle" className="pointer-events-none text-[11px] font-semibold tabular-nums" style={{ fill: inkOn(s.slot) }}>
                            {label}
                          </text>
                        )}
                      </g>
                    )
                  })}
                  {(i % every === 0 || i === columns.length - 1) && (shown.length - 1 - i >= every || i === columns.length - 1) && (
                    <text x={c.x + c.width / 2} y={H + 16} textAnchor="middle" className="fill-subtle text-[11px]">
                      {dayText(c.day)}
                    </text>
                  )}
                </g>
              ))}
            </svg>
            {tip}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" data-testid="trend-reasons-legend">
            {detail.segments.map((s) => (
              <li key={s.segment} className="inline-flex min-w-0 items-center gap-1.5">
                <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: seriesColor(slotOf(slots, s.segment)) }} aria-hidden />
                <span className="truncate">{labelOf(s.segment)}</span>
              </li>
            ))}
          </ul>
          {shown.length < days.length && <p className="text-xs text-subtle">{t('metrics.trend.reasonsPartial', { count: shown.length })}</p>}
          {state.status === 'ready' && state.detail.truncated && <p className="text-xs text-subtle">{t('metrics.reasons.truncated')}</p>}
        </>
      )}
    </section>
  )
}
