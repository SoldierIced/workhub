import { GitPullRequest, Hash, Plus, Settings, Timer, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { PR_EVENT_KINDS, type AutomationDefinition, type AutomationTriggers, type WatchedChannel } from '@workhub/core'
import { Button, IconButton, Input, Switch, Tooltip } from '../../components/atoms'
import { Field, HelpTip, Menu, MenuItem, SwitchRow } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { PR_KIND_HINT, PR_KIND_LABEL } from '../../lib/prEvents'
import { ToggleChip } from './ToggleChip'
import { addableTriggers, addTrigger, clickTrigger, indexAfterRemoval, moveFocusInGroup, removeTrigger, type TriggerKind } from './triggers'

/** Monday first, as the week reads in both languages; JavaScript weekdays (0 = Sunday). */
const DAYS = [1, 2, 3, 4, 5, 6, 0]

const num = (v: string, fallback: number) => (Number.isFinite(Number(v)) && v.trim() !== '' ? Number(v) : fallback)

const ICON: Record<TriggerKind, ReactNode> = {
  chat: <Hash className="size-4" aria-hidden />,
  prEvents: <GitPullRequest className="size-4" aria-hidden />,
  interval: <Timer className="size-4" aria-hidden />
}

const TITLE = { chat: 'automations.trigger.card.chat', prEvents: 'automations.trigger.card.prEvents', interval: 'automations.trigger.card.interval' } as const
const DESC = { chat: 'automations.trigger.card.chatDesc', prEvents: 'automations.trigger.card.prEventsDesc', interval: 'automations.trigger.card.intervalDesc' } as const

export interface TriggerSectionProps {
  form: AutomationDefinition
  set: (patch: Partial<AutomationDefinition>) => void
  /** The triggers whose fields show; the others take no room and are not saved. */
  shown: TriggerKind[]
  onShown: (kinds: TriggerKind[]) => void
  channels: WatchedChannel[]
  /** The channel ID being typed (kept by the editor: typed text counts as an unsaved change). */
  otherChannel: string
  onOtherChannel: (value: string) => void
  /** "Set up channels": Settings at the Slack watcher. */
  onOpenChannels: () => void
}

/**
 * "How it starts" (q15 C): three cards first, then only the fields of the trigger picked, then the
 * time window every trigger shares and "Add another trigger" to combine them.
 */
export function TriggerSection({ form, set, shown, onShown, channels, otherChannel, onOtherChannel, onOpenChannels }: TriggerSectionProps) {
  const { t } = useI18n()
  const triggers = form.triggers
  const setTriggers = (patch: Partial<AutomationTriggers>) => set({ triggers: { ...triggers, ...patch } })
  const several = shown.length > 1
  const addable = addableTriggers(shown)
  // The owner filters Slack links and pull request events alike: shown once, with the last of the two.
  const ownerIn: TriggerKind | null = shown.includes('prEvents') ? 'prEvents' : shown.includes('chat') ? 'chat' : null
  // The × of a trigger takes itself away: the focus goes to "Add another trigger", which the removal
  // always leaves on screen (the removed trigger is offered there again).
  const sectionRef = useRef<HTMLElement>(null)
  const focusAdd = useRef(false)
  useEffect(() => {
    if (!focusAdd.current) return
    focusAdd.current = false
    sectionRef.current?.querySelector<HTMLElement>('[data-testid="automation-add-trigger"]')?.focus()
  })
  const remove = (kind: TriggerKind) => {
    focusAdd.current = true
    onShown(removeTrigger(shown, kind))
  }

  const body = (kind: TriggerKind) => {
    if (kind === 'chat') return <ChatFields triggers={triggers} setTriggers={setTriggers} channels={channels} otherChannel={otherChannel} onOtherChannel={onOtherChannel} onOpenChannels={onOpenChannels} />
    if (kind === 'prEvents') return <PrEventFields triggers={triggers} setTriggers={setTriggers} />
    return <IntervalFields triggers={triggers} setTriggers={setTriggers} />
  }

  return (
    <section ref={sectionRef} className="flex flex-col gap-3" aria-labelledby="automation-when" data-testid="automation-when">
      <div className="flex items-baseline gap-2">
        <h3 id="automation-when" className="text-md font-semibold text-text">
          {t('automations.editor.when')}
        </h3>
        <span className="text-xs text-subtle">{t('automations.editor.whenNote')}</span>
      </div>
      <div className="grid grid-cols-3 gap-3" role="group" aria-label={t('automations.editor.when')} onKeyDown={moveFocusInGroup}>
        {(['chat', 'prEvents', 'interval'] as const).map((kind) => {
          const on = shown.includes(kind)
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={on}
              data-arrow-item
              data-testid={`automation-trigger-${kind}`}
              onClick={() => onShown(clickTrigger(shown, kind))}
              className={cn(
                'flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                on ? 'border-accent bg-accent-soft' : 'border-border bg-surface hover:bg-surface-hover'
              )}
            >
              <span className="flex items-center gap-2">
                <span className={on ? 'text-accent' : 'text-subtle'}>{ICON[kind]}</span>
                <span className="text-base font-medium text-text">{t(TITLE[kind])}</span>
              </span>
              <span className="text-xs text-muted">{t(DESC[kind])}</span>
              {/* Once Slack is picked its fields say it, with the button to set channels up. */}
              {kind === 'chat' && channels.length === 0 && !on && <span className="text-xs text-subtle">{t('automations.channel.none')}</span>}
            </button>
          )
        })}
      </div>

      {shown.length === 0 ? (
        <p className="text-sm text-subtle" data-testid="automation-no-trigger">
          {t('automations.trigger.none')}
        </p>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border bg-surface px-4 shadow-sm" data-testid="automation-trigger-fields">
          {shown.map((kind) => (
            <div key={kind} className="flex flex-col gap-3 py-3" data-testid={`automation-fields-${kind}`}>
              {several && (
                <div className="flex items-center gap-2">
                  <span className="text-subtle">{ICON[kind]}</span>
                  <span className="min-w-0 flex-1 text-base font-medium text-text">{t(TITLE[kind])}</span>
                  <IconButton size="sm" label={t('automations.trigger.remove', { name: t(TITLE[kind]) })} icon={<X className="size-3.5" />} onClick={() => remove(kind)} />
                </div>
              )}
              {body(kind)}
              {kind === ownerIn && <OwnerRow value={triggers.prOwner} onChange={(prOwner) => setTriggers({ prOwner })} />}
            </div>
          ))}
          <WindowFields form={form} set={set} />
        </div>
      )}

      {shown.length > 0 && addable.length > 0 && (
        <div>
          <Menu
            align="start"
            testId="automation-add-trigger-menu"
            trigger={
              <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" aria-hidden />} data-testid="automation-add-trigger">
                {t('automations.trigger.add')}
              </Button>
            }
          >
            {addable.map((kind) => (
              <MenuItem key={kind} icon={ICON[kind]} onSelect={() => onShown(addTrigger(shown, kind))}>
                {t(TITLE[kind])}
              </MenuItem>
            ))}
          </Menu>
        </div>
      )}
    </section>
  )
}

