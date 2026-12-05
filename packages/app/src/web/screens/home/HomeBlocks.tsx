import { Video } from 'lucide-react'
import { useMemo } from 'react'
import { sessionNameInfo, listSessions } from '../../../renderer/lib/sessionGroups'
import { HEALTH_LABEL, HEALTH_TONE } from '../../../renderer/lib/health'
import { folderName } from '../../../renderer/lib/home'
import { metricName } from '../../../renderer/lib/metricAlerts'
import { MILESTONE_STATUS_LABEL } from '../../../renderer/lib/planner'
import { eventTimes } from '../../../renderer/lib/plan'
import { relativeTime } from '../../../renderer/lib/pullRequests'
import { useNow } from '../../../renderer/lib/usage'
import { useSessions } from '../../../renderer/store'
import { StateDot } from '../../../renderer/components/atoms/StateDot'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import type { MessageKey } from '../../../renderer/i18n/translate'
import { navigate } from '../../app-context'
import { Chip } from '../../chip'
import { alertChange, alertRows, joinFilled, meetingMarker, meetingRows, milestoneRows, needsRows, planReadable, type NeedKind } from '../../home-data'
import { type HealthData, type HealthView, type MetricAlertsView } from '../../health-data'
import { openLink, usePlan, usePlanner } from '../../plan-data'
import { ACTION_BUTTON } from '../../ui'
import { HomeBlock, HomeLoading, HomeNote, HomeRow } from './HomeBlock'
import { cn } from '../../../renderer/lib/cn'

const NEED_TONE: Record<NeedKind, 'warning' | 'danger' | 'success'> = { needsReply: 'warning', error: 'danger', ready: 'success' }
const NEED_ACTION: Record<NeedKind, MessageKey> = { needsReply: 'home.action.answer', error: 'home.action.open', ready: 'home.action.review' }

/** What a block says while it has nothing of its own to draw: loading, failed, or the desktop is too old. */
function useWaiting() {
  const { t } = useI18n()
  return <T,>(data: HealthData<T>, label?: string) => {
    if (data.data) return null
    if (data.unsupported) return <HomeNote testId="home-unsupported">{label ?? t('web.homeView.healthUnsupported')}</HomeNote>
    if (data.error) return <HomeNote tone="danger">{t('web.homeView.failed', { error: data.error })}</HomeNote>
    return <HomeLoading />
  }
}

/** The environments as pills that scroll sideways; each opens Health. Left out while there is none to show. */
export function EnvironmentsStrip({ health }: { health: HealthData<HealthView> }) {
  const { t } = useI18n()
  const environments = health.data && (health.data.state === 'ready' || health.data.state === 'demo') ? health.data.environments : []
  if (environments.length === 0) return null
  return (
    <ul aria-label={t('web.homeView.environments')} className="flex gap-2 overflow-x-auto px-4 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-testid="home-environments">
      {environments.map((e) => {
        const state = t(HEALTH_LABEL[e.snapshot.state])
        return (
          <li key={e.id} className="shrink-0">
            <Chip variant="outline" dot tone={HEALTH_TONE[e.snapshot.state]} onClick={() => navigate({ screen: 'health' })} aria-label={t('web.homeView.environmentOpen', { name: e.name, state })} testId="home-environment">
              {e.name} <span className="font-normal text-muted">{state}</span>
            </Chip>
          </li>
        )
      })}
    </ul>
  )
}

