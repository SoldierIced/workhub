import { AlertTriangle, Activity, BellOff, CalendarDays, Megaphone, ScrollText, Workflow, type LucideIcon } from 'lucide-react'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { causeSentence, type CauseKind, type MetricCause } from '../../lib/metricCauses'
import { SourceBadge } from './DashboardParts'

export interface MetricCausesProps {
  /** From `metricCauses`, the most telling first. */
  causes: readonly MetricCause[]
  className?: string
}

const ICON: Record<CauseKind, LucideIcon> = { upstream: Workflow, logs: ScrollText, related: Activity, noCampaign: BellOff, campaign: Megaphone, weekday: CalendarDays, alerts: AlertTriangle }

/** The possible causes of a metric's move on one day, each with the source that says it. */
export function MetricCauses({ causes, className }: MetricCausesProps) {
  const { t, locale } = useI18n()
  if (causes.length === 0) return null
  return (
    <ul className={cn('flex min-w-0 flex-col gap-2', className)} aria-label={t('metrics.causes.label')} data-testid="metric-causes">
      {causes.map((c, i) => {
        const Icon = ICON[c.kind]
        return (
          <li key={`${c.kind}:${c.id ?? ''}:${i}`} className="flex min-w-0 items-start gap-2" data-testid="metric-cause" data-kind={c.kind} data-tone={c.tone}>
            <span className="flex w-[88px] shrink-0 items-center pt-px">
              <SourceBadge kind={c.source} small />
            </span>
            <Icon className={cn('mt-0.5 size-3.5 shrink-0', c.tone === 'bad' ? 'text-danger' : 'text-muted')} aria-hidden />
            <span className="min-w-0 flex-1 text-[13px] leading-snug text-text">{causeSentence(c, t, locale)}</span>
          </li>
        )
      })}
    </ul>
  )
}
