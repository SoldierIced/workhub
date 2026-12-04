import { AlertTriangle, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SegmentOnDay } from '@workhub/core'
import type { DayBreakdown, DayLogs, InsightProblem, MetricDayDetail, MetricDayDetailResult, MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { Button, Spinner } from '../../components/atoms'
import { HBar, seriesColor } from '../../components/molecules/charts'
import { Dialog } from '../../components/molecules/Dialog'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { errorText } from '../../lib/errorText'
import { metricCauses } from '../../lib/metricCauses'
import { breakdownTitle, changeOf, dayDraft, dayLabel, metricDayStats, segmentBars, segmentChange, whatElseMoved, type DayMover, type DayStats, type MetricChange } from '../../lib/metricsInsight'
import { formatMetricChange, formatMetricTypical, formatMetricValue, METRIC_ERROR_KEY, metricSource, type MetricValueKind } from '../../lib/metricsUi'
import { relativeTime } from '../../lib/pullRequests'
import { MetricCauses } from './MetricCauses'

/** What the panel knows of the day's detail: asking, answered, or why it was not. */
export type DayDetailState = { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; detail: MetricDayDetail }

const REASON: Record<Extract<MetricDayDetailResult, { ok: false }>['reason'], MessageKey> = {
  invalid: 'metrics.day.reason.invalid',
  noFile: 'metrics.day.reason.noFile',
  unknown: 'metrics.day.reason.unknown'
}

/** Asks the sources for one day of one metric when it opens (the main process keeps it for a few minutes); `retry` asks again. */
export function useDayDetail(profileId: string, metricId: string, day: string): { state: DayDetailState; retry: () => void } {
  const { t } = useI18n()
  const [state, setState] = useState<DayDetailState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const newest = useRef(0)
  useEffect(() => {
    const request = ++newest.current
    setState({ status: 'loading' })
    window.hub.metrics
      .dayDetail(profileId, metricId, day)
      .then((r) => {
        if (request !== newest.current) return
        setState(r.ok ? { status: 'ready', detail: r.detail } : { status: 'failed', message: t(REASON[r.reason]) })
      })
      .catch((e: unknown) => request === newest.current && setState({ status: 'failed', message: errorText(e) }))
    return () => {
      newest.current++
    }
    // `t` only changes with the language; asking again for that would spend the source's budget.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, metricId, day, attempt])
  return { state, retry: useCallback(() => setAttempt((n) => n + 1), []) }
}

export interface MetricDayPanelProps {
  profileId: string
  row: MetricRow
  /** Every metric of the view, for "What else moved". */
  rows: readonly MetricRow[]
  /** The view shown, when one is: its funnel and markers help explain the day. */
  view?: Pick<MetricViewInfo, 'metrics' | 'funnel' | 'markers'>
  day: string
  onClose: () => void
  /** Opens a session with this draft. */
  onInvestigate?: (draft: string) => void
  /** Opens Health, People with this id. */
  onLookupPerson?: (id: string) => void
}

/**
 * One day of one metric in a dialog: the day against its typical day, what else moved that day (from what is
 * already stored), then what the day was made of (the splits and logs the file sets up, asked when it opens).
 * Esc and the close button leave it; "Investigate with Claude" leaves a draft in a new session.
 */
export function MetricDayPanel({ profileId, row, rows, view, day, onClose, onInvestigate, onLookupPerson }: MetricDayPanelProps) {
  const { t, locale, formatDate } = useI18n()
  const { state, retry } = useDayDetail(profileId, row.id, day)
  const source = metricSource(row)
  const investigate = () => {
    onInvestigate?.(
      dayDraft({
        locale,
        row,
        day,
        source: source ? (source.provider ? `${source.name} · ${source.provider}` : source.name) : undefined,
        stats: metricDayStats(row, day),
        moved: whatElseMoved(rows, row.id, day),
        detail: state.status === 'ready' ? state.detail : undefined
      })
    )
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`${row.label} · ${dayLabel(day, formatDate)}`}
      description={t('metrics.day.description')}
      className="!w-[min(760px,calc(100vw-48px))]"
      footer={
        <>
          {state.status === 'ready' && (
            <span className="mr-auto self-center text-xs text-subtle" data-testid="metric-day-read">
              {t('metrics.day.readAt', { time: relativeTime(state.detail.readAt, Date.now(), locale) })}
            </span>
          )}
          {onInvestigate && (
            <Button variant="primary" icon={<Sparkles className="size-3.5" aria-hidden />} title={t('metrics.day.investigateHint')} onClick={investigate} data-testid="metric-day-investigate">
              {t('metrics.day.investigate')}
            </Button>
          )}
        </>
      }
    >
      <div className="max-h-[min(62vh,640px)] overflow-y-auto pr-1" data-testid="metric-day-panel">
        <MetricDayBody row={row} rows={rows} {...(view ? { view } : {})} day={day} state={state} onRetry={retry} onLookupPerson={onLookupPerson} />
      </div>
    </Dialog>
  )
}

export interface MetricDayBodyProps {
  row: MetricRow
  rows: readonly MetricRow[]
  view?: Pick<MetricViewInfo, 'metrics' | 'funnel' | 'markers'>
  day: string
  state: DayDetailState
  onRetry?: () => void
  onLookupPerson?: (id: string) => void
}

/** The panel's content, apart from the dialog around it. */
export function MetricDayBody({ row, rows, view, day, state, onRetry, onLookupPerson }: MetricDayBodyProps) {
  const { t, locale } = useI18n()
  const stats = metricDayStats(row, day)
  const moved = whatElseMoved(rows, row.id, day)
  const detail = state.status === 'ready' ? state.detail : null
  const configured = detail && (detail.breakdowns.length > 0 || detail.logs.length > 0)
  return (
    <div className="flex flex-col gap-5">
      <DayHeadline stats={stats} kind={row.kind} locale={locale} />
      <MetricCauses causes={metricCauses({ row, day, rows, ...(view ? { view } : {}), ...(detail ? { detail } : {}) })} />
      <Section title={t('metrics.day.moved.title')} hint={t('metrics.day.moved.hint')} testId="metric-day-moved">
        <MovedList moved={moved} />
      </Section>
      {state.status === 'loading' && (
        <p className="flex items-center gap-2 py-2 text-sm text-muted" role="status" data-testid="metric-day-loading">
          <Spinner /> {t('metrics.day.loading')}
        </p>
      )}
      {state.status === 'failed' && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5" data-testid="metric-day-failed">
          <AlertTriangle className="size-4 shrink-0 text-danger" aria-hidden />
          <p className="min-w-0 flex-1 break-words text-sm text-danger">{t('metrics.day.failed', { message: state.message })}</p>
          {onRetry && (
            <Button size="sm" onClick={onRetry}>
              {t('health.retry')}
            </Button>
          )}
        </div>
      )}
      {detail?.breakdowns.map((b, i) => <BreakdownBlock key={`${b.of ?? ''}:${b.by}:${i}`} b={b} />)}
      {detail?.logs.map((l) => <LogsBlock key={l.id} l={l} onLookupPerson={onLookupPerson} />)}
      {detail && !configured && (
        <div className="rounded-lg border border-dashed border-border-strong px-4 py-3" data-testid="metric-day-none">
          <p className="text-sm font-medium text-text">{t('metrics.day.none.title')}</p>
          <p className="mt-1 text-sm text-muted">{t('metrics.day.none.hint')}</p>
        </div>
      )}
    </div>
  )
}

function DayHeadline({ stats, kind, locale }: { stats: DayStats; kind: MetricValueKind; locale: string }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-1" data-testid="metric-day-headline">
      <div>
        <p className="text-xs text-muted">{t('metrics.day.value')}</p>
        <p className="text-[26px] font-semibold leading-tight tabular-nums text-text" data-testid="metric-day-value">
          {stats.value !== undefined ? formatMetricValue(stats.value, kind, locale) : t('metrics.day.noValue')}
        </p>
      </div>
      <p className="pb-1 text-xs text-muted" data-testid="metric-day-change">
        {stats.value !== undefined && stats.change && stats.typical !== undefined ? (
          <>
            <span className="font-medium tabular-nums text-text">{formatMetricChange(stats.change, locale)}</span> {t('metrics.card.vsTypical', { value: formatMetricTypical(stats.typical, kind, locale) })}
          </>
        ) : stats.typical !== undefined ? (
          t('metrics.card.vsTypical', { value: formatMetricTypical(stats.typical, kind, locale) })
        ) : (
          t('metrics.card.noTypical')
        )}
      </p>
    </div>
  )
}

