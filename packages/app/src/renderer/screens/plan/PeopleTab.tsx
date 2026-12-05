import { Clock, FileText, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, UserRound, Video } from 'lucide-react'
import { useState } from 'react'
import { availableInboxActions, inboxSettings, meetingsWith, openItemsOf, plannerSettings, type CalendarEvent, type InboxItem, type Person } from '@workhub/core'
import type { PlanBrief } from '@shared/plan-api'
import { Badge, Button, hueOf, IconButton, initials, Spinner, Tooltip } from '../../components/atoms'
import { ConfirmDeleteDialog, Dialog, EmptyState, Menu, MenuItem, MenuSeparator, useToast } from '../../components/molecules'
import { refreshConfig } from '../../configStore'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { briefLabel, byNextMeeting, formToPerson, isOngoing, meetingDay, minutesUntil, personId, personToForm, withinWeek, type PersonForm } from '../../lib/plan'
import { EMPTY_ITEM_FORM, INBOX_KIND_LABEL, INBOX_KIND_TONE, INBOX_SOURCE_LABEL, plainPreview, type InboxItemForm } from '../../lib/planner'
import { isDirty } from '../../lib/unsavedChanges'
import { requestPlanTab, usePlanner } from '../../plannerStore'
import { AddItemDialog } from './AddItemDialog'
import { useInboxActions } from './InboxTab'
import { PersonFields } from './PersonFields'
import { StepHint } from './PlanItemSheets'
import { PLAN_ROW_ATTR, PlanSheet, ROW_TITLE_ATTR, SHEET_HEADING, SHEET_HEADING_FOCUS, useCloseWhenGone, useSheetSteps } from './PlanSheet'
import { PlanToolbar, SearchField } from './PlanToolbar'
import type { PlanTabContext } from './planTabs'
import { ROW_OPEN } from './TasksTab'

const blank = (): PersonForm => personToForm({ id: '', name: '', emails: [] })

/** Initials in a circle, in the person's own color. */
export function PersonAvatar({ name, large }: { name: string; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-[hsl(var(--avatar-hue)_60%_68%)] font-semibold text-black/80 select-none', large ? 'size-11 text-base' : 'size-7 text-2xs')}
      style={{ ['--avatar-hue' as string]: String(hueOf(name)) }}
    >
      {initials(name)}
    </span>
  )
}

/** "today 21:05", "Thu 00:05": when a meeting is, short, for a line of text. */
function useWhen() {
  const { t, formatDate } = useI18n()
  const time = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' })
  const day = (ms: number, now: number) => {
    const near = meetingDay(ms, now)
    return near ? t(near === 'today' ? 'plan.today' : 'plan.tomorrow') : formatDate(ms, { weekday: 'short', day: 'numeric' })
  }
  return { time, day, short: (ms: number, now: number) => `${meetingDay(ms, now) ? day(ms, now).toLocaleLowerCase() : formatDate(ms, { weekday: 'short' })} ${time(ms)}` }
}

/**
 * One open topic with a person: tick it done (a local task or one that follows a ticket), its kind
 * and title (opens it), a line of its body, and source · criticality. An item still to review has
 * "Decide" instead, which goes to the Inbox; a recorded decision has neither (it stays open until
 * it is discarded).
 */
