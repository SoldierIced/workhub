import { ArrowRightLeft, Check, ExternalLink, MoreHorizontal, Pencil, RotateCcw, SquareArrowOutUpRight, Trash2, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { availableInboxActions, milestoneHasItem, openTicketsAt, plannerSettings, type InboxAction, type InboxItem, type Profile, type TrackedTicket } from '@workhub/core'
import type { MilestoneView, PlannerView } from '@shared/planner-api'
import { Badge, Button, IconButton, Spinner } from '../../components/atoms'
import { ConfirmDeleteDialog, Markdown, Menu, MenuItem, MenuSeparator, useToast } from '../../components/molecules'
import { useConfig } from '../../configStore'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { errorText } from '../../lib/errorText'
import { explainsBehind, formToMilestone, INBOX_KIND_LABEL, INBOX_KIND_TONE, INBOX_SOURCE_LABEL, INBOX_STATUS_LABEL, itemShare, MILESTONE_STATUS_LABEL, MILESTONE_STATUS_TONE, milestoneToForm, openTicketsSummary, type MilestoneForm } from '../../lib/planner'
import { relativeTime } from '../../lib/pullRequests'
import { Fact, KeyCap } from './InboxTriage'
import { ItemMilestones } from './ItemMilestones'
import { OpenTicketsList } from './MilestoneOpenTickets'
import { PiecesList } from './MilestonePieces'
import { MilestoneBar, MilestoneEditor } from './MilestonesTab'
import { MoveMilestoneDialog, useCanMove } from './MoveMilestone'
import { ChangedNotice, dayDate, History, InboxEditor, LinksList, TicketFact, toInboxForm, useEditRequest, type InboxForm } from './PlanItemDetail'
import { PlanSheet, SHEET_HEADING, SHEET_HEADING_FOCUS, useEscapeToForm } from './PlanSheet'

/** A section of a sheet under a rule: a small heading, a line beside it, and what it holds. */
export function SheetSection({ title, aside, children, testId }: { title: string; aside?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-1.5 border-t border-border pt-3" data-testid={testId}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        {aside && <span className="text-xs text-subtle">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

/** "↑ ↓ next": how to move to the next row while the sheet is open. */
export function StepHint() {
  const { t } = useI18n()
  return (
    <span className="ml-auto flex items-center gap-1 text-xs text-subtle">
      <KeyCap>↑</KeyCap>
      <KeyCap>↓</KeyCap>
      {t('planner.triage.next')}
    </span>
  )
}

/**
 * What a task's sheet ends with: mark it done (or reopen it), discard it, and how to go to the
 * next one. Rendered on its own for tests.
 */
export function InboxSheetActions({ item, busy, onAction }: { item: Pick<InboxItem, 'status' | 'kind'>; busy: boolean; onAction: (action: InboxAction) => void }) {
  const { t } = useI18n()
  const actions = availableInboxActions(item)
  return (
    <div className="flex w-full flex-wrap items-center gap-2" role="group" aria-label={t('planner.sheet.actions')} data-testid="plan-sheet-actions">
      {actions.includes('done') && (
        <Button icon={busy ? <Spinner /> : <Check className="size-3.5" aria-hidden />} disabled={busy} onClick={() => onAction('done')}>
          {t('planner.sheet.markDone')}
        </Button>
      )}
      {actions.includes('reopen') && (
        <Button icon={busy ? <Spinner /> : <RotateCcw className="size-3.5" aria-hidden />} disabled={busy} onClick={() => onAction('reopen')}>
          {t('planner.inbox.action.reopen')}
        </Button>
      )}
      {actions.includes('discard') && (
        <Button variant="ghost" icon={<X className="size-3.5" aria-hidden />} disabled={busy} onClick={() => onAction('discard')}>
          {t('planner.inbox.action.discard')}
        </Button>
      )}
      <StepHint />
    </div>
  )
}

/**
 * An inbox item (a task, a bug or a decision you took on) in the Plan's side sheet: its kind and
 * where it came from, its whole body and links, its facts, its ticket and the milestone it counts
 * toward; the pencil edits it in place and the arrow opens its own window. The bar at the bottom
 * marks it done or discards it.
 */
export function InboxItemSheet({ profile, view, item, ticketState, busy, onAction, onOpenMilestone, onClose, editRequest = 0 }: { profile: Profile; view: PlannerView; item: InboxItem; ticketState: TrackedTicket | undefined; busy: boolean; onAction: (action: InboxAction) => void; onOpenMilestone: (id: string) => void; onClose: () => void; editRequest?: number }) {
  const { t, formatDate } = useI18n()
  const [editing, setEditing] = useState<{ form: InboxForm; since: number | undefined } | null>(null)
  const edit = () => setEditing({ form: toInboxForm(item), since: item.updatedAt })
  useEditRequest(editRequest, edit, editing !== null)
  const formArea = useRef<HTMLDivElement>(null)
  useEscapeToForm(formArea, editing !== null)
  const people = plannerSettings(profile).people
  const names = (item.people ?? []).map((id) => people.find((p) => p.id === id)?.name ?? id)
  const source = item.source.label ? `${t(INBOX_SOURCE_LABEL[item.source.type])}: ${item.source.label}` : t(INBOX_SOURCE_LABEL[item.source.type])
  const member = view.milestones.filter((m) => milestoneHasItem(m.milestone, item))
  const share = member.length === 1 ? itemShare(member[0]!, item) : undefined
  const none = <span className="font-normal text-subtle">{t('planner.inbox.none')}</span>
  const closed = item.status === 'done' || item.status === 'discarded'
  const hasTicket = Boolean(item.ticket) || (item.status === 'local' && item.kind !== 'decision')
  return (
    <PlanSheet
      label={t('planner.sheet.label', { title: item.title })}
      rowId={item.id}
      testId="plan-sheet"
      onClose={onClose}
      bodyClassName="gap-4 px-5 py-4"
      title={
        <>
          <Badge tone={INBOX_KIND_TONE[item.kind]}>{t(INBOX_KIND_LABEL[item.kind])}</Badge>
          {closed && <Badge tone={item.status === 'done' ? 'success' : 'neutral'}>{t(INBOX_STATUS_LABEL[item.status])}</Badge>}
          <span className="min-w-0 truncate text-xs text-subtle">{source}</span>
        </>
      }
      actions={
        <>
          {item.link && <IconButton size="sm" label={t('planner.inbox.openLink')} icon={<ExternalLink className="size-3.5" aria-hidden />} onClick={() => window.hub.openExternal(item.link!, profile.id)} />}
          {!editing && <IconButton size="sm" label={t('planner.detail.edit')} icon={<Pencil className="size-3.5" aria-hidden />} onClick={edit} data-testid="plan-sheet-edit" />}
          <IconButton size="sm" label={t('planner.triage.window')} icon={<SquareArrowOutUpRight className="size-3.5" aria-hidden />} onClick={() => window.hub.planner.openWindow({ profileId: profile.id, kind: 'inbox', id: item.id })} />
        </>
      }
      footer={editing ? undefined : <InboxSheetActions item={item} busy={busy} onAction={onAction} />}
    >
      {editing ? (
        <div ref={formArea} className="flex flex-col gap-4">
          <h2 {...SHEET_HEADING} className={cn('text-lg leading-snug font-semibold break-words', SHEET_HEADING_FOCUS)}>{item.title}</h2>
          <ChangedNotice since={editing.since} now={item.updatedAt} />
          <InboxEditor profile={profile} item={item} initial={editing.form} onDone={() => setEditing(null)} />
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <h2 {...SHEET_HEADING} className={cn('text-lg leading-snug font-semibold break-words', SHEET_HEADING_FOCUS)}>{item.title}</h2>
            {item.detail ? <Markdown text={item.detail} profileId={profile.id} breaks className="min-w-0 break-words text-sm leading-relaxed text-muted" /> : <p className="text-sm text-subtle">{t('planner.detail.noBody')}</p>}
            {(item.link || (item.links?.length ?? 0) > 0) && <LinksList link={item.link} links={item.links} profileId={profile.id} />}
          </div>
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3 border-t border-border pt-3 text-sm">
            <Fact label={t('planner.inbox.area')}>{item.area ?? none}</Fact>
            <Fact label={t('planner.inbox.criticality')}>{item.criticality ?? none}</Fact>
            <Fact label={t('planner.inbox.people')}>{names.length ? names.join(', ') : none}</Fact>
            {item.due && <Fact label={t('planner.inbox.dueLabel')}>{formatDate(dayDate(item.due), { day: 'numeric', month: 'short', year: 'numeric' })}</Fact>}
          </dl>
          {hasTicket && (
            <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="plan-sheet-ticket">
              <span className="text-xs text-subtle">{t('planner.detail.ticket')}</span>
              <TicketFact profile={profile} item={item} state={ticketState} />
            </div>
          )}
          {item.kind !== 'decision' && (
            <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="plan-sheet-milestone">
              <span className="text-xs text-subtle">{t('planner.triage.milestone')}</span>
              <ItemMilestones item={item} milestones={view.milestones} profileId={profile.id} onOpen={onOpenMilestone} field quiet />
              {share !== undefined && <span className="text-xs text-subtle tabular-nums">{t('planner.sheet.weighs', { share: Math.round(share) })}</span>}
            </div>
          )}
          <History createdAt={item.createdAt} updatedAt={item.updatedAt} updatedBy={item.updatedBy} closedAt={item.closedAt} />
        </>
      )}
    </PlanSheet>
  )
}

/** "25% done  57% of the time gone", and the ticket counts at the right when it is counted. */
export function MilestoneNumbers({ row }: { row: Pick<MilestoneView, 'progress' | 'elapsed' | 'counts'> }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-muted" data-testid="milestone-numbers">
      <span>
        <b className="font-semibold text-text tabular-nums">{row.progress}%</b> {t('planner.sheet.progress')}
      </span>
      <span>
        <b className="font-semibold text-text tabular-nums">{row.elapsed}%</b> {t('planner.sheet.elapsed')}
      </span>
      {row.counts && <span className="ml-auto text-xs text-subtle tabular-nums">{t('planner.milestone.counts', { done: row.counts.done, total: row.counts.total, inProgress: row.counts.inProgress })}</span>}
    </div>
  )
}

/**
 * A milestone in the Plan's side sheet: its status and dates, the bar with the two numbers that
 * matter (done against time gone), its notes, why it is behind and its open tickets, its pieces,
 * links and history. The pencil edits it in place; the "⋯" menu moves it to another profile or
 * deletes it (after asking).
 */
export function MilestoneSheet({ profile, view, row, onOpenTask, onClose, editRequest = 0 }: { profile: Profile; view: PlannerView; row: MilestoneView; onOpenTask?: (itemId: string) => void; onClose: () => void; editRequest?: number }) {
  const { t, tn, locale, formatDate } = useI18n()
  const toast = useToast()
  const snap = useConfig()
  const canMove = useCanMove(profile.id)
  const [editing, setEditing] = useState<{ form: MilestoneForm; since: number | undefined } | null>(null)
  const [moving, setMoving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const m = row.milestone
  const now = Date.now()
  const edit = () => setEditing({ form: milestoneToForm(m, view.today), since: m.updatedAt })
  useEditRequest(editRequest, edit, editing !== null)
  const formArea = useRef<HTMLDivElement>(null)
  useEscapeToForm(formArea, editing !== null)
  const trackers = (snap?.config.connections ?? []).filter((c) => c.kind === 'tracker')
  const short = (d: string) => formatDate(dayDate(d), { day: 'numeric', month: 'short' })
  const proposed = view.proposals.some((p) => p.milestoneId === m.id)
  const open = row.counts?.open

  const save = async (form: MilestoneForm) => {
    try {
      const r = await window.hub.planner.saveMilestone(profile.id, formToMilestone(form, m.id))
      if (!r.ok) {
        toast(r.error, 'danger')
        return false
      }
      setEditing(null)
      return true
    } catch (e) {
      toast(errorText(e), 'danger')
      return false
    }
  }
  const toggleLink = async (index: number, done: boolean) => {
    if (m.source.kind !== 'items') return
    const items = m.source.items.map((p, i) => (i === index && p.kind === 'link' ? { ...p, done } : p))
    const { createdAt: _c, updatedAt: _u, updatedBy: _b, ...rest } = m
    try {
      const r = await window.hub.planner.saveMilestone(profile.id, { ...rest, source: { kind: 'items', items } })
      if (!r.ok) toast(r.error, 'danger')
    } catch (e) {
      toast(errorText(e), 'danger')
    }
  }
  const remove = async () => {
    try {
      const r = await window.hub.planner.deleteMilestone(profile.id, m.id)
      if (!r.ok) return toast(r.error, 'danger')
      onClose()
    } catch (e) {
      toast(errorText(e), 'danger')
    }
  }
  const countedBy = m.source.kind === 'tracker' ? t('planner.milestone.source.tracker') : m.source.kind === 'manual' ? t('planner.milestone.source.manual') : t('planner.milestone.source.items')

  return (
    <PlanSheet
      label={t('planner.sheet.label', { title: m.name })}
      rowId={m.id}
      testId="plan-sheet"
      onClose={onClose}
      bodyClassName="gap-4 px-5 py-4"
      title={
        <>
          <Badge tone={MILESTONE_STATUS_TONE[row.status]}>{t(MILESTONE_STATUS_LABEL[row.status])}</Badge>
          <span className="min-w-0 truncate text-xs text-subtle tabular-nums">{t('planner.milestone.dates', { start: short(m.start), end: short(m.end) })}</span>
        </>
      }
      actions={
        <>
          {m.link && <IconButton size="sm" label={t('planner.milestone.openLink')} icon={<ExternalLink className="size-3.5" aria-hidden />} onClick={() => window.hub.openExternal(m.link!, profile.id)} />}
          {!editing && <IconButton size="sm" label={t('planner.detail.edit')} icon={<Pencil className="size-3.5" aria-hidden />} onClick={edit} data-testid="plan-sheet-edit" />}
          <IconButton size="sm" label={t('planner.triage.window')} icon={<SquareArrowOutUpRight className="size-3.5" aria-hidden />} onClick={() => window.hub.planner.openWindow({ profileId: profile.id, kind: 'milestone', id: m.id })} />
          <Menu trigger={<IconButton size="sm" label={t('planner.milestone.more', { name: m.name })} icon={<MoreHorizontal className="size-4" aria-hidden />} data-testid="plan-sheet-more" />}>
            {canMove && (
              <>
                <MenuItem icon={<ArrowRightLeft />} onSelect={() => setMoving(true)}>
                  {t('planner.move.button')}
                </MenuItem>
                <MenuSeparator />
              </>
            )}
            <MenuItem icon={<Trash2 />} danger onSelect={() => setDeleting(true)} testId="plan-sheet-delete">
              {t('planner.milestone.delete')}
            </MenuItem>
          </Menu>
        </>
      }
    >
      {editing ? (
        <div ref={formArea} className="flex flex-col gap-4">
          <h2 {...SHEET_HEADING} className={cn('text-lg leading-snug font-semibold break-words', SHEET_HEADING_FOCUS)}>{m.name}</h2>
          <ChangedNotice since={editing.since} now={m.updatedAt} />
          <MilestoneEditor profileId={profile.id} inbox={view.inbox} initial={editing.form} takenIds={[]} trackers={trackers} canSearch={view.tracker.search} onSave={save} onCancel={() => setEditing(null)} />
        </div>
      ) : (
        <>
          <h2 {...SHEET_HEADING} className={cn('text-lg leading-snug font-semibold break-words', SHEET_HEADING_FOCUS)}>{m.name}</h2>
          <div className="flex flex-col gap-2">
            <MilestoneBar row={row} label={t('planner.milestone.barLabel', { name: m.name, progress: row.progress, elapsed: row.elapsed })} />
            <MilestoneNumbers row={row} />
          </div>
          {proposed && (
            <p role="status" className="rounded-md bg-info-soft px-3 py-2 text-sm text-info">
              {t('planner.detail.proposalPending')}
            </p>
          )}
          {row.error && (
            <p role="status" className="text-sm text-danger">
              {t('planner.milestone.countFailed', { message: row.error })}
            </p>
          )}
          {m.notes && <Markdown text={m.notes} profileId={profile.id} breaks className="min-w-0 break-words text-sm leading-relaxed text-muted" />}
          {open && open.total > 0 && (
            <SheetSection title={t('planner.open.title')} aside={explainsBehind(row.status) ? openTicketsSummary(openTicketsAt(open, now), tn) : undefined} testId="plan-sheet-open">
              <OpenTicketsList open={open} profileId={profile.id} name={m.name} now={now} />
            </SheetSection>
          )}
          {row.pieces && (
            <SheetSection title={t('planner.pieces.title')}>
              <PiecesList pieces={row.pieces} profileId={profile.id} onOpenTask={onOpenTask ?? ((itemId) => window.hub.planner.openWindow({ profileId: profile.id, kind: 'inbox', id: itemId }))} onToggleLink={(i, done) => void toggleLink(i, done)} />
            </SheetSection>
          )}
          {(m.link || (m.links?.length ?? 0) > 0) && (
            <SheetSection title={t('planner.links.title')}>
              <LinksList link={m.link} links={m.links} profileId={profile.id} />
            </SheetSection>
          )}
          <SheetSection title={t('planner.detail.countedBy')}>
            <p className="text-sm text-muted">
              {m.source.kind === 'tracker' ? <code className="font-mono text-xs break-all">{m.source.query}</code> : countedBy}
              {row.counts && <span className="text-subtle"> · {t('planner.milestone.counted', { time: relativeTime(row.counts.at, now, locale) })}</span>}
              {m.source.kind === 'tracker' && !row.counts && !row.error && <span className="text-subtle"> · {t('planner.milestone.notCounted')}</span>}
            </p>
          </SheetSection>
          <History createdAt={m.createdAt} updatedAt={m.updatedAt} updatedBy={m.updatedBy} />
        </>
      )}
      <MoveMilestoneDialog profile={profile} milestoneId={m.id} name={m.name} open={moving} onOpenChange={setMoving} />
      <ConfirmDeleteDialog name={m.name} open={deleting} onOpenChange={setDeleting} title={t('planner.milestone.confirmDelete', { name: m.name })} onConfirm={() => void remove()} />
    </PlanSheet>
  )
}