function Section({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5" data-testid={testId}>
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {hint && <p className="-mt-1 text-xs text-subtle">{hint}</p>}
      {children}
    </section>
  )
}

function ChangeText({ change, className }: { change?: MetricChange; className?: string }) {
  const { locale } = useI18n()
  return <span className={className}>{change ? formatMetricChange(change, locale) : '–'}</span>
}

export function MovedList({ moved }: { moved: readonly DayMover[] }) {
  const { t, locale } = useI18n()
  if (moved.length === 0) return <p className="text-sm text-muted">{t('metrics.day.moved.none')}</p>
  return (
    <ul className="flex flex-col divide-y divide-border border-y border-border" data-testid="metric-day-moved-list">
      {moved.map((m) => (
        <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-baseline gap-x-4 py-1.5 text-sm" data-testid="metric-day-moved-row" data-metric={m.id}>
          <span className="min-w-0 truncate text-text" title={m.label}>
            {m.label}
          </span>
          {m.value === undefined ? (
            <span className="col-span-2 text-right text-xs text-subtle">{t('metrics.day.moved.noValue')}</span>
          ) : (
            <>
              <span className="text-right text-xs tabular-nums text-muted">
                <span className="font-medium text-text">{formatMetricValue(m.value, m.kind, locale)}</span>
                {m.typical !== undefined && <> · {t('metrics.day.typical', { value: formatMetricTypical(m.typical, m.kind, locale) })}</>}
              </span>
              <span className="w-20 text-right text-xs font-medium tabular-nums text-text">{m.change ? formatMetricChange(m.change, locale) : <span className="font-normal text-subtle">{t('metrics.day.moved.noTypical')}</span>}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Why a part of a look is missing: the read failed, or the connection's hourly budget ran out. */
function Problem({ p }: { p: InsightProblem }) {
  const { t } = useI18n()
  if (!p.error && !p.stale) return null
  return (
    <p className="flex items-start gap-1.5 text-sm text-danger" title={p.error?.detail} data-testid={p.error ? 'metric-day-error' : 'metric-day-budget'}>
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {p.error ? t(METRIC_ERROR_KEY[p.error.code] ?? METRIC_ERROR_KEY.failed) : t('metrics.day.budget')}
    </p>
  )
}

function BreakdownBlock({ b }: { b: DayBreakdown }) {
  const { t } = useI18n()
  const title = breakdownTitle(b.by)
  const text = t(title.key, title.params)
  return (
    <Section title={b.of ? t('metrics.day.byOf', { title: text, of: b.of }) : text} testId="metric-day-breakdown">
      <Problem p={b} />
      {!b.error && !b.stale && (b.segments.length === 0 ? <p className="text-sm text-muted">{t('metrics.day.noSegments')}</p> : <SegmentTable segments={b.segments} kind={b.kind} />)}
      {b.truncated && <p className="text-xs text-subtle">{t('metrics.day.truncated')}</p>}
    </Section>
  )
}

function LogsBlock({ l, onLookupPerson }: { l: DayLogs; onLookupPerson?: (id: string) => void }) {
  const { t, formatNumber } = useI18n()
  const rows: SegmentOnDay[] = [...(l.total ? [{ ...l.total, segment: t('metrics.day.logs.total') }] : []), ...l.groups]
  return (
    <Section title={t('metrics.day.logs.title', { label: l.label })} testId="metric-day-logs">
      <Problem p={l} />
      {!l.error && !l.stale && (
        <>
          {rows.length === 0 ? <p className="text-sm text-muted">{t('metrics.day.noSegments')}</p> : <SegmentTable segments={rows} kind="count" />}
          {l.truncated && <p className="text-xs text-subtle">{t('metrics.day.truncated')}</p>}
          {l.hasPeople && l.people.length > 0 && (
            <div className="mt-1 flex flex-col gap-1.5" data-testid="metric-day-people">
              <h4 className="text-xs font-medium text-muted">{t('metrics.day.logs.people')}</h4>
              <ul className="flex flex-wrap gap-1.5">
                {l.people.map((p) => (
                  <li key={p.id}>
                    {onLookupPerson ? (
                      <button
                        type="button"
                        onClick={() => onLookupPerson(p.id)}
                        title={t('metrics.day.logs.peopleHint')}
                        aria-label={t('metrics.day.logs.person', { id: p.id, count: formatNumber(p.count) })}
                        className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-full border border-border-strong bg-surface px-2.5 text-xs text-text hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        data-testid="metric-day-person"
                      >
                        <span className="truncate font-mono">{p.id}</span>
                        <span className="tabular-nums text-muted">{formatNumber(p.count)}</span>
                      </button>
                    ) : (
                      <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 text-xs text-text" data-testid="metric-day-person">
                        <span className="truncate font-mono">{p.id}</span>
                        <span className="tabular-nums text-muted">{formatNumber(p.count)}</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Section>
  )
}

/** Segments with their value that day, typical day and change, and a thin bar of the value with a tick at the typical day. */
function SegmentTable({ segments, kind }: { segments: readonly SegmentOnDay[]; kind: MetricValueKind }) {
  const { t, locale } = useI18n()
  const bars = segmentBars(segments)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="metric-day-segments">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th scope="col" className="py-1 pr-3 font-medium">{t('metrics.day.col.segment')}</th>
            <th scope="col" className="w-28 py-1 pr-3 font-medium">
              <span className="sr-only">{t('metrics.day.col.value')}</span>
            </th>
            <th scope="col" className="py-1 pr-3 text-right font-medium">{t('metrics.day.col.value')}</th>
            <th scope="col" className="py-1 pr-3 text-right font-medium">{t('metrics.day.col.typical')}</th>
            <th scope="col" className="py-1 text-right font-medium">{t('metrics.day.col.change')}</th>
          </tr>
        </thead>
        <tbody>
          {segments.map((s) => {
            const change = segmentChange(s, kind) ?? (s.typical !== undefined ? changeOf(s.value, s.typical, kind) : undefined)
            return (
              <tr key={s.segment} className="border-t border-border" data-testid="metric-day-segment">
                <th scope="row" className="max-w-[16rem] truncate py-1.5 pr-3 text-left font-normal text-text" title={s.segment}>
                  {s.segment}
                </th>
                <td className="py-1.5 pr-3">
                  <div
                    className="relative w-28"
                    role="img"
                    aria-label={t('metrics.day.bar', { segment: s.segment, value: formatMetricValue(s.value, kind, locale), typical: s.typical !== undefined ? formatMetricTypical(s.typical, kind, locale) : '–' })}
                  >
                    <HBar fraction={bars.of(s.value)} color={seriesColor(1)} height={6} />
                    {s.typical !== undefined && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-text/60" style={{ left: `${bars.of(s.typical) * 100}%` }} />}
                  </div>
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums text-text">{formatMetricValue(s.value, kind, locale)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums text-muted">{s.typical !== undefined ? formatMetricTypical(s.typical, kind, locale) : '–'}</td>
                <td className="py-1.5 text-right font-medium tabular-nums text-text">
                  <ChangeText change={change} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
