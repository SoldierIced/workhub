import { ArrowRight, FolderPlus, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import type { Profile } from '@workhub/core'
import { Button } from '../components/atoms'
import { PageFrame, PageHeader, RefreshButton } from '../components/molecules'
import { useI18n } from '../i18n/I18nProvider'
import { moduleScreens, setupNeeds } from '@workhub/core'
import { HomeTicketsCard, ticketsCount } from '../components/organisms/HomeTickets'
import { OpenAlertsCard, OpenAlertsDetail } from '../components/organisms/OpenAlertsCard'
import { AgentChangesCard } from '../components/organisms/AgentChangesCard'
import { requestAlertsTab, useMetricAlerts } from '../metricAlertsStore'
import type { AccountUsage } from '@shared/api'
import type { Route } from '../lib/nav'
import { useTickets } from '../ticketsStore'
import type { SessionData } from '../store'
import { usePullRequestLists } from '../pullRequestsStore'
import { usePlan } from '../planStore'
import { usePlanner } from '../plannerStore'
import { HealthPills } from './health/HealthPills'
import { HomeMeetingsCard, HomeMeetingsDetail } from './plan/HomeMeetingsCard'
import { HomeInboxCard, HomeInboxDetail, HomeMilestonesCard, HomeMilestonesDetail } from './plan/HomePlannerCards'
import { PullRequestCard, pullRequestCount } from './pullRequests/HomeCards'
import { HomeCards, type HomeCardEntry } from './home/HomeCards'
import { NeedsYou } from './home/NeedsYou'
import { useConfig } from '../configStore'
import { useSetupProblems } from '../lib/setup'

export interface HomeScreenProps {
  profile: Profile | undefined
  sessions: SessionData[]
  /** Plan usage read per agent account (Settings → Usage). Home no longer shows it: the sidebar's usage card does. */
  usage?: AccountUsage[]
  onOpenSession: (id: string) => void
  onOpenSettings: (tab?: string) => void
  /** Opens the Pull requests screen, on one PR when a URL is given. */
  onOpenPullRequest: (url?: string) => void
  onNavigate?: (route: Route) => void
}

/**
 * Home: the page header (the screen's name, the date, when it was read and "Refresh"), the
 * environments, what needs the user (sessions), then the cards in the order of what needs him,
 * which he can pin first in their column or hide (`screens/home/HomeCards.tsx`).
 */
export function HomeScreen({ profile, sessions, onOpenSession, onOpenSettings, onOpenPullRequest, onNavigate }: HomeScreenProps) {
  const { t, tn, formatDate } = useI18n()
  const profileId = profile?.id
  const pullRequests = usePullRequestLists(profileId ?? null)
  const modules = new Set(moduleScreens(profile?.modules))
  const planner = modules.has('planner') && Boolean(profile)
  const health = modules.has('health') && Boolean(profile)
  const tix = useTickets(profileId)
  // Read here only to refresh them all from the header; each card reads its own.
  const plan = usePlan(profileId, planner)
  const plannerData = usePlanner(profileId, planner)
  const alerts = useMetricAlerts(health ? profileId : undefined)
  const [updatedAt, setUpdatedAt] = useState(() => Date.now())
  const refresh = async () => {
    await Promise.allSettled([pullRequests.refresh(), tix.refresh(), ...(planner ? [plan.refresh(), plannerData.reload()] : []), ...(health ? [alerts.refresh()] : [])])
    setUpdatedAt(Date.now())
  }
  const hasFolders = (profile?.folders ?? []).length > 0
  const config = useConfig()?.config
  // Read again when what is needed changes (or a workspace gets its folders: the welcome's last
  // step), not on every settings save.
  const setupProblems = useSetupProblems(config ? `${JSON.stringify(setupNeeds(config))}|${config.profiles.map((p) => p.folders?.length ?? 0).join(',')}` : '')
  const openPlan = () => onNavigate?.('plan')

  const cards: HomeCardEntry[] = [
    {
      id: 'reviewPrs',
      name: t('pr.home.review'),
      detail: pullRequestCount('toReview', pullRequests.lists, tn),
      card: <PullRequestCard kind="toReview" profileId={profileId ?? null} lists={pullRequests.lists} onOpenPullRequest={onOpenPullRequest} onOpenAll={() => onOpenPullRequest()} onOpenSettings={onOpenSettings} />
    },
    {
      id: 'myPrs',
      name: t('pr.home.title'),
      detail: pullRequestCount('mine', pullRequests.lists, tn),
      card: <PullRequestCard kind="mine" profileId={profileId ?? null} lists={pullRequests.lists} onOpenPullRequest={onOpenPullRequest} onOpenAll={() => onOpenPullRequest()} onOpenSettings={onOpenSettings} />
    },
    {
      id: 'tickets',
      name: t('home.tickets'),
      detail: ticketsCount(tix.status, tix.tickets, t),
      card: (
        <HomeTicketsCard
          profileId={profileId}
          status={tix.status}
          tickets={tix.tickets}
          loading={tix.loading}
          error={tix.error}
          sessions={sessions}
          onViewAll={() => onNavigate?.('tickets')}
          onOpenSettings={() => onOpenSettings('trackers')}
        />
      )
    }
  ]
  if (planner && profile) {
    cards.push(
      { id: 'meetings', name: t('home.cards.meetings'), detail: <HomeMeetingsDetail profile={profile} />, card: <HomeMeetingsCard profile={profile} onOpenPlan={openPlan} onOpenSettings={onOpenSettings} /> },
      { id: 'milestones', name: t('planner.home.milestones'), detail: <HomeMilestonesDetail profileId={profile.id} />, card: <HomeMilestonesCard profileId={profile.id} onOpenPlan={openPlan} /> },
      { id: 'inbox', name: t('planner.home.inbox'), detail: <HomeInboxDetail profileId={profile.id} />, card: <HomeInboxCard profileId={profile.id} onOpenPlan={openPlan} /> }
    )
  }
  if (health && profile) {
    const openAlerts = () => {
      requestAlertsTab(profile.id)
      onNavigate?.('health')
    }
    cards.push({ id: 'alerts', name: t('metricAlerts.home.title'), detail: <OpenAlertsDetail profileId={profile.id} />, card: <OpenAlertsCard profileId={profile.id} onOpen={openAlerts} /> })
  }

  // Widths are the page's own (container queries), not the window's, since the sidebar takes part.
  return (
    <div className="@container">
      <PageFrame width="page" testId="home-page">
        <PageHeader
          title={t('nav.home')}
          subtitle={<span className="block first-letter:uppercase">{formatDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</span>}
          status={<span data-testid="home-updated">{t('home.updated', { time: formatDate(updatedAt, { hour: '2-digit', minute: '2-digit' }) })}</span>}
          refresh={<RefreshButton variant="button" label={t('home.refresh')} loading={pullRequests.loading || tix.loading} onRefresh={refresh} data-testid="home-refresh" />}
        />

        {modules.has('health') && <HealthPills profile={profile} onOpenHealth={() => onNavigate?.('health')} onOpenSettings={onOpenSettings} />}

        {setupProblems !== null && setupProblems > 0 && (
          <section data-testid="home-setup-banner" className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3 shadow-sm">
            <TriangleAlert className="size-6 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">{t('setup.banner.title')}</h2>
              <p className="text-sm text-muted">{tn('setup.banner.body', setupProblems)}</p>
            </div>
            <Button size="sm" variant="ghost" className="shrink-0 text-accent hover:text-accent" onClick={() => window.hub.setup.openWindow('check')}>
              {t('setup.banner.open')}
              <ArrowRight className="size-3.5" aria-hidden />
            </Button>
          </section>
        )}

        {profile && !hasFolders && (
          <section className="flex items-center gap-3 rounded-lg border border-border bg-surface p-3 shadow-sm">
            <FolderPlus className="size-6 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">{t('home.addFolders.title')}</h2>
              <p className="text-sm text-muted">{t('home.addFolders.body')}</p>
            </div>
            <Button size="sm" variant="ghost" className="shrink-0 text-accent hover:text-accent" onClick={() => onOpenSettings('profiles')}>
              {t('home.openSettings')}
              <ArrowRight className="size-3.5" aria-hidden />
            </Button>
          </section>
        )}

        <NeedsYou sessions={sessions} onOpenSession={onOpenSession}>
          <AgentChangesCard />
        </NeedsYou>

        <HomeCards profileId={profileId} cards={cards} />
      </PageFrame>
    </div>
  )
}
