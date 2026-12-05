import type { AutomationDefinition, AutomationTriggers } from '@workhub/core'
import type { MessageKey, Params } from '../../i18n/translate'

/**
 * The three ways an automation starts, as the editor's cards show them: a Slack message in a
 * watched channel, a pull request event, or every N minutes. Order is the cards' order.
 */
export type TriggerKind = 'chat' | 'prEvents' | 'interval'
export const TRIGGER_KINDS: readonly TriggerKind[] = ['chat', 'prEvents', 'interval']

/** What an automation already reacts to: the editor opens on these triggers. */
export function triggerKindsOf(t: AutomationTriggers): TriggerKind[] {
  return TRIGGER_KINDS.filter((kind) => (kind === 'chat' ? t.chatChannelIds.length > 0 : kind === 'prEvents' ? (t.prEvents?.length ?? 0) > 0 : t.intervalMinutes !== null))
}

const ordered = (kinds: Iterable<TriggerKind>): TriggerKind[] => {
  const set = new Set(kinds)
  return TRIGGER_KINDS.filter((k) => set.has(k))
}

/**
 * A click on a card. The cards are toggles: a click on a picked one un-picks it (with none left, the
 * automation runs only by hand). With none or one trigger shown, a click on another card picks that
 * one and hides the other (its values stay in the draft, so picking it back restores them); with two
 * or more, which the user combined on purpose, it adds the card's trigger instead of dropping the others.
 */
export function clickTrigger(shown: readonly TriggerKind[], kind: TriggerKind): TriggerKind[] {
  if (shown.includes(kind)) return removeTrigger(shown, kind)
  return shown.length >= 2 ? ordered([...shown, kind]) : [kind]
}

/** "Add another trigger". */
export function addTrigger(shown: readonly TriggerKind[], kind: TriggerKind): TriggerKind[] {
  return ordered([...shown, kind])
}

/** The × of a trigger's fields while several are shown, or a click on its picked card. */
export function removeTrigger(shown: readonly TriggerKind[], kind: TriggerKind): TriggerKind[] {
  return shown.filter((k) => k !== kind)
}

/** The triggers that "Add another trigger" still offers. */
export function addableTriggers(shown: readonly TriggerKind[]): TriggerKind[] {
  return TRIGGER_KINDS.filter((k) => !shown.includes(k))
}

/** The interval a freshly picked "Every N minutes" starts with when the draft has none. */
export const DEFAULT_INTERVAL_MINUTES = 30

/** The draft once a trigger is shown: "Every N minutes" gets a value, so picking it is enough to save it. */
export function showTriggerValues(form: AutomationDefinition, kinds: readonly TriggerKind[]): AutomationDefinition {
  if (!kinds.includes('interval') || form.triggers.intervalMinutes !== null) return form
  return { ...form, triggers: { ...form.triggers, intervalMinutes: DEFAULT_INTERVAL_MINUTES } }
}

/**
 * The triggers that are saved: only those shown. A hidden trigger takes no room in the form, so it
 * must not fire either. Keys the stored automation did not have stay absent, so a form opened and
 * closed untouched is not dirty.
 */
export function triggersForSave(t: AutomationTriggers, shown: readonly TriggerKind[]): AutomationTriggers {
  const out: AutomationTriggers = { ...t }
  if (!shown.includes('chat')) out.chatChannelIds = []
  if (!shown.includes('prEvents') && t.prEvents !== undefined) out.prEvents = []
  if (!shown.includes('interval')) {
    out.intervalMinutes = null
    delete out.pendingGate
  }
  return out
}

/** The automation the editor saves: its draft with only the triggers shown. */
export function automationForSave(form: AutomationDefinition, shown: readonly TriggerKind[]): AutomationDefinition {
  return { ...form, triggers: triggersForSave(form.triggers, shown) }
}

/** The closed "Limits and notifications" row: every limit in one line ("6 every 5 min · 60 a day · …"). */
export function limitsSummary(form: Pick<AutomationDefinition, 'limits' | 'usageThreshold' | 'runTimeoutMinutes' | 'notify'>, t: (key: MessageKey, params?: Params) => string): string {
  const { limits } = form
  return [
    t('automations.limits.rate', { max: limits.maxRuns, minutes: limits.perMinutes }),
    limits.maxPerDay === null ? t('automations.limits.noDayMax') : t('automations.limits.perDay', { max: limits.maxPerDay }),
    t('automations.limits.usage', { percent: form.usageThreshold }),
    t('automations.limits.timeout', { minutes: form.runTimeoutMinutes }),
    t(`automations.limits.notify.${form.notify ?? 'failures'}`)
  ].join(' · ')
}

/**
 * Arrow keys inside a group of buttons (the trigger cards, a row of chips): Left/Up and Right/Down
 * move the focus to the previous or next one, wrapping; Home and End to the ends. Returns the
 * index to focus, or null for any other key.
 */
export function arrowTarget(key: string, index: number, count: number): number | null {
  if (count === 0) return null
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return null
}

/**
 * Where the focus goes once the item at `removed` left a group that now holds `remaining` items:
 * the one that took its place, or the new last one. Null when the group is empty.
 */
export function indexAfterRemoval(removed: number, remaining: number): number | null {
  if (remaining <= 0) return null
  return Math.min(Math.max(removed, 0), remaining - 1)
}

/** `onKeyDown` for a group whose buttons carry `data-arrow-item`: moves the focus with `arrowTarget`. */
export function moveFocusInGroup(e: { key: string; currentTarget: HTMLElement; target: EventTarget; preventDefault: () => void }): void {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-arrow-item]:not(:disabled)')]
  const index = items.indexOf(e.target as HTMLElement)
  if (index < 0) return
  const next = arrowTarget(e.key, index, items.length)
  if (next === null) return
  e.preventDefault()
  items[next]!.focus()
}
