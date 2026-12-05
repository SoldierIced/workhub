import { ArrowRightLeft, PanelLeft, Pencil } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { Profile } from '@workhub/core'
import { isNewMilestone, type PlanItemRef, type PlanItemTarget } from '@shared/plan-item-window'
import { Button, IconButton, Spinner, TooltipProvider } from '../../components/atoms'
import { EmptyState, MenuItem, ToastProvider, useCloseOnEscape, useToast, WindowHeader } from '../../components/molecules'
import { refreshConfig, useConfig } from '../../configStore'
import { I18nProvider, useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { errorText } from '../../lib/errorText'
import { formToMilestone, milestoneToForm, type MilestoneForm } from '../../lib/planner'
import { usePlanner } from '../../plannerStore'
import { MilestoneEditor } from './MilestonesTab'
import { PlanItemDetail } from './PlanItemDetail'
import { MoveMilestoneDialog, useCanMove } from './MoveMilestone'

/**
 * An inbox item or a milestone in a window of its own (`#plan-item?…`), kept live by the planner
 * store and the config's changes; opened in its edit form with `edit=1`. `new=1` is the form of a
 * new milestone, and the window closes once it is saved.
 */
export function PlanItemWindow(target: PlanItemTarget) {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Frame target={target} />
      </TooltipProvider>
    </I18nProvider>
  )
}

function Frame({ target }: { target: PlanItemTarget }) {
  const { t } = useI18n()
  // Esc closes the window, never over an open form: the form takes Esc itself (back to the details,
  // or "Save your changes?"), and a press outside it must not drop what was typed.
  useCloseOnEscape(() => {
    if (!editFormOpen(document)) window.close()
  })
  return (
    <ToastProvider label={t('common.notifications')}>
      <div className="flex h-full flex-col bg-bg">
        <Body target={target} />
      </div>
    </ToastProvider>
  )
}

/** The edit forms of an item and of a milestone (`PlanItemDetail`, `MilestoneEditor`), found by their handles. */
const EDIT_FORMS = '[data-testid="plan-item-editor"], [data-testid="milestone-editor"]'

/** Whether an edit form is open in the window, which keeps Esc from closing it. */
export function editFormOpen(doc: Pick<Document, 'querySelector'>): boolean {
  return doc.querySelector(EDIT_FORMS) !== null
}

/** Brings the main window up on Plan (the tray's "navigate" action, the one way a window can ask for a screen today). */
const showPlan = () => window.hub.tray.popover.perform({ kind: 'navigate', route: 'plan' })

/**
 * Where in Plan the item lives, named before its title in the window's bar. An inbox item's place
 * depends on its status: none until the item is read, so the bar never says "Tasks" before "Inbox".
 */
export function planItemPlace(kind: 'inbox' | 'milestone', status: string | undefined): MessageKey | undefined {
  if (kind === 'milestone') return 'planner.tab.milestones'
  if (status === undefined) return undefined
  return status === 'pending' ? 'planner.tab.inbox' : 'planner.tab.tasks'
}

/** The window's scrolling body, under its bar. */
function Main({ children }: { children: ReactNode }) {
  return <main className="min-h-0 w-full flex-1 overflow-y-auto pb-6">{children}</main>
}

/** The window's one bar, with no actions (loading, no profile, a new milestone), and its body. */
function Shell({ identity, title, children }: { identity?: string; title: string; children: ReactNode }) {
  return (
    <>
      <WindowHeader identity={identity} title={title} testId="plan-item-window-header" />
      <Main>{children}</Main>
    </>
  )
}

function Body({ target }: { target: PlanItemTarget }) {
  const { t } = useI18n()
  const snap = useConfig()
  useEffect(() => {
    void refreshConfig()
    return window.hub.config.onChanged(() => void refreshConfig())
  }, [])
  const profile = snap?.config.profiles.find((p) => p.id === target.profileId)
  const { view } = usePlanner(profile?.id, Boolean(profile))
  const fresh = isNewMilestone(target)
  const item = !fresh && target.kind === 'inbox' ? view?.inbox.find((i) => i.id === target.id) : undefined
  const milestone = !fresh && target.kind === 'milestone' ? view?.milestones.find((r) => r.milestone.id === target.id)?.milestone : undefined
  const title = fresh ? t('planner.milestone.newTitle') : (item?.title ?? milestone?.name)
  useEffect(() => {
    document.title = title || t('nav.plan')
  }, [title, t])
  const placeKey = planItemPlace(target.kind, item?.status)
  const place = placeKey && t(placeKey)
  if (!snap)
    return (
      <Shell identity={place} title={t('nav.plan')}>
        <p className="flex items-center gap-2 px-4 py-10 text-sm text-muted" role="status">
          <Spinner /> {t('plan.loading')}
        </p>
      </Shell>
    )
  if (!profile)
    return (
      <Shell identity={place} title={t('nav.plan')}>
        <EmptyState compact title={t('planner.detail.missing')} description={t('planner.detail.noProfile')} />
      </Shell>
    )
  if (fresh)
    return (
      <Shell identity={place} title={title ?? ''}>
        <NewMilestone profile={profile} />
      </Shell>
    )
  return <Item profile={profile} target={target as PlanItemRef} place={place} title={title ?? t('nav.plan')} found={Boolean(item || milestone)} />
}

