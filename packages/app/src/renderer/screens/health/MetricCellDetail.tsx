import { AlertTriangle, CalendarSearch, ChevronUp, Sparkles } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import type { MetricAlert } from '@workhub/core'
import type { MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { Button } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { changeTone, windowStats } from '../../lib/metricCards'
import { metricCauses } from '../../lib/metricCauses'
import { formatGoal, rangeDays, stackableSplits } from '../../lib/metricsDashboard'
import { breakdownTitle, whatElseMoved } from '../../lib/metricsInsight'
import { formatMetricChange, formatMetricTypical, formatMetricValue, metricRowStatus, metricSource, metricSummary } from '../../lib/metricsUi'
import { relativeTime } from '../../lib/pullRequests'
import { CELL_BUTTON } from './MetricCellMenu'
import { MetricCauses } from './MetricCauses'
import { MetricLabel } from './MetricCard'
import { MovedList } from './MetricDayPanel'
import { TypeTag } from './MetricTypeTag'
import { TrendCard, type TrendRange, type TrendSplit } from './TrendCard'

const CHANGE_TONE = { good: 'text-success', bad: 'text-danger', none: 'text-text' } as const

/** Moved metrics an expanded cell lists. */
const DETAIL_MOVED = 5

export interface MetricCellDetailProps {
  row: MetricRow
  profileId: string
  /** The day the cells speak of as today. */
  today: string
  /** Every metric of the file, for "What else moved". */
  rows: readonly MetricRow[]
  /** The view shown, when one is. */
  view?: Pick<MetricViewInfo, 'metrics' | 'funnel' | 'markers'>
  alerts?: readonly MetricAlert[]
  /** Days with a marker of the view (a campaign that went out), with their labels. */
  markers?: ReadonlyMap<string, readonly string[]>
  isMarker?: boolean
  /** The split drawn per day under the trend, when the metric has one. */
  split?: TrendSplit
  onLook?: (day: string) => void
  onAsk?: () => void
  onCollapse: () => void
  /** The "⋯" menu, built by the cell. */
  menu: ReactNode
  /** The day as a short label ("Mar 5") for the buttons. */
  now?: number
}

/**
 * What an expanded cell shows: the metric's name with its status, goal and actions; its chart over
 * 7, 30 or 90 days beside the numbers worth a closer look; the possible causes of the last
 * complete day; what else moved that day; and the details of where the number comes from.
 */
export function MetricCellDetail({ row, profileId, today, rows, view, alerts = [], markers, isMarker = false, split, onLook, onAsk, onCollapse, menu, now = Date.now() }: MetricCellDetailProps) {
  const { t, locale, formatDate } = useI18n()
  const [range, setRange] = useState<TrendRange>(30)
  // Every way the metric is split: the one handed down first (the funnel's reason keeps its colors and its read), then its own.
  const [by, setBy] = useState<string | undefined>(undefined)
  const splits = useMemo<TrendSplit[]>(() => {
    const own = stackableSplits(row)
      .filter((b) => !(split && split.metric === row.id && split.by === b))
      .map((b) => {
        const title = breakdownTitle(b)
        return { metric: row.id, metricLabel: row.label, by: b, split: t(title.key, title.params) }
      })
    return split ? [split, ...own] : own
  }, [row, split, t])
  const shownSplit = splits.find((s) => s.by === by) ?? splits[0]
  const summary = metricSummary(row, today)
  const day = summary.day
  const source = metricSource(row)
  const status = metricRowStatus(row)
  const shown = useMemo(() => rangeDays(day, range), [day, range])
  const stats = useMemo(() => windowStats(row, shown), [row, shown])
  const moved = useMemo(() => whatElseMoved(rows, row.id, day, DETAIL_MOVED), [rows, row.id, day])
  const causes = useMemo(() => metricCauses({ row, day, rows, ...(view ? { view } : {}), alerts: alerts.length }), [row, day, rows, view, alerts.length])
  const neverRead = row.fetchedAt === undefined && row.days.length === 0
  const value = (v: number | undefined) => formatMetricValue(v, row.kind, locale)
  const short = (d: string) => formatDate(new Date(`${d}T12:00:00`).getTime(), { day: 'numeric', month: 'short' })
  const tone = changeTone(summary.change, row.direction)
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="metric-cell-detail">
      <header className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <MetricLabel row={row} profileId={profileId} className="min-w-0 max-w-full text-[16px]" labelClassName="font-semibold" />
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {onAsk && (
              <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" aria-hidden />} title={t('metrics.cell.askHint')} onClick={onAsk} data-testid="metric-cell-detail-ask">
                {t('metrics.cell.askClaude')}
              </Button>
            )}
            {menu}
            <button type="button" className={CELL_BUTTON} aria-label={t('metrics.cell.collapse', { name: row.label })} title={t('metrics.cell.collapse', { name: row.label })} onClick={onCollapse} data-testid="metric-cell-collapse">
              <ChevronUp className="size-4" aria-hidden />
            </button>
          </div>
        </div>
        {row.description && (
          <p className="text-[13px] text-muted" data-testid="metric-card-description">
            {row.description}
          </p>
        )}
      </header>

      <div className="grid min-w-0 gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,3fr)_minmax(280px,2fr)]">
        <TrendCard bare key={row.id} profileId={profileId} row={row} today={today} range={range} onRange={setRange} {...(onLook ? { onPick: onLook } : {})} {...(markers && markers.size > 0 ? { markers } : {})} {...(shownSplit ? { split: shownSplit } : {})} {...(shownSplit && splits.length > 1 ? { splitChoice: { value: shownSplit.by, options: splits.map((x) => ({ value: x.by, text: x.split })), onChange: setBy } } : {})} />
        <div className="flex min-w-0 flex-col gap-5">
          <div className="min-w-0">
          {neverRead && (
            <p className="mb-2 text-xs text-muted" data-testid="metric-cell-never-read">
              {t('metrics.cell.neverReadDetail')}
            </p>
          )}
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5" aria-label={t('metrics.cell.stats')} data-testid="metric-cell-stats">
            <Stat label={t('metrics.cell.stat.lastDay', { day: short(day) })} testId="metric-card-yesterday">
              <span className="font-semibold">{value(summary.yesterday)}</span>
            </Stat>
            <Stat label={t('metrics.cell.stat.typical')}>{summary.typical !== undefined ? formatMetricTypical(summary.typical, row.kind, locale) : '–'}</Stat>
            <Stat label={t('metrics.cell.stat.change')}>
              <span className={cn('font-medium', CHANGE_TONE[tone])}>{summary.change ? formatMetricChange(summary.change, locale) : '–'}</span>
            </Stat>
            <Stat label={t('metrics.card.today')} testId="metric-card-today">
              {value(summary.today)}
            </Stat>
            {row.goal && !isMarker && <Stat label={t('metrics.cell.stat.goal')} testId="metric-card-goal">{formatGoal(row.goal, row.kind, locale)}</Stat>}
            <Stat label={t('metrics.cell.stat.lowest', { count: range })}>{stats.lowest ? <>{value(stats.lowest.value)} <span className="text-xs font-normal text-subtle">· {short(stats.lowest.day)}</span></> : '–'}</Stat>
            <Stat label={t('metrics.cell.stat.highest', { count: range })}>{stats.highest ? <>{value(stats.highest.value)} <span className="text-xs font-normal text-subtle">· {short(stats.highest.day)}</span></> : '–'}</Stat>
            <Stat label={t('metrics.cell.stat.average', { count: range })}>{stats.average !== undefined ? formatMetricTypical(stats.average, row.kind, locale) : '–'}</Stat>
          </dl>
          </div>

      <section className="flex min-w-0 flex-col gap-2" aria-labelledby={`cause-${row.id}`} data-testid="metric-cell-causes">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h4 id={`cause-${row.id}`} className="min-w-0 flex-1 text-[13.5px] font-semibold text-text">
            {t('metrics.cell.causes.title')}
          </h4>
          {onLook && (
            <Button size="sm" variant="ghost" icon={<CalendarSearch className="size-3.5" aria-hidden />} title={t('metrics.cell.readLogsHint')} onClick={() => onLook(day)} data-testid="metric-cell-read-logs">
              {t('metrics.cell.readLogs')}
            </Button>
          )}
        </div>
        <MetricCauses causes={causes} />
        {causes.length === 0 && (
          <p className="text-[13px] text-muted" data-testid="metric-cell-no-causes">
            {t('metrics.cell.causes.none')}
          </p>
        )}
      </section>

      <section className="flex min-w-0 flex-col gap-1.5" data-testid="metric-cell-moved">
        <h4 className="text-[13.5px] font-semibold text-text">{t('metrics.day.moved.title')}</h4>
        <MovedList moved={moved} />
      </section>
        </div>
      </div>

      <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle" data-testid="metric-cell-details">
        <span className="font-mono" title={row.id}>
          {row.id}
        </span>
        <TypeTag row={row} />
        <span aria-hidden>·</span>
        <span>{source ? (source.provider ? `${source.name} · ${source.provider}` : source.name) : t('metrics.panel.ratio')}</span>
        <span aria-hidden>·</span>
        <span title={row.fetchedAt !== undefined ? new Date(row.fetchedAt).toLocaleString(locale) : undefined}>{row.fetchedAt !== undefined ? t('metrics.panel.readAt', { time: relativeTime(row.fetchedAt, now, locale) }) : t('metrics.panel.neverRead')}</span>
        {status.error && (
          <span className="flex min-w-0 items-start gap-1 text-danger" title={status.error.detail} data-testid="metrics-error">
            <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
            {t(status.error.key)}
          </span>
        )}
        {status.stale && (
          <span className="text-warning" data-testid="metrics-stale">
            {t(status.stale)}
          </span>
        )}
        {status.warning && (
          <span className="text-warning" data-testid="metrics-warning">
            {t(status.warning)}
          </span>
        )}
      </p>
    </div>
  )
}

/** One line of the numbers: its name, muted, and its value. */
function Stat({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <>
      <dt className="min-w-0 text-[12px] text-muted">{label}</dt>
      <dd className="m-0 text-right text-[14px] tabular-nums text-text" data-testid={testId}>
        {children}
      </dd>
    </>
  )
}
