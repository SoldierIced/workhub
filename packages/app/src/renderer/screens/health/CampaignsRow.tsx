import { Fragment, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Megaphone } from 'lucide-react'
import type { MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { Button } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { CAMPAIGN_TYPE } from '../../lib/metricCauses'
import { dayLabel, metricDayStats, type DayStats } from '../../lib/metricsInsight'
import { formatMetricChange, formatMetricValue } from '../../lib/metricsUi'
import { CampaignDetailPanel } from './CampaignDetailPanel'

export interface CampaignsRowProps {
  profileId: string
  view: MetricViewInfo
  /** Every metric of the file. */
  rows: readonly MetricRow[]
  /** The view's lead metric: what each campaign's day is compared on. */
  lead?: MetricRow
  /** The day in course (`YYYY-MM-DD`). */
  today: string
  /** The profile's metrics file reads a campaign tool. */
  hasCampaignSource: boolean
  /** Opens Settings on a tab (`healthMoengage` picks campaigns). */
  onOpenSettings?: (tab?: string) => void
}

/** Campaigns listed; the rest are counted. */
export const CAMPAIGNS_MAX = 6

/** The campaign metrics of a view: its metrics and markers whose query is a MoEngage campaign, once each, in the file's order. */
export function viewCampaigns(view: Pick<MetricViewInfo, 'metrics' | 'markers'>, rows: readonly MetricRow[]): MetricRow[] {
  const ids = new Set([...view.metrics, ...(view.markers ?? [])])
  return rows.filter((r) => ids.has(r.id) && r.type === CAMPAIGN_TYPE)
}

/**
 * The newest stored day with a value above 0, and that value. With `before` (the day in course),
 * only complete days count: a day still running would be compared with whole days.
 */
export function lastWentOut(row: Pick<MetricRow, 'days'>, before?: string): { day: string; value: number } | undefined {
  for (let i = row.days.length - 1; i >= 0; i--) {
    const d = row.days[i]!
    if (before !== undefined && d.day >= before) continue
    if (d.value > 0) return d
  }
  return undefined
}

/** The campaigns of a view: when each last went out and how the view's lead metric did that day. */
export function CampaignsRow({ profileId, view, rows, lead, today, hasCampaignSource, onOpenSettings }: CampaignsRowProps) {
  const { t, locale, formatDate } = useI18n()
  const campaigns = viewCampaigns(view, rows)
  // The campaigns whose detail is open, each until it is closed. They belong to the view they were
  // opened in: another view or profile with a metric of the same id starts closed (opening reads the source).
  const scope = `${profileId}|${view.id}`
  const [opened, setOpened] = useState<{ scope: string; ids: readonly string[] }>({ scope, ids: [] })
  // Only campaigns listed now: one that left the table and comes back starts closed.
  const listed = new Set(campaigns.slice(0, CAMPAIGNS_MAX).map((c) => c.id))
  const open = opened.scope === scope ? opened.ids.filter((id) => listed.has(id)) : []
  // From the state as it is when the click is handled, so two clicks in a row both count.
  const toggle = (id: string): void =>
    setOpened((was) => {
      const ids = was.scope === scope ? was.ids.filter((x) => listed.has(x)) : []
      return { scope, ids: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] }
    })
  // Forgotten as soon as it leaves, not at the next click: coming back must not read the source by itself.
  const gone = opened.scope !== scope || opened.ids.length !== open.length
  useEffect(() => {
    if (gone) setOpened({ scope, ids: open })
  })
  if (campaigns.length === 0) {
    if (!hasCampaignSource) return null
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted" data-testid="campaigns-empty">
        <Megaphone className="size-3.5 shrink-0 text-subtle" aria-hidden />
        <span>{t('metrics.campaigns.noneInView')}</span>
        {onOpenSettings && (
          <Button size="sm" variant="ghost" onClick={() => onOpenSettings('healthMoengage')} data-testid="campaigns-pick">
            {t('metrics.campaigns.pick')}
          </Button>
        )}
      </div>
    )
  }
  const shown = campaigns.slice(0, CAMPAIGNS_MAX)
  const more = campaigns.length - shown.length
  const th = 'pb-1.5 pl-4 text-right text-[11.5px] font-medium text-subtle'
  const leadCell = (stats: DayStats) => {
    if (!lead || stats.value === undefined) return <span className="text-subtle">{t('metrics.campaigns.noLead')}</span>
    const bad = !!stats.change && (lead.direction === 'upIsBad' ? stats.change.value > 0 : stats.change.value < 0)
    return (
      <>
        <span className="font-semibold text-text">{formatMetricValue(stats.value, lead.kind, locale)}</span>
        {stats.change && <span className={cn('ml-2', bad ? 'text-danger' : 'text-muted')}>{formatMetricChange(stats.change, locale)}</span>}
      </>
    )
  }
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-[12px] border border-border bg-surface px-5 py-4" data-testid="campaigns-row" aria-labelledby="campaigns-title">
      <header className="flex items-center gap-2">
        <h3 id="campaigns-title" className="text-[15px] font-semibold text-text">
          {t('metrics.campaigns.section')}
        </h3>
      </header>
      <table className="w-full min-w-0 border-collapse text-[12.5px]" aria-label={t('metrics.campaigns.caption')}>
        <thead>
          <tr className="text-left">
            <th scope="col" className="w-[34%] pb-1.5 text-[11.5px] font-medium text-subtle">
              {t('metrics.campaigns.col.campaign')}
            </th>
            <th scope="col" className="w-[26%] pb-1.5 pl-4 text-[11.5px] font-medium text-subtle">
              {t('metrics.campaigns.col.last')}
            </th>
            <th scope="col" className={th}>
              {t('metrics.campaigns.col.value')}
            </th>
            {lead && (
              <th scope="col" className={cn(th, 'max-w-[16rem] truncate')} title={t('metrics.campaigns.lead', { metric: lead.label })}>
                {t('metrics.campaigns.lead', { metric: lead.label })}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {shown.map((c) => {
            const last = lastWentOut(c, today)
            const shownDetail = open.includes(c.id)
            const panelId = `campaign-detail-${c.id}`
            return (
              <Fragment key={c.id}>
                <tr className="border-t border-border" data-testid="campaign-row" data-metric={c.id}>
                  <td className="max-w-0 py-2 pr-3 text-text">
                    <button
                      type="button"
                      className="flex w-full min-w-0 items-center gap-1.5 rounded-sm text-left hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                      aria-expanded={shownDetail}
                      {...(shownDetail ? { 'aria-controls': panelId } : {})}
                      title={t(shownDetail ? 'metrics.campaign.close' : 'metrics.campaign.open', { campaign: c.label })}
                      onClick={() => toggle(c.id)}
                      data-testid="campaign-toggle"
                    >
                      {shownDetail ? <ChevronDown className="size-3.5 shrink-0 text-subtle" aria-hidden /> : <ChevronRight className="size-3.5 shrink-0 text-subtle" aria-hidden />}
                      <span className="min-w-0 truncate">{c.label}</span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap py-2 pl-4 text-muted">{last ? dayLabel(last.day, formatDate) : <span className="text-subtle">{t('metrics.campaigns.never')}</span>}</td>
                  <td className="whitespace-nowrap py-2 pl-4 text-right tabular-nums text-text">{last ? formatMetricValue(last.value, c.kind, locale) : ''}</td>
                  {lead && <td className="whitespace-nowrap py-2 pl-4 text-right tabular-nums">{last ? leadCell(metricDayStats(lead, last.day)) : ''}</td>}
                </tr>
                {shownDetail && (
                  <tr data-testid="campaign-detail-row">
                    <td id={panelId} colSpan={lead ? 4 : 3} className="pb-4 pl-5 pt-1">
                      <CampaignDetailPanel profileId={profileId} metricId={c.id} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      {more > 0 && (
        <p className="text-xs text-muted" data-testid="campaigns-more">
          {t(more === 1 ? 'metrics.campaigns.andMore.one' : 'metrics.campaigns.andMore.other', { count: more })}
        </p>
      )}
    </section>
  )
}
