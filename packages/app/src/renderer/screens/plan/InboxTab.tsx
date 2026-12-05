import { ChevronRight, Inbox, Plus } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { availableInboxActions, groupInbox, inboxSettings, plannerSettings, type CriticalityLevel, type InboxAction, type InboxItem } from '@workhub/core'
import { Button, Input, Select, Spinner } from '../../components/atoms'
import { ConfirmDeleteDialog, Dialog, EmptyState, Field, useToast } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { isEditable } from '../../lib/composer-focus'
import { errorText } from '../../lib/errorText'
import { BULK_CLEAR, BULK_KEEP, bulkChangeCount, createsTicket, bulkFormToPatch, EMPTY_BULK_FORM, EMPTY_ITEM_FORM, INBOX_DECISION_KEYS, selectedShown, stepSelection, tasksInProgress, triageSelection, type BulkForm, type InboxItemForm } from '../../lib/planner'
import { useNow } from '../../lib/usage'
import { AddItemDialog } from './AddItemDialog'
import { DecisionBar, TriageDetail, TriageRow } from './InboxTriage'
import { applyFilters, NO_FILTERS, PlanFilters, PlanToolbar, type InboxFilters } from './PlanToolbar'
import { requestPlanTab, usePlanner } from '../../plannerStore'
import type { PlanTabContext } from './planTabs'

export { applyFilters, NO_FILTERS, type InboxFilters } from './PlanToolbar'
export { PeoplePicker } from './PeoplePicker'

/**
 * Area, criticality or due date for the selected items at once. `selected` holds only rows still on
 * screen (see `selectedShown`); the form starts over whenever the selection empties. With
 * `selecting` (the Tasks tab's "Select" is on) the bar shows before anything is ticked, so ticking
 * the first row moves nothing under the pointer.
 */
export function BulkBar({ profileId, items, selected, onDone, areas, criticalities, selecting = false }: { profileId: string; items: readonly InboxItem[]; selected: string[]; onDone: () => void; areas: string[]; criticalities: readonly CriticalityLevel[]; selecting?: boolean }) {
  const { t, tn } = useI18n()
  const toast = useToast()
  const [bulk, setBulk] = useState<BulkForm>(EMPTY_BULK_FORM)
  const titleId = useId()
  const patch = bulkFormToPatch(bulk)
  const changes = bulkChangeCount(items.filter((i) => selected.includes(i.id)), patch)
  const none = selected.length === 0
  useEffect(() => {
    if (none) setBulk(EMPTY_BULK_FORM)
  }, [none])
  const done = () => {
    setBulk(EMPTY_BULK_FORM)
    onDone()
  }
  const apply = async () => {
    if (changes === 0 || none) return
    const r = await window.hub.planner.bulkEdit(profileId, selected, patch)
    if (!r.ok) return toast(r.error, 'danger')
    done()
  }
  if (none && !selecting) return null
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-accent/40 bg-accent-soft px-3 py-2.5" role="group" aria-labelledby={titleId} data-testid="inbox-bulk">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={titleId} className="text-sm font-semibold">
          {none ? t('planner.select.none') : tn('planner.inbox.bulkTitle', selected.length)}
        </h2>
        <p className="flex-1 text-xs text-muted">{t('planner.inbox.bulkHint')}</p>
        <Button size="sm" variant="ghost" disabled={none} onClick={done}>
          {t('planner.inbox.clearSelection')}
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('planner.inbox.area')} className="w-44 shrink-0">
          <Select disabled={none} value={bulk.area} onChange={(v) => setBulk((b) => ({ ...b, area: v }))} options={[{ value: BULK_KEEP, label: t('planner.inbox.bulkKeep') }, { value: BULK_CLEAR, label: t('planner.inbox.bulkClearArea') }, ...areas.map((a) => ({ value: a, label: a }))]} />
        </Field>
        <Field label={t('planner.inbox.criticality')} className="w-44 shrink-0">
          <Select disabled={none} value={bulk.criticality} onChange={(v) => setBulk((b) => ({ ...b, criticality: v }))} options={[{ value: BULK_KEEP, label: t('planner.inbox.bulkKeep') }, { value: BULK_CLEAR, label: t('planner.inbox.bulkClearCriticality') }, ...criticalities.map((c) => ({ value: c.name, label: c.name }))]} />
        </Field>
        <Field label={t('planner.inbox.dueLabel')} className="w-44 shrink-0">
          <Select
            disabled={none}
            value={bulk.due === 'keep' ? '' : bulk.due}
            onChange={(v) => setBulk((b) => ({ ...b, due: v === 'set' || v === 'clear' ? v : 'keep' }))}
            options={[
              { value: '', label: t('planner.inbox.bulkKeep') },
              { value: 'set', label: t('planner.inbox.bulkSetDue') },
              { value: 'clear', label: t('planner.inbox.bulkClearDue') }
            ]}
          />
        </Field>
        {bulk.due === 'set' && (
          <Field label={t('planner.inbox.bulkNewDue')} className="w-44 shrink-0">
            <Input type="date" value={bulk.dueDate} onChange={(e) => setBulk((b) => ({ ...b, dueDate: e.target.value }))} />
          </Field>
        )}
        <Button variant="primary" disabled={changes === 0} title={changes === 0 ? t('planner.inbox.bulkNothing') : undefined} onClick={() => void apply()}>
          {changes === 0 ? t('planner.inbox.apply') : tn('planner.inbox.applyTo', changes)}
        </Button>
      </div>
    </div>
  )
}

