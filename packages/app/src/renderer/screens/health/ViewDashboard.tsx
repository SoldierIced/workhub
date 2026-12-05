import { CircleHelp, ImageDown, Loader2, Target, TrendingDown, TrendingUp } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { daysBetween, localDay, type MetricAlert } from '@workhub/core'
import type { MetricRow, MetricViewFunnel, MetricViewInfo } from '@shared/metrics-api'
import { Button, Spinner } from '../../components/atoms'
import { CopyButton } from '../../components/molecules/CopyButton'
import { useI18n } from '../../i18n/I18nProvider'
import { breakdownLoader, type BreakdownDaysState } from '../../lib/breakdownLoader'
import { cn } from '../../lib/cn'
import { funnelChartKey, funnelChartShown, funnelChartsFor, reasonSlots, slotOf, waffleCounts, type FunnelChart } from '../../lib/dashboardCharts'
import { errorText } from '../../lib/errorText'
import {
  biggestDrop,
  coversRange,
  dashboardRows,
  DASHBOARD_RANGES,
  funnelSteps,
  lastCompleteDay,
  markerDays,
  RANGE_DAYS,
  rangeDays,
  reasonShares,
  splitRangeFor,
  summaryParts,
  summaryText,
  type DashboardRange,
  viewLeadMetric,
  type ReasonShare
} from '../../lib/metricsDashboard'
import { askDraftFor } from '../../lib/metricAsk'
import { breakdownTitle, dayLabel } from '../../lib/metricsInsight'
import { buildSummary, summaryLines, type SummaryContent, type SummaryIcon, type SummaryRow } from '../../lib/metricsSummary'
import { metricToday } from '../../lib/metricsUi'
import { rememberFunnelChart, usePrefs } from '../../lib/prefs'
import { LegendTable, seriesColor, useChartTip, type LegendRow } from './chartKit'
import { CampaignsRow } from './CampaignsRow'
import type { FunnelReasonData } from './FunnelCharts'
import { MetricGrid } from './MetricGrid'
import { MetricList } from './MetricList'
import type { MetricsLayout } from './MetricsPanel'
import type { TrendSplit } from './TrendCard'
import { ViewFunnelCard } from './ViewFunnelCard'
import { SegmentedControl } from '../../components/molecules'

type Reason = MetricViewFunnel['reasons'][number]

/**
 * The reasons of a view's funnel, read when the dashboard shows the funnel (one read per reason,
 * a funnel has a few; kept a few minutes). The range asked covers the last complete day and the 7
 * days before it from today, so switching Yesterday / Last 7 days asks nothing new.
 */