/** «Te necesita»: the sessions waiting for the person (an answer, a failure, a reply to read). */
export function NeedsBlock() {
  const { t, tn, locale } = useI18n()
  const sessions = useSessions()
  const now = useNow(60_000)
  const listed = useMemo(() => listSessions(Object.values(sessions).filter((s) => !s.view.readOnly)).map((l) => l.data), [sessions])
  const { shown, total, working } = needsRows(listed)
  return (
    <HomeBlock id="needs" title={t('home.needsYou')} detail={total > 0 ? tn('web.homeView.needs.count', total) : undefined} link={t('web.nav.sessions')} onLink={() => navigate({ screen: 'sessions' })}>
      {total === 0 ? (
        <HomeNote testId="home-needs-empty">{working > 0 ? tn('web.homeView.needs.emptyWorking', working) : t('web.homeView.needs.empty')}</HomeNote>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map(({ session: s, kind }) => {
            const name = sessionNameInfo(s).title
            const action = t(NEED_ACTION[kind])
            return (
              <li key={s.view.id}>
                <HomeRow onClick={() => navigate({ screen: 'session', id: s.view.id })} label={t('web.homeView.needs.row', { name, action })} testId="home-need">
                  <StateDot tone={NEED_TONE[kind]} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-md font-medium">{name}</span>
                    <span className="block truncate text-xs text-muted">{[s.view.agentName, folderName(s.view.cwd), relativeTime(s.view.startedAt, now, locale)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="shrink-0 text-sm font-medium text-accent">{action}</span>
                </HomeRow>
              </li>
            )
          })}
          {total > shown.length && <li className="px-4 py-2 text-xs text-subtle">{tn('home.more', total - shown.length)}</li>}
        </ul>
      )}
    </HomeBlock>
  )
}

/** «Alertas»: the high ones, with how far they moved; each opens the alert. */
export function AlertsBlock({ alerts }: { alerts: HealthData<MetricAlertsView> }) {
  const { t, tn, formatNumber } = useI18n()
  const waiting = useWaiting()
  // Health is off for the profile: nothing to say here (Salud explains it).
  if (alerts.data && !alerts.data.enabled) return null
  const { shown, high, open } = alertRows(alerts.data)
  const wait = waiting(alerts)
  return (
    <HomeBlock id="alerts" title={t('web.homeView.alerts.title')} detail={alerts.data && high > 0 ? tn('web.homeView.alerts.count', high, { open }) : undefined} link={t('web.nav.health')} onLink={() => navigate({ screen: 'health' })}>
      {wait ?? (high === 0 ? (
        <HomeNote testId="home-alerts-empty">{t('web.homeView.alerts.none')}</HomeNote>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((a) => {
            const name = metricName(a, t)
            const change = alertChange(a, formatNumber, { points: t('metricAlerts.points'), percent: (n) => t('web.homeView.percent', { n }) })
            return (
              <li key={a.key}>
                <HomeRow onClick={() => navigate({ screen: 'alert', key: a.key })} label={t('web.homeView.alerts.row', { name, change: change ?? '' })} testId="home-alert">
                  <StateDot tone="danger" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-md font-medium">{name}</span>
                    <span className="block truncate text-xs text-muted">{[a.subject, a.segment].filter(Boolean).join(' · ')}</span>
                  </span>
                  {change && <span className="shrink-0 text-sm font-semibold whitespace-nowrap text-danger">{change}</span>}
                </HomeRow>
              </li>
            )
          })}
          {high > shown.length && <li className="px-4 py-2 text-xs text-subtle">{tn('home.more', high - shown.length)}</li>}
        </ul>
      ))}
    </HomeBlock>
  )
}