/**
 * What an inbox action does from a tab: runs it, says so when a ticket was made, and confirms a
 * discard, and the creation of a tracker issue, first. `dialog` holds those confirmations; `project`
 * is where the issue goes (Settings → Plan → Inbox), named in the question.
 */
export function useInboxActions(profileId: string, onActed: (id: string) => void, project = '') {
  const { t } = useI18n()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState<InboxItem | null>(null)
  const [creating, setCreating] = useState<InboxItem | null>(null)
  const act = async (item: InboxItem, action: InboxAction) => {
    setBusy(item.id)
    try {
      const r = await window.hub.planner.act(profileId, item.id, action)
      if (!r.ok) return toast(r.error, 'danger')
      if (r.ticket) toast(t('planner.inbox.ticketCreated', { key: r.ticket.key }))
      onActed(item.id)
    } catch (e) {
      toast(errorText(e), 'danger')
    } finally {
      setBusy(null)
    }
  }
  const onAction = (item: InboxItem) => (a: InboxAction) => (a === 'discard' ? setDiscarding(item) : createsTicket(item, a) ? setCreating(item) : void act(item, a))
  const dialog = (
    <>
    <Dialog
      open={creating !== null}
      onOpenChange={(open) => !open && setCreating(null)}
      title={t('planner.inbox.confirmCreate', { title: creating?.title ?? '' })}
      description={project ? t('planner.inbox.confirmCreateBody', { project }) : t('planner.inbox.confirmCreateBodyNoProject')}
      footer={
        <>
          <Button variant="ghost" onClick={() => setCreating(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            data-testid="confirm-create-ticket"
            onClick={() => {
              const item = creating
              setCreating(null)
              if (item) void act(item, 'approve')
            }}
          >
            {t('planner.inbox.action.approve')}
          </Button>
        </>
      }
    >
      {null}
    </Dialog>
    <ConfirmDeleteDialog
      name={discarding?.title ?? ''}
      open={discarding !== null}
      onOpenChange={(open) => !open && setDiscarding(null)}
      title={t('planner.inbox.confirmDiscard', { title: discarding?.title ?? '' })}
      description={t('planner.inbox.confirmDiscardBody')}
      confirmLabel={t('planner.inbox.action.discard')}
      onConfirm={() => {
        if (discarding) void act(discarding, 'discard')
      }}
    />
    </>
  )
  return { busy, onAction, dialog }
}

/**
 * Inbox: what came in and waits for you to say what it is, reviewed one item at a time. The list
 * of pending items sits on the left; the selected one is on the right in full, with the decisions
 * it allows at the bottom (number keys take them, ↑ and ↓ move). After a decision the next item
 * takes its place, so the list never jumps under the pointer. The work itself is on the Tasks tab.
 */
export function InboxTab({ profile, openSettings, openItem }: PlanTabContext) {
  const { t, tn } = useI18n()
  const { view } = usePlanner(profile.id, true)
  const now = useNow()
  const settings = inboxSettings(plannerSettings(profile))
  const people = plannerSettings(profile).people
  const [filters, setFilters] = useState<InboxFilters>(NO_FILTERS)
  const [adding, setAdding] = useState<InboxItemForm | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  // Where the shown item sits in the list: when it leaves (decided, or gone on a refresh), the one that takes its place is shown.
  const lastIndex = useRef(0)
  const rows = useRef(new Map<string, HTMLLIElement>())
  const { busy, onAction, dialog } = useInboxActions(profile.id, (id) => setSelected((s) => s.filter((x) => x !== id)), settings.project)
  const items = view?.inbox ?? []
  const milestones = view?.milestones ?? []
  const pending = useMemo(() => items.filter((i) => i.status === 'pending').sort((a, b) => b.createdAt - a.createdAt), [items])
  const shown = applyFilters(pending, filters)
  const shownIds = shown.map((i) => i.id)
  const currentShown = triageSelection(shownIds, currentId, lastIndex.current)
  const current = shown.find((i) => i.id === currentShown)
  // Only what is still listed counts: a row a refresh removed never gets the bulk edit.
  const picked = selectedShown(selected, shown)
  // Another filter shows other rows: the selection (and its pending edit) starts over.
  useEffect(() => setSelected([]), [filters])
  useEffect(() => {
    if (currentShown === null) return
    lastIndex.current = shownIds.indexOf(currentShown)
    if (currentShown !== currentId) setCurrentId(currentShown)
    rows.current.get(currentShown)?.scrollIntoView?.({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentShown])
  // The same tasks the Tasks tab counts in its toolbar (decisions are not tasks in progress).
  const working = tasksInProgress(groupInbox(items, view?.today ?? '', settings.criticalities)).length
  const canCreate = view?.tracker.create ?? false
  const areas = [...new Set([...settings.areas, ...items.map((i) => i.area).filter((a): a is string => Boolean(a))])]
  const decide = (item: InboxItem, action: InboxAction) => {
    if (busy || !availableInboxActions(item).includes(action)) return
    if (action === 'approve' && item.kind !== 'decision' && !canCreate) return
    onAction(item)(action)
  }

  // The keyboard while the tab is shown and nobody is typing or answering a dialog or a menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const focused = document.activeElement
      if (isEditable(focused) || focused?.getAttribute('role') === 'combobox') return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setCurrentId(stepSelection(shownIds, currentShown, e.key === 'ArrowDown' ? 1 : -1))
        return
      }
      const action = INBOX_DECISION_KEYS[e.key]
      if (action && current) {
        e.preventDefault()
        decide(current, action)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const workingLine = view && working > 0 && (
    <button type="button" className="flex w-full items-center gap-1 border-t border-border px-2.5 pt-2.5 pb-1 text-left text-xs text-subtle hover:text-text" onClick={() => requestPlanTab('tasks')}>
      {tn('planner.triage.working', working)}
      <ChevronRight className="size-3" aria-hidden />
    </button>
  )

  return (
    <div className="flex flex-col gap-3">
      <PlanToolbar title={t('planner.inbox.pending')} count={pending.length} hint={t('planner.triage.hint')}>
        {pending.length > 0 && <PlanFilters filters={filters} onChange={setFilters} areas={areas} />}
        {!canCreate && view?.tracker.error && (
          <Button variant="ghost" onClick={() => openSettings('plan')}>
            {t('planner.inbox.setupTracker')}
          </Button>
        )}
        {/* Secondary: the decision bar holds the screen's one filled button. */}
        <Button icon={<Plus className="size-3.5" aria-hidden />} onClick={() => setAdding(EMPTY_ITEM_FORM)}>
          {t('planner.inbox.add')}
        </Button>
      </PlanToolbar>

      <BulkBar profileId={profile.id} items={items} selected={picked} onDone={() => setSelected([])} areas={areas} criticalities={settings.criticalities} />

      {!view ? (
        <p className="flex items-center gap-2 py-6 text-sm text-muted" role="status">
          <Spinner /> {t('plan.loading')}
        </p>
      ) : pending.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface px-4 pb-3 shadow-sm">
          <EmptyState icon={<Inbox className="size-6" aria-hidden />} title={t('planner.inbox.empty')} description={t('planner.inbox.emptyHint')} />
          {workingLine}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 @min-[760px]:h-[calc(100vh-19rem)] @min-[760px]:min-h-[26rem] @min-[760px]:grid-cols-[18rem_minmax(0,1fr)] @min-[1000px]:grid-cols-[23rem_minmax(0,1fr)]" data-testid="inbox-pending">
          <div className="flex min-h-0 flex-col rounded-lg border border-border bg-surface p-1.5 shadow-sm">
            {shown.length === 0 ? (
              <p className="flex-1 px-2.5 py-2 text-sm text-muted">{t('planner.inbox.noMatch')}</p>
            ) : (
              <ul className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto" aria-label={t('planner.inbox.pending')}>
                {shown.map((item) => (
                  <TriageRow
                    key={item.id}
                    ref={(el) => {
                      if (el) rows.current.set(item.id, el)
                      else rows.current.delete(item.id)
                    }}
                    item={item}
                    people={people}
                    levels={settings.criticalities}
                    current={item.id === currentShown}
                    onPick={() => setCurrentId(item.id)}
                    checked={selected.includes(item.id)}
                    selecting={picked.length > 0}
                    onCheck={(on) => setSelected((s) => (on ? [...s, item.id] : s.filter((x) => x !== item.id)))}
                  />
                ))}
              </ul>
            )}
            {workingLine}
          </div>
          <div className="flex min-h-0 flex-col rounded-lg border border-border bg-surface shadow-sm">
            {current ? (
              <TriageDetail
                key={current.id}
                item={current}
                people={people}
                milestones={milestones}
                profileId={profile.id}
                now={now}
                onOpenMilestone={(id) => openItem('milestone', id)}
                footer={<DecisionBar item={current} canCreate={canCreate} busy={busy === current.id} onAction={(a) => decide(current, a)} />}
              />
            ) : (
              <p className="m-auto px-4 text-sm text-muted">{t('planner.inbox.noMatch')}</p>
            )}
          </div>
        </div>
      )}

      <AddItemDialog profile={profile} initial={adding} areas={areas} onClose={() => setAdding(null)} />
      {dialog}
    </div>
  )
}
