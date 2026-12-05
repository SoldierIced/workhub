import { CalendarDays, Check, ChevronRight, CircleCheck, Flag, Inbox, Plus, RefreshCw, RotateCcw, Ticket, Trash2, Users, Video, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { agendaDays, groupInbox, startOfLocalDayAt, type CalendarEvent, type InboxAction, type InboxItem, type MilestoneProposal } from '@workhub/core'
import type { PlanBrief } from '../../shared/plan-api'
import type { MilestoneView, PlannerView } from '../../shared/planner-api'
import { Badge, Spinner } from '../../renderer/components/atoms'
import { useI18n } from '../../renderer/i18n/I18nProvider'
import { cn } from '../../renderer/lib/cn'
import { briefLabel, isOngoing, PLAN_STATE_COPY } from '../../renderer/lib/plan'
import { createsTicket, INBOX_KIND_LABEL, inboxActionLabel, MILESTONE_STATUS_LABEL, MILESTONE_STATUS_TONE, plainPreview } from '../../renderer/lib/planner'
import type { MessageKey } from '../../renderer/i18n/translate'
import { navigate, useClientStatus, useConfig, useProfileId } from '../app-context'
import { openLink, profileOf, useCriticalities, usePlan, usePlanner } from '../plan-data'
import { PLAN_TABS, type PlanTab } from '../routes'
import { criticalityKey } from '../lists-format'
import { splitActions } from '../lists-swipe'
import { shortDay } from '../plan-format'
import { SwipeHint, SwipeRow, UndoBar, useDeferredActions, type SwipeAction } from '../swipe-row'
import { ACTION_BUTTON, Body, Empty, Header, IconButton, InlineConfirm, Screen, SectionTitle, type HeaderPart } from '../ui'
import { ProfilePicker } from './ProfilePicker'

const TAB_LABEL = { today: 'plan.tab.today', inbox: 'planner.tab.inbox', tasks: 'planner.tab.tasks', milestones: 'planner.tab.milestones' } as const

/** Plan on the phone: today's meetings, the inbox waiting for a decision, the tasks taken on, and the milestones. The title switches between them (q7 C), each with how much it holds. */
export function PlanScreen({ tab }: { tab: PlanTab }) {
  const { t, tn } = useI18n()
  const { config } = useConfig()
  const [profileId, setProfileId] = useProfileId(config)
  const planner = usePlanner(profileId)
  const plan = usePlan(profileId)
  const levels = useCriticalities(profileOf(config, profileId))
  // Discarding waits a few seconds so it can be taken back; the bar for it sits under the list.
  const deferred = useDeferredActions()
  const view = planner.data
  const pending = view?.inbox.filter((i) => i.status === 'pending').length ?? 0
  const waiting = pending + (view?.proposals.length ?? 0)
  const meetings = plan.data ? agendaDays(plan.data.events, Date.now()).today.length : null
  const due = view ? groupInbox(view.inbox, view.today, levels).tasks.due.length : null
  const atRisk = view ? view.milestones.filter((m) => m.status === 'late' || m.status === 'atRisk').length : null
  const parts: HeaderPart[] = [
    { id: 'today', label: t(TAB_LABEL.today), icon: <CalendarDays aria-hidden />, ...(meetings !== null ? { detail: tn('web.planParts.meetings', meetings) } : {}) },
    { id: 'inbox', label: t(TAB_LABEL.inbox), icon: <Inbox aria-hidden />, ...(view ? { detail: tn('web.planParts.toReview', waiting) } : {}) },
    { id: 'tasks', label: t(TAB_LABEL.tasks), icon: <CircleCheck aria-hidden />, ...(due !== null ? { detail: tn('web.planParts.dueToday', due) } : {}) },
    { id: 'milestones', label: t(TAB_LABEL.milestones), icon: <Flag aria-hidden />, ...(atRisk !== null ? { detail: tn('web.planParts.atRisk', atRisk) } : {}) }
  ]
  return (
    <Screen>
      <Header
        title={t('web.plan.title')}
        parts={parts}
        part={tab}
        onPart={(id) => navigate({ screen: 'plan', tab: PLAN_TABS.find((p) => p === id) ?? 'today' }, true)}
        right={
          <div className="flex items-center gap-1">
            <ProfilePicker config={config} value={profileId} onChange={setProfileId} />
            {tab !== 'milestones' && (
              <IconButton aria-label={t('planner.inbox.add')} onClick={() => navigate({ screen: 'newItem' })} className="text-accent">
                <Plus className="size-6" aria-hidden />
              </IconButton>
            )}
          </div>
        }
      />
      <Body>
        {tab === 'today' ? (
          <TodayTab profileId={profileId} />
        ) : !view && planner.loading ? (
          <Spinner className="mx-auto mt-16 size-6" />
        ) : planner.error && !view ? (
          <p className="px-4 pt-4 text-sm text-danger">{planner.error}</p>
        ) : view && !view.enabled ? (
          <Empty title={t('web.plan.disabled')} />
        ) : view && profileId ? (
          tab === 'inbox' ? (
            <InboxTab profileId={profileId} view={view} reload={planner.reload} deferred={deferred} />
          ) : tab === 'tasks' ? (
            <TasksTab profileId={profileId} view={view} reload={planner.reload} deferred={deferred} />
          ) : (
            <MilestonesTab profileId={profileId} view={view} reload={planner.reload} />
          )
        ) : null}
      </Body>
      <UndoBar label={deferred.label} onUndo={deferred.undo} />
    </Screen>
  )
}

type Deferred = ReturnType<typeof useDeferredActions>

// ---- Today -------------------------------------------------------------------------------------

function TodayTab({ profileId }: { profileId: string | null }) {
  const { t, formatDate } = useI18n()
  const status = useClientStatus()
  const plan = usePlan(profileId)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const view = plan.data
  const now = Date.now()
  if (!view) return plan.loading ? <Spinner className="mx-auto mt-16 size-6" /> : plan.error ? <p className="px-4 pt-4 text-sm text-danger">{plan.error}</p> : null
  const copy = PLAN_STATE_COPY[view.state]
  if (copy) return <Empty title={t(copy.title)} hint={t(copy.hint)} />
  const { today, tomorrow } = agendaDays(view.events, now)
  const canOpenSession = status.desktop?.capabilities.includes('sessions') ?? false

  const brief = async (event: CalendarEvent) => {
    if (!profileId) return
    setBusy(event.id)
    setError(null)
    try {
      const r = await window.hub.plan.brief(profileId, event.id)
      if (!r.ok) setError(r.error)
      else if (canOpenSession) navigate({ screen: 'session', id: r.sessionId })
      plan.reload()
    } finally {
      setBusy(null)
    }
  }
  const day = (label: string, dayStart: number, events: CalendarEvent[]) => (
    <section aria-label={label}>
      <SectionTitle right={formatDate(dayStart, { weekday: 'long', day: 'numeric', month: 'long' })}>{label}</SectionTitle>
      {events.length === 0 ? (
        <p className="px-4 py-3 text-sm text-muted">{t('plan.noMeetings')}</p>
      ) : (
        <ul className="divide-y divide-border">
          {events.map((e) => (
            <EventRow key={e.id} event={e} brief={view.briefs[e.id]} now={now} busy={busy === e.id} canOpenSession={canOpenSession} onBrief={() => void brief(e)} />
          ))}
        </ul>
      )}
    </section>
  )
  return (
    <div className="pb-6">
      {error && <p className="px-4 pt-3 text-sm text-danger">{error}</p>}
      {day(t('plan.today'), startOfLocalDayAt(now), today)}
      {day(t('plan.tomorrow'), startOfLocalDayAt(now, 1), tomorrow)}
    </div>
  )
}

function EventRow({ event, brief, now, busy, canOpenSession, onBrief }: { event: CalendarEvent; brief: PlanBrief | undefined; now: number; busy: boolean; canOpenSession: boolean; onBrief: () => void }) {
  const { t, tn, formatDate } = useI18n()
  const past = !event.allDay && event.end <= now
  const clock = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' })
  // Start on one line and end on the next: a range in one string wraps wherever the column runs out.
  const times = event.end > event.start ? [clock(event.start), `– ${clock(event.end)}`] : [clock(event.start)]
  const ready = brief?.phase === 'ready' || brief?.phase === 'closed'
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-[5.25rem] shrink-0 text-xs whitespace-nowrap text-muted">
        {event.allDay ? t('plan.allDay') : times.map((time, i) => <div key={i}>{time}</div>)}
        {isOngoing(event, now) && <div className="font-semibold text-accent">{t('plan.now')}</div>}
        {past && <div className="font-semibold">{t('web.plan.ended')}</div>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div>
          <div className={cn('text-md font-medium break-words', past && 'text-muted')}>{event.title || t('plan.untitled')}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
            {event.attendees.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <Users className="size-3" aria-hidden />
                {tn('plan.attendees', event.attendees.length)}
              </span>
            )}
            {event.location && <span className="min-w-0 break-words">{event.location}</span>}
          </div>
        </div>
        {!past && (
          <div className="flex flex-wrap gap-2">
            {event.meetingUrl && (
              <button
                type="button"
                onClick={() => openLink(event.meetingUrl!)}
                className={isOngoing(event, now) ? 'inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-medium text-accent-fg' : cn(ACTION_BUTTON, 'gap-1.5')}
              >
                <Video className="size-4" aria-hidden />
                {t('plan.join')}
              </button>
            )}
            <button
              type="button"
              disabled={busy || brief?.phase === 'preparing' || (ready && !canOpenSession)}
              onClick={() => (ready && brief?.sessionId ? navigate({ screen: 'session', id: brief.sessionId }) : onBrief())}
              className={ACTION_BUTTON}
            >
              {busy || brief?.phase === 'preparing' ? <Spinner className="size-3.5" /> : null}
              {ready ? t('web.plan.openBrief') : t(briefLabel(brief))}
            </button>
          </div>
        )}
      </div>
    </li>
  )
}