export function TopicRow({ item, busy, onDone, onOpen, onDecide }: { item: InboxItem; busy: boolean; onDone: () => void; onOpen: () => void; onDecide: () => void }) {
  const { t } = useI18n()
  const canTick = availableInboxActions(item).includes('done')
  const source = item.source.label || t(INBOX_SOURCE_LABEL[item.source.type])
  return (
    <li className="flex items-start gap-2.5 border-t border-border py-2.5 first:border-t-0" data-testid="person-topic">
      <span className="mt-1 flex size-4 shrink-0 items-center justify-center">
        {canTick && <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={false} disabled={busy} onChange={onDone} aria-label={t('plan.people.markDone', { title: item.title })} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2">
          <Badge tone={INBOX_KIND_TONE[item.kind]}>{t(INBOX_KIND_LABEL[item.kind])}</Badge>
          <button type="button" className="min-w-0 truncate rounded-sm text-left font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40" onClick={onOpen}>
            {item.title}
          </button>
          {busy && <Spinner />}
        </p>
        {item.detail && <p className="mt-0.5 line-clamp-1 text-sm text-muted">{plainPreview(item.detail)}</p>}
        <p className="mt-0.5 truncate text-xs text-subtle">{[source, ...(item.criticality ? [item.criticality] : [])].join(' · ')}</p>
      </div>
      {item.status === 'pending' && (
        <Tooltip content={t('plan.people.decideHint')}>
          <Button size="sm" variant="ghost" onClick={onDecide} data-testid="person-topic-decide">
            {t('plan.people.decide')}
          </Button>
        </Tooltip>
      )}
    </li>
  )
}

/** The sheet's bottom row: "Prepare 1:1" (the filled one), "Join" the next meeting when it has a call link, and ↑ ↓. */
export function PersonActions({ joinUrl, preparing, onJoin, onOneOnOne }: { joinUrl?: string; preparing: boolean; onJoin: (url: string) => void; onOneOnOne: () => void }) {
  const { t } = useI18n()
  return (
    <div className="flex w-full flex-wrap items-center gap-2" data-testid="person-actions">
      <Button variant="primary" icon={preparing ? <Spinner /> : <Sparkles className="size-3.5" aria-hidden />} disabled={preparing} onClick={onOneOnOne}>
        {t('plan.people.oneOnOne')}
      </Button>
      {joinUrl && (
        <Button icon={<Video className="size-3.5" aria-hidden />} onClick={() => onJoin(joinUrl)}>
          {t('plan.join')}
        </Button>
      )}
      <StepHint />
    </div>
  )
}

/** One person of the list: initials, name, the next meeting with its title, "in N min" when it is close, and how many topics are open. */
export function PersonRow({ person, next, topics, now, open, onOpen }: { person: Person; next?: CalendarEvent; topics: number; now: number; open: boolean; onOpen: () => void }) {
  const { t, tn } = useI18n()
  const when = useWhen()
  const soon = next ? minutesUntil(next, now) : null
  return (
    <li {...{ [PLAN_ROW_ATTR]: person.id }} className="border-b border-border last:border-b-0">
      <button
        type="button"
        aria-current={open || undefined}
        {...{ [ROW_TITLE_ATTR]: '' }}
        onClick={onOpen}
        className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-inset', open ? ROW_OPEN : 'hover:bg-surface-hover')}
        data-testid="person-row"
      >
        <PersonAvatar name={person.name} />
        <span className={cn('w-44 shrink-0 truncate', open ? 'font-semibold' : 'font-medium')}>{person.name}</span>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-muted">
          {next ? (
            <>
              <Clock className="size-3.5 shrink-0 text-subtle" aria-hidden />
              <span className="shrink-0 tabular-nums first-letter:uppercase">{when.short(next.start, now)}</span>
              <span className="min-w-0 truncate text-subtle">· {next.title || t('plan.untitled')}</span>
            </>
          ) : (
            <span className="text-subtle">{t('plan.people.noNext')}</span>
          )}
        </span>
        {next && isOngoing(next, now) ? <Badge tone="accent">{t('plan.now')}</Badge> : soon !== null && <Badge tone="success">{t('plan.people.inMinutes', { count: soon })}</Badge>}
        <span className="flex w-20 shrink-0 justify-end">{topics > 0 && <Badge>{tn('plan.people.topicCount', topics)}</Badge>}</span>
      </button>
    </li>
  )
}

/** One meeting with the person: day and time, title, and its brief as an icon; "in N min" on the one about to start. */
export function MeetingRow({ event, brief, now, busy, onBrief }: { event: CalendarEvent; brief?: PlanBrief; now: number; busy: boolean; onBrief: () => void }) {
  const { t } = useI18n()
  const when = useWhen()
  const soon = minutesUntil(event, now)
  const ongoing = isOngoing(event, now)
  const near = soon !== null || ongoing
  return (
    <li className="flex items-center gap-2.5 border-t border-border py-2" data-testid="person-meeting">
      <div className="w-14 shrink-0 text-sm">
        <p className={cn('font-semibold first-letter:uppercase', near && 'text-accent')}>{when.day(event.start, now)}</p>
        <p className="text-xs text-subtle tabular-nums">{event.allDay ? t('plan.allDay') : when.time(event.start)}</p>
      </div>
      <span className="min-w-0 flex-1 truncate text-sm" title={event.title || t('plan.untitled')}>
        {event.title || t('plan.untitled')}
      </span>
      {ongoing ? (
        <Badge tone="accent">{t('plan.now')}</Badge>
      ) : soon !== null ? (
        <Badge tone="success">{t('plan.people.inMinutes', { count: soon })}</Badge>
      ) : (
        !event.allDay && (
          <IconButton
            size="sm"
            label={t(briefLabel(brief))}
            hint={brief?.error}
            disabled={busy}
            className={brief?.phase === 'ready' ? 'text-accent' : undefined}
            icon={busy || brief?.phase === 'preparing' ? <Spinner /> : <FileText className="size-3.5" aria-hidden />}
            onClick={onBrief}
          />
        )
      )}
    </li>
  )
}

/**
 * People: what you have to talk about with each person, and when. The list takes the whole width,
 * the soonest meeting first (each row says when, and how many topics are open); a click opens the
 * person in the sheet at the right: their next meeting, "Prepare 1:1" and "Join", the open inbox
 * items that involve them, and the meetings you have together this week. Editing and removing a
 * person live in the sheet's "⋯" menu; edits save to the profile.
 */
export function PeopleTab({ profile, view, now, busy, brief, oneOnOne, openLink, openItem }: PlanTabContext) {
  const { t, tn } = useI18n()
  const toast = useToast()
  const when = useWhen()
  const people = plannerSettings(profile).people
  const [opened, setOpened] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  // The person form in its dialog: a new person, or the one being edited.
  const [editing, setEditing] = useState<{ form: PersonForm; baseline: PersonForm; isNew: boolean } | null>(null)
  const [nameError, setNameError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState<Person | null>(null)
  const [adding, setAdding] = useState<InboxItemForm | null>(null)
  const { view: work } = usePlanner(profile.id, true)
  const { busy: acting, onAction, dialog } = useInboxActions(profile.id, () => undefined, inboxSettings(plannerSettings(profile)).project)
  const current = people.find((p) => p.id === opened)
  const inbox = work?.inbox ?? []
  const q = query.trim().toLowerCase()
  const nextOf = (p: Person): CalendarEvent | undefined => meetingsWith(p, view.events, now)[0]
  const listed = byNextMeeting(q ? people.filter((p) => p.name.toLowerCase().includes(q)) : people, (p) => nextOf(p)?.start)
  const areas = [...new Set([...inboxSettings(plannerSettings(profile)).areas, ...inbox.map((i) => i.area).filter((a): a is string => Boolean(a))])]
  useCloseWhenGone(opened !== null, Boolean(current), true, () => setOpened(null))
  useSheetSteps(
    listed.map((p) => p.id),
    opened,
    (id) => setOpened(id)
  )

  const savePeople = async (next: Person[]) => {
    setSaving(true)
    try {
      const r = await window.hub.config.saveProfile({ ...profile, planner: { ...plannerSettings(profile), people: next } })
      if (!r.ok) {
        toast(r.issues[0]?.message ?? t('plan.people.saveFailed'), 'danger')
        return false
      }
      await refreshConfig()
      return true
    } finally {
      setSaving(false)
    }
  }
  const save = async () => {
    if (!editing) return
    if (!editing.form.name.trim()) return setNameError(true)
    const person = formToPerson(editing.isNew ? { ...editing.form, id: personId(editing.form.name, people.map((p) => p.id)) } : editing.form)
    const next = editing.isNew ? [...people, person] : people.map((p) => (p.id === person.id ? person : p))
    if (await savePeople(next)) {
      toast(t('plan.people.saved'))
      setOpened(person.id)
      setEditing(null)
    }
  }
  const remove = async (id: string) => {
    if (await savePeople(people.filter((p) => p.id !== id))) setOpened(null)
  }
  const openEditor = (person: Person | null) => {
    const form = person ? personToForm(person) : blank()
    setNameError(false)
    setEditing({ form, baseline: form, isNew: person === null })
  }

  const meetings = current ? meetingsWith(current, view.events, now) : []
  const week = withinWeek(meetings, now)
  const next = meetings[0]
  const topics = current ? openItemsOf(inbox, current.id) : []
  const soon = next ? minutesUntil(next, now) : null
  const facts = current
    ? [
        next ? t('plan.people.nextMeeting', { when: when.short(next.start, now) }) : t('plan.people.noNext'),
        ...(next && isOngoing(next, now) ? [t('plan.now')] : soon !== null ? [t('plan.people.inMinutes', { count: soon })] : []),
        tn('plan.people.week', week.length)
      ]
    : []

  return (
    <div className="flex flex-col gap-4">
      <PlanToolbar title={t('plan.people.title')} count={people.length} hint={t('plan.toolbar.peopleHint')}>
        {people.length > 0 && <SearchField value={query} onChange={setQuery} label={t('plan.people.search')} />}
        <Button icon={<Plus className="size-3.5" aria-hidden />} onClick={() => openEditor(null)}>
          {t('plan.people.add')}
        </Button>
      </PlanToolbar>

      {people.length === 0 ? (
        <EmptyState compact icon={<UserRound className="size-5" aria-hidden />} title={t('plan.people.empty')} />
      ) : listed.length === 0 ? (
        <p className="px-1 py-2 text-sm text-muted">{t('plan.people.noMatch')}</p>
      ) : (
        <ul className="overflow-hidden rounded-lg border border-border bg-surface shadow-sm" aria-label={t('plan.people.title')} data-testid="people-list">
          {listed.map((p) => (
            <PersonRow key={p.id} person={p} next={nextOf(p)} topics={openItemsOf(inbox, p.id).length} now={now} open={p.id === opened} onOpen={() => setOpened(p.id)} />
          ))}
        </ul>
      )}

      {current && (
        <PlanSheet
          key={current.id}
          label={t('plan.people.sheet', { name: current.name })}
          rowId={current.id}
          testId="plan-sheet"
          onClose={() => setOpened(null)}
          bodyClassName="gap-4 px-5 py-4"
          title={
            <>
              <PersonAvatar name={current.name} />
              <h2 {...SHEET_HEADING} className={cn('truncate text-lg font-semibold', SHEET_HEADING_FOCUS)}>
                {current.name}
              </h2>
            </>
          }
          actions={
            <Menu trigger={<IconButton size="sm" label={t('plan.people.more', { name: current.name })} icon={<MoreHorizontal className="size-4" aria-hidden />} data-testid="plan-sheet-more" />}>
              <MenuItem icon={<Pencil />} onSelect={() => openEditor(current)}>
                {t('plan.people.editTitle')}
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon={<Trash2 />} danger onSelect={() => setDeleting(current)}>
                {t('plan.people.remove', { name: current.name })}
              </MenuItem>
            </Menu>
          }
          footer={<PersonActions joinUrl={next?.meetingUrl} preparing={busy === `person:${current.id}`} onJoin={openLink} onOneOnOne={() => oneOnOne(current.id)} />}
        >
          <p className="text-sm text-muted" data-testid="person-facts">
            {facts.join(' · ')}
          </p>
          <section className="flex flex-col border-t border-border pt-3" data-testid="person-inbox" aria-labelledby="person-talk">
            <div className="flex items-center gap-2 pb-1">
              <h3 id="person-talk" className="text-sm font-semibold">
                {t('plan.people.talk')}
              </h3>
              <span className="text-xs text-subtle">{tn('plan.people.topics', topics.length)}</span>
              <Button size="sm" variant="ghost" className="ml-auto" icon={<Plus className="size-3.5" aria-hidden />} onClick={() => setAdding({ ...EMPTY_ITEM_FORM, people: [current.id] })}>
                {t('plan.people.addTopic')}
              </Button>
            </div>
            {topics.length === 0 ? (
              <p className="py-2 text-sm text-muted">{t('planner.people.noOpenItems')}</p>
            ) : (
              <ul>
                {topics.map((i) => (
                  <TopicRow key={i.id} item={i} busy={acting === i.id} onDone={() => onAction(i)('done')} onOpen={() => openItem('inbox', i.id)} onDecide={() => requestPlanTab('inbox')} />
                ))}
              </ul>
            )}
          </section>
          <section className="flex flex-col border-t border-border pt-3" aria-labelledby="person-meetings">
            <div className="flex items-baseline gap-2 pb-1">
              <h3 id="person-meetings" className="text-sm font-semibold">
                {t('plan.people.together')}
              </h3>
              <span className="text-xs text-subtle">{t('plan.people.nextDays')}</span>
            </div>
            {week.length === 0 ? (
              <p className="py-2 text-sm text-muted">{current.emails.length ? t('plan.people.noWeek') : t('plan.people.noEmails')}</p>
            ) : (
              <ul>
                {week.map((e) => (
                  <MeetingRow key={e.id} event={e} brief={view.briefs[e.id]} now={now} busy={busy === `event:${e.id}`} onBrief={() => brief(e.id)} />
                ))}
              </ul>
            )}
          </section>
        </PlanSheet>
      )}

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        title={editing?.isNew ? t('plan.people.newTitle') : t('plan.people.editTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" disabled={saving || (!!editing && !editing.isNew && !isDirty(editing.baseline, editing.form))} onClick={() => void save()}>
              {t('plan.people.save')}
            </Button>
          </>
        }
      >
        {editing && <PersonFields form={editing.form} onChange={(patch) => setEditing((e) => (e ? { ...e, form: { ...e.form, ...patch } } : e))} nameError={nameError ? t('plan.person.nameRequired') : undefined} />}
      </Dialog>
      <AddItemDialog profile={profile} initial={adding} areas={areas} title={current ? t('plan.people.addTopicTitle', { name: current.name }) : undefined} onClose={() => setAdding(null)} />
      <ConfirmDeleteDialog
        name={deleting?.name ?? ''}
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('plan.people.confirmDelete', { name: deleting?.name ?? '' })}
        description={t('plan.people.confirmDeleteBody')}
        onConfirm={() => {
          if (deleting) void remove(deleting.id)
        }}
      />
      {dialog}
    </div>
  )
}
