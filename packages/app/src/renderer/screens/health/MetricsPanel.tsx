import { BarChart3, ExternalLink, LayoutGrid, List, Route, RotateCcw, Star } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { metricDefinitionId, type MetricAlert } from '@workhub/core'
import type { MetricRow, MetricsView } from '@shared/metrics-api'
import { Badge, Button, Spinner } from '../../components/atoms'
import { EmptyState, RefreshButton } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { openAlerts } from '../../lib/metricAlerts'
import { askDraftFor } from '../../lib/metricAsk'
import { metricsViewKey } from '../../lib/metricsPrefs'
import { metricToday } from '../../lib/metricsUi'
import { hasViews, linkHost, metricsOfView, pickMetricView, toggleViewFavorite, viewFavoritesPref } from '../../lib/metricsViews'
import { rememberCardOrder, setPrefs, usePrefs } from '../../lib/prefs'
import { relativeTime } from '../../lib/pullRequests'
import { localDay } from '@workhub/core'
import { useMetricAlerts } from '../../metricAlertsStore'
import { useMetrics } from '../../metricsStore'
import { MetricDayPanel } from './MetricDayPanel'
import { MetricGrid } from './MetricGrid'
import { MetricList } from './MetricList'
import { MetricViewPicker } from './MetricViewPicker'
import { ViewDashboard } from './ViewDashboard'

export type MetricsLayout = 'cards' | 'list'

/** Health → Metrics: the profile's metrics file read from its sources, as cells with a small chart each (a click opens one in place) or as a table; each says when it was read and why it could not be. */
export function MetricsPanel({ profileId, onOpenSettings, onOpenAlerts, onInvestigate, onLookupPerson, onOpenFlowMap }: { profileId: string; onOpenSettings?: (tab?: string) => void; onOpenAlerts?: () => void; onInvestigate?: (draft: string) => void; onLookupPerson?: (id: string) => void; onOpenFlowMap?: (id: string) => void }) {
  const { t } = useI18n()
  const { view, loading, error, refresh } = useMetrics(profileId)
  const prefs = usePrefs()
  // The day looked into: one metric of the file and a calendar day. The panel closes when its metric leaves the file.
  const [looking, setLooking] = useState<{ id: string; day: string } | null>(null)
  const lookRow = view?.metrics.find((m) => m.id === looking?.id)
  const lookView = view ? pickMetricView(view.views, prefs.metricsView[profileId]) : undefined
  const alerts = useMetricAlerts(profileId).view?.alerts
  const byMetric = useMemo(() => {
    const out = new Map<string, MetricAlert[]>()
    for (const a of openAlerts(alerts ?? [])) out.set(a.metric, [...(out.get(a.metric) ?? []), a])
    return out
  }, [alerts])
  const alertsOf = useCallback((id: string) => byMetric.get(metricDefinitionId(id)) ?? [], [byMetric])
  return (
    <div className="flex flex-col gap-3" data-testid="metrics-panel">
      {error && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3">
          <p className="min-w-0 flex-1 break-words text-sm text-danger">{t('metrics.panel.loadFailed', { message: error })}</p>
          <Button size="sm" icon={loading ? <Spinner /> : <RotateCcw className="size-3.5" aria-hidden />} disabled={loading} onClick={() => void refresh()}>
            {t('health.retry')}
          </Button>
        </div>
      )}
      {!view && !error ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted" role="status">
          <Spinner /> {t('metrics.panel.loading')}
        </p>
      ) : view ? (
        <MetricsTable
          view={view}
          profileId={profileId}
          loading={loading}
          onRefresh={refresh}
          onOpenSettings={onOpenSettings}
          layout={prefs.metricsLayout}
          onLayout={(metricsLayout) => setPrefs({ metricsLayout })}
          alertsOf={alertsOf}
          onOpenAlerts={onOpenAlerts}
          onLook={(row, day) => setLooking({ id: row.id, day })}
          onInvestigate={onInvestigate}
          selectedView={prefs.metricsView[profileId]}
          onView={(id) => setPrefs({ metricsView: viewPref(prefs.metricsView, profileId, id) })}
          onOpenFlowMap={onOpenFlowMap}
          favoriteViews={prefs.favoriteMetricViews[profileId] ?? []}
          onFavoriteView={(id) => setPrefs({ favoriteMetricViews: viewFavoritesPref(prefs.favoriteMetricViews, profileId, toggleViewFavorite(prefs.favoriteMetricViews[profileId] ?? [], id)) })}
        />
      ) : null}
      {view && looking && lookRow && (
        <MetricDayPanel
          profileId={profileId}
          row={lookRow}
          rows={view.metrics}
          {...(lookView ? { view: lookView } : {})}
          day={looking.day}
          onClose={() => setLooking(null)}
          onInvestigate={onInvestigate && ((draft) => (setLooking(null), onInvestigate(draft)))}
          onLookupPerson={onLookupPerson && ((id) => (setLooking(null), onLookupPerson(id)))}
        />
      )}
    </div>
  )
}