export interface PlanItemBarProps {
  /** Where in Plan the item lives ("Inbox"), once known. */
  place?: string
  title: string
  /** The item was found: it can be edited. */
  found: boolean
  onEdit: () => void
  onShowInPlan: () => void
  /** Moves the milestone to another profile (its dialog); absent when it can't move anywhere. */
  onMove?: () => void
}

/**
 * The plan item window's bar: where the item lives, its title, Edit (the one labelled action),
 * "Show in Plan", and, for a milestone another profile could take, "Move to profile" in its menu.
 */
export function PlanItemBar({ place, title, found, onEdit, onShowInPlan, onMove }: PlanItemBarProps) {
  const { t } = useI18n()
  return (
    <WindowHeader
      identity={place}
      title={title}
      testId="plan-item-window-header"
      actions={
        <>
          {found && (
            <Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" aria-hidden />} onClick={onEdit} data-testid="plan-item-edit">
              {t('planner.detail.edit')}
            </Button>
          )}
          <IconButton size="sm" label={t('windows.header.showInPlan')} icon={<PanelLeft className="size-4" aria-hidden />} onClick={onShowInPlan} data-testid="plan-item-show-in-plan" />
        </>
      }
      menu={
        found && onMove ? (
          <MenuItem icon={<ArrowRightLeft />} onSelect={onMove} testId="milestone-move">
            {t('planner.move.button')}
          </MenuItem>
        ) : undefined
      }
    />
  )
}

/** An existing item. The pencil on the Milestones tab, while this window is open, opens its form here too. */
function Item({ profile, target, place, title, found }: { profile: Profile; target: PlanItemRef; place?: string; title: string; found: boolean }) {
  const [editRequest, setEditRequest] = useState(target.edit ? 1 : 0)
  useEffect(() => window.hub.planner.onEditRequest(() => setEditRequest((n) => n + 1)), [])
  const [moving, setMoving] = useState(false)
  const canMove = useCanMove(profile.id) && target.kind === 'milestone'
  return (
    <>
      <PlanItemBar place={place} title={title} found={found} onEdit={() => setEditRequest((n) => n + 1)} onShowInPlan={showPlan} onMove={canMove ? () => setMoving(true) : undefined} />
      <Main>
        <PlanItemDetail profile={profile} kind={target.kind} id={target.id} editRequest={editRequest} inWindow />
      </Main>
      {canMove && found && <MoveMilestoneDialog profile={profile} milestoneId={target.id} name={title} open={moving} onOpenChange={setMoving} />}
    </>
  )
}

/** "Add milestone": the milestone form; saving creates it and closes the window, Cancel (or Esc) closes it. */
function NewMilestone({ profile }: { profile: Profile }) {
  const { t } = useI18n()
  const toast = useToast()
  const snap = useConfig()
  const { view } = usePlanner(profile.id, true)
  const [initial, setInitial] = useState<MilestoneForm | null>(null)
  // The form starts once today's date is known (the milestone runs from today by default).
  useEffect(() => {
    if (view && !initial) setInitial(milestoneToForm(undefined, view.today))
  }, [view, initial])
  if (!view || !initial)
    return (
      <p className="flex items-center gap-2 p-4 text-sm text-muted" role="status">
        <Spinner /> {t('plan.loading')}
      </p>
    )
  const trackers = (snap?.config.connections ?? []).filter((c) => c.kind === 'tracker')
  const save = async (form: MilestoneForm, id: string) => {
    try {
      const r = await window.hub.planner.saveMilestone(profile.id, formToMilestone(form, id))
      if (!r.ok) {
        toast(r.error, 'danger')
        return false
      }
      window.close()
      return true
    } catch (e) {
      toast(errorText(e), 'danger')
      return false
    }
  }
  // The bar names the form ("New milestone"): the body starts with its fields.
  return (
    <div className="flex flex-col gap-4 p-4" data-testid="milestone-new">
      <MilestoneEditor profileId={profile.id} inbox={view.inbox} initial={initial} takenIds={view.milestones.map((r) => r.milestone.id)} trackers={trackers} canSearch={view.tracker.search} onSave={save} onCancel={() => window.close()} />
    </div>
  )
}
