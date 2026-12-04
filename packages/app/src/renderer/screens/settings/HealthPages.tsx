import { useEffect, useState, type ReactNode } from 'react'
import { DEFAULT_HEALTH_REFRESH_MINUTES, type Profile } from '@workhub/core'
import type { ConfigSnapshot } from '@shared/api'
import type { MetricsView } from '@shared/metrics-api'
import { Button } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { campaignConnections } from '../../lib/campaignPicker'
import { cn } from '../../lib/cn'
import { HealthKindsGroup, MetricsGroup, QuietHoursGroup } from '../AlertsSettings'
import { HealthSettings } from '../HealthSettings'
import { CampaignPicker } from './CampaignPicker'
import { groupBySource, SOURCE_PROVIDER, type MetricSourceId, type SourceContent } from './health-sources'
import { InstallSkillDialog } from './InstallSkillDialog'
import { MetricsFileSettings, MetricsListTable, MetricsNeedHealth } from './MetricsFileSettings'
import type { Run } from './run'
import { HEALTH_PAGES, HEALTH_PAGE_LABEL, type HealthPage } from './sections'
import { SettingsGroup } from './SettingsLayout'
import { SourceConnections } from './SourceConnections'
import { useMetricsView } from './useMetricsView'

const withHealth = (p: Profile, patch: Partial<NonNullable<Profile['health']>>): Profile => ({ ...p, health: { refreshMinutes: DEFAULT_HEALTH_REFRESH_MINUTES, environments: [], ...p.health, ...patch } })

export interface HealthPagesProps {
  snap: ConfigSnapshot
  run: Run
  profile: Profile
  editable: boolean
  page: HealthPage
  onPage: (page: HealthPage) => void
  /** A "Fix" asked for the Health connection's secret (the Elastic page). */
  focusSecret?: boolean
  /** Saves a change to this profile, read fresh. */
  saveProfile: (change: (p: Profile) => Profile) => void
}

/**
 * Settings → Profiles › a profile › Screens › Health: one page per concern, switched by the tabs
 * here or by Health's entries in the navigation. General holds what is not tied to one source (the
 * environments, how often Health reads, the alerts); Elastic, Mixpanel and MoEngage each hold that
 * source's connections, the metrics of the file that read from it and how to add more; Metrics file
 * holds the file itself. A page keeps its drafts once seen: switching pages never loses them.
 */