/** «Reuniones»: what is left of today, with Unirse; filled only on the meeting that starts now. */
export function MeetingsBlock({ profileId }: { profileId: string | null }) {
  const { t, tn, formatDate } = useI18n()
  const plan = usePlan(profileId)
  const now = useNow(30_000)
  const view = plan.data
  // No calendar connected, or the module off: the desktop's Plan explains it; Inicio stays quiet.
  if (view && (view.state === 'noConnection' || view.state === 'moduleOff')) return null
  const { shown, left } = meetingRows(view, now)
  const time = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' })
  return (
    <HomeBlock id="meetings" title={t('web.homeView.meetings.title')} detail={left > 0 ? tn('home.cards.meetingsLeft', left) : undefined} link={t('web.plan.title')} onLink={() => navigate({ screen: 'plan', tab: 'today' })}>
      {!view ? (
        plan.error ? <HomeNote tone="danger">{t('web.homeView.failed', { error: plan.error })}</HomeNote> : <HomeLoading />
      ) : !planReadable(view) ? (
        <HomeNote testId="home-meetings-failed">{t('web.homeView.meetings.failed')}</HomeNote>
      ) : shown.length === 0 ? (
        <HomeNote testId="home-meetings-empty">{t('plan.home.none')}</HomeNote>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((e, i) => {
            const marker = meetingMarker(e, now)
            const when = [eventTimes(e, time), marker ? (marker.kind === 'now' ? t('plan.now') : t('home.cards.meetingIn', { minutes: marker.minutes })) : null].filter(Boolean).join(' · ')
            const title = e.title || t('plan.untitled')
            const filled = joinFilled(e, i, now)
            return (
              <li key={e.id} className="flex items-center gap-3 px-4 py-2.5" data-testid="home-meeting">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-md font-medium">{title}</div>
                  <div className="truncate text-xs text-muted">{when}</div>
                </div>
                {e.meetingUrl && (
                  <button
                    type="button"
                    onClick={() => openLink(e.meetingUrl!)}
                    aria-label={`${t('plan.join')}: ${title}`}
                    data-testid="home-join"
                    data-filled={filled ? 'true' : 'false'}
                    className={cn(filled ? 'inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-medium text-accent-fg' : ACTION_BUTTON)}
                  >
                    <Video className="size-4" aria-hidden />
                    {t('plan.join')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </HomeBlock>
  )
}

/** «Hitos en riesgo»: late and at-risk milestones with their progress against the time gone. */
export function MilestonesBlock({ profileId }: { profileId: string | null }) {
  const { t, tn } = useI18n()
  const planner = usePlanner(profileId)
  const view = planner.data
  if (view && !view.enabled) return null
  const { shown, total } = milestoneRows(view?.milestones)
  return (
    <HomeBlock id="milestones" title={t('planner.home.milestones')} detail={total > 0 ? String(total) : undefined} link={t('web.plan.title')} onLink={() => navigate({ screen: 'plan', tab: 'milestones' })}>
      {!view ? (
        planner.error ? <HomeNote tone="danger">{t('web.homeView.failed', { error: planner.error })}</HomeNote> : <HomeLoading />
      ) : total === 0 ? (
        <HomeNote testId="home-milestones-empty">{view.milestones.length ? t('planner.home.milestonesNone') : t('planner.home.milestonesEmpty')}</HomeNote>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((m) => {
            const status = t(MILESTONE_STATUS_LABEL[m.status])
            const fill = m.status === 'late' ? 'bg-danger' : 'bg-warning'
            return (
              <li key={m.milestone.id}>
                <HomeRow onClick={() => navigate({ screen: 'milestone', id: m.milestone.id })} label={t('web.homeView.milestones.row', { name: m.milestone.name, status })} className="flex-col items-stretch gap-2" testId="home-milestone">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-md font-medium">{m.milestone.name}</span>
                    <span className={cn('shrink-0 text-xs font-semibold', m.status === 'late' ? 'text-danger' : 'text-warning')}>{status}</span>
                  </span>
                  <span className="relative block h-2 w-full rounded-full bg-surface-hover" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={m.progress} aria-label={t('planner.milestone.barLabel', { name: m.milestone.name, progress: m.progress, elapsed: m.elapsed })}>
                    <span className={cn('block h-2 rounded-full', fill)} style={{ width: `${m.progress}%` }} />
                    <span className="absolute -top-0.5 h-3 w-0.5 rounded bg-text/70" style={{ left: `calc(${m.elapsed}% - 1px)` }} aria-hidden />
                  </span>
                </HomeRow>
              </li>
            )
          })}
          {total > shown.length && <li className="px-4 py-2 text-xs text-subtle">{tn('home.more', total - shown.length)}</li>}
        </ul>
      )}
    </HomeBlock>
  )
}

