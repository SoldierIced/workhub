import { prName, type PullRequestItem } from '@workhub/core'
import type { CodeHostLists } from '@shared/codehost-api'
import { Spinner } from '../../components/atoms'
import { HomeCard, ListRow, SlackBadge } from '../../components/molecules'
import { HomeCardLink } from '../../components/molecules/HomeCard'
import { useI18n } from '../../i18n/I18nProvider'
import type { PluralKey } from '../../i18n/translate'
import { installUrl, loginCommand } from '../../lib/pullRequests'
import { usePullRequestSlack } from '../../lib/slackLinks'
import { StatusBadge } from './PrBadges'

/** Why the lists are not there, in a short line for a Home card. */
export function useUnavailableReason(lists: CodeHostLists | null): string | null {
  const { t } = useI18n()
  if (!lists || lists.state === 'ready') return null
  const cli = lists.cli ?? 'gh'
  switch (lists.state) {
    case 'notConnected':
      return t('home.notConnected.codeHost')
    case 'missingCli':
      return `${t('pr.missingCli.title', { cli })} (${installUrl(cli)})`
    case 'signedOut':
      return t('pr.signedOut.description', { command: loginCommand(cli) })
    default:
      return lists.message ?? t('pr.error.title')
  }
}

export type PullRequestCardKind = 'mine' | 'toReview'

/**
 * The PRs a Home card lists: every PR that waits for the user's review; his own PRs without the
 * stale ones, which are only counted.
 */
export function homePullRequests(kind: PullRequestCardKind, lists: CodeHostLists | null): { items: PullRequestItem[]; stale: number } | null {
  if (!lists || lists.state !== 'ready') return null
  if (kind === 'toReview') return { items: lists.toReview, stale: 0 }
  return { items: lists.mine.filter((i) => !i.stale), stale: lists.mine.filter((i) => i.stale).length }
}

/** A PR card's count: "4 waiting for you"; "5 open · 1 with no activity". */
export function pullRequestCount(kind: PullRequestCardKind, lists: CodeHostLists | null, tn: (base: PluralKey, count: number) => string): string | undefined {
  const shown = homePullRequests(kind, lists)
  if (!shown) return undefined
  if (kind === 'toReview') return tn('home.cards.reviewCount', shown.items.length)
  const open = tn('home.cards.myPrsCount', shown.items.length)
  return shown.stale > 0 ? `${open} · ${tn('home.cards.stale', shown.stale)}` : open
}

export interface PullRequestCardProps {
  kind: PullRequestCardKind
  /** For the Slack badge, which opens the PR's window on its Slack tab. */
  profileId: string | null
  lists: CodeHostLists | null
  onOpenPullRequest: (url: string) => void
  onOpenAll: () => void
  onOpenSettings: (tab?: string) => void
}

const LIMIT = 5

/** A Home list of pull requests: the first few, each opening in the Pull requests screen. */
export function PullRequestCard({ kind, profileId, lists, onOpenPullRequest, onOpenAll, onOpenSettings }: PullRequestCardProps) {
  const { t, tn } = useI18n()
  const reason = useUnavailableReason(lists)
  const items = homePullRequests(kind, lists)?.items ?? []
  return (
    <HomeCard
      title={t(kind === 'mine' ? 'pr.home.title' : 'pr.home.review')}
      detail={pullRequestCount(kind, lists, tn)}
      trailing={lists?.state === 'ready' ? <HomeCardLink label={t('home.cards.viewAll')} onClick={onOpenAll} /> : undefined}
      data-testid={kind === 'mine' ? 'home-my-prs' : 'home-review-prs'}
    >
      {lists === null ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Spinner className="size-3.5" /> {t('pr.home.loading')}
        </p>
      ) : reason ? (
        <div className="flex items-center justify-between gap-3 rounded-md bg-surface-hover/60 px-3 py-2.5 text-sm">
          <span className="text-muted">{reason}</span>
          {lists.state === 'notConnected' && <HomeCardLink label={t('home.openSettings')} onClick={() => onOpenSettings('connections')} />}
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-subtle">{t(kind === 'mine' ? 'pr.home.none' : 'pr.home.noneReview')}</p>
      ) : (
        <ul className="-mx-1.5 flex flex-col gap-0.5">
          {items.slice(0, LIMIT).map((item) => (
            <HomePullRequestRow key={item.pr.url} item={item} profileId={profileId} reviewing={kind === 'toReview'} onOpen={() => onOpenPullRequest(item.pr.url)} />
          ))}
          {items.length > LIMIT && <li className="px-1.5 text-xs text-subtle">{tn('home.more', items.length - LIMIT)}</li>}
        </ul>
      )}
    </HomeCard>
  )
}

/**
 * A Home PR row; the Slack badge sits beside the row's button, not inside it. In the review card the
 * author shows, and the badge only for what differs from "waiting for review", which the card's
 * title already says.
 */
function HomePullRequestRow({ item, profileId, reviewing, onOpen }: { item: PullRequestItem; profileId: string | null; reviewing: boolean; onOpen: () => void }) {
  const slack = usePullRequestSlack(item.pr.url)
  const badge = reviewing && item.status === 'waitingReview' ? undefined : <StatusBadge status={item.status} />
  return (
    <li className="flex items-center gap-1">
      <ListRow className="min-w-0 flex-1 px-1.5" title={item.pr.title} subtitle={`${prName(item.pr, item.pr.provider)}${reviewing ? ` · ${item.pr.author}` : ''}`} trailing={badge} onClick={onOpen} />
      <SlackBadge summary={slack.summary} onOpen={() => void window.hub.codeHost.openWindow(profileId, item.pr.url, 'slack')} />
    </li>
  )
}