type TriggerFieldsProps = { triggers: AutomationTriggers; setTriggers: (patch: Partial<AutomationTriggers>) => void }

/** A small label over a group of chips, with its explanation in a tooltip. */
function GroupLabel({ id, text, help }: { id: string; text: string; help?: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span id={id} className="text-sm font-medium text-muted">
        {text}
      </span>
      {help && <HelpTip text={help} label={text} />}
    </span>
  )
}

/** Slack: the watched channels as chips; a channel ID only behind "Use a channel ID"; "Set up channels" opens Settings. */
function ChatFields({ triggers, setTriggers, channels, otherChannel, onOtherChannel, onOpenChannels }: TriggerFieldsProps & { channels: WatchedChannel[]; otherChannel: string; onOtherChannel: (v: string) => void; onOpenChannels: () => void }) {
  const { t } = useI18n()
  const labelId = useId()
  const inputId = useId()
  const [typing, setTyping] = useState(otherChannel !== '')
  const ids = triggers.chatChannelIds
  const unwatched = ids.filter((id) => !channels.some((c) => c.id === id))
  const toggle = (id: string, on: boolean) => setTriggers({ chatChannelIds: on ? [...ids, id] : ids.filter((x) => x !== id) })
  // A warning chip removes itself: the focus goes to the chip that took its place, the new last
  // one, or, with no chip left, "Use a channel ID" (or "Set up channels").
  const rootRef = useRef<HTMLDivElement>(null)
  const focusAt = useRef<number | null>(null)
  useEffect(() => {
    const removed = focusAt.current
    if (removed === null) return
    focusAt.current = null
    const root = rootRef.current
    if (!root) return
    const chips = [...root.querySelectorAll<HTMLElement>('[data-testid="automation-channels"] [data-arrow-item]')]
    const next = indexAfterRemoval(removed, chips.length)
    const target = next !== null ? chips[next] : (root.querySelector<HTMLElement>('[data-testid="automation-channel-id"]') ?? root.querySelector<HTMLElement>('[data-testid="automation-open-channels"]'))
    target?.focus()
  })
  const removeUnwatched = (id: string, index: number) => {
    focusAt.current = index
    toggle(id, false)
  }
  const addTyped = () => {
    const id = otherChannel.trim().toUpperCase()
    if (!id) return
    if (!ids.includes(id)) setTriggers({ chatChannelIds: [...ids, id] })
    onOtherChannel('')
  }
  return (
    <div ref={rootRef} className="flex flex-col gap-2">
      <GroupLabel id={labelId} text={t('automations.channel.label')} />
      {(channels.length > 0 || unwatched.length > 0) && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={labelId} onKeyDown={moveFocusInGroup} data-testid="automation-channels">
          {channels.map((c) => {
            const chip = (
              <ToggleChip key={c.id} on={ids.includes(c.id)} onChange={(on) => toggle(c.id, on)}>
                #{c.name}
              </ToggleChip>
            )
            return c.purpose ? (
              <Tooltip key={c.id} content={<span className="block max-w-72">{c.purpose}</span>}>
                {chip}
              </Tooltip>
            ) : (
              chip
            )
          })}
          {unwatched.map((id, i) => (
            <Tooltip key={id} content={t('automations.channel.unwatchedHint', { id })}>
              <ToggleChip on warn onChange={() => removeUnwatched(id, channels.length + i)} aria-label={t('automations.channel.unwatched', { id })}>
                {id}
              </ToggleChip>
            </Tooltip>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {channels.length === 0 && <span className="text-sm text-subtle">{t('automations.channel.none')}</span>}
        <span className="flex-1" />
        {!typing && (
          <Button size="sm" variant="ghost" onClick={() => setTyping(true)} data-testid="automation-channel-id">
            {t('automations.channel.useId')}
          </Button>
        )}
        <Button size="sm" variant="secondary" icon={<Settings className="size-3.5" aria-hidden />} onClick={onOpenChannels} data-testid="automation-open-channels">
          {t('automations.channel.setUp')}
        </Button>
      </div>
      {typing && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={inputId} className="text-sm font-medium text-muted">
            {t('automations.field.otherChannel')}
          </label>
          <Input
            id={inputId}
            className="w-56"
            autoFocus
            placeholder="C0123456789"
            value={otherChannel}
            onChange={(e) => onOtherChannel(e.target.value)}
            // Left empty, the field folds back into its "Use a channel ID" button.
            onBlur={() => otherChannel.trim() === '' && setTyping(false)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              addTyped()
            }}
          />
          <p className="text-xs text-subtle">{t('automations.channel.idHint')}</p>
        </div>
      )}
    </div>
  )
}

/** Pull request events as chips; what each one means is in its tooltip. */
function PrEventFields({ triggers, setTriggers }: TriggerFieldsProps) {
  const { t } = useI18n()
  const labelId = useId()
  const chosen = triggers.prEvents ?? []
  return (
    <div className="flex flex-col gap-2">
      <GroupLabel id={labelId} text={t('automations.prEvents.label')} help={t('automations.field.prEventsHint')} />
      <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={labelId} onKeyDown={moveFocusInGroup} data-testid="automation-pr-events">
        {PR_EVENT_KINDS.map((kind) => (
          <Tooltip key={kind} content={<span className="block max-w-72">{t(PR_KIND_HINT[kind])}</span>}>
            <ToggleChip on={chosen.includes(kind)} onChange={(on) => setTriggers({ prEvents: on ? [...chosen, kind] : chosen.filter((k) => k !== kind) })}>
              {t(PR_KIND_LABEL[kind])}
            </ToggleChip>
          </Tooltip>
        ))}
      </div>
    </div>
  )
}

/** "Only pull requests of": a GitHub organization or user; empty accepts any. */
function OwnerRow({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useI18n()
  const id = useId()
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="text-sm text-muted">
        {t('automations.prOwner.label')}
      </label>
      <Input id={id} className="w-56" placeholder={t('automations.prOwner.any')} value={value} onChange={(e) => onChange(e.target.value.trim())} data-testid="automation-pr-owner" />
      <HelpTip text={t('automations.field.prOwnerHint')} label={t('automations.prOwner.label')} />
    </div>
  )
}

/** Every N minutes, and the zero-token check that skips a tick with nothing pending. */
function IntervalFields({ triggers, setTriggers }: TriggerFieldsProps) {
  const { t } = useI18n()
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-sm text-muted">
          {t('automations.interval.every')}
        </label>
        <Input
          id={id}
          type="number"
          min={1}
          className="w-20"
          value={triggers.intervalMinutes ?? ''}
          onChange={(e) => setTriggers({ intervalMinutes: e.target.value.trim() ? Math.max(1, num(e.target.value, 1)) : null })}
          data-testid="automation-interval"
        />
        <span className="text-sm text-muted">{t('automations.interval.minutes')}</span>
      </div>
      <SwitchRow label={t('automations.field.gate')} hint={t('automations.field.gateHint')}>
        <Switch checked={triggers.pendingGate !== undefined} onChange={(on) => setTriggers({ pendingGate: on ? { kind: 'prReviewQueue', stateFile: '' } : undefined })} />
      </SwitchRow>
      {triggers.pendingGate && (
        <Field label={t('automations.field.stateFile')}>
          <Input value={triggers.pendingGate.stateFile} placeholder={t('automations.field.stateFileHint')} onChange={(e) => setTriggers({ pendingGate: { kind: 'prReviewQueue', stateFile: e.target.value } })} />
        </Field>
      )}
    </div>
  )
}

/** The hours and weekdays every trigger shares. */
function WindowFields({ form, set }: { form: AutomationDefinition; set: (patch: Partial<AutomationDefinition>) => void }) {
  const { t } = useI18n()
  const labelId = useId()
  const w = form.window
  return (
    <div className="flex flex-col gap-2 py-3" data-testid="automation-window">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1.5">
          <span id={labelId} className="text-sm text-muted">
            {t('automations.window.label')}
          </span>
          <HelpTip text={t('automations.window.help')} label={t('automations.window.label')} />
        </span>
        <div className="flex items-center gap-2">
          <Input type="number" min={0} max={23} className="w-16" aria-label={t('slack.settings.from')} value={w.startHour} onChange={(e) => set({ window: { ...w, startHour: num(e.target.value, 9) } })} />
          <span className="text-sm text-muted">–</span>
          <Input type="number" min={1} max={24} className="w-16" aria-label={t('slack.settings.to')} value={w.endHour} onChange={(e) => set({ window: { ...w, endHour: num(e.target.value, 19) } })} />
        </div>
      </div>
      <div className="flex flex-wrap gap-1" role="group" aria-labelledby={labelId} onKeyDown={moveFocusInGroup} data-testid="automation-days">
        {DAYS.map((d) => {
          const on = w.days.includes(d)
          return (
            <ToggleChip key={d} on={on} onChange={() => set({ window: { ...w, days: on ? w.days.filter((x) => x !== d) : [...w.days, d].sort() } })}>
              {t(`slack.day.${d}` as 'slack.day.0')}
            </ToggleChip>
          )
        })}
      </div>
    </div>
  )
}
