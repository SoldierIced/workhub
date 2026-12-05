import { ExternalLink, Flag, ListChecks, ListTodo, RotateCcw, SquareArrowOutUpRight, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { availableInboxActions, groupByMilestone, groupInbox, inboxSettings, milestoneHasItem, plannerSettings, trackedState, type InboxAction, type InboxItem, type Person, type TrackedTicket } from '@workhub/core'
import type { MilestoneView } from '@shared/planner-api'
import { Badge, Button, Spinner } from '../../components/atoms'
import { ContextMenuArea, EmptyState, MenuItem, MenuSeparator, ROW_MENU_GROUP, RowMenuButton } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { doneCheck, INBOX_KIND_LABEL, INBOX_KIND_TONE, INBOX_SOURCE_LABEL, INBOX_STATUS_LABEL, MILESTONE_STATUS_LABEL, MILESTONE_STATUS_TONE, PIECE_STATE_LABEL, PIECE_STATE_TONE, plainPreview, selectedShown, tasksInProgress } from '../../lib/planner'
import { requestPlanTab, usePlanItemRequests, usePlanner } from '../../plannerStore'
import { BulkBar, useInboxActions } from './InboxTab'
import { ItemMilestones } from './ItemMilestones'
import { MilestoneBar } from './MilestonesTab'
import { InboxItemSheet, MilestoneSheet } from './PlanItemSheets'
import { leaveSheet, PLAN_ROW_ATTR, ROW_TITLE_ATTR, useCloseWhenGone, useSheetSteps } from './PlanSheet'
import { applyFilters, NO_FILTERS, PlanFilters, PlanToolbar, type InboxFilters } from './PlanToolbar'
import type { PlanTabContext } from './planTabs'

/** Open work in the order of the inbox's "My tasks": overdue or due today, then urgent, then the rest, then those the tracker decides on. */
function inWorkOrder(items: readonly InboxItem[], today: string, levels: Parameters<typeof groupInbox>[2]): InboxItem[] {
  const g = groupInbox(items, today, levels).tasks
  return [...g.due, ...g.urgent, ...g.rest, ...g.tracker]
}

const ROW_CONTROLS = 'button, a, input, select, textarea, label, [role="menuitem"], [role="menuitemcheckbox"]'
/** The row's own controls (buttons, links, fields, menu items) act by themselves; a click anywhere else on the row opens it. */
export const clickOpensRow = (target: EventTarget | null): boolean => !(target as Partial<Element> | null)?.closest?.(ROW_CONTROLS)

/** A selected row in a Plan list: the accent's soft tint and a 2 px edge, as in the Inbox. */
export const ROW_OPEN = 'bg-accent-soft shadow-[inset_2px_0_0_var(--color-accent)]'

export interface TaskRowProps {
  item: InboxItem
  people: readonly Person[]
  profileId: string
  ticketState?: TrackedTicket
  /** The item's milestone chips (none for a decision). */
  milestones?: ReactNode
  /** Its sheet is open: the row stays marked. */
  open: boolean
  /** "Select" is on: the checkbox picks the row for the bulk edit instead of marking it done. */
  selecting: boolean
  selected: boolean
  onSelect: (on: boolean) => void
  busy: boolean
  onOpen: () => void
  onAction?: (action: InboxAction) => void
}

/**
 * One item of the Tasks tab. The checkbox always means "done" (ticked on a done item, where
 * unticking reopens it); with "Select" on it picks the row instead. Kind and title, the ticket and
 * its state, and the "⋯" menu (also on a right click) on one line; the body and the facts under it.
 * A click on the row opens it in the sheet.
 */
export function TaskRow({ item, people, profileId, ticketState, milestones, open, selecting, selected, onSelect, busy, onOpen, onAction }: TaskRowProps) {
  const { t, tn, formatDate } = useI18n()
  const names = (item.people ?? []).map((id) => people.find((p) => p.id === id)?.name).filter(Boolean)
  const due = item.due ? formatDate(new Date(`${item.due}T00:00:00`), { day: 'numeric', month: 'short' }) : null
  const ticketUrl = item.ticket?.url ?? ticketState?.url
  const check = doneCheck(item)
  const selectable = item.status === 'local' || item.status === 'pending'
  const actions = onAction ? availableInboxActions(item) : []
  const activate = () => (selecting ? selectable && onSelect(!selected) : onOpen())
  const lead = selecting ? (
    selectable ? (
      <input type="checkbox" className="size-4 shrink-0 accent-[var(--color-accent)]" checked={selected} onChange={(e) => onSelect(e.target.checked)} aria-label={t('planner.inbox.select', { title: item.title })} />
    ) : null
  ) : check && onAction ? (
    <input
      type="checkbox"
      className="size-4 shrink-0 accent-[var(--color-accent)]"
      checked={check.checked}
      disabled={busy}
      onChange={() => onAction(check.action)}
      aria-label={t(check.action === 'done' ? 'planner.check.done' : 'planner.check.reopen', { title: item.title })}
    />
  ) : null
  const menu = (
    <>
      <MenuItem icon={<SquareArrowOutUpRight />} onSelect={() => window.hub.planner.openWindow({ profileId, kind: 'inbox', id: item.id })}>
        {t('planner.triage.window')}
      </MenuItem>
      {item.link && (
        <MenuItem icon={<ExternalLink />} onSelect={() => window.hub.openExternal(item.link!, profileId)}>
          {t('planner.inbox.openLink')}
        </MenuItem>
      )}
      {actions.includes('reopen') && !check && (
        <MenuItem icon={<RotateCcw />} onSelect={() => onAction?.('reopen')}>
          {t('planner.inbox.action.reopen')}
        </MenuItem>
      )}
      {actions.includes('discard') && (
        <>
          <MenuSeparator />
          <MenuItem icon={<Trash2 />} danger disabled={busy} onSelect={() => onAction?.('discard')}>
            {t('planner.inbox.action.discard')}
          </MenuItem>
        </>
      )}
    </>
  )
  return (
    <ContextMenuArea menu={menu}>
      <li
        {...{ [PLAN_ROW_ATTR]: item.id }}
        className={cn(ROW_MENU_GROUP, 'flex flex-col gap-1 border-b border-border px-4 py-2.5 transition-colors duration-150 first:rounded-t-lg last:rounded-b-lg last:border-b-0', open ? ROW_OPEN : selected ? 'bg-accent-soft' : 'hover:bg-surface-hover')}
        data-testid="inbox-item"
        data-open={open || undefined}
        onClick={(e: MouseEvent) => clickOpensRow(e.target) && activate()}
      >
        <div className="flex items-center gap-3">
          {/* The checkbox's place is kept on every row, so titles line up whether a row has one or not. */}
          <span className="flex size-4 shrink-0 items-center justify-center">{lead}</span>
          <p className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <Badge tone={INBOX_KIND_TONE[item.kind]}>{t(INBOX_KIND_LABEL[item.kind])}</Badge>
            <button type="button" aria-current={open || undefined} {...{ [ROW_TITLE_ATTR]: '' }} className={cn('min-w-0 break-words rounded-sm text-left font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40', item.status === 'done' && 'text-muted line-through decoration-subtle')} onClick={activate}>
              {item.title}
            </button>
          </p>
          <div className="flex shrink-0 items-center gap-1">
            {item.ticket && (
              <Button size="sm" variant="ghost" className="font-mono" onClick={() => ticketUrl && window.hub.openExternal(ticketUrl, profileId)} disabled={!ticketUrl}>
                {item.ticket.key}
              </Button>
            )}
            {item.ticket && (item.status === 'local' || item.status === 'ticket') && (
              <Badge tone={PIECE_STATE_TONE[trackedState(ticketState)]}>{ticketState?.status && trackedState(ticketState) !== 'unknown' ? ticketState.status : t(PIECE_STATE_LABEL[trackedState(ticketState)])}</Badge>
            )}
            {(item.status === 'done' || item.status === 'discarded') && <span className="px-1 text-xs text-subtle">{t(INBOX_STATUS_LABEL[item.status])}</span>}
            {busy && <Spinner />}
            <RowMenuButton label={t('planner.row.more', { title: item.title })} visible={open}>
              {menu}
            </RowMenuButton>
          </div>
        </div>
        {item.detail && <p className="line-clamp-2 whitespace-pre-wrap text-sm text-muted">{plainPreview(item.detail)}</p>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
          {milestones}
          <span>{item.source.label ? `${t(INBOX_SOURCE_LABEL[item.source.type])}: ${item.source.label}` : t(INBOX_SOURCE_LABEL[item.source.type])}</span>
          {item.area && <span>{item.area}</span>}
          {item.criticality && <span className="font-medium text-text">{item.criticality}</span>}
          {due && <span>{t('planner.inbox.due', { date: due })}</span>}
          {names.length > 0 && <span>{names.join(', ')}</span>}
          {(item.links?.length ?? 0) > 0 && <span>{tn('planner.links.count', item.links!.length)}</span>}
        </div>
      </li>
    </ContextMenuArea>
  )
}

type Opened = { kind: 'inbox' | 'milestone'; id: string }

/**
 * Tasks: the work you took on (local tasks and bugs, and those that follow a ticket), grouped by the
 * milestone they move forward, then the ones in no milestone; decisions and what closed this week
 * below. What still waits for review stays on the Inbox tab. The lists take the whole width; a
 * click opens the item (or a group's milestone) in a sheet over them.
 */
export function TasksTab({ profile }: PlanTabContext) {
  const { t, tn, formatDate } = useI18n()
  const { view } = usePlanner(profile.id, true)
  const settings = inboxSettings(plannerSettings(profile))
  const people = plannerSettings(profile).people
  const [filters, setFilters] = useState<InboxFilters>(NO_FILTERS)
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [opened, setOpened] = useState<Opened | null>(null)
  const { busy, onAction, dialog } = useInboxActions(profile.id, (id) => setSelected((s) => s.filter((x) => x !== id)), settings.project)
  const items = view?.inbox ?? []
  const milestones = view?.milestones ?? []
  const today = view?.today ?? ''
  const shown = useMemo(() => applyFilters(items, filters), [items, filters])
  // Only what is still listed counts: a row a refresh removed never gets the bulk edit.
  const picked = useMemo(() => selectedShown(selected, shown), [selected, shown])
  // Another filter shows other rows: the selection (and its pending edit) starts over.
  useEffect(() => setSelected([]), [filters])
  const all = groupInbox(shown, today, settings.criticalities)
  const open = tasksInProgress(all)
  const byMilestone = groupByMilestone(open, milestones, (m) => m.milestone)
  const pendingOf = (m: MilestoneView) => items.filter((i) => i.status === 'pending' && milestoneHasItem(m.milestone, i)).length
  const areas = [...new Set([...settings.areas, ...items.map((i) => i.area).filter((a): a is string => Boolean(a))])]
  const day = (d: string) => formatDate(new Date(`${d}T00:00:00`), { day: 'numeric', month: 'short' })
  const groups = byMilestone.groups.map((g) => ({ ...g, items: inWorkOrder(g.items, today, settings.criticalities) }))
  // The rows in the order shown, each once (a task in two milestones shows twice): what ↑ and ↓ step through.
  const order = [...new Set([...groups.flatMap((g) => g.items), ...byMilestone.loose, ...all.decisions, ...all.closed].map((i) => i.id))]
  const openItem = opened?.kind === 'inbox' ? items.find((i) => i.id === opened.id) : undefined
  const openRow = opened?.kind === 'milestone' ? milestones.find((r) => r.milestone.id === opened.id) : undefined
  useCloseWhenGone(opened !== null, Boolean(openItem || openRow), Boolean(view), () => setOpened(null))
  // Another item in the sheet, or none: never while the sheet's form holds changes it would throw away.
  const show = (next: Opened | null) => (next && opened && next.kind === opened.kind && next.id === opened.id ? undefined : leaveSheet(() => setOpened(next)))
  useSheetSteps(opened?.kind === 'milestone' ? groups.map((g) => g.milestone.milestone.id) : order, opened?.id ?? null, (id) => opened && show({ kind: opened.kind, id }))
  const openMilestone = (id: string) => show({ kind: 'milestone', id })
  // An item asked for from elsewhere (the command palette) opens in the sheet.
  const showRef = useRef(show)
  showRef.current = show
  usePlanItemRequests('inbox', useCallback((id: string) => showRef.current({ kind: 'inbox', id }), []))
  const toggleSelecting = () =>
    leaveSheet(() => {
      setSelecting((on) => !on)
      setSelected([])
      setOpened(null)
    })

  const row = (item: InboxItem, under?: string, loose = false) => {
    // A loose task, or one already closed, shows a quiet "Pick a milestone", not a warning on every row.
    const quiet = loose || item.status === 'done' || item.status === 'discarded'
    return (
    <TaskRow
      key={item.id}
      item={item}
      people={people}
      profileId={profile.id}
      ticketState={view?.itemTickets[item.id]}
      open={opened?.kind === 'inbox' && opened.id === item.id}
      selecting={selecting}
      selected={selected.includes(item.id)}
      onSelect={(on) => setSelected((s) => (on ? [...s, item.id] : s.filter((x) => x !== item.id)))}
      busy={busy === item.id}
      onOpen={() => show({ kind: 'inbox', id: item.id })}
      onAction={onAction(item)}
      milestones={item.kind === 'decision' ? undefined : <ItemMilestones item={item} milestones={milestones} profileId={profile.id} hide={under} onOpen={openMilestone} quiet={quiet} />}
    />
    )
  }
  const list = (rows: ReactNode) => <ul className="rounded-lg border border-border bg-surface shadow-sm">{rows}</ul>
  const heading = (title: string, count: number) => (
    <h2 className="flex items-baseline gap-2 px-1 text-md font-semibold">
      {title} <span className="text-sm font-normal text-subtle tabular-nums">{count}</span>
    </h2>
  )
  const section = (title: string, rows: InboxItem[], testId: string) =>
    rows.length === 0 ? null : (
      <section className="flex flex-col gap-2" data-testid={testId}>
        {heading(title, rows.length)}
        {list(rows.map((i) => row(i)))}
      </section>
    )

  const toolbar = (
    <PlanToolbar title={t('planner.tab.tasks')} count={open.length} hint={t('planner.toolbar.tasksHint')}>
      {items.some((i) => i.status !== 'pending') && <PlanFilters filters={filters} onChange={setFilters} areas={areas} />}
      <Button
        icon={<ListChecks className="size-3.5" aria-hidden />}
        aria-pressed={selecting}
        // Pressed: the accent's tint, over the secondary look (an attribute variant outweighs the variant's own classes).
        className="aria-pressed:border-accent/50 aria-pressed:bg-accent-soft aria-pressed:text-accent aria-pressed:hover:bg-accent-soft"
        onClick={toggleSelecting}
        data-testid="tasks-select"
      >
        {t('planner.select.toggle')}
      </Button>
    </PlanToolbar>
  )

  if (!view) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted" role="status">
        <Spinner /> {t('plan.loading')}
      </p>
    )
  }

  const nothing = open.length === 0 && all.decisions.length === 0 && all.closed.length === 0
  return (
    <div className="flex flex-col gap-4">
      {toolbar}
      <BulkBar profileId={profile.id} items={items} selected={picked} onDone={() => setSelected([])} areas={areas} criticalities={settings.criticalities} selecting={selecting} />

      {nothing ? (
        <EmptyState compact icon={<ListTodo className="size-5" aria-hidden />} title={t('planner.tasks.empty')} description={t('planner.tasks.emptyHint')} />
      ) : (
        <>
          {groups.map(({ milestone: m, items: rows }) => {
            const waiting = pendingOf(m)
            const on = opened?.kind === 'milestone' && opened.id === m.milestone.id
            return (
              <section key={m.milestone.id} className="flex flex-col gap-2" data-testid="tasks-milestone">
                <div className={cn('-mx-1 flex flex-col gap-1.5 rounded-md px-2 py-1 transition-colors duration-150', on && ROW_OPEN)} {...{ [PLAN_ROW_ATTR]: m.milestone.id }}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Flag className="size-4 shrink-0 text-subtle" aria-hidden />
                    <button type="button" aria-current={on || undefined} {...{ [ROW_TITLE_ATTR]: '' }} className="min-w-0 break-words rounded-sm text-left text-md font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40" onClick={() => openMilestone(m.milestone.id)}>
                      {m.milestone.name}
                    </button>
                    <Badge tone={MILESTONE_STATUS_TONE[m.status]}>{t(MILESTONE_STATUS_LABEL[m.status])}</Badge>
                    <span className="text-sm text-subtle">{t('planner.tasks.milestoneFacts', { progress: m.progress, end: day(m.milestone.end), count: rows.length })}</span>
                  </div>
                  <MilestoneBar row={m} label={t('planner.tasks.progressOf', { name: m.milestone.name })} />
                </div>
                {list(rows.map((i) => row(i, m.milestone.id)))}
                {waiting > 0 && (
                  <button type="button" className="self-start px-1 text-sm text-accent hover:underline" onClick={() => requestPlanTab('inbox')}>
                    {tn('planner.tasks.waitingInInbox', waiting)}
                  </button>
                )}
              </section>
            )
          })}

          {byMilestone.loose.length > 0 && (
            <section className="flex flex-col gap-2" data-testid="tasks-loose">
              {heading(byMilestone.groups.length > 0 ? t('planner.tasks.noMilestone') : t('planner.inbox.tasks'), byMilestone.loose.length)}
              {byMilestone.groups.length > 0 && <p className="px-1 text-xs text-subtle">{t('planner.tasks.noMilestoneHint')}</p>}
              {list(byMilestone.loose.map((i) => row(i, undefined, byMilestone.groups.length > 0)))}
            </section>
          )}

          {section(t('planner.inbox.decisions'), all.decisions, 'tasks-decisions')}
          {section(t('planner.inbox.closed'), all.closed, 'tasks-closed')}
        </>
      )}

      {openItem && (
        <InboxItemSheet
          key={openItem.id}
          profile={profile}
          view={view}
          item={openItem}
          ticketState={view.itemTickets[openItem.id]}
          busy={busy === openItem.id}
          onAction={onAction(openItem)}
          onOpenMilestone={openMilestone}
          onClose={() => setOpened(null)}
        />
      )}
      {openRow && <MilestoneSheet key={openRow.milestone.id} profile={profile} view={view} row={openRow} onOpenTask={(id) => show({ kind: 'inbox', id })} onClose={() => setOpened(null)} />}
      {dialog}
    </div>
  )
}
