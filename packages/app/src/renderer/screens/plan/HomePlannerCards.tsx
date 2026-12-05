import { HOME_INSET_ROW, HomeCard, HomeNote } from '../../components/molecules'
import { HomeCardLink } from '../../components/molecules/HomeCard'
import { useI18n } from '../../i18n/I18nProvider'
import { milestonesAtRisk, MILESTONE_STATUS_LABEL } from '../../lib/planner'
import { requestPlanTab, usePlanner } from '../../plannerStore'
import { MilestoneBar } from './MilestonesTab'

const TOP = 3

function useRiskyMilestones(profileId: string) {
  const { view } = usePlanner(profileId, true)
  return { view, risky: milestonesAtRisk(view?.milestones ?? []) }
}

function usePendingInbox(profileId: string) {
  const { view } = usePlanner(profileId, true)
  return { view, pending: (view?.inbox ?? []).filter((i) => i.status === 'pending').sort((a, b) => b.createdAt - a.createdAt) }
}

/** "2 at risk or late": the milestones card's count, also shown in the hidden cards' line. */
export function HomeMilestonesDetail({ profileId }: { profileId: string }) {
  const { tn } = useI18n()
  const { view, risky } = useRiskyMilestones(profileId)
  return view && risky.length ? <>{tn('planner.home.milestonesCount', risky.length)}</> : null
}

/** "4 to review": the inbox card's count, also shown in the hidden cards' line. */
export function HomeInboxDetail({ profileId }: { profileId: string }) {
  const { tn } = useI18n()
  const { view, pending } = usePendingInbox(profileId)
  return view ? <>{tn('planner.home.pending', pending.length)}</> : null
}

/** Home's "Milestones at risk": late and at-risk milestones, worst first. Shown while Plan is on. */
export function HomeMilestonesCard({ profileId, onOpenPlan }: { profileId: string; onOpenPlan: () => void }) {
  const { t, tn } = useI18n()
  const { view, risky } = useRiskyMilestones(profileId)
  const open = () => {
    requestPlanTab('milestones')
    onOpenPlan()
  }
  return (
    <HomeCard title={t('planner.home.milestones')} detail={view && risky.length ? tn('planner.home.milestonesCount', risky.length) : undefined} trailing={<HomeCardLink label={t('home.cards.viewAll')} onClick={open} />} data-testid="home-milestones">
      {!view ? (
        <HomeNote text={t('plan.loading')} />
      ) : risky.length === 0 ? (
        <HomeNote text={view.milestones.length ? t('planner.home.milestonesNone') : t('planner.home.milestonesEmpty')} />
      ) : (
        <ul className="flex flex-col gap-1.5">
          {risky.slice(0, TOP).map((r) => (
            <li key={r.milestone.id}>
              <button type="button" onClick={open} className={`${HOME_INSET_ROW} flex w-full flex-col gap-1.5 text-left transition-colors hover:bg-surface-hover`}>
                <span className="flex w-full items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-semibold">{r.milestone.name}</span>
                  <span className={r.status === 'late' ? 'text-sm text-danger' : 'text-sm text-warning'}>{t(MILESTONE_STATUS_LABEL[r.status])}</span>
                </span>
                <MilestoneBar row={r} label={t('planner.milestone.barLabel', { name: r.milestone.name, progress: r.progress, elapsed: r.elapsed })} />
              </button>
            </li>
          ))}
          {risky.length > TOP && <li className="px-2 text-xs text-subtle">{tn('home.more', risky.length - TOP)}</li>}
        </ul>
      )}
    </HomeCard>
  )
}

/** Home's "Inbox": how many items wait for approval, and the newest ones. */
export function HomeInboxCard({ profileId, onOpenPlan }: { profileId: string; onOpenPlan: () => void }) {
  const { t, tn } = useI18n()
  const { view, pending } = usePendingInbox(profileId)
  const open = () => {
    requestPlanTab('inbox')
    onOpenPlan()
  }
  return (
    <HomeCard title={t('planner.home.inbox')} detail={view ? tn('planner.home.pending', pending.length) : undefined} trailing={<HomeCardLink label={t('home.cards.viewAll')} onClick={open} />} data-testid="home-inbox">
      {!view ? (
        <HomeNote text={t('plan.loading')} />
      ) : pending.length === 0 ? (
        <HomeNote text={t('planner.home.inboxNone')} />
      ) : (
        <ul className="flex flex-col gap-1.5">
          {pending.slice(0, TOP).map((i) => (
            <li key={i.id}>
              <button type="button" onClick={open} className={`${HOME_INSET_ROW} flex w-full items-center gap-2 text-left transition-colors hover:bg-surface-hover`}>
                <span className="min-w-0 flex-1 truncate font-semibold">{i.title}</span>
              </button>
            </li>
          ))}
          {pending.length > TOP && <li className="px-2 text-xs text-subtle">{tn('home.more', pending.length - TOP)}</li>}
        </ul>
      )}
    </HomeCard>
  )
}
