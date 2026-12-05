import { useState } from 'react'
import type { MetricViewInfo, PeopleFunnelRangeDays } from '@shared/metrics-api'
import { Select } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { funnelTabShown, metricsViewKey, type FunnelTab } from '../../lib/metricsPrefs'
import { funnelTabsOffered, savedReportShown } from '../../lib/peopleFunnel'
import { rememberFunnelTab, usePrefs } from '../../lib/prefs'
import { FunnelCard, type FunnelCardProps } from './FunnelCharts'
import { PeopleFunnelPanel } from './PeopleFunnelPanel'
import { SegmentedControl } from '../../components/molecules'

export interface ViewFunnelCardProps {
  profileId: string
  view: MetricViewInfo
  /** The funnel of daily totals (today's card), when the view's funnel has steps to draw. */
  totals: FunnelCardProps | null
  /** Opens Settings on a tab (`healthMixpanel` for the connection's sign-in). */
  onOpenSettings?: (tab?: string) => void
}

const TAB_KEY = { people: 'metrics.funnelTab.people', totals: 'metrics.funnelTab.totals', saved: 'metrics.funnelTab.saved' } as const satisfies Record<FunnelTab, MessageKey>

/**
 * A view's funnel card: the daily totals of each source and, when the view has a people funnel,
 * the same people over a range and its saved report, as tabs. A view without a people funnel
 * keeps today's card as it is.
 */
export function ViewFunnelCard({ profileId, view, totals, onOpenSettings }: ViewFunnelCardProps) {
  const { t } = useI18n()
  const prefs = usePrefs()
  const [days, setDays] = useState<PeopleFunnelRangeDays>(7)
  // The saved report picked, for the view it was picked in.
  const [picked, setPicked] = useState<{ key: string; id: string } | null>(null)
  const people = view.peopleFunnel
  if (!people) return totals ? <FunnelCard {...totals} /> : null
  const offered = funnelTabsOffered(people, totals !== null)
  const key = metricsViewKey(profileId, view.id)
  const tab = funnelTabShown(prefs.metricsFunnelTab[key], offered)
  if (!tab) return null
  const reports = people.savedReports ?? []
  const reportId = savedReportShown(people, picked?.key === key ? picked.id : undefined)
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-[12px] border border-border bg-surface px-5 py-4" data-testid="view-funnel-card" data-tab={tab} aria-labelledby="view-funnel-title">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 id="view-funnel-title" className="min-w-0 flex-1 text-md font-semibold text-text">
          {t('metrics.funnel.title')}
        </h3>
        {offered.length > 1 && <SegmentedControl label={t('metrics.funnelTab.label')} value={tab} options={offered.map((o) => ({ value: o, label: t(TAB_KEY[o]) }))} onChange={(next) => rememberFunnelTab(key, next)} testId="view-funnel-tabs" />}
      </header>
      {/* Only the tab shown is mounted: the other tabs read nothing. */}
      {tab === 'totals' && totals && <FunnelCard {...totals} bare />}
      {tab === 'people' && <PeopleFunnelPanel key="steps" profileId={profileId} view={view} source="steps" days={days} onDays={setDays} {...(onOpenSettings ? { onOpenSettings } : {})} />}
      {tab === 'saved' && reports.length > 1 && reportId !== undefined && (
        <div className="flex min-w-0 items-center gap-2" data-testid="view-funnel-reports">
          <span className="shrink-0 text-xs text-muted">{t('metrics.funnelTab.report')}</span>
          <Select
            className="max-w-[26rem]"
            aria-label={t('metrics.funnelTab.report')}
            value={reportId}
            onChange={(id) => setPicked({ key, id })}
            options={reports.map((r) => ({ value: r.id, label: r.label ?? t('metrics.funnelTab.reportId', { id: r.id }) }))}
          />
        </div>
      )}
      {tab === 'saved' && <PeopleFunnelPanel key={`saved-${reportId ?? ''}`} profileId={profileId} view={view} source="saved" days={days} onDays={setDays} {...(reportId !== undefined ? { reportId } : {})} {...(onOpenSettings ? { onOpenSettings } : {})} />}
    </section>
  )
}
