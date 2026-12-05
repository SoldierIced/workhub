// Salud (decision 3 B, one summary that scrolls): the environments, the high alerts, then the
// metrics of the view shown on Salud; each part ends in the screen with all of it («Ver las 14
// alertas ›», «Ver las 7 vistas de métricas ›»). No tabs. Read only (decision 8).
import { ChevronDown, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import type { HealthEnvironmentView } from '../../../shared/health-api'
import { Spinner } from '../../../renderer/components/atoms'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import { blindSpotText, formatMs, POD_LABEL, TREND_LABEL, visibleBlindSpots } from '../../../renderer/lib/health'
import { relativeTime } from '../../../renderer/lib/pullRequests'
import { cn } from '../../../renderer/lib/cn'
import { navigate, useConfig, useProfileId } from '../../app-context'
import { Chip } from '../../chip'
import { highAlerts, openAlerts, useHealthView, useMetricAlerts, useMetricsView, viewRows, viewsOf, type HealthData, type HealthView, type MetricAlertsView, type MetricsView } from '../../health-data'
import { alertText, cardsDay, environmentLine, metricCard, orderEnvironments, pinnedView, readPinnedView, silentTime, type Words } from '../../health-format'
import { Body, Empty, Header, IconButton, Screen } from '../../ui'
import { ProfilePicker } from '../ProfilePicker'
import { AlertRow, MetricLine, Notice, SectionHead, SeeAll } from './parts'

/** Metrics a view shows on Salud before «Ver las … vistas». */
const SUMMARY_METRICS = 6
/** High alerts Salud lists before «Ver las … alertas». */
const SUMMARY_ALERTS = 4

export function HealthScreen() {
  const w = useI18n()
  const { t, locale } = w
  const { config } = useConfig()
  const [profileId, setProfileId] = useProfileId(config)
  const health = useHealthView(profileId)
  const alerts = useMetricAlerts(profileId)
  const metrics = useMetricsView(profileId)
  const now = Date.now()
  const loading = health.loading || alerts.loading || metrics.loading
  const demo = health.data?.state === 'demo' || metrics.data?.demo === true || alerts.data?.demo === true
  const updated = Math.max(0, health.data?.updatedAt ?? 0, metrics.data?.updatedAt ?? 0, alerts.data?.updatedAt ?? 0)
  const subtitle = [demo ? t('web.health.demo') : null, updated > 0 ? t('web.health.updated', { time: relativeTime(updated, now, locale) }) : null].filter(Boolean).join(' · ')
  const off = health.data?.state === 'moduleOff' && metrics.data?.enabled === false
  const reload = () => {
    health.reload()
    alerts.reload()
    metrics.reload()
  }
  return (
    <Screen>
      <Header
        title={t('web.health.title')}
        {...(subtitle ? { subtitle } : {})}
        right={
          <>
            <IconButton aria-label={t('web.health.refresh')} onClick={reload} disabled={loading} data-testid="health-refresh">
              <RefreshCw className={cn('size-5', loading && 'animate-spin')} aria-hidden />
            </IconButton>
            <ProfilePicker config={config} value={profileId} onChange={setProfileId} />
          </>
        }
      />
      <Body className="pb-6">
        {(health.unsupported || metrics.unsupported) && <Notice tone="warning">{t('web.health.unsupported')}</Notice>}
        {off ? (
          <Empty title={t('web.health.off')} hint={t('web.health.offHint')} />
        ) : (
          <>
            <Environments view={health.data} loading={health.loading} error={health.error} unsupported={health.unsupported} w={w} />
            <AlertsPart alerts={alerts} w={w} now={now} />
            <MetricsPart profileId={profileId} data={metrics.data} loading={metrics.loading} error={metrics.error} unsupported={metrics.unsupported} w={w} now={now} />
          </>
        )}
      </Body>
    </Screen>
  )
}

function AlertsPart({ alerts, w, now }: { alerts: HealthData<MetricAlertsView>; w: Words; now: number }) {
  const { t, tn } = w
  const data = alerts.data
  const open = openAlerts(data)
  const high = highAlerts(data)
  return (
    <section data-testid="health-alerts">
      <SectionHead
        title={t('web.health.alertsTitle')}
        right={
          data?.enabled && open.length > 0
            ? t('web.health.alerts.highOf', {
                high: high.length,
                total: open.length
              })
            : undefined
        }
      />
      {!data && alerts.loading && <Spinner className="mx-auto my-3 size-5" />}
      {alerts.error && <Notice tone="danger">{t('web.health.loadFailed', { message: alerts.error })}</Notice>}
      {data && !data.enabled && <Notice>{t('web.health.alerts.off')}</Notice>}
      {data?.enabled && open.length === 0 && <Notice>{t('web.health.alerts.empty')}</Notice>}
      {data?.enabled && open.length > 0 && high.length === 0 && <Notice>{t('metricAlerts.home.noHigh')}</Notice>}
      {high.length > 0 && (
        <ul className="flex flex-col gap-2 px-4">
          {high.slice(0, SUMMARY_ALERTS).map((a) => (
            <AlertRow key={a.key} alert={a} text={alertText(a, now, w)} onClick={() => navigate({ screen: 'alert', key: a.key })} />
          ))}
        </ul>
      )}
      {open.length > 0 && (
        <SeeAll onClick={() => navigate({ screen: 'alerts' })} testId="health-see-alerts">
          {tn('web.health.alerts.seeAll', open.length)}
        </SeeAll>
      )}
    </section>
  )
}

function Environments({ view, loading, error, unsupported, w }: { view: HealthView | null; loading: boolean; error: string | null; unsupported: boolean; w: Words }) {
  const { t } = w
  if (unsupported) return null
  const envs = orderEnvironments(view?.environments ?? [])
  const ready = view?.state === 'ready' || view?.state === 'demo'
  return (
    <section data-testid="health-environments">
      <SectionHead title={t('web.health.environments')} right={ready && envs.length > 0 ? envs.length : undefined} />
      {!view && loading && <Spinner className="mx-auto my-3 size-5" />}
      {error && <Notice tone="danger">{t('web.health.loadFailed', { message: error })}</Notice>}
      {view && !ready && (
        <Notice testId="health-env-state">
          <span className="font-medium text-text">{t(`health.status.${view.state}.title` as 'health.status.moduleOff.title')}</span>
          <br />
          {view.state === 'moduleOff' ? t('web.health.offHint') : t(`health.status.${view.state}.hint` as 'health.status.moduleOff.hint')}
        </Notice>
      )}
      {ready && envs.length > 0 && (
        <ul className="flex flex-col gap-2 px-4">
          {envs.map((e) => (
            <EnvironmentCard key={e.id} env={e} w={w} />
          ))}
        </ul>
      )}
    </section>
  )
}

const DOT: Record<string, string> = {
  success: 'bg-success',
  danger: 'bg-danger',
  warning: 'bg-warning',
  neutral: 'bg-subtle',
  info: 'bg-info',
  accent: 'bg-accent'
}
/** Rows each list of an open environment shows. */
const ENV_ROWS = 5

/** One environment: its state and one line; tapping it opens what the phone has of it (the rest is on the computer). */
export function EnvironmentCard({ env, w, initiallyOpen = false }: { env: HealthEnvironmentView; w: Words; initiallyOpen?: boolean }) {
  const { t, formatNumber } = w
  const [open, setOpen] = useState(initiallyOpen)
  const line = environmentLine(env, w)
  const s = env.snapshot
  const blind = visibleBlindSpots(s.blindSpots)
  const lists: {
    title: string
    rows: { key: string; name: string; detail: string }[]
  }[] = [
    {
      title: t('web.health.env.errors'),
      rows: s.errorServices.slice(0, ENV_ROWS).map((e) => ({
        key: e.service,
        name: e.service,
        detail: `${formatNumber(e.stats.recent)} · ${t(TREND_LABEL[e.stats.state])}`
      }))
    },
    {
      title: t('web.health.env.pods'),
      rows: s.pods.slice(0, ENV_ROWS).map((p) => ({
        key: p.pod,
        name: p.pod,
        detail: t(POD_LABEL[p.kind])
      }))
    },
    {
      title: t('web.health.env.silent'),
      rows: s.silentServices
        .filter((x) => !x.isReporting)
        .slice(0, ENV_ROWS)
        .map((x) => ({
          key: x.service,
          name: x.service,
          detail: t('web.health.env.silentFor', {
            time: silentTime(x.silentMinutes, formatNumber)
          })
        }))
    },
    {
      title: t('web.health.env.slow'),
      rows: s.slow.slice(0, ENV_ROWS).map((x) => ({
        key: `${x.service} ${x.name}`,
        name: `${x.service} · ${x.name}`,
        detail: t('web.health.env.slowLine', {
          p95: formatMs(x.p95Ms),
          calls: formatNumber(x.calls)
        })
      }))
    }
  ].filter((l) => l.rows.length > 0)
  return (
    <li className="overflow-hidden rounded-xl border border-border bg-surface" data-testid="health-env" data-env={env.id} data-state={s.state}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-left active:bg-surface-hover">
        <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', DOT[line.tone])} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-md font-semibold">{env.name}</span>
            <Chip tone={line.tone}>{line.stateWord}</Chip>
          </div>
          <div className="truncate text-sm text-muted">{line.line}</div>
        </div>
        <ChevronDown className={cn('size-5 shrink-0 text-muted transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div className="border-t border-border px-3 py-2 text-sm" data-testid="health-env-detail">
          {s.stale && <p className="py-1 text-warning">{t('web.health.env.stale')}</p>}
          {blind.length > 0 && (
            <div className="py-1">
              <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{t('health.blind.title')}</h3>
              <ul className="mt-1 flex flex-col gap-0.5">
                {blind.map((b, i) => (
                  <li key={i} className="break-words">
                    {blindSpotText(b, t)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {lists.map((l) => (
            <div key={l.title} className="py-1">
              <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{l.title}</h3>
              <ul className="mt-1 flex flex-col gap-0.5">
                {l.rows.map((r) => (
                  <li key={r.key} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate">{r.name}</span>
                    <span className="shrink-0 text-muted tabular-nums">{r.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {lists.length === 0 && blind.length === 0 && <p className="py-1 text-muted">{t('web.health.env.nothing')}</p>}
          <p className="py-1 text-xs text-subtle">{t('web.health.env.detail')}</p>
        </div>
      )}
    </li>
  )
}

function MetricsPart({
  profileId,
  data,
  loading,
  error,
  unsupported,
  w,
  now
}: {
  profileId: string | null
  data: MetricsView | null
  loading: boolean
  error: string | null
  unsupported: boolean
  w: Words
  now: number
}) {
  const { t, tn } = w
  if (unsupported) return null
  const views = viewsOf(data)
  const view = profileId ? pinnedView(views, readPinnedView(profileId)) : views[0]
  const rows = data ? (view ? viewRows(data, view.id) : data.metrics) : []
  const shown = rows.slice(0, SUMMARY_METRICS)
  const day = cardsDay(rows, now, w)
  return (
    <section data-testid="health-metrics">
      <SectionHead
        title={view ? t('web.health.metricsOf', { view: view.label }) : t('web.health.viewTitle')}
        right={day ?? undefined}
        {...(view ? { onClick: () => navigate({ screen: 'metricView', id: view.id }) } : {})}
        testId="health-metrics-head"
      />
      {!data && loading && <Spinner className="mx-auto my-3 size-5" />}
      {error && <Notice tone="danger">{t('web.health.loadFailed', { message: error })}</Notice>}
      {data && !data.enabled && <Notice>{t('web.health.off')}</Notice>}
      {data?.enabled && !data.hasDocument && (
        <Notice testId="health-no-file">
          <span className="font-medium text-text">{t('web.health.noFile')}</span>
          <br />
          {t('web.health.noFileHint')}
        </Notice>
      )}
      {data?.enabled && data.hasDocument && rows.length > 0 && rows.every((r) => r.days.length === 0) && <Notice>{t('web.health.view.empty')}</Notice>}
      {data?.enabled && data.hasDocument && shown.length > 0 && (
        <ul className="divide-y divide-border border-y border-border">
          {shown.map((r) => (
            <MetricLine key={r.id} row={r} card={metricCard(r, now, w)} onClick={() => navigate(view ? { screen: 'metric', id: r.id, viewId: view.id } : { screen: 'metric', id: r.id })} />
          ))}
        </ul>
      )}
      {view && rows.length > shown.length && (
        <SeeAll onClick={() => navigate({ screen: 'metricView', id: view.id })} testId="health-see-view">
          {tn('web.health.views.metrics', rows.length)}
        </SeeAll>
      )}
      {views.length > 0 && (
        <SeeAll onClick={() => navigate({ screen: 'metricViews' })} testId="health-see-views">
          {tn('web.health.views.seeAll', views.length)}
        </SeeAll>
      )}
    </section>
  )
}