/** The profile can read a campaign tool: MoEngage is connected, or the file already has a metric or a person source of it. */
export function hasCampaignSource(view: Pick<MetricsView, 'metrics' | 'personSources' | 'campaignConnection'>): boolean {
  return view.campaignConnection === true || view.metrics.some((m) => m.provider === 'moengage') || (view.personSources ?? []).some((s) => s.provider === 'moengage')
}

/** The remembered views with this profile's choice set (or cleared for `undefined`). */
export function viewPref(all: Record<string, string>, profileId: string, id: string | undefined): Record<string, string> {
  const { [profileId]: _old, ...rest } = all
  return id === undefined ? rest : { ...rest, [profileId]: id }
}

export interface MetricsTableProps {
  view: MetricsView
  profileId: string
  loading?: boolean
  onRefresh?: () => unknown
  onOpenSettings?: (tab?: string) => void
  /** Cells with a small chart each, or one table. A table when not given. */
  layout?: MetricsLayout
  /** Shows the Cards / List switch. */
  onLayout?: (layout: MetricsLayout) => void
  /** The open alerts of a metric id of the file. */
  alertsOf?: (id: string) => readonly MetricAlert[]
  onOpenAlerts?: () => void
  /** Looks into a day of a metric: a click on its chart, or the row's button (yesterday). */
  onLook?: (row: MetricRow, day: string) => void
  /** Opens a chat with this draft in its composer ("Ask Claude" of a cell or a row). */
  onInvestigate?: (draft: string) => void
  /** The id of the chosen view of the file (all metrics when absent or not in the file). */
  selectedView?: string
  /** Shows the list of views when the file has views; `undefined` is "All metrics". */
  onView?: (id: string | undefined) => void
  /** The starred views (ids) of the profile. */
  favoriteViews?: readonly string[]
  /** Stars or unstars a view; without it the list has no stars. */
  onFavoriteView?: (id: string) => void
  /** Opens a flow map of the profile by id (a view's button). */
  onOpenFlowMap?: (id: string) => void
}

