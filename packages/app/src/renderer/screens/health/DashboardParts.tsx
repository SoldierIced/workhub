import { Eye } from 'lucide-react'
import type { MetricStatus, MetricStatusReason, MetricStatusResult } from '@workhub/core'
import { Pill, seriesColor, type ChartTone } from '../../components/molecules/charts'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { cn } from '../../lib/cn'
import { SOURCE_KEY, SOURCE_SLOT, type SourceKind } from '../../lib/metricsDashboard'

/** A source as a small chip: a dot in the source's fixed color and its name (the name carries it; the dot only helps). */
export function SourceBadge({ kind, label, className, small = false }: { kind: SourceKind; label?: string; className?: string; small?: boolean }) {
  const { t } = useI18n()
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border font-medium text-muted', small ? 'h-4 px-1.5 text-[10.5px]' : 'h-5 px-2 text-[11px]', className)} data-testid="source-badge" data-source-kind={kind}>
      <span className="size-2 shrink-0 rounded-full" style={{ background: seriesColor(SOURCE_SLOT[kind]) }} aria-hidden />
      {label ?? t(SOURCE_KEY[kind])}
    </span>
  )
}

export const STATUS_KEY: Record<MetricStatus, MessageKey> = {
  good: 'metrics.status.good',
  watch: 'metrics.status.watch',
  bad: 'metrics.status.bad',
  unknown: 'metrics.status.unknown'
}

export const STATUS_REASON_KEY: Record<MetricStatusReason, MessageKey> = {
  noData: 'metrics.status.reason.noData',
  belowGoal: 'metrics.status.reason.belowGoal',
  aboveGoal: 'metrics.status.reason.aboveGoal',
  nearGoal: 'metrics.status.reason.nearGoal',
  meetsGoal: 'metrics.status.reason.meetsGoal',
  worseThanTypical: 'metrics.status.reason.worseThanTypical',
  slightlyWorse: 'metrics.status.reason.slightlyWorse',
  asTypical: 'metrics.status.reason.asTypical',
  betterThanTypical: 'metrics.status.reason.betterThanTypical',
  lowVolume: 'metrics.status.reason.lowVolume',
  noBaseline: 'metrics.status.reason.noBaseline'
}

const STATUS_TONE: Record<MetricStatus, ChartTone> = { good: 'good', watch: 'warning', bad: 'danger', unknown: 'neutral' }

/** A traffic light as a pill: a drawn icon and its word (never the color alone), the reasons in its tooltip. */
export function StatusLight({ status, className }: { status: MetricStatusResult; className?: string }) {
  const { t } = useI18n()
  const why = status.reasons.map((r) => t(STATUS_REASON_KEY[r])).join(' · ')
  return (
    <Pill tone={STATUS_TONE[status.status]} icon={status.status === 'watch' ? Eye : undefined} title={why} className={cn('whitespace-nowrap', className)} testId="status-light" data={{ 'data-status': status.status }}>
      {t(STATUS_KEY[status.status])}
      <span className="sr-only">: {why}</span>
    </Pill>
  )
}