// ---- Shared item rows ----------------------------------------------------------------------------

/** What `act` may do to an item in its state; `approve` of a task or bug needs a tracker that creates issues. */
export function itemActions(item: InboxItem, canCreate: boolean): InboxAction[] {
  if (item.status === 'pending') return [...(canCreate || item.kind === 'decision' ? (['approve'] as const) : []), 'keep', 'discard']
  if (item.status === 'local') return item.kind === 'decision' ? ['discard'] : ['done', 'discard']
  if (item.status === 'ticket') return []
  return ['reopen']
}

export function useItemActions(profileId: string, reload: () => void) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const act = async (item: InboxItem, action: InboxAction) => {
    setBusy(item.id)
    setError(null)
    try {
      const r = await window.hub.planner.act(profileId, item.id, action)
      if (!r.ok) setError(r.error)
      reload()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }
  return { busy, error, act }
}

export function KindBadge({ item }: { item: InboxItem }) {
  const { t } = useI18n()
  return <Badge tone={item.kind === 'bug' ? 'danger' : item.kind === 'decision' ? 'info' : 'neutral'}>{t(INBOX_KIND_LABEL[item.kind])}</Badge>
}

/** The actions of an item as swipe actions: the main one behind a swipe to the right, the others behind a swipe to the left. */
function swipeActions(item: InboxItem, actions: InboxAction[], busy: boolean, t: (key: MessageKey) => string, run: (action: InboxAction) => void): { start: SwipeAction[]; end: SwipeAction[] } {
  const make = (action: InboxAction): SwipeAction => ({
    id: action,
    label: t(inboxActionLabel(action, item.kind)),
    icon: action === 'discard' ? <Trash2 aria-hidden /> : action === 'keep' ? <CircleCheck aria-hidden /> : action === 'reopen' ? <RotateCcw aria-hidden /> : action === 'approve' ? <Ticket aria-hidden /> : <Check aria-hidden />,
    tone: action === 'discard' ? 'danger' : action === 'keep' ? 'neutral' : 'accent',
    disabled: busy,
    onSelect: () => run(action)
  })
  const { start, end } = splitActions(actions)
  return { start: start.map(make), end: end.map(make) }
}

