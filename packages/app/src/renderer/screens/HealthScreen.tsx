import { Activity, ListChecks, RotateCcw, Sparkles, Star } from 'lucide-react'
import { Tabs as RTabs } from 'radix-ui'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { folderForEvent, folderForPod, folderName, matchFolder, moduleScreens, pruneSelection, selectableItems, toggleItem, workloadName, type HealthItemId, type Profile } from '@workhub/core'
import type { HealthEnvironmentView, HealthState } from '@shared/health-api'
import { Button, IconButton, Spinner, StateDot } from '../components/atoms'
import { EmptyState, PageFrame, PageHeader, SegmentedControl, useToast } from '../components/molecules'
import { useHealth } from '../healthStore'
import { useMetrics } from '../metricsStore'
import { useI18n } from '../i18n/I18nProvider'
import type { MessageKey } from '../i18n/translate'
import { cn } from '../lib/cn'
import { HEALTH_LABEL, HEALTH_TONE } from '../lib/health'
import { healthHeaderStatus } from '../lib/healthHeader'
import { errorText } from '../lib/errorText'
import { investigateRow, investigateTogether, type HealthRow, type Investigation } from '../lib/healthInvestigate'
import { EnvironmentPanel } from './health/EnvironmentPanel'
import { HealthRefresh, HealthStatus } from './health/HealthHeader'
import { HealthTabs } from './health/HealthTabs'
import { HealthRowsProvider, type HealthRowActions } from './health/HealthRows'
import { MetricAlertsPanel } from './health/MetricAlertsPanel'
import { MetricsPanel } from './health/MetricsPanel'
import { PeoplePanel, type PersonRequest } from './health/PeoplePanel'
import { useMetricAlerts, useMetricAlertsOpen } from '../metricAlertsStore'
import { openAlerts } from '../lib/metricAlerts'
import { boardServices, favoriteServices, healthFavoriteKey, toggleKey } from '../lib/healthBoard'
import { healthTabShown, type HealthTab } from '../lib/metricsPrefs'
import { readPrefs, rememberHealthTab, setPrefs, usePrefs } from '../lib/prefs'
import { currentPromptOverrides } from '../lib/promptText'

const STATUS_COPY: Partial<Record<HealthState, { title: MessageKey; hint: MessageKey }>> = {
  moduleOff: { title: 'health.status.moduleOff.title', hint: 'health.status.moduleOff.hint' },
  noConnection: { title: 'health.status.noConnection.title', hint: 'health.status.noConnection.hint' },
  incomplete: { title: 'health.status.incomplete.title', hint: 'health.status.incomplete.hint' },
  noEnvironments: { title: 'health.status.noEnvironments.title', hint: 'health.status.noEnvironments.hint' },
  unsupported: { title: 'health.status.unsupported.title', hint: 'health.status.unsupported.hint' }
}

export interface HealthScreenProps {
  profile: Profile | undefined
  /**
   * The profile's folders expanded into the folders inside them (the sidebar's list, which honours
   * "Only git repos"), so a service finds its repository; the profile's own folders while unknown.
   */
  projectFolders?: readonly string[]
  onOpenSettings: (tab?: string) => void
  /** Opens the Flow maps screen on this map. */
  onOpenFlowMap?: (id: string) => void
  /** Opens a new Claude session in `folder` (the profile's first one when undefined) with the draft in its composer; it is never sent. */
  onInvestigate: (draft: string, folder: string | undefined) => Promise<void> | void
}

/** The service a row is about and the folder its session opens in, before any detail is read. */
function rowTarget(row: HealthRow, folders: string[]): { name: string; folder?: string } {
  switch (row.kind) {
    case 'errors':
      return { name: row.entry.service, folder: matchFolder(folders, row.entry.service) }
    case 'silent':
      return { name: row.service.service, folder: matchFolder(folders, row.service.service) }
    case 'pod':
      return { name: workloadName(row.pod.pod), folder: folderForPod(folders, row.pod.pod) }
    case 'event':
      return { name: row.event.object ? workloadName(row.event.object) : row.event.reason, folder: folderForEvent(folders, row.event) }
    case 'flow':
      return { name: row.tx.service, folder: matchFolder(folders, row.tx.service) }
  }
}