/** The view as cards or a table, or the empty state that points to Settings when the profile has no file. */
export function MetricsTable({ view, profileId, loading = false, onRefresh, onOpenSettings, layout = 'list', onLayout, alertsOf, onOpenAlerts, onLook, onInvestigate, selectedView, onView, onOpenFlowMap, favoriteViews = [], onFavoriteView }: MetricsTableProps) {
  const { t, tn, locale } = useI18n()
  const prefs = usePrefs()
  const chosen = pickMetricView(view.views, selectedView)
  const metrics = metricsOfView(view.metrics, chosen)
    if (!view.hasDocument) {
    return (
      <EmptyState
        compact
        icon={<BarChart3 className="size-5" aria-hidden />}
        title={t('metrics.panel.emptyTitle')}
        description={t('metrics.panel.emptyHint')}
        action={
          onOpenSettings && (
            <Button variant="primary" onClick={() => onOpenSettings('healthFile')}>
              {t('metrics.panel.openSettings')}
            </Button>
          )
        }
      />
    )
  }
  const orderKey = metricsViewKey(profileId, chosen?.id)
  const storedOrder = (prefs.metricsCardOrder[orderKey]?.length ?? 0) > 0
  const listed = hasViews(view) && onView
  const starLabel = chosen ? t(favoriteViews.includes(chosen.id) ? 'metrics.views.unstar' : 'metrics.views.star', { name: chosen.label }) : ''
  // The picker above already names the view and its group: the header then keeps the name for
  // screen readers only and gives its line to the description and the links.
  const viewHeader = chosen && (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid="metrics-view-header">
      {onFavoriteView && (
        <button
          type="button"
          aria-pressed={favoriteViews.includes(chosen.id)}
          aria-label={starLabel}
          title={starLabel}
          onClick={() => onFavoriteView(chosen.id)}
          className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-sm hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40', favoriteViews.includes(chosen.id) ? 'text-warning' : 'text-subtle')}
          data-testid="metrics-view-star"
        >
          <Star className={cn('size-4', favoriteViews.includes(chosen.id) && 'fill-current')} aria-hidden />
        </button>
      )}
      <h2 className={listed ? 'sr-only' : 'min-w-0 truncate text-base font-semibold'}>{chosen.label}</h2>
      {!listed && chosen.group && <span className="shrink-0 rounded-full border border-border px-1.5 text-[11px] text-muted">{chosen.group}</span>}
      {chosen.description && <p className="min-w-0 flex-1 basis-[320px] text-muted">{chosen.description}</p>}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {chosen.link && (
          <Button size="sm" variant="ghost" icon={<ExternalLink className="size-3.5" aria-hidden />} onClick={() => window.hub.openExternal(chosen.link!, profileId)} data-testid="metrics-view-link">
            {t('metrics.views.openLink', { host: linkHost(chosen.link) })}
          </Button>
        )}
        {chosen.flowMap && onOpenFlowMap && (
          <Button size="sm" variant="ghost" icon={<Route className="size-3.5" aria-hidden />} onClick={() => onOpenFlowMap(chosen.flowMap!)} data-testid="metrics-view-flowmap">
            {t('metrics.views.openFlowMap')}
          </Button>
        )}
        {chosen.logs.length > 0 && (
          <span className="text-xs text-muted" data-testid="metrics-view-logs">
            {t('metrics.views.logs', { labels: chosen.logs.map((l) => l.label).join(', ') })}
          </span>
        )}
      </div>
    </div>
  )
  const viewPicker = listed && (
    <MetricViewPicker
      views={view.views ?? []}
      rows={view.metrics}
      favorites={favoriteViews}
      onFavorite={onFavoriteView}
      opened={chosen?.id ?? null}
      onOpen={(id) => onView(id ?? undefined)}
      metricCount={view.metrics.length}
    />
  )
  return (
    <>
      <div className="flex flex-wrap items-center gap-2" data-testid="metrics-toolbar">
        <p className="min-w-0 flex-1 text-sm text-muted">{t('metrics.panel.intro')}</p>
        {view.demo && <Badge tone="info">{t('health.demo')}</Badge>}
        <span className="text-xs text-subtle" data-testid="metrics-count">
          {tn('metrics.panel.count', metrics.length)}
        </span>
        {view.updatedAt !== undefined && (
          <span className="text-xs text-subtle" data-testid="metrics-updated">
            {t('metrics.panel.updated', { time: relativeTime(view.updatedAt, Date.now(), locale) })}
          </span>
        )}
        {layout === 'cards' && storedOrder && (
          <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" aria-hidden />} title={t('metrics.cell.resetOrderHint')} onClick={() => rememberCardOrder(orderKey, null)} data-testid="metrics-reset-order">
            {t('metrics.cell.resetOrder')}
          </Button>
        )}
        {onLayout && (
          <Switch
            label={t('metrics.panel.layout')}
            value={layout}
            options={[
              { value: 'cards' as const, text: t('metrics.panel.layout.cards'), icon: <LayoutGrid className="size-3.5" aria-hidden /> },
              { value: 'list' as const, text: t('metrics.panel.layout.list'), icon: <List className="size-3.5" aria-hidden /> }
            ]}
            onChange={onLayout}
            testId="metrics-layout"
          />
        )}
        <RefreshButton variant="button" label={t('metrics.panel.refresh')} loading={loading} onRefresh={onRefresh} />
      </div>
      {view.documentErrors && view.documentErrors.length > 0 && (
        <div role="alert" className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning" data-testid="metrics-document-errors">
          <p className="font-semibold">{t('metrics.panel.documentInvalid')}</p>
          <ul className="mt-1 flex list-inside list-disc flex-col gap-0.5">
            {view.documentErrors.map((message, i) => (
              <li key={`${i}:${message}`}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      {viewPicker}
      {viewHeader}
      {metrics.length === 0 ? (
        <EmptyState compact icon={<BarChart3 className="size-5" aria-hidden />} title={t(chosen ? 'metrics.views.empty' : 'metrics.panel.emptyFile')} />
      ) : chosen ? (
        <ViewDashboard
          profileId={profileId}
          view={chosen}
          rows={view.metrics}
          layout={layout}
          hasCampaignSource={hasCampaignSource(view)}
          {...(onOpenSettings ? { onOpenSettings } : {})}
          {...(alertsOf ? { alertsOf } : {})}
          {...(onOpenAlerts ? { onOpenAlerts } : {})}
          {...(onLook ? { onLook } : {})}
          {...(onInvestigate ? { onInvestigate } : {})}
        />
      ) : (
        <AllMetrics view={view} profileId={profileId} metrics={metrics} layout={layout} alertsOf={alertsOf} onOpenAlerts={onOpenAlerts} onLook={onLook} onInvestigate={onInvestigate} />
      )}
    </>
  )
}

/** A small segmented switch, as the Alerts tab has for its layout. */
export function Switch<V extends string | number>({ label, value, options, onChange, testId }: { label: string; value: V; options: { value: V; text: string; icon?: React.ReactNode }[]; onChange: (value: V) => void; testId: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-[9px] border border-border bg-surface-raised p-0.5" data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 text-[12.5px] transition-colors', value === o.value ? 'bg-accent-soft font-semibold text-text' : 'text-muted hover:text-text')}
        >
          {o.icon}
          {o.text}
        </button>
      ))}
    </div>
  )
}

/** "All metrics" (no view chosen): the same cells, or the table, in one bordered section. Its numbers are the last complete day. */
function AllMetrics({ view, profileId, metrics, layout, alertsOf, onOpenAlerts, onLook, onInvestigate }: { view: MetricsView; profileId: string; metrics: readonly MetricRow[]; layout: MetricsLayout; alertsOf?: (id: string) => readonly MetricAlert[]; onOpenAlerts?: () => void; onLook?: (row: MetricRow, day: string) => void; onInvestigate?: (draft: string) => void }) {
  const { t, locale } = useI18n()
  const now = Date.now()
  // The newest day any metric stores (a source's zone can be a day ahead), as the view's dashboard takes it.
  const today = metrics.reduce((max, r) => (metricToday(r, now) > max ? metricToday(r, now) : max), localDay(now))
  const ask = onInvestigate && ((row: MetricRow) => onInvestigate(askDraftFor({ locale, row, rows: view.metrics, alerts: alertsOf?.(row.id).length ?? 0, today })))
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-[12px] border border-border bg-surface px-5 py-4" aria-labelledby="metrics-all-title" data-testid="metrics-all">
      <h3 id="metrics-all-title" className="text-[15px] font-semibold text-text">
        {t('metrics.views.all')}
      </h3>
      {layout === 'cards' ? (
        <MetricGrid rows={metrics} allRows={view.metrics} profileId={profileId} today={today} range="yesterday" {...(alertsOf ? { alertsOf } : {})} {...(onOpenAlerts ? { onOpenAlerts } : {})} {...(onLook ? { onLook } : {})} {...(onInvestigate ? { onInvestigate } : {})} />
      ) : (
        <MetricList rows={metrics} profileId={profileId} {...(onLook ? { onLook } : {})} {...(ask ? { onAsk: ask } : {})} />
      )}
    </section>
  )
}