function ItemRow({ item, today, leading }: { item: InboxItem; today: string; leading?: ReactNode }) {
  const { t, formatDate } = useI18n()
  const overdue = item.due && item.due < today && item.status !== 'done' && item.status !== 'discarded'
  const preview = plainPreview(item.detail)
  const level = item.criticality ? criticalityKey(item.criticality) : null
  return (
    <div className="flex items-center gap-1 px-4 py-3">
      {leading}
      <button type="button" onClick={() => navigate({ screen: 'planItem', id: item.id })} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <KindBadge item={item} />
            <span className="line-clamp-2 min-w-0 text-md font-medium break-words">{item.title}</span>
          </div>
          {preview && <div className="mt-0.5 line-clamp-1 text-xs text-muted">{preview}</div>}
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
            {item.due && (
              <span className={cn(overdue && 'font-semibold text-danger')}>
                {t('planner.inbox.dueLabel')}: {shortDay(item.due, Date.now(), formatDate)}
              </span>
            )}
            {item.criticality && <span>{level ? t(level) : item.criticality}</span>}
            {item.area && <span>{item.area}</span>}
            {item.ticket && <span className="font-mono">{item.ticket.key}</span>}
          </div>
        </div>
        <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
      </button>
    </div>
  )
}

/** The circle that ticks a task done (decided: no filled «Hecho» button on a row). */
function DoneCircle({ item, busy, onDone }: { item: InboxItem; busy: boolean; onDone: () => void }) {
  const { t } = useI18n()
  return (
    <button type="button" role="checkbox" aria-checked="false" aria-label={t('web.swipe.markDone', { title: item.title })} disabled={busy} onClick={onDone} className="-ml-3 flex size-11 shrink-0 items-center justify-center disabled:opacity-45" data-testid="done-circle">
      {busy ? <Spinner className="size-5" /> : <span className="size-6 rounded-full border-2 border-border-strong" aria-hidden />}
    </button>
  )
}

