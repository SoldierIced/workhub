import { AlertTriangle, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { BREAKDOWN_OTHER, type BreakdownRangeDays, type MetricBreakdownDays, type MetricRow } from '@shared/metrics-api'
import { Button, Spinner } from '../../components/atoms'
import { ChartLegend, StackedBarChart, type ChartSeries } from '../../components/molecules/StackedBarChart'
import { useI18n } from '../../i18n/I18nProvider'
import { breakdownLoader, type BreakdownDaysState } from '../../lib/breakdownLoader'
import { breakdownTitle } from '../../lib/metricsInsight'
import { METRIC_ERROR_KEY, formatMetricValue } from '../../lib/metricsUi'
import type { StackBucket } from '../../lib/usageReports'
import { SegmentedControl } from '../../components/molecules'

/**
 * A split per day, asked for only while `enabled` (never on mount for every card: each ask is one
 * read of the vendor). Asks once per split and range; the loader keeps the answer for a few minutes.
 */
export function useBreakdownDays(profileId: string, metricId: string, by: string | undefined, days: BreakdownRangeDays | undefined, enabled: boolean): { state: BreakdownDaysState; retry: () => void } {
  const loader = breakdownLoader()
  const [state, setState] = useState<BreakdownDaysState>(() => (by && days ? loader.peek(profileId, metricId, by, days) : { status: 'idle' }))
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled || !by || !days) {
      setState({ status: 'idle' })
      return
    }
    let alive = true
    const kept = loader.peek(profileId, metricId, by, days)
    setState(kept.status === 'idle' ? { status: 'loading' } : kept)
    void loader.load(profileId, metricId, by, days).then((s) => alive && setState(s))
    return () => {
      alive = false
    }
  }, [loader, profileId, metricId, by, days, enabled, attempt])
  return {
    state,
    retry: () => {
      if (by && days) loader.forget(profileId, metricId, by, days)
      setAttempt((n) => n + 1)
    }
  }
}

/** A split's days as stacked buckets (one per day, noon local time) and its series in the split's order, "Other" in gray. */
export function reasonStack(detail: Pick<MetricBreakdownDays, 'days' | 'segments'>, labels: Readonly<Record<string, string>> | undefined, other: string): { series: ChartSeries[]; buckets: StackBucket[] } {
  const series = detail.segments.map((s, i) => ({ key: s.segment, slot: s.segment === BREAKDOWN_OTHER ? 0 : i + 1, label: s.segment === BREAKDOWN_OTHER ? other : (labels?.[s.segment] ?? s.segment) }))
  const buckets = detail.days.map((day, d) => {
    const values = detail.segments.map((s) => Math.max(0, s.values[d] ?? 0))
    return { start: new Date(`${day}T12:00:00`).getTime(), values, total: values.reduce((a, b) => a + b, 0) }
  })
  return { series, buckets }
}

/** What a failed or empty split says, in plain words. */
export function BreakdownProblem({ state, onRetry }: { state: BreakdownDaysState; onRetry?: () => void }) {
  const { t } = useI18n()
  let text: string | null = null
  if (state.status === 'failed') {
    text =
      state.reason === 'tooLong' ? t('metrics.reasons.tooLong', { count: state.maxDays ?? 0 })
      : state.reason === 'noSplit' ? t('metrics.reasons.noSplit')
      : state.reason === 'error' ? t('metrics.reasons.failed', { message: state.message ?? '' })
      : t('metrics.reasons.unavailable')
  } else if (state.status === 'ready' && state.detail.error) text = [t(METRIC_ERROR_KEY[state.detail.error.code] ?? METRIC_ERROR_KEY.failed), state.detail.error.detail].filter(Boolean).join(' · ')
  else if (state.status === 'ready' && state.detail.stale) text = t('metrics.day.budget')
  if (!text) return null
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-warning" data-testid="reasons-problem">
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      {onRetry && state.status !== 'failed' && (
        <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" aria-hidden />} onClick={onRetry}>
          {t('health.retry')}
        </Button>
      )}
    </p>
  )
}

/**
 * "Reasons per day" of a metric card: its split as a stacked bar per day over the card's range,
 * asked for when the user opens it. A metric split more than one way picks the split.
 */
export function ReasonsPerDay({ profileId, row, splits, range }: { profileId: string; row: Pick<MetricRow, 'id' | 'label'>; splits: readonly string[]; range: BreakdownRangeDays }) {
  const { t, locale, formatDate } = useI18n()
  const [by, setBy] = useState(splits[0])
  const [highlight, setHighlight] = useState<string | null>(null)
  const { state, retry } = useBreakdownDays(profileId, row.id, by, range, true)
  const title = (b: string) => {
    const k = breakdownTitle(b)
    return t(k.key, k.params)
  }
  const other = t('metrics.reasons.otherLabel')
  const stack = useMemo(() => (state.status === 'ready' ? reasonStack(state.detail, undefined, other) : null), [state, other])
  const day = (ms: number) => formatDate(ms, { weekday: 'short', day: 'numeric', month: 'short' })
  return (
    <section className="flex min-w-0 flex-col gap-2 border-t border-border pt-3" data-testid="reasons-per-day" aria-label={t('metrics.reasons.title', { name: row.label })}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-semibold text-text">{t('metrics.reasons.heading')}</h4>
        {splits.length > 1 && by && <SegmentedControl label={t('metrics.reasons.split')} value={by} options={splits.map((s) => ({ value: s, label: title(s) }))} onChange={setBy} testId="reasons-split" />}
        {splits.length === 1 && by && <span className="text-xs text-muted">{title(by)}</span>}
      </div>
      {state.status === 'loading' && (
        <p className="flex items-center gap-2 py-4 text-xs text-muted" role="status">
          <Spinner /> {t('metrics.reasons.loading')}
        </p>
      )}
      <BreakdownProblem state={state} onRetry={retry} />
      {stack && stack.series.length === 0 && state.status === 'ready' && !state.detail.error && !state.detail.stale && <p className="text-xs text-muted">{t('metrics.reasons.empty')}</p>}
      {stack && stack.series.length > 0 && (
        <>
          <ChartLegend series={stack.series} onHighlight={setHighlight} />
          <StackedBarChart
            buckets={stack.buckets}
            series={stack.series}
            tick={(ms) => formatDate(ms, { day: 'numeric', month: 'short' })}
            title={day}
            format={(v) => formatMetricValue(v, 'count', locale)}
            summary={t('metrics.reasons.summary', { name: row.label, split: by ? title(by) : '', count: range })}
            tableCaption={t('metrics.reasons.title', { name: row.label })}
            bucketHeader={t('metrics.reasons.day')}
            totalLabel={t('metrics.reasons.total')}
            height={160}
            highlight={highlight}
          />
          {state.status === 'ready' && state.detail.truncated && <p className="text-xs text-subtle">{t('metrics.reasons.truncated')}</p>}
        </>
      )}
    </section>
  )
}