export function HealthPages({ snap, run, profile, editable, page, onPage, focusSecret, saveProfile }: HealthPagesProps) {
  const { t } = useI18n()
  const [seen, setSeen] = useState<ReadonlySet<HealthPage>>(() => new Set([page]))
  useEffect(() => setSeen((s) => (s.has(page) ? s : new Set([...s, page]))), [page])
  const { view, error } = useMetricsView(profile.id)
  const grouped = groupBySource(view)
  const show = (id: HealthPage, body: () => ReactNode) =>
    seen.has(id) && (
      <div key={id} role="tabpanel" aria-labelledby={`health-page-tab-${id}`} hidden={page !== id} className="flex flex-col gap-6" data-testid={`health-page-${id}`}>
        {body()}
      </div>
    )
  const source = (id: MetricSourceId, connections: ReactNode, extra?: ReactNode) => (
    <SourcePage key={id} source={id} profile={profile} content={grouped.sources[id]} view={view} error={error} connections={connections} extra={extra} />
  )
  return (
    <div className="flex flex-col gap-5" data-testid="health-pages">
      <div role="tablist" aria-label={t('healthPages.label')} className="flex flex-wrap gap-1 border-b border-border" data-testid="health-page-tabs">
        {HEALTH_PAGES.map((id) => (
          <button
            key={id}
            id={`health-page-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={page === id}
            onClick={() => onPage(id)}
            data-testid={`health-page-tab-${id}`}
            className={cn('relative h-9 border-b-2 px-3 text-base transition-colors', page === id ? 'border-accent font-medium text-text' : 'border-transparent text-muted hover:text-text')}
          >
            {t(HEALTH_PAGE_LABEL[id])}
          </button>
        ))}
      </div>
      {show('general', () => (
        <>
          <HealthSettings snap={snap} run={run} profileId={profile.id} part="general" />
          <HealthKindsGroup profile={profile} editable={editable} save={(alerts) => saveProfile((p) => withHealth(p, { alerts }))} />
          <MetricsGroup profile={profile} editable={editable} save={(alertRules) => saveProfile((p) => withHealth(p, { alertRules }))} />
          <QuietHoursGroup profile={profile} editable={editable} save={(quietHours) => saveProfile((p) => ({ ...p, alerts: { ...p.alerts, quietHours } }))} />
        </>
      ))}
      {show('elastic', () => source('elastic', <HealthSettings snap={snap} run={run} focusSecret={focusSecret} profileId={profile.id} part="connection" />))}
      {show('mixpanel', () =>
        source('mixpanel', <SourceConnections snap={snap} run={run} kind="metrics" provider={SOURCE_PROVIDER.mixpanel} addLabel="settingsConnections.add.mixpanel" emptyLabel="healthPages.mixpanel.noConnections" />)
      )}
      {show('moengage', () =>
        source(
          'moengage',
          <SourceConnections snap={snap} run={run} kind="metrics" provider={SOURCE_PROVIDER.moengage} addLabel="settingsConnections.add.moengage" emptyLabel="healthPages.moengage.noConnections" />,
          <CampaignPicker connections={campaignConnections(snap.config.connections, view)} />
        )
      )}
      {show('file', () => <MetricsFileSettings profile={profile} editable={editable} connections={snap.config.connections} />)}
    </div>
  )
}

const TITLES: Record<MetricSourceId, { connections: MessageKey; metrics: MessageKey; metricsHint: MessageKey; none: MessageKey; add: MessageKey }> = {
  elastic: { connections: 'healthPages.elastic.connections', metrics: 'healthPages.elastic.metrics', metricsHint: 'healthPages.elastic.metricsHint', none: 'healthPages.elastic.noMetrics', add: 'healthPages.elastic.add' },
  mixpanel: { connections: 'healthPages.mixpanel.connections', metrics: 'healthPages.mixpanel.metrics', metricsHint: 'healthPages.mixpanel.metricsHint', none: 'healthPages.mixpanel.noMetrics', add: 'healthPages.mixpanel.add' },
  moengage: { connections: 'healthPages.moengage.connections', metrics: 'healthPages.moengage.metrics', metricsHint: 'healthPages.moengage.metricsHint', none: 'healthPages.moengage.noMetrics', add: 'healthPages.moengage.add' }
}

/** What a source's page says while the file is read, or fails to be. */
function metricsStatus(view: MetricsView | null, error: string | undefined, t: (key: MessageKey, params?: Record<string, string | number>) => string): string | null {
  if (error) return t('metrics.settings.loadFailed', { message: error })
  if (!view) return t('metrics.settings.loading')
  if (!view.hasDocument) return t('healthPages.noFile')
  return null
}

/**
 * One metric source's page, in this order: its connections (the forms to add and edit them), what
 * the profile's metrics file reads from it (its metrics with their row errors, plus its log sources
 * or its `users` entries) and how to add more.
 */
export function SourcePage({ source, profile, content, view, error, connections, extra }: { source: MetricSourceId; profile: Profile; content: SourceContent; view: MetricsView | null; error: string | undefined; connections: ReactNode; extra?: ReactNode }) {
  const { t } = useI18n()
  const text = TITLES[source]
  const status = metricsStatus(view, error, t)
  return (
    <>
      <MetricsNeedHealth profile={profile} />
      <section className="flex flex-col gap-2" data-testid={`source-${source}-connections`}>
        <h2 className="px-1 text-md font-semibold">{t(text.connections)}</h2>
        {connections}
      </section>
      <SettingsGroup title={t(text.metrics)} footnote={t(text.metricsHint)}>
        {status ? (
          <p className="py-3 text-sm text-muted" data-testid="source-metrics-status">
            {status}
          </p>
        ) : content.metrics.length > 0 ? (
          <MetricsListTable metrics={content.metrics} />
        ) : (
          <p className="py-3 text-sm text-muted" data-testid="source-metrics-empty">
            {t(text.none)}
          </p>
        )}
      </SettingsGroup>
      {content.logs.length > 0 && (
        <SettingsGroup title={t('healthPages.logs')} footnote={t('healthPages.logsHint')}>
          <ul className="flex flex-col divide-y divide-border py-1" data-testid="source-logs">
            {content.logs.map((l) => (
              <li key={l.id} className="py-2">
                <span className="block text-sm">{l.label}</span>
                <span className="block font-mono text-xs text-subtle">{l.id}</span>
              </li>
            ))}
          </ul>
        </SettingsGroup>
      )}
      {content.users.length > 0 && (
        <SettingsGroup title={t('healthPages.users')} footnote={t('healthPages.usersHint')}>
          <ul className="flex flex-col divide-y divide-border py-1" data-testid="source-users">
            {content.users.map((u) => (
              <li key={u.id} className="py-2">
                <span className="block text-sm">{u.label}</span>
                <span className="block font-mono text-xs text-subtle">{u.id}</span>
              </li>
            ))}
          </ul>
        </SettingsGroup>
      )}
      {extra}
      <AddMetricsHint source={source} />
    </>
  )
}

/** How to put metrics on a source's page: import the file (its page), or ask an agent that has the workhub-metrics skill. */
function AddMetricsHint({ source }: { source: MetricSourceId }) {
  const { t } = useI18n()
  const [skill, setSkill] = useState(false)
  return (
    <div className="flex flex-col gap-2 rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted" data-testid="source-add-hint">
      <p>{t(TITLES[source].add)}</p>
      <div>
        <Button size="sm" onClick={() => setSkill(true)} data-testid="source-skill">
          {t('healthPages.skill')}
        </Button>
      </div>
      <InstallSkillDialog skill={skill ? 'workhub-metrics' : null} screen={t('module.health')} onClose={() => setSkill(false)} />
    </div>
  )
}