// ---- Inbox ---------------------------------------------------------------------------------------

function InboxTab({ profileId, view, reload, deferred }: { profileId: string; view: PlannerView; reload: () => void; deferred: Deferred }) {
  const { t } = useI18n()
  const { config } = useConfig()
  const levels = useCriticalities(profileOf(config, profileId))
  const groups = groupInbox(view.inbox, view.today, levels)
  const { busy, error, act } = useItemActions(profileId, reload)
  // Creating a tracker issue is asked first; discarding is done at once and can be undone for a few seconds.
  const [confirming, setConfirming] = useState<InboxItem | null>(null)
  const pending = groups.pending.filter((i) => i.id !== deferred.hidden)
  const proposals = view.proposals.filter((p) => `proposal:${p.id}` !== deferred.hidden)
  const empty = pending.length === 0 && proposals.length === 0
  const run = (item: InboxItem, action: InboxAction) => {
    if (action === 'discard') deferred.defer(item.id, t('web.swipe.discarded', { title: item.title }), () => void act(item, 'discard'))
    else if (createsTicket(item, action)) setConfirming(item)
    else void act(item, action)
  }
  const sides = pending.map((item) => swipeActions(item, itemActions(item, view.tracker.create), busy === item.id, t, (action) => run(item, action)))
  const first = sides[0]
  return (
    <div className="pb-6">
      {error && <p className="px-4 pt-3 text-sm text-danger">{error}</p>}
      {proposals.length > 0 && (
        <>
          <SectionTitle>{t('planner.proposals.title')}</SectionTitle>
          <ul className="divide-y divide-border">
            {proposals.map((p) => (
              <ProposalRow key={p.id} profileId={profileId} proposal={p} reload={reload} deferred={deferred} />
            ))}
          </ul>
        </>
      )}
      {empty ? (
        <Empty title={t('planner.inbox.pendingEmpty')} hint={t('web.plan.inboxHint')} />
      ) : (
        <>
          <SectionTitle>{t('planner.inbox.pending')}</SectionTitle>
          {first && <SwipeHint start={first.start.map((a) => a.label)} end={first.end.map((a) => a.label)} />}
          <ul className="divide-y divide-border">
            {pending.map((item, i) => (
              <li key={item.id} className="flex flex-col">
                <SwipeRow label={t('web.swipe.rowActions', { title: item.title })} start={sides[i]!.start} end={sides[i]!.end} testId="inbox-row">
                  <ItemRow item={item} today={view.today} />
                </SwipeRow>
                {confirming?.id === item.id && (
                  <div className="px-4 pb-3">
                    <InlineConfirm question={t('planner.inbox.confirmCreate', { title: item.title })} yes={t('planner.inbox.action.approve')} onNo={() => setConfirming(null)} onYes={() => (setConfirming(null), void act(item, 'approve'))} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function ProposalRow({ profileId, proposal, reload, deferred }: { profileId: string; proposal: MilestoneProposal; reload: () => void; deferred: Deferred }) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const resolve = async (accept: boolean) => {
    setBusy(true)
    try {
      await window.hub.planner.resolveProposal(profileId, proposal.id, accept)
      reload()
    } finally {
      setBusy(false)
    }
  }
  const name = proposal.milestone?.name ?? proposal.before?.name ?? proposal.milestoneId
  const label = proposal.action === 'create' ? 'planner.proposal.create' : proposal.action === 'update' ? 'planner.proposal.update' : 'planner.proposal.delete'
  const text = t(label, { name })
  const start: SwipeAction[] = [{ id: 'apply', label: t('planner.proposals.apply'), icon: <Check aria-hidden />, tone: 'accent', disabled: busy, onSelect: () => void resolve(true) }]
  const end: SwipeAction[] = [{ id: 'reject', label: t('planner.proposals.reject'), icon: <X aria-hidden />, tone: 'danger', disabled: busy, onSelect: () => deferred.defer(`proposal:${proposal.id}`, t('web.swipe.rejected', { title: name }), () => void resolve(false)) }]
  return (
    <li>
      <SwipeRow label={t('web.swipe.rowActions', { title: text })} start={start} end={end} testId="proposal-row">
        <div className="flex flex-col gap-1 px-4 py-3">
          <div className="text-md font-medium">{text}</div>
          {proposal.source.label && <div className="text-xs text-muted">{proposal.source.label}</div>}
        </div>
      </SwipeRow>
    </li>
  )
}

// ---- Tasks ---------------------------------------------------------------------------------------

function TasksTab({ profileId, view, reload, deferred }: { profileId: string; view: PlannerView; reload: () => void; deferred: Deferred }) {
  const { t, tn } = useI18n()
  const { config } = useConfig()
  const levels = useCriticalities(profileOf(config, profileId))
  const groups = groupInbox(view.inbox, view.today, levels)
  const { busy, error, act } = useItemActions(profileId, reload)
  const open = groups.tasks.due.length + groups.tasks.urgent.length + groups.tasks.rest.length + groups.tasks.tracker.length
  const run = (item: InboxItem, action: InboxAction) => {
    if (action === 'discard') deferred.defer(item.id, t('web.swipe.discarded', { title: item.title }), () => void act(item, 'discard'))
    else void act(item, action)
  }
  const shown = (items: InboxItem[]) => items.filter((i) => i.id !== deferred.hidden)
  const section = (title: string, all: InboxItem[]) => {
    const items = shown(all)
    return (
      items.length > 0 && (
        <>
          <SectionTitle>{title}</SectionTitle>
          <ul className="divide-y divide-border">
            {items.map((item) => {
              const actions = itemActions(item, view.tracker.create)
              const { start, end } = swipeActions(item, actions, busy === item.id, t, (action) => run(item, action))
              return (
                <li key={item.id}>
                  <SwipeRow label={t('web.swipe.rowActions', { title: item.title })} start={start} end={end} testId="task-row">
                    <ItemRow item={item} today={view.today} leading={actions.includes('done') ? <DoneCircle item={item} busy={busy === item.id} onDone={() => void act(item, 'done')} /> : undefined} />
                  </SwipeRow>
                </li>
              )
            })}
          </ul>
        </>
      )
    )
  }
  // The words behind the swipe, for the help line: a local task is done to the right, discarded to the left.
  const sample = [...groups.tasks.due, ...groups.tasks.urgent, ...groups.tasks.rest].find((i) => itemActions(i, view.tracker.create).includes('done'))
  const hint = sample ? swipeActions(sample, itemActions(sample, view.tracker.create), false, t, () => {}) : null
  return (
    <div className="pb-6">
      {error && <p className="px-4 pt-3 text-sm text-danger">{error}</p>}
      {open === 0 && <Empty title={t('planner.tasks.empty')} hint={t('planner.tasks.emptyHint')} />}
      {groups.pending.length > 0 && (
        <button type="button" onClick={() => navigate({ screen: 'plan', tab: 'inbox' }, true)} className="mx-4 mt-3 min-h-11 w-[calc(100%-2rem)] rounded-lg bg-accent-soft px-3 py-2 text-left text-sm text-accent">
          {tn('web.plan.waitingInInbox', groups.pending.length)}
        </button>
      )}
      {hint && (
        <div className="pt-3">
          <SwipeHint start={hint.start.map((a) => a.label)} end={hint.end.map((a) => a.label)} />
        </div>
      )}
      {section(t('planner.inbox.tasks.due'), groups.tasks.due)}
      {section(t('planner.inbox.tasks.urgent'), groups.tasks.urgent)}
      {section(t('planner.inbox.tasks.rest'), groups.tasks.rest)}
      {section(t('planner.inbox.tasks.tracker'), groups.tasks.tracker)}
      {section(t('planner.inbox.decisions'), groups.decisions)}
      {section(t('planner.inbox.closed'), groups.closed)}
    </div>
  )
}

// ---- Milestones ----------------------------------------------------------------------------------

export function ProgressBar({ name, progress, elapsed, status }: { name: string; progress: number; elapsed: number; status: MilestoneView['status'] }) {
  const { t } = useI18n()
  const tone = status === 'late' ? 'bg-danger' : status === 'atRisk' ? 'bg-warning' : status === 'done' ? 'bg-info' : 'bg-success'
  return (
    <div className="relative h-2 w-full overflow-hidden rounded-full bg-surface-hover" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={t('planner.milestone.barLabel', { name, progress, elapsed })}>
      <div className={cn('h-full rounded-full', tone)} style={{ width: `${progress}%` }} />
      <div className="absolute top-0 h-full w-px bg-text/60" style={{ left: `${elapsed}%` }} aria-hidden />
    </div>
  )
}

function MilestonesTab({ profileId, view, reload }: { profileId: string; view: PlannerView; reload: () => void }) {
  const { t, formatDate } = useI18n()
  const now = Date.now()
  const [refreshing, setRefreshing] = useState(false)
  const refresh = async () => {
    setRefreshing(true)
    try {
      await window.hub.planner.refreshMilestones(profileId)
      reload()
    } finally {
      setRefreshing(false)
    }
  }
  return (
    <div className="pb-6">
      <SectionTitle
        right={
          <button type="button" disabled={refreshing} onClick={() => void refresh()} className="-my-2.5 inline-flex min-h-11 min-w-11 items-center justify-end gap-1.5 text-sm text-accent disabled:opacity-45">
            <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} aria-hidden />
            {t('planner.milestones.refresh')}
          </button>
        }
      >
        {t('planner.tab.milestones')}
      </SectionTitle>
      {view.milestones.length === 0 ? (
        <Empty title={t('planner.milestones.empty')} hint={t('planner.milestones.emptyHint')} />
      ) : (
        <ul className="divide-y divide-border">
          {view.milestones.map((m) => (
            <li key={m.milestone.id}>
              <button type="button" onClick={() => navigate({ screen: 'milestone', id: m.milestone.id })} className="flex w-full flex-col gap-2 px-4 py-3 text-left active:bg-surface-hover">
                <div className="flex items-start gap-2">
                  <span className="line-clamp-2 min-w-0 flex-1 text-md font-medium break-words">{m.milestone.name}</span>
                  <Badge tone={MILESTONE_STATUS_TONE[m.status]}>{t(MILESTONE_STATUS_LABEL[m.status])}</Badge>
                </div>
                <ProgressBar name={m.milestone.name} progress={m.progress} elapsed={m.elapsed} status={m.status} />
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs text-muted">
                  <span>{t('planner.milestone.progressOf', { progress: m.progress, elapsed: m.elapsed })}</span>
                  <span className="shrink-0 text-end">
                    <span className="whitespace-nowrap">{shortDay(m.milestone.start, now, formatDate)}</span> – <span className="whitespace-nowrap">{shortDay(m.milestone.end, now, formatDate)}</span>
                  </span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
