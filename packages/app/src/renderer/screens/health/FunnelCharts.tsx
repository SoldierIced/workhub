import { useId } from 'react'
import type { MetricGoal } from '@workhub/core'
import { Spinner } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import type { BreakdownDaysState } from '../../lib/breakdownLoader'
import { cn } from '../../lib/cn'
import {
  arcPath,
  FLOW_LOST,
  FLOW_TOTAL,
  flowLayout,
  foldShares,
  funnelColumns,
  radialBars,
  RADIAL_TRACK,
  ringsLayout,
  slotOf,
  splitByPass,
  type FunnelChart,
  type FunnelColumnInput
} from '../../lib/dashboardCharts'
import { biggestDrop, goalState, goalValue, type DashboardRange, type FunnelStep, type ReasonShare } from '../../lib/metricsDashboard'
import { formatMetricValue } from '../../lib/metricsUi'
import { inkOn } from '../../components/molecules/charts'
import { GoalPill, LegendTable, rampColor, rampStep, seriesColor, useChartTip, useWidth, type LegendRow } from './chartKit'
import { SourceBadge } from './DashboardParts'
import { BreakdownProblem } from './ReasonsPerDay'
import { SegmentedControl } from '../../components/molecules'

/** What the dashboard knows of one `reasons` entry of the funnel: its read, its shares over the range and its colors. */
export interface FunnelReasonData {
  /** The step (1-based) whose drop it explains. */
  step: number
  stepLabel: string
  metricLabel: string
  /** The split's title ("By payment.result"). */
  split: string
  /** The raw value that went on (the file's `pass`). */
  pass?: string
  state?: BreakdownDaysState
  /** Its segments summed over the range, largest first. */
  shares?: ReasonShare[]
  slots: ReadonlyMap<string, number>
  /** The split covers only part of the range (a source that reads fewer days at once). */
  partial: boolean
}

export interface FunnelCardProps {
  steps: FunnelStep[]
  /** Each step's goal as the file gives it (per day for a count). */
  goals: (MetricGoal | undefined)[]
  reasons: FunnelReasonData[]
  range: DashboardRange
  /** The day the funnel speaks of, when it is not yesterday. */
  day?: string
  chart: FunnelChart
  charts: readonly FunnelChart[]
  onChart: (chart: FunnelChart) => void
  /** Inside a card that has its own border and title (the funnel card with tabs): no border, no title of its own. */
  bare?: boolean
}

const CHART_KEY = { columns: 'metrics.funnel.chart.columns', rings: 'metrics.funnel.chart.rings', flow: 'metrics.funnel.chart.flow' } as const

function usePct() {
  const { locale } = useI18n()
  return (v: number) => formatMetricValue(Math.abs(v) >= 10 ? Math.round(v) : Math.round(v * 10) / 10, 'rate', locale)
}

/**
 * The view's funnel as one card: columns (the default), rings or the flow of its reasons, picked
 * with a switch remembered per view. The steps are daily totals of different sources.
 */
export function FunnelCard({ steps, goals, reasons, range, day, chart, charts, onChart, bare = false }: FunnelCardProps) {
  const { t } = useI18n()
  const days = range === 'yesterday' ? 1 : 7
  return (
    <section
      className={cn('flex min-w-0 flex-col gap-4', !bare && 'rounded-[12px] border border-border bg-surface px-5 py-4')}
      data-testid="dashboard-funnel"
      data-chart={chart}
      {...(bare ? {} : { 'aria-labelledby': 'dashboard-funnel-title' })}
    >
      <header className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          {!bare && (
            <h3 id="dashboard-funnel-title" className="text-[15px] font-semibold text-text">
              {t('metrics.funnel.title')}
            </h3>
          )}
          <p className="text-xs text-muted">
            {day && <span className="font-medium text-text">{range === 'yesterday' ? day : t('metrics.dash.weekEnding', { day })} · </span>}
            {t(range === 'yesterday' ? 'metrics.funnel.noteDay' : 'metrics.funnel.noteWeek')}
          </p>
        </div>
        {charts.length > 1 && <SegmentedControl label={t('metrics.funnel.chart')} value={chart} options={charts.map((c) => ({ value: c, label: t(CHART_KEY[c]) }))} onChange={onChart} testId="funnel-chart-switch" />}
      </header>
      {chart === 'columns' && <FunnelColumns steps={steps} goals={goals} days={days} reasons={reasons} />}
      {chart === 'rings' && <FunnelRings steps={steps} goals={goals} days={days} range={range} reasons={reasons} />}
      {chart === 'flow' && <FunnelFlows reasons={reasons} />}
    </section>
  )
}