/** Health (⌘8): the environments of the active profile, each with its verdict and the signals behind it. */
export function HealthScreen({ profile, projectFolders, onOpenSettings, onOpenFlowMap, onInvestigate }: HealthScreenProps) {
  const { t, tn, locale } = useI18n()
  const toast = useToast()
  const enabled = Boolean(profile && moduleScreens(profile.modules).includes('health'))
  const { view, loading, error, refresh } = useHealth(profile?.id, enabled)
  // Environments (the live read), Alerts (the metric alert engine), Metrics or People: the tab last
  // looked at in this profile; a clicked alert notification opens Alerts.
  const prefs = usePrefs()
  // With the module off there are no tabs: the screen stays on the one that says so.
  const tab = healthTabShown(prefs.healthTab, profile?.id, enabled)
  const profileId = profile?.id
  const setTab = useCallback((next: HealthTab) => (profileId ? rememberHealthTab(profileId, next) : undefined), [profileId])
  // A person asked for from a day's chips: the People tab opens with this id and searches it.
  const [personRequest, setPersonRequest] = useState<PersonRequest | null>(null)
  const lookupPerson = useCallback((id: string) => {
    setPersonRequest((r) => ({ id, nonce: (r?.nonce ?? 0) + 1 }))
    setTab('people')
  }, [setTab])
  useMetricAlertsOpen(profile?.id, useCallback(() => setTab('alerts'), [setTab]))
  const alerts = useMetricAlerts(enabled ? profile?.id : null)
  const alertsView = alerts.view
  // Metrics are read while their tab is open; the header shows their age and refreshes them.
  const metrics = useMetrics(enabled && tab === 'metrics' ? profile?.id : null)
  const openCount = openAlerts(alertsView?.alerts ?? []).length
  const [selected, setSelected] = useState<string | null>(null)
  const environments = enabled ? (view?.environments ?? []) : []
  const current = environments.find((e) => e.id === selected) ?? environments[0]
  useEffect(() => {
    if (selected && !environments.some((e) => e.id === selected)) setSelected(null)
  }, [selected, environments])

  // The board: starred services (per profile, in prefs) first, then the rest of the environment's services.
  const favoriteNames = useMemo(() => favoriteServices(prefs.favoriteHealthServices, profile?.id ?? ''), [prefs.favoriteHealthServices, profile?.id])
  const favoriteSet = useMemo(() => new Set(favoriteNames), [favoriteNames])
  const services = useMemo(() => (current ? boardServices(current, favoriteNames, alertsView?.alerts ?? []) : []), [current, favoriteNames, alertsView])
  const favoriteCount = services.filter((x) => favoriteSet.has(x.name)).length
  const toggleFavorite = (service: string) => {
    if (profile) setPrefs({ favoriteHealthServices: toggleKey(readPrefs().favoriteHealthServices, healthFavoriteKey(profile.id, service)) })
  }

  // Selection mode: rows of every list can be picked and investigated together in one session.
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<HealthItemId>>(new Set())
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const selectable = useMemo(() => (current ? selectableItems(current.snapshot) : []), [current])
  const finish = () => {
    setSelecting(false)
    setPicked(new Set())
  }
  // A selection only means something in the environment it was made in.
  useEffect(() => finish(), [current?.id])
  // A row a refresh dropped cannot stay selected.
  useEffect(() => setPicked((p) => pruneSelection(p, selectable)), [selectable])
  useEffect(() => {
    if (!selecting) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selecting])

  const folders = projectFolders?.length ? [...projectFolders] : (profile?.folders ?? [])
  const open = async (key: string, prepare: () => Promise<Investigation | null>) => {
    if (busyKey) return
    setBusyKey(key)
    try {
      const investigation = await prepare()
      if (investigation) await onInvestigate(investigation.draft, investigation.folder)
      return investigation
    } catch (e) {
      toast(t('health.investigate.failed', { message: errorText(e) }), 'danger')
      return null
    } finally {
      setBusyKey(null)
    }
  }
  const deps = (env: HealthEnvironmentView) => ({
    locale,
    overrides: currentPromptOverrides(),
    folders,
    profileName: profile?.name ?? '',
    env,
    details: (request: Parameters<typeof window.hub.health.details>[2]) => window.hub.health.details(profile?.id ?? null, env.id, request)
  })
  const actions: HealthRowActions | null = current
    ? {
        profileId: profile?.id ?? null,
        environmentId: current.id,
        selecting,
        isSelected: (id) => picked.has(id),
        toggle: (id) => setPicked((p) => toggleItem(p, id)),
        busyKey,
        investigate: (key, row) => void open(key, () => investigateRow(row, deps(current))),
        folderHelp: (row) => {
          const target = rowTarget(row, folders)
          if (target.folder) return t('health.investigate.inFolder', { folder: folderName(target.folder) })
          return t('health.investigate.noFolder', { name: target.name, fallback: folders[0] ? folderName(folders[0]) : t('health.investigate.defaultFolder') })
        }
      }
    : null
  const investigateSelection = async () => {
    if (!current) return
    const done = await open('together', () => investigateTogether(picked, current.snapshot, deps(current)))
    if (done) finish()
  }

  // Without the module (or the profile) nothing is asked for: say so instead of waiting forever.
  const copy = enabled ? (view ? STATUS_COPY[view.state] : undefined) : STATUS_COPY.moduleOff
  // The one status-and-refresh cluster at the right of the tabs speaks of the open tab's data.
  const status = healthHeaderStatus({
    tab,
    healthDemo: view?.state === 'demo',
    ...(view?.updatedAt !== undefined ? { healthUpdatedAt: view.updatedAt } : {}),
    hasEnvironments: environments.length > 0,
    ...(metrics.view ? { metricsDemo: metrics.view.demo, ...(metrics.view.updatedAt !== undefined ? { metricsUpdatedAt: metrics.view.updatedAt } : {}) } : {}),
    ...(alertsView?.updatedAt !== undefined ? { alertsUpdatedAt: alertsView.updatedAt } : {})
  })
  const refreshOf = { health: { run: refresh, busy: loading }, alerts: { run: alerts.refresh, busy: alerts.loading }, metrics: { run: metrics.refresh, busy: metrics.loading }, none: { run: undefined, busy: false } }[status.refresh]
  const tabs = enabled ? profile : undefined
  const header = (
    <PageHeader
      title={t('nav.health')}
      titleSlot={tabs !== undefined ? <HealthTabs openAlerts={openCount} /> : undefined}
      status={tabs !== undefined ? <HealthStatus status={status} /> : undefined}
      refresh={tabs !== undefined ? <HealthRefresh status={status} busy={refreshOf.busy} onRefresh={refreshOf.run} /> : undefined}
      testId="health-header"
    />
  )
  // Every panel starts with its own controls: the panel itself takes no Tab stop (Radix gives it one).
  const panelClass = 'flex min-w-0 flex-col gap-4'
  const environmentsBody = (
    <>

      {error && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3">
          <p className="min-w-0 flex-1 break-words text-sm text-danger">{t('health.loadFailed', { message: error })}</p>
          <Button size="sm" icon={loading ? <Spinner /> : <RotateCcw className="size-3.5" aria-hidden />} disabled={loading} onClick={() => void refresh()}>
            {t('health.retry')}
          </Button>
        </div>
      )}

      {enabled && !view && !error && (
        <p className="flex items-center gap-2 py-10 text-sm text-muted" role="status">
          <Spinner /> {t('health.loading')}
        </p>
      )}

      {copy && (
        <EmptyState
          icon={<Activity className="size-6" aria-hidden />}
          title={t(copy.title)}
          description={t(copy.hint)}
          action={
            // A missing or unusable Elasticsearch connection is fixed on the Elastic page; anything else on General.
            <Button variant="primary" onClick={() => onOpenSettings(enabled && view && ['noConnection', 'incomplete', 'unsupported'].includes(view.state) ? 'healthElastic' : 'health')}>
              {t('health.openSettings')}
            </Button>
          }
        />
      )}

      {current && (
        <>
          <div className="flex flex-wrap items-center gap-2" data-testid="health-toolbar">
            <SegmentedControl
              label={t('health.environments')}
              value={current.id}
              onChange={setSelected}
              testId="health-environments"
              options={environments.map((e) => ({
                value: e.id,
                label: e.name,
                // The dot is the state at a glance; its word is the tooltip, and part of the radio's name for a screen reader.
                icon: (
                  <>
                    <StateDot tone={HEALTH_TONE[e.snapshot.state]} />
                    <span className="sr-only">{t(HEALTH_LABEL[e.snapshot.state])}</span>
                  </>
                ),
                tooltip: t(HEALTH_LABEL[e.snapshot.state])
              }))}
            />
            <span className="ml-1.5 min-w-0 truncate text-xs text-subtle" data-testid="health-summary">
              {[tn('health.board.services', services.length), tn('health.board.favoriteCount', favoriteCount), t('health.board.window', { hours: current.errorWindowHours })].join(' · ')}
            </span>
            <span className="flex-1" />
            {selecting ? (
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="ghost" disabled={picked.size === selectable.length} onClick={() => setPicked(new Set(selectable))}>
                  {t('health.selectAll')}
                </Button>
                <Button size="sm" variant="ghost" disabled={picked.size === 0} onClick={() => setPicked(new Set())}>
                  {t('health.clearSelection')}
                </Button>
                <Button size="sm" title={t('health.done.hint')} onClick={finish}>
                  {t('health.done')}
                </Button>
              </div>
            ) : (
              <IconButton size="sm" label={t('health.select')} hint={<span className="text-subtle">{t('health.select.hint')}</span>} icon={<ListChecks className="size-3.5" aria-hidden />} disabled={selectable.length === 0} onClick={() => setSelecting(true)} />
            )}
            <button
              type="button"
              aria-pressed={prefs.healthFavoritesOnly}
              onClick={() => setPrefs({ healthFavoritesOnly: !prefs.healthFavoritesOnly })}
              className={cn(
                'inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-xs whitespace-nowrap text-text transition-colors',
                prefs.healthFavoritesOnly ? 'border-accent bg-accent-soft' : 'border-border-strong hover:bg-surface-hover'
              )}
            >
              <Star className="size-3 fill-current" aria-hidden />
              {t('health.board.onlyFavorites')}
            </button>
          </div>
          <HealthRowsProvider value={actions}>
            <EnvironmentPanel
              key={current.id}
              env={current}
              services={services}
              favorites={favoriteSet}
              onFavorite={toggleFavorite}
              onlyFavorites={prefs.healthFavoritesOnly}
              onRetry={() => void refresh()}
              retrying={loading}
            />
          </HealthRowsProvider>
          {picked.size > 0 && (
            <div role="region" aria-label={t('health.investigateTogether')} className="sticky bottom-3 z-10 mx-auto flex w-full max-w-xl items-center gap-3 rounded-xl border border-border bg-surface-raised px-4 py-2.5 shadow-lg">
              <span className="text-sm font-semibold tabular-nums">{tn('health.selected', picked.size)}</span>
              <span className="flex-1" />
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>
                {t('health.clearSelection')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busyKey !== null}
                title={t('health.investigateTogether.hint')}
                icon={busyKey === 'together' ? <Spinner /> : <Sparkles className="size-3.5" aria-hidden />}
                onClick={() => void investigateSelection()}
              >
                {busyKey === 'together' ? t('health.preparing') : t('health.investigateTogether')}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  )
  if (tabs === undefined) {
    return (
      <PageFrame>
        {header}
        {environmentsBody}
      </PageFrame>
    )
  }
  return (
    <PageFrame>
      {/* The tabs live in the header and their panels under it: one Root around both. */}
      <RTabs.Root value={tab} onValueChange={(v) => setTab(v as HealthTab)} className="contents">
        {header}
        <RTabs.Content value="environments" tabIndex={-1} className={panelClass}>
          {environmentsBody}
        </RTabs.Content>
        <RTabs.Content value="alerts" tabIndex={-1} className={panelClass}>
          <MetricAlertsPanel profileId={tabs.id} />
        </RTabs.Content>
        <RTabs.Content value="metrics" tabIndex={-1} className={panelClass}>
          <MetricsPanel key={tabs.id} profileId={tabs.id} metrics={metrics} onOpenSettings={onOpenSettings} onOpenAlerts={() => setTab('alerts')} onInvestigate={(draft) => onInvestigate(draft, undefined)} onLookupPerson={lookupPerson} onOpenFlowMap={onOpenFlowMap} />
        </RTabs.Content>
        <RTabs.Content value="people" tabIndex={-1} className={panelClass}>
          <PeoplePanel key={tabs.id} profileId={tabs.id} request={personRequest} onConsumed={() => setPersonRequest(null)} onOpenSettings={onOpenSettings} onInvestigate={(draft) => onInvestigate(draft, undefined)} />
        </RTabs.Content>
      </RTabs.Root>
    </PageFrame>
  )
}