function useFunnelReasons(profileId: string, reasons: readonly Reason[], needed: number): Map<number, BreakdownDaysState> {
  const [states, setStates] = useState<Map<number, BreakdownDaysState>>(new Map())
  const key = JSON.stringify(reasons.map((r) => [r.step, r.metric, r.by]))
  useEffect(() => {
    let alive = true
    const loader = breakdownLoader()
    setStates(new Map(reasons.map((r) => [r.step, { status: 'loading' } as BreakdownDaysState])))
    for (const r of reasons) {
      const first = splitRangeFor(needed)!
      void loader.load(profileId, r.metric, r.by, first).then(async (s) => {
        // A source that reads fewer days at once (a key-based campaign): ask the longest it allows.
        const fit = s.status === 'failed' && s.reason === 'tooLong' && s.maxDays !== undefined ? splitRangeFor(needed, s.maxDays) : undefined
        const out = fit && fit !== first ? await loader.load(profileId, r.metric, r.by, fit) : s
        if (alive) setStates((m) => new Map(m).set(r.step, out))
      })
    }
    return () => {
      alive = false
    }
    // `reasons` is read through `key`: a new array with the same reasons asks nothing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, key, needed])
  return states
}

export interface ViewDashboardProps {
  profileId: string
  view: MetricViewInfo
  /** The metrics drawn as cells or as the table, inside the summary section. Cells when not given. */
  layout?: MetricsLayout
  alertsOf?: (id: string) => readonly MetricAlert[]
  onOpenAlerts?: () => void
  /** Looks into a day of a metric (the day dialog). */
  onLook?: (row: MetricRow, day: string) => void
  /** Opens a chat with this draft in its composer ("Ask Claude"). */
  onInvestigate?: (draft: string) => void
  /** Every metric of the file. */
  rows: readonly MetricRow[]
  /** The profile's metrics file reads a campaign tool (MoEngage). */
  hasCampaignSource?: boolean
  /** Opens Settings on a tab. */
  onOpenSettings?: (tab?: string) => void
  now?: number
}

/**
 * Health → Metrics with a view chosen: what a product team reads first. A summary to share (a cell
 * per metric, or the table, first; then the day in plain words beside "out of every 100" of the
 * funnel's main reason; copy it or save it as a picture), the funnel as columns, rings or a flow,
 * and the campaigns. Yesterday or the last 7 days; a cell opens its metric in a side sheet, over 7,
 * 30 or 90 days of what is stored, so nothing on the page moves.
 */
export function ViewDashboard({ profileId, view, layout = 'cards', alertsOf, onOpenAlerts, onLook, onInvestigate, rows, hasCampaignSource = false, onOpenSettings, now = Date.now() }: ViewDashboardProps) {
  const { t, locale, formatDate } = useI18n()
  const prefs = usePrefs()
  const [range, setRange] = useState<DashboardRange>('yesterday')
  const viewRows = useMemo(() => dashboardRows(view, rows), [view, rows])
  const funnelRows = useMemo(() => (view.funnel ? dashboardRows({ metrics: view.funnel.steps.map((s) => s.metric) }, rows) : []), [view.funnel, rows])
  const today = [...viewRows, ...funnelRows].reduce((max, r) => (metricToday(r, now) > max ? metricToday(r, now) : max), localDay(now))
  // The funnel compares its steps on one day: the last one all of them have complete.
  const funnelEnd = lastCompleteDay(funnelRows, today)
  const needed = daysBetween(funnelEnd, today) + RANGE_DAYS.week
  const reasons = useFunnelReasons(profileId, view.funnel?.reasons ?? [], needed)
  const windowDays = rangeDays(funnelEnd, RANGE_DAYS[range])
  const other = t('metrics.reasons.otherLabel')
  const shares = useMemo(() => {
    const out = new Map<number, ReasonShare[]>()
    for (const r of view.funnel?.reasons ?? []) {
      const s = reasons.get(r.step)
      if (s?.status === 'ready') out.set(r.step, reasonShares(s.detail, windowDays, r.labels, other))
    }
    return out
    // windowDays is derived from funnelEnd and range.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reasons, view.funnel, funnelEnd, range, other])
  const formatDay = (day: string) => dayLabel(day, formatDate)
  const reasonsLoading = [...reasons.values()].some((s) => s.status === 'loading')
  const content = buildSummary(view.summary, { locale, range, today, viewLabel: view.label, rows: viewRows, allRows: rows, markers: view.markers, funnel: view.funnel, reasons: shares, reasonsLoading, formatDay })
  const steps = view.funnel ? funnelSteps(view.funnel, rows, funnelEnd, range) : []
  const yesterday = lastCompleteDay([], today)
  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows])

  // Each reason as the charts need it: its read, shares, colors and words.
  const reasonData: FunnelReasonData[] = (view.funnel?.reasons ?? []).map((r) => {
    const state = reasons.get(r.step)
    const split = breakdownTitle(r.by)
    return {
      step: r.step,
      stepLabel: steps[r.step - 1]?.label ?? `${r.step}`,
      metricLabel: byId.get(r.metric)?.label ?? r.metric,
      split: t(split.key, split.params),
      ...(r.pass !== undefined ? { pass: r.pass } : {}),
      ...(state ? { state } : {}),
      ...(shares.has(r.step) ? { shares: shares.get(r.step)! } : {}),
      slots: state?.status === 'ready' ? reasonSlots(state.detail.segments) : new Map(),
      partial: state?.status === 'ready' && !coversRange(state.detail, windowDays)
    }
  })
  // The main reason: the one of the biggest drop that has reasons, else the first.
  const worst = biggestDrop(steps, true)
  const main = reasonData.find((r) => worst !== undefined && r.step === worst + 1) ?? reasonData[0]

  const charts = funnelChartsFor(steps.length, reasonData.length > 0)
  const chartKey = funnelChartKey(profileId, view.id)
  const chart = funnelChartShown(prefs.metricsFunnelChart[chartKey], charts)
  const onChart = (c: FunnelChart) => rememberFunnelChart(chartKey, c)

  // The trend: the view's first metric with a goal, else the funnel's last step, else its first metric.
  const markers = useMemo(() => markerDays(rows, view.markers), [rows, view.markers])
  const markerIds = new Set(view.markers ?? [])
  // What the campaigns are set against: never a campaign itself.
  const lead = viewLeadMetric(view, rows)
  const funnelReason = main ? view.funnel?.reasons.find((r) => r.step === main.step) : undefined
  // The funnel's main reason, with the colors and the read the funnel already has: drawn per day in the cell of the metric it splits.
  const reasonSplit: TrendSplit | undefined =
    funnelReason && main
      ? { metric: funnelReason.metric, metricLabel: main.metricLabel, by: funnelReason.by, split: main.split, ...(funnelReason.labels ? { labels: funnelReason.labels } : {}), asked: splitRangeFor(needed), ...(main.slots.size ? { slots: main.slots } : {}) }
      : undefined

  if (viewRows.length === 0) return null
  return (
    <div className="flex flex-col gap-3" data-testid="view-dashboard">
      <SummaryCard
        profileId={profileId}
        title={t('metrics.summary.title', { view: view.label })}
        when={range === 'yesterday' ? formatDay(yesterday) : t('metrics.dash.weekEnding', { day: formatDay(yesterday) })}
        content={content}
        range={range}
        onRange={setRange}
        imageName={`${view.label} ${yesterday}`}
        loadingReasons={reasonsLoading}
        main={main}
      >
        {(capturing) =>
          layout === 'cards' ? (
          <MetricGrid
            capturing={capturing}
            rows={viewRows}
            allRows={rows}
            profileId={profileId}
            view={view}
            today={today}
            range={range}
            {...(alertsOf ? { alertsOf } : {})}
            {...(onOpenAlerts ? { onOpenAlerts } : {})}
            {...(onLook ? { onLook } : {})}
            {...(onInvestigate ? { onInvestigate } : {})}
            markers={markers}
            markerIds={markerIds}
            splitFor={(row) => (row.id === reasonSplit?.metric ? reasonSplit : undefined)}
            now={now}
          />
        ) : (
          <MetricList rows={viewRows} profileId={profileId} {...(onLook ? { onLook } : {})} {...(onInvestigate ? { onAsk: (row: MetricRow) => onInvestigate(askDraftFor({ locale, row, rows, view, alerts: alertsOf?.(row.id).length ?? 0, today })) } : {})} />
        )
        }
      </SummaryCard>
      <ViewFunnelCard
        profileId={profileId}
        view={view}
        {...(onOpenSettings ? { onOpenSettings } : {})}
        totals={
          view.funnel && steps.length > 1
            ? { steps, goals: view.funnel.steps.map((s) => byId.get(s.metric)?.goal), reasons: reasonData, range, ...(funnelEnd === yesterday ? {} : { day: formatDay(funnelEnd) }), chart, charts, onChart }
            : null
        }
      />
      <CampaignsRow profileId={profileId} view={view} rows={rows} {...(lead ? { lead } : {})} today={today} hasCampaignSource={hasCampaignSource} {...(onOpenSettings ? { onOpenSettings } : {})} />
    </div>
  )
}

/* ---------------------------------------------------------------- summary */

interface SummaryCardProps {
  profileId: string
  title: string
  when: string
  content: SummaryContent
  range: DashboardRange
  onRange: (r: DashboardRange) => void
  imageName: string
  loadingReasons: boolean
  main?: FunnelReasonData
  /** The metrics: cells or the table. */
  children: (capturing: boolean) => ReactNode
}

/**
 * The section to share: a cell per metric of the view (or the table) first, then the day in plain
 * words (the key numbers in bold) with "out of every 100" of the funnel's main reason beside it.
 * Copy text copies the words; Save as image saves this section as a picture, with the metric sheet
 * closed and the cells' buttons hidden.
 */
function SummaryCard({ title, when, content, range, onRange, imageName, loadingReasons, main, children }: SummaryCardProps) {
  const { t } = useI18n()
  const card = useRef<HTMLElement>(null)
  const [capturing, setCapturing] = useState(false)
  const [saved, setSaved] = useState<{ ok: boolean; text: string } | null>(null)
  const save = async () => {
    const el = card.current
    if (!el) return
    setSaved(null)
    el.scrollIntoView({ block: 'nearest' })
    setCapturing(true)
    try {
      // Two frames: the buttons are hidden and the scroll has settled before the picture is taken.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const box = el.getBoundingClientRect()
      // The picture is of what is on screen: a section taller than the window loses the rest.
      const partial = box.height > window.innerHeight
      const r = await window.hub.metrics.saveImage({ x: Math.max(0, box.left), y: Math.max(0, box.top), width: box.width, height: box.height }, imageName)
      if (r.ok) setSaved({ ok: true, text: `${t('metrics.summary.imageSaved', { file: r.file })}${partial ? ` ${t('metrics.cell.imagePartial')}` : ''}` })
      else if (r.reason !== 'canceled') setSaved({ ok: false, text: t('metrics.summary.imageFailed', { message: r.detail ?? r.reason }) })
    } catch (e) {
      setSaved({ ok: false, text: t('metrics.summary.imageFailed', { message: errorText(e) }) })
    } finally {
      setCapturing(false)
    }
  }
  const waffle = main?.shares && main.shares.length > 0 ? main : undefined
  return (
    <section ref={card} className={cn('flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface px-5 py-4', capturing && '[&_[data-capture-hide]]:invisible')} data-capturing={capturing} data-testid="dashboard-summary" aria-labelledby="dashboard-summary-title">
      <header className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 id="dashboard-summary-title" className="text-md font-semibold text-text">
            {title}
          </h3>
          <p className="text-xs text-muted" data-testid="dashboard-summary-when">
            {when}
          </p>
        </div>
        <div className={cn('flex flex-wrap items-center gap-2', capturing && 'invisible')}>
          <SegmentedControl<DashboardRange> label={t('metrics.dash.range')} value={range} options={DASHBOARD_RANGES.map((r) => ({ value: r, label: t(r === 'yesterday' ? 'metrics.dash.range.yesterday' : 'metrics.dash.range.week') }))} onChange={onRange} testId="dashboard-range" />
          <CopyButton label={t('metrics.summary.copy')} text={() => summaryText(`${title} · ${when}`, summaryLines(content))} />
          <Button size="sm" variant="secondary" icon={capturing ? <Spinner /> : <ImageDown className="size-3.5" aria-hidden />} disabled={capturing} onClick={() => void save()} data-testid="dashboard-save-image">
            {t('metrics.summary.saveImage')}
          </Button>
        </div>
      </header>
      {/* Numbers first: the metrics right under the header, then the day in words beside "out of every 100". */}
      {children(capturing)}
      <div className="grid min-w-0 gap-x-10 gap-y-4 border-t border-border pt-4 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-start" data-testid="dashboard-summary-words">
        <div className="flex max-w-[62ch] flex-col gap-2" data-testid="dashboard-summary-text">
          <SummaryBody content={content} />
          {loadingReasons && (
            <p className={cn('flex items-center gap-1.5 text-xs text-muted', capturing && 'invisible')}>
              <Loader2 className="size-3 animate-spin" aria-hidden />
              {t('metrics.summary.loadingReasons')}
            </p>
          )}
        </div>
        {waffle && <Waffle reason={waffle} />}
      </div>
      <p className="text-xs text-subtle">{t('metrics.summary.how')}</p>
      {saved && (
        <p role="status" className={cn('break-all text-xs', saved.ok ? 'text-muted' : 'text-danger')} data-testid="dashboard-save-result">
          {saved.text}
        </p>
      )}
    </section>
  )
}

const TONE_CLASS: Record<SummaryRow['tone'], string> = { good: 'text-success', watch: 'text-warning', bad: 'text-danger', neutral: 'text-muted' }
const ROW_ICON: Record<SummaryIcon, typeof Target> = { down: TrendingDown, up: TrendingUp, target: Target, help: CircleHelp }

/** A phrase with its key numbers in bold and a move the wrong way in the danger color. */
function Phrase({ text }: { text: string }) {
  return (
    <>
      {summaryParts(text).map((p, i) => (
        <span key={i} className={cn(p.strong && 'font-semibold text-text', p.tone === 'bad' && 'text-danger')}>
          {p.text}
        </span>
      ))}
    </>
  )
}

/** The summary: one sentence at reading size, or a few rows with an icon each. */
function SummaryBody({ content }: { content: SummaryContent }) {
  if (content.kind === 'sentence') {
    return (
      <p className="text-xl leading-[1.5] tracking-[-0.012em] text-text" data-testid="summary-sentence">
        <Phrase text={content.text} />
      </p>
    )
  }
  if (content.kind === 'empty') return <p className="text-md text-muted">{content.text}</p>
  return (
    <ul className="flex flex-col gap-2.5" data-testid="summary-rows">
      {content.rows.map((row) => {
        const Icon = ROW_ICON[row.icon]
        return (
          <li key={row.key} className="flex items-start gap-3 text-md leading-[1.45] text-text" data-testid="summary-row" data-tone={row.tone}>
            <span className={cn('mt-[1px] flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-hover', TONE_CLASS[row.tone])}>
              <Icon className="size-3.5" aria-hidden />
            </span>
            <span className="min-w-0">
              <Phrase text={row.text} />
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/* ---------------------------------------------------------------- out of every 100 */

const CELL = 13
const CELL_GAP = 3

/** "Out of every 100": the main reason's split of the range as a 10 × 10 grid of rounded squares, with its legend. */
function Waffle({ reason }: { reason: FunnelReasonData }) {
  const { t } = useI18n()
  const { tip, bind } = useChartTip()
  const shares = reason.shares ?? []
  const counts = waffleCounts(shares.map((s) => s.value))
  const cells = shares.flatMap((s, i) => Array.from({ length: counts[i]! }, () => s))
  const size = 10 * CELL + 9 * CELL_GAP
  const rows: LegendRow[] = shares.map((s, i) => ({ key: s.segment, color: seriesColor(slotOf(reason.slots, s.segment)), label: s.label, value: counts[i]! > 0 ? `${counts[i]}` : '<1' }))
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="dashboard-waffle">
      <div>
        <h4 className="text-base font-semibold text-text">{t('metrics.waffle.title', { metric: reason.metricLabel })}</h4>
        <p className="text-xs text-muted">{reason.split}</p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-5">
        <div className="wh-chart relative shrink-0">
          <svg width={size} height={size} role="img" aria-label={t('metrics.waffle.title', { metric: reason.metricLabel })} className="block">
            {cells.map((s, i) => {
              const color = seriesColor(slotOf(reason.slots, s.segment))
              return (
                <rect
                  key={i}
                  x={(i % 10) * (CELL + CELL_GAP)}
                  y={Math.floor(i / 10) * (CELL + CELL_GAP)}
                  width={CELL}
                  height={CELL}
                  rx={3.5}
                  fill={color}
                  className="wh-chart-fade wh-chart-mark outline-none"
                  style={{ animationDelay: `${i * 5}ms` }}
                  {...bind({ title: s.label, rows: [{ value: t('metrics.waffle.cell', { count: counts[shares.indexOf(s)]! }), color }] })}
                  tabIndex={-1}
                  data-testid="waffle-cell"
                />
              )
            })}
          </svg>
          {tip}
        </div>
        <LegendTable rows={rows} label={t('metrics.waffle.title', { metric: reason.metricLabel })} className="w-[320px] max-w-full" testId="waffle-legend" />
      </div>
    </div>
  )
}