const inputs = (steps: readonly FunnelStep[], goals: readonly (MetricGoal | undefined)[], days: number): FunnelColumnInput[] =>
  steps.map((s, i) => {
    const g = goals[i]
    const goal = g && s.kind === 'count' ? { ...(g.min !== undefined ? { min: g.min * days } : {}), ...(g.max !== undefined ? { max: g.max * days } : {}) } : undefined
    return { kind: s.kind, ...(s.value !== undefined ? { value: s.value } : {}), ...(goal ? { goal } : {}) }
  })

/* ---------------------------------------------------------------- columns */

const HEAD = 78
const PLOT = 170
const CHIPS = 40

export interface FunnelColumnsProps {
  steps: FunnelStep[]
  goals: (MetricGoal | undefined)[]
  days: number
  reasons: FunnelReasonData[]
  /** The line under a step's value, when it is not the share of the first step (the people funnel gives the share of the step before). */
  sub?: (step: FunnelStep, index: number) => string | undefined
  /** The source badge next to a step's label; off when every step has the same source. */
  showSource?: boolean
}

/** The funnel's columns, track, ribbons and "lost" chips. Also draws the people funnel. */
export function FunnelColumns({ steps, goals, days, reasons, sub, showSource = true }: FunnelColumnsProps) {
  const { t, locale } = useI18n()
  const pct = usePct()
  const id = useId()
  const [ref, width] = useWidth(900, 240)
  const layout = funnelColumns(inputs(steps, goals, days), width, PLOT)
  const worst = biggestDrop(steps)
  const { tip, bind } = useChartTip()
  const count = (v: number | undefined) => formatMetricValue(v, 'count', locale)
  const spacing = steps.length > 1 ? width / (steps.length - 1) : width
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div ref={ref} className="wh-chart relative w-full" style={{ height: HEAD + PLOT + CHIPS }} data-testid="funnel-columns">
        {layout.columns.map((c, i) => {
          const s = steps[i]!
          return (
            <div key={`head-${i}`} className="absolute top-0 flex min-w-0 flex-col" style={{ left: c.x, width: c.width }} data-testid="funnel-step" data-step={i + 1}>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 truncate text-[12.5px] text-muted" title={s.label}>
                  {s.label}
                </span>
                {showSource && <SourceBadge kind={s.source} small />}
              </span>
              <span className="text-[28px] font-semibold leading-tight tracking-tight text-text" data-testid="funnel-value">
                {formatMetricValue(s.value, s.kind, locale)}
              </span>
              <span className="truncate text-[12px] tabular-nums text-muted" title={sub?.(s, i)}>{sub ? (sub(s, i) ?? ' ') : i === 0 ? t('metrics.funnel.first') : s.ofFirst !== undefined ? t('metrics.funnel.ofFirst', { pct: pct(s.ofFirst) }) : s.kind === 'rate' ? t('metrics.funnel.rateStep') : ' '}</span>
            </div>
          )
        })}
        <svg width={width} height={PLOT} className="absolute left-0 overflow-visible" style={{ top: HEAD }} role="img" aria-label={t('metrics.funnel.chartLabel', { count: steps.length })}>
          <defs>
            <linearGradient id={`${id}-col`} x1={0} x2={0} y1={0} y2={1}>
              <stop offset={0} stopColor={seriesColor(1)} />
              <stop offset={1} stopColor={seriesColor(1)} stopOpacity={0.78} />
            </linearGradient>
            <linearGradient id={`${id}-rib`} x1={0} x2={1} y1={0} y2={0}>
              <stop offset={0} stopColor={seriesColor(1)} stopOpacity={0.2} />
              <stop offset={1} stopColor={seriesColor(1)} stopOpacity={0.07} />
            </linearGradient>
          </defs>
          {layout.columns.map((c, i) => (
            <rect key={`track-${i}`} x={c.x} y={0} width={c.width} height={PLOT} rx={10} style={{ fill: 'var(--wh-chart-track)' }} />
          ))}
          {layout.ribbons.map((d, i) => {
            const s = steps[i + 1]!
            return d ? <path key={`rib-${i}`} d={d} fill={`url(#${id}-rib)`} className="wh-chart-fade wh-chart-mark" {...bind({ title: t('metrics.funnel.lossTitle', { from: steps[i]!.label, to: s.label }), rows: s.drop ? [{ value: count(Math.abs(s.drop.lost)), label: t(s.drop.lost >= 0 ? 'metrics.funnel.lostOf' : 'metrics.funnel.gainedOf', { pct: pct(Math.abs(s.drop.pct)) }) }] : [] })} data-testid="funnel-ribbon" /> : null
          })}
          {layout.columns.map((c, i) => {
            const s = steps[i]!
            const g = goals[i]
            return (
              <g key={`col-${i}`}>
                {c.drawn && (
                  <rect
                    x={c.x}
                    y={c.y}
                    width={c.width}
                    height={c.height}
                    rx={c.height > 20 ? 10 : Math.min(3, c.height / 2)}
                    fill={`url(#${id}-col)`}
                    className="wh-chart-rise wh-chart-mark outline-none"
                    style={{ animationDelay: `${i * 90}ms` }}
                    {...bind({ title: s.label, rows: [{ value: formatMetricValue(s.value, s.kind, locale), label: i === 0 ? t('metrics.funnel.first') : s.ofFirst !== undefined ? t('metrics.funnel.ofFirst', { pct: pct(s.ofFirst) }) : undefined, color: seriesColor(1) }] })}
                    data-testid="funnel-column"
                  />
                )}
                {c.goal && g && (
                  <g data-testid="funnel-goal" pointerEvents="none">
                    {c.goal.height > 0 ? (
                      <rect x={c.x - 4} y={c.goal.y} width={c.width + 8} height={c.goal.height} rx={3} className="fill-success stroke-success" fillOpacity={0.14} strokeOpacity={0.5} strokeWidth={1} />
                    ) : (
                      <line x1={c.x - 4} x2={c.x + c.width + 4} y1={c.goal.y} y2={c.goal.y} className="stroke-success" strokeWidth={2} strokeLinecap="round" />
                    )}
                    <text x={c.x + c.width} y={Math.max(10, c.goal.y - 6)} textAnchor="end" className="fill-success stroke-surface text-[11px] font-semibold" strokeWidth={3} paintOrder="stroke">
                      {t('metrics.dash.goal', { goal: goalText(g, s.kind, days, locale) })}
                    </text>
                  </g>
                )}
                {!c.drawn && s.kind === 'rate' && (
                  <text x={c.x + c.width / 2} y={PLOT / 2} textAnchor="middle" className="fill-subtle text-[11px]">
                    {t('metrics.funnel.rateTrack')}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
        {layout.gaps.map((x, i) => {
          const s = steps[i + 1]!
          if (!s.drop) return null
          const lost = s.drop.lost >= 0
          const full = t(lost ? 'metrics.funnel.loss' : 'metrics.funnel.gain', { count: count(Math.abs(s.drop.lost)), pct: pct(Math.abs(s.drop.pct)) })
          // Long chips would touch the next one: the share alone, the count in the tooltip.
          const text = full.length * 6.6 + 24 > spacing - 12 ? t(lost ? 'metrics.funnel.lossShort' : 'metrics.funnel.gainShort', { pct: pct(Math.abs(s.drop.pct)) }) : full
          const biggest = worst === i + 1
          return (
            <span
              key={`chip-${i}`}
              className={cn('absolute -translate-x-1/2 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums', biggest ? 'bg-danger-soft text-danger' : 'bg-surface-hover text-muted')}
              style={{ left: x, top: HEAD + PLOT + 10 }}
              title={biggest ? t('metrics.funnel.biggest') : undefined}
              data-testid="funnel-drop"
              data-biggest={biggest || undefined}
            >
              {text}
              {biggest && <span className="sr-only"> · {t('metrics.funnel.biggest')}</span>}
            </span>
          )
        })}
        {tip}
      </div>
      {reasons.map((r) => (
        <ReasonsSplit key={`${r.step}:${r.metricLabel}`} reason={r} />
      ))}
    </div>
  )
}

function goalText(goal: MetricGoal, kind: FunnelStep['kind'], days: number, locale: string): string {
  const k = kind === 'count' ? days : 1
  const v = (n: number) => formatMetricValue(n * k, kind, locale)
  if (goal.min !== undefined && goal.max !== undefined) return `${formatMetricValue(goal.min * k, 'count', locale)}–${v(goal.max)}`
  return goal.min !== undefined ? `≥ ${v(goal.min)}` : `≤ ${v(goal.max!)}`
}

/** The read of a reason: loading, a problem, nothing to split, or the shares. */
function ReasonState({ reason }: { reason: FunnelReasonData }) {
  const { t } = useI18n()
  return (
    <>
      {reason.state?.status === 'loading' && (
        <p className="flex items-center gap-2 text-xs text-muted" role="status">
          <Spinner /> {t('metrics.reasons.loading')}
        </p>
      )}
      {reason.state && <BreakdownProblem state={reason.state} />}
      {reason.shares && reason.shares.length === 0 && <p className="text-xs text-muted">{t('metrics.reasons.empty')}</p>}
    </>
  )
}

const BAR_GAP = 3

/** A reason under the columns: one rounded segmented bar (3 px gaps, the share inside the blocks wide enough) and its legend table. */
function ReasonsSplit({ reason }: { reason: FunnelReasonData }) {
  const { t, locale } = useI18n()
  const pct = usePct()
  const [ref, width] = useWidth(560, 160)
  const { tip, bind } = useChartTip()
  const shares = reason.shares ?? []
  const total = shares.reduce((a, s) => a + s.value, 0)
  const room = width - BAR_GAP * Math.max(0, shares.length - 1)
  let x = 0
  const rows: LegendRow[] = shares.map((s) => ({ key: s.segment, color: seriesColor(slotOf(reason.slots, s.segment)), label: s.label, value: formatMetricValue(s.value, 'count', locale), pct: pct(s.share) }))
  return (
    <div className="grid min-w-0 gap-x-9 gap-y-3 lg:grid-cols-[1.35fr_1fr]" data-testid="funnel-reasons">
      <div className="flex min-w-0 flex-col gap-1">
        <h4 className="text-[13.5px] font-semibold text-text">{t('metrics.funnel.reasonsLabel', { step: reason.stepLabel })}</h4>
        <p className="text-xs text-muted">{total > 0 ? t('metrics.funnel.reasonsSub', { count: formatMetricValue(total, 'count', locale), metric: reason.metricLabel, split: reason.split }) : `${reason.metricLabel} · ${reason.split}`}</p>
        <ReasonState reason={reason} />
        {shares.length > 0 && (
          <div ref={ref} className="wh-chart mt-2 w-full">
            <svg width={width} height={28} role="img" aria-label={t('metrics.funnel.reasonsLabel', { step: reason.stepLabel })} className="block overflow-visible" data-testid="funnel-reasons-bar">
              {shares.map((s, i) => {
                const w = Math.max(2, (s.value / total) * room)
                const at = x
                x += w + BAR_GAP
                const slot = slotOf(reason.slots, s.segment)
                const label = pct(s.share)
                return (
                  <g key={s.segment}>
                    <rect x={at} y={0} width={w} height={28} rx={Math.min(6, w / 2)} fill={seriesColor(slot)} className="wh-chart-grow wh-chart-mark outline-none" style={{ animationDelay: `${i * 60}ms` }} {...bind({ title: s.label, rows: [{ value: formatMetricValue(s.value, 'count', locale), label: label, color: seriesColor(slot) }] })} />
                    {w >= label.length * 7 + 16 && (
                      <text x={at + 9} y={18.5} className="pointer-events-none text-[12px] font-semibold" style={{ fill: inkOn(slot) }}>
                        {label}
                      </text>
                    )}
                  </g>
                )
              })}
            </svg>
            {tip}
          </div>
        )}
        {reason.partial && <p className="text-xs text-subtle">{t('metrics.funnel.partial')}</p>}
      </div>
      {rows.length > 0 && <LegendTable rows={rows} label={t('metrics.funnel.reasonsLabel', { step: reason.stepLabel })} className="w-full self-center" />}
    </div>
  )
}

/* ---------------------------------------------------------------- rings */

const RING_SIZE = 220

function FunnelRings({ steps, goals, days, range, reasons }: { steps: FunnelStep[]; goals: (MetricGoal | undefined)[]; days: number; range: DashboardRange; reasons: FunnelReasonData[] }) {
  const { t, locale } = useI18n()
  const pct = usePct()
  const { tip, bind } = useChartTip()
  const layout = ringsLayout(inputs(steps, goals, days), RING_SIZE)
  const c = RING_SIZE / 2
  const lastDrawn = [...layout.rings.keys()].reverse().find((i) => layout.rings[i]!.drawn && i > 0)
  const center = lastDrawn !== undefined ? steps[lastDrawn]! : undefined
  const rows: LegendRow[] = steps.map((s, i) => ({ key: `${i}`, color: rampColor(rampStep(i, steps.length)), label: s.label, value: formatMetricValue(s.value, s.kind, locale), pct: i > 0 && s.ofFirst !== undefined ? pct(s.ofFirst) : '' }))
  const pills = steps.flatMap((s, i) => {
    const g = goals[i]
    if (!g || s.value === undefined) return []
    const state = goalState(g, goalValue(s.value, s.kind, range))
    return [{ i, state, text: `${s.label} · ${t(state === 'below' ? 'metrics.status.reason.belowGoal' : state === 'above' ? 'metrics.status.reason.aboveGoal' : 'metrics.status.reason.meetsGoal')}` }]
  })
  return (
    <div className="grid min-w-0 gap-x-8 gap-y-6 xl:grid-cols-2" data-testid="funnel-rings">
      <div className="flex min-w-0 flex-wrap items-center gap-6">
        <div className="wh-chart relative shrink-0" style={{ width: RING_SIZE, height: RING_SIZE }}>
          <svg width={RING_SIZE} height={RING_SIZE} role="img" aria-label={t('metrics.funnel.chartLabel', { count: steps.length })} className="overflow-visible">
            {layout.rings.map((r, i) => (
              <circle key={`track-${i}`} cx={c} cy={c} r={r.r} fill="none" strokeWidth={layout.stroke} style={{ stroke: 'var(--wh-chart-track)' }} />
            ))}
            {layout.rings.map((r, i) =>
              r.goal ? <path key={`goal-${i}`} d={arcPath(c, c, r.r, r.goal[0], Math.max(r.goal[1], r.goal[0] + 0.004))} fill="none" strokeWidth={layout.stroke + 8} className="stroke-success" strokeOpacity={0.22} data-testid="funnel-ring-goal" /> : null
            )}
            {layout.rings.map((r, i) => {
              const s = steps[i]!
              return r.drawn ? (
                <path
                  key={`ring-${i}`}
                  d={arcPath(c, c, r.r, 0, r.fraction >= 1 ? 1 : Math.max(r.fraction, 0.004))}
                  pathLength={1}
                  fill="none"
                  strokeWidth={layout.stroke}
                  strokeLinecap={r.fraction >= 1 ? 'butt' : 'round'}
                  style={{ stroke: rampColor(rampStep(i, steps.length)), animationDelay: `${i * 110}ms` }}
                  className="wh-chart-draw wh-chart-mark outline-none"
                  {...bind({ title: s.label, rows: [{ value: formatMetricValue(s.value, s.kind, locale), label: i === 0 ? t('metrics.funnel.first') : s.ofFirst !== undefined ? t('metrics.funnel.ofFirst', { pct: pct(s.ofFirst) }) : undefined, color: rampColor(rampStep(i, steps.length)) }] })}
                  data-testid="funnel-ring"
                />
              ) : null
            })}
            {layout.rings.map((r, i) => {
              if (r.goalTick === undefined) return null
              const a = r.goalTick * 2 * Math.PI
              const [x0, y0, x1, y1] = [c + (r.r - layout.stroke / 2 - 4) * Math.sin(a), c - (r.r - layout.stroke / 2 - 4) * Math.cos(a), c + (r.r + layout.stroke / 2 + 4) * Math.sin(a), c - (r.r + layout.stroke / 2 + 4) * Math.cos(a)]
              return <line key={`tick-${i}`} x1={x0} y1={y0} x2={x1} y2={y1} className="stroke-success" strokeWidth={2.5} strokeLinecap="round" pointerEvents="none" data-testid="funnel-ring-goal" />
            })}
          </svg>
          {center?.ofFirst !== undefined && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[24px] font-semibold leading-none tracking-tight text-text">{pct(center.ofFirst)}</span>
              <span className="mt-1 line-clamp-2 max-w-[92px] text-[11px] leading-tight text-muted" title={center.label}>
                {t('metrics.rings.reach', { step: center.label })}
              </span>
            </div>
          )}
          {tip}
        </div>
        <div className="flex min-w-[190px] flex-1 flex-col gap-2">
          <LegendTable rows={rows} label={t('metrics.funnel.title')} testId="funnel-rings-legend" />
          {pills.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {pills.map((p) => (
                <GoalPill key={p.i} state={p.state} text={p.text} />
              ))}
            </div>
          )}
        </div>
      </div>
      {reasons.map((r) => (
        <RadialReasons key={`${r.step}:${r.metricLabel}`} reason={r} />
      ))}
    </div>
  )
}

const RADIAL_SIZE = 220
const RADIAL_MAX = 5

/** A reason as radial bars: the lost by reason (each against the largest, on a 270° track), the lost in the middle. */
function RadialReasons({ reason }: { reason: FunnelReasonData }) {
  const { t, locale } = useI18n()
  const pct = usePct()
  const { tip, bind } = useChartTip()
  const split = splitByPass(reason.shares ?? [], reason.pass)
  const parts = foldShares(split.lost, RADIAL_MAX, t('metrics.reasons.otherLabel'))
  const layout = radialBars(
    parts.map((p) => p.value),
    RADIAL_SIZE
  )
  const c = RADIAL_SIZE / 2
  const rows: LegendRow[] = parts.map((p) => ({ key: p.segment, color: seriesColor(slotOf(reason.slots, p.segment)), label: p.label, value: formatMetricValue(p.value, 'count', locale), pct: pct(p.share) }))
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="funnel-radial">
      <div>
        <h4 className="text-[13.5px] font-semibold text-text">{t('metrics.funnel.reasonsLabel', { step: reason.stepLabel })}</h4>
        <p className="text-xs text-muted">
          {reason.metricLabel} · {reason.split}
        </p>
      </div>
      <ReasonState reason={reason} />
      {parts.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-6">
          <div className="wh-chart relative shrink-0" style={{ width: RADIAL_SIZE, height: RADIAL_SIZE }}>
            <svg width={RADIAL_SIZE} height={RADIAL_SIZE} role="img" aria-label={t('metrics.funnel.reasonsLabel', { step: reason.stepLabel })} className="overflow-visible">
              {layout.bars.map((b, i) => (
                <path key={`track-${i}`} d={arcPath(c, c, b.r, 0, RADIAL_TRACK)} fill="none" strokeWidth={layout.stroke} strokeLinecap="round" style={{ stroke: 'var(--wh-chart-track)' }} />
              ))}
              {layout.bars.map((b, i) => {
                const p = parts[i]!
                const color = seriesColor(slotOf(reason.slots, p.segment))
                return b.turns > 0 ? (
                  <path
                    key={p.segment}
                    d={arcPath(c, c, b.r, 0, b.turns)}
                    pathLength={1}
                    fill="none"
                    strokeWidth={layout.stroke}
                    strokeLinecap="round"
                    style={{ stroke: color, animationDelay: `${i * 90}ms` }}
                    className="wh-chart-draw wh-chart-mark outline-none"
                    {...bind({ title: p.label, rows: [{ value: formatMetricValue(p.value, 'count', locale), label: pct(p.share), color }] })}
                    data-testid="funnel-radial-bar"
                  />
                ) : null
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[22px] font-semibold leading-none tracking-tight text-text">{formatMetricValue(split.pass ? split.lostTotal : split.total, 'count', locale)}</span>
              <span className="mt-1 text-[11.5px] text-muted">{t(split.pass ? 'metrics.radial.lost' : 'metrics.radial.total')}</span>
            </div>
            {tip}
          </div>
          <LegendTable rows={rows} label={t('metrics.funnel.reasonsLabel', { step: reason.stepLabel })} className="w-full min-w-[190px] flex-1" testId="funnel-radial-legend" />
        </div>
      )}
      {reason.partial && <p className="text-xs text-subtle">{t('metrics.funnel.partial')}</p>}
    </div>
  )
}

/* ---------------------------------------------------------------- flow */

function FunnelFlows({ reasons }: { reasons: FunnelReasonData[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="funnel-flows">
      {reasons.map((r) => (
        <FunnelFlow key={`${r.step}:${r.metricLabel}`} reason={r} />
      ))}
    </div>
  )
}

const FLOW_HEIGHT = 240
const FLOW_LEFT = 120

/** Where each count of a reason went: the total, then went on or lost, then each lost reason. Ribbons take their destination's color. */
function FunnelFlow({ reason }: { reason: FunnelReasonData }) {
  const { t, locale } = useI18n()
  const pct = usePct()
  const id = useId()
  const [ref, width] = useWidth(900, 420)
  const { tip, bind } = useChartTip()
  const split = splitByPass(reason.shares ?? [], reason.pass)
  const right = width < 700 ? 190 : 270
  const layout = flowLayout({
    total: split.total,
    ...(split.pass ? { pass: { key: split.pass.segment, value: split.pass.value } } : {}),
    lost: split.lost.map((s) => ({ key: s.segment, value: s.value })),
    width,
    height: FLOW_HEIGHT,
    left: FLOW_LEFT,
    right
  })
  const byKey = new Map(split.lost.map((s) => [s.segment, s]))
  const colorOf = (key: string) => (key === FLOW_TOTAL ? 'var(--wh-text-muted)' : key === FLOW_LOST ? seriesColor(0) : seriesColor(slotOf(reason.slots, key)))
  const nameOf = (key: string) => (key === FLOW_TOTAL ? reason.metricLabel : key === FLOW_LOST ? t('metrics.flow.lost') : key === split.pass?.segment ? split.pass.label : (byKey.get(key)?.label ?? key))
  const count = (v: number) => formatMetricValue(v, 'count', locale)
  const total = split.total
  const shareOf = (key: string, v: number) => (key === FLOW_TOTAL ? '' : split.pass && key !== FLOW_LOST && key !== split.pass.segment ? pct(byKey.get(key)?.share ?? 0) : pct(total > 0 ? (v / total) * 100 : 0))
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="funnel-flow">
      <div>
        <h4 className="text-[13.5px] font-semibold text-text">{t('metrics.funnel.reasonsLabel', { step: reason.stepLabel })}</h4>
        <p className="text-xs text-muted">
          {reason.metricLabel} · {reason.split}
        </p>
      </div>
      <ReasonState reason={reason} />
      {total > 0 && (
        <div ref={ref} className="wh-chart w-full">
          <svg width={width} height={layout.height + 8} role="img" aria-label={t('metrics.flow.label', { metric: reason.metricLabel })} className="block overflow-visible">
            <defs>
              {layout.links.map((l, i) => (
                <linearGradient key={l.key} id={`${id}-${i}`} x1={0} x2={1} y1={0} y2={0}>
                  <stop offset={0} stopColor={colorOf(l.from)} stopOpacity={0.22} />
                  <stop offset={1} stopColor={colorOf(l.to)} stopOpacity={0.45} />
                </linearGradient>
              ))}
            </defs>
            {layout.links.map((l, i) => (
              <path key={l.key} d={l.d} fill={`url(#${id}-${i})`} className="wh-chart-fade wh-chart-mark outline-none" {...bind({ title: nameOf(l.to), rows: [{ value: count(l.value), label: shareOf(l.to, l.value), color: colorOf(l.to) }] })} data-testid="funnel-flow-link" />
            ))}
            {layout.nodes.map((n) => (
              <rect key={n.key} x={n.x} y={n.y} width={n.width} height={n.height} rx={Math.min(4, n.height / 2)} style={{ fill: colorOf(n.key) }} data-testid="funnel-flow-node" />
            ))}
            {layout.nodes.map((n) => {
              const name = nameOf(n.key)
              const share = shareOf(n.key, n.value)
              if (n.key === FLOW_TOTAL)
                return (
                  <g key={`l-${n.key}`}>
                    <text x={n.x - 12} y={n.y + n.height / 2 - 3} textAnchor="end" className="fill-text text-[12.5px] font-semibold">
                      {clip(name, 16)}
                      <title>{name}</title>
                    </text>
                    <text x={n.x - 12} y={n.y + n.height / 2 + 14} textAnchor="end" className="fill-muted text-[12px] tabular-nums">
                      {count(n.value)}
                    </text>
                  </g>
                )
              if (split.pass && (n.key === FLOW_LOST || n.key === split.pass.segment))
                return (
                  <g key={`l-${n.key}`}>
                    <text x={n.x + n.width + 10} y={n.y + 14} className="fill-text text-[12.5px] font-semibold">
                      {clip(name, 26)}
                      <title>{name}</title>
                    </text>
                    <text x={n.x + n.width + 10} y={n.y + 30} className="fill-muted text-[12px] tabular-nums">
                      {count(n.value)} · {share}
                    </text>
                  </g>
                )
              const y = n.y + n.height / 2 + 4
              return (
                <g key={`l-${n.key}`}>
                  <text x={n.x + n.width + 12} y={y} className="fill-text text-[12.5px] font-medium">
                    {clip(name, right < 250 ? 14 : 22)}
                    <title>{name}</title>
                  </text>
                  <text x={width} y={y} textAnchor="end" className="fill-muted text-[12px] tabular-nums">
                    {count(n.value)} · {share}
                  </text>
                </g>
              )
            })}
          </svg>
          {tip}
        </div>
      )}
      <p className="text-xs text-subtle">{split.pass ? t('metrics.flow.note', { metric: reason.metricLabel }) : t('metrics.flow.noPass')}</p>
      {reason.partial && <p className="text-xs text-subtle">{t('metrics.funnel.partial')}</p>}
    </div>
  )
}

/** A label cut to `max` characters with an ellipsis (its full text is the node's title). */
function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
