import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { newAutomation, type AutomationDefinition, type EffectiveAgent, type WatchedChannel } from '@workhub/core'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { translate } from '../src/renderer/i18n/translate'
import { isDirty } from '../src/renderer/lib/unsavedChanges'
import { AutomationsScope } from '../src/renderer/screens/AutomationsScreen'
import { AutomationForm, type AutomationFormProps } from '../src/renderer/screens/automations/AutomationEditor'
import {
  addableTriggers,
  addTrigger,
  arrowTarget,
  automationForSave,
  clickTrigger,
  DEFAULT_INTERVAL_MINUTES,
  indexAfterRemoval,
  limitsSummary,
  removeTrigger,
  showTriggerValues,
  triggerKindsOf,
  triggersForSave
} from '../src/renderer/screens/automations/triggers'

const noop = () => {}
const render = (node: ReactNode) => renderToStaticMarkup(h(TooltipProvider, null, node))
const en = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate('en', key, params)
const es = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate('es', key, params)

const base = (fields: Partial<AutomationDefinition> = {}) => newAutomation('a1', { name: 'Fix CI', profileId: 'p1', agentKey: 'demo', folder: '/work/acme', ...fields })
const agents = [{ key: 'demo', label: 'Demo agent', account: null, agent: { id: 'demo', adapter: 'demo' } } as unknown as EffectiveAgent]
const channels: WatchedChannel[] = [{ id: 'C111', name: 'reviews', purpose: 'PR reviews' }]

const form = (props: Partial<AutomationFormProps> & { form: AutomationDefinition }) =>
  render(
    h(AutomationForm, {
      setForm: noop,
      shown: [],
      onShown: noop,
      agents,
      channels: [],
      presets: [],
      onPreset: noop,
      options: null,
      otherChannel: '',
      onOtherChannel: noop,
      onOpenChannels: noop,
      ...props
    })
  )

describe('automation triggers: which ones the editor shows', () => {
  it('opens an existing automation on the triggers it already has, in the cards order', () => {
    expect(triggerKindsOf(base().triggers)).toEqual([])
    expect(triggerKindsOf({ chatChannelIds: ['C1'], prOwner: '', intervalMinutes: 15, prEvents: ['ciFailed'] })).toEqual(['chat', 'prEvents', 'interval'])
    expect(triggerKindsOf({ chatChannelIds: [], prOwner: 'acme', intervalMinutes: null, prEvents: [] })).toEqual([])
  })

  it('a card picks its trigger alone while none or one is shown, and adds it once the user combined two', () => {
    expect(clickTrigger([], 'prEvents')).toEqual(['prEvents'])
    expect(clickTrigger(['prEvents'], 'chat')).toEqual(['chat'])
    expect(clickTrigger(['chat', 'interval'], 'prEvents')).toEqual(['chat', 'prEvents', 'interval'])
  })

  it('a card is a toggle: a click on a picked one un-picks it, back to "only by hand" when it was the only one', () => {
    expect(clickTrigger(['prEvents'], 'prEvents')).toEqual([])
    expect(clickTrigger(['chat', 'interval'], 'chat')).toEqual(['interval'])
    const out = form({ form: base(), shown: clickTrigger(['interval'], 'interval') })
    expect(out).not.toContain('aria-pressed="true"')
    expect(out).toContain('No trigger: it runs only when you run it by hand.')
  })

  it('"Add another trigger" offers the rest and keeps the cards order; × removes one', () => {
    expect(addableTriggers(['prEvents'])).toEqual(['chat', 'interval'])
    expect(addableTriggers(['chat', 'prEvents', 'interval'])).toEqual([])
    expect(addTrigger(['interval'], 'chat')).toEqual(['chat', 'interval'])
    expect(removeTrigger(['chat', 'interval'], 'chat')).toEqual(['interval'])
  })

  it('picking "Every N minutes" gives it an interval, and keeps one that is set', () => {
    expect(showTriggerValues(base(), ['interval']).triggers.intervalMinutes).toBe(DEFAULT_INTERVAL_MINUTES)
    const set = base({ triggers: { chatChannelIds: [], prOwner: '', intervalMinutes: 5 } })
    expect(showTriggerValues(set, ['interval'])).toBe(set)
    expect(showTriggerValues(base(), ['chat']).triggers.intervalMinutes).toBeNull()
  })
})

describe('automation triggers: what is saved', () => {
  const all: AutomationDefinition['triggers'] = { chatChannelIds: ['C1'], prOwner: 'acme', intervalMinutes: 15, prEvents: ['ciFailed'], pendingGate: { kind: 'prReviewQueue', stateFile: '/work/state.json' } }

  it('saves only the triggers shown: a hidden one takes no room, so it does not fire either', () => {
    expect(triggersForSave(all, ['prEvents'])).toEqual({ chatChannelIds: [], prOwner: 'acme', intervalMinutes: null, prEvents: ['ciFailed'] })
    expect(triggersForSave(all, ['chat', 'interval'])).toEqual({ chatChannelIds: ['C1'], prOwner: 'acme', intervalMinutes: 15, prEvents: [], pendingGate: all.pendingGate })
    expect(triggersForSave(all, ['chat', 'prEvents', 'interval'])).toEqual(all)
  })

  it('an automation opened and left as it was is not an unsaved change', () => {
    const stored = base()
    expect(isDirty(stored, automationForSave(stored, triggerKindsOf(stored.triggers)))).toBe(false)
    // A card picked with nothing filled in is not a change either.
    expect(isDirty(stored, automationForSave(stored, ['chat']))).toBe(false)
    const withEvents = base({ triggers: { chatChannelIds: [], prOwner: '', intervalMinutes: null, prEvents: ['merged'] } })
    expect(isDirty(withEvents, automationForSave(withEvents, ['prEvents']))).toBe(false)
    expect(isDirty(withEvents, automationForSave(withEvents, ['chat']))).toBe(true)
  })
})

describe('automation limits summary', () => {
  it('says every limit in one line, in both languages', () => {
    expect(limitsSummary(base(), en)).toBe('6 every 5 min · 60 a day · waits above 85 % usage · 30 min max. · notifies failures')
    expect(limitsSummary(base(), es)).toBe('6 cada 5 min · 60 por día · espera con uso > 85 % · 30 min máx. · avisa fallos')
    expect(limitsSummary(base({ limits: { maxRuns: 2, perMinutes: 10, maxPerDay: null }, notify: 'never' }), en)).toBe('2 every 10 min · no daily cap · waits above 85 % usage · 30 min max. · no notifications')
  })
})

describe('focus after a chip removes itself', () => {
  it('goes to the chip that took its place, or the new last one, or out of the group when none is left', () => {
    expect(indexAfterRemoval(1, 3)).toBe(1)
    expect(indexAfterRemoval(3, 3)).toBe(2)
    expect(indexAfterRemoval(0, 0)).toBeNull()
  })
})

describe('arrow keys inside a group of cards or chips', () => {
  it('moves to the next or previous one, wrapping, and to the ends', () => {
    expect(arrowTarget('ArrowRight', 0, 3)).toBe(1)
    expect(arrowTarget('ArrowRight', 2, 3)).toBe(0)
    expect(arrowTarget('ArrowLeft', 0, 3)).toBe(2)
    expect(arrowTarget('ArrowDown', 1, 3)).toBe(2)
    expect(arrowTarget('Home', 2, 3)).toBe(0)
    expect(arrowTarget('End', 0, 3)).toBe(2)
    expect(arrowTarget('Enter', 0, 3)).toBeNull()
    expect(arrowTarget('ArrowRight', 0, 0)).toBeNull()
  })
})

describe('AutomationForm (q15 C)', () => {
  it('puts "On" next to the name, before how it starts, and opens on three cards with no trigger picked', () => {
    const out = form({ form: base() })
    const on = out.indexOf('>On</label>')
    expect(on).toBeGreaterThan(out.indexOf('>Name</label>'))
    expect(on).toBeLessThan(out.indexOf('How it starts'))
    for (const card of ['automation-trigger-chat', 'automation-trigger-prEvents', 'automation-trigger-interval']) expect(out).toContain(`data-testid="${card}"`)
    expect(out).not.toContain('aria-pressed="true"')
    expect(out).toContain('No trigger: it runs only when you run it by hand.')
    // Nothing picked: no trigger fields, no time window, nothing to add.
    expect(out).not.toContain('automation-trigger-fields')
    expect(out).not.toContain('automation-window')
    expect(out).not.toContain('automation-add-trigger')
    // The sections in order: when, what, where, limits.
    const order = ['automation-when', 'automation-what', 'automation-where', 'automation-limits'].map((id) => out.indexOf(`data-testid="${id}"`))
    expect(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1]!))).toBe(true)
  })

  it('shows only the picked trigger: pull request events as chips, the owner, the shared hours and weekdays as chips', () => {
    const out = form({ form: base({ triggers: { chatChannelIds: [], prOwner: 'acme', intervalMinutes: null, prEvents: ['ciFailed'] } }), shown: ['prEvents'] })
    expect(out).toMatch(/aria-pressed="true"[^>]*data-testid="automation-trigger-prEvents"/)
    expect(out).toContain('data-testid="automation-fields-prEvents"')
    expect(out).not.toContain('automation-fields-chat')
    expect(out).not.toContain('automation-fields-interval')
    expect(out).toContain('With these events')
    expect(out).toMatch(/aria-pressed="true"[^>]*>.*?CI failed/)
    expect(out).toContain('value="acme"')
    expect(out).toContain('data-testid="automation-window"')
    // Weekdays are chips, not filled buttons competing with Save.
    const days = out.slice(out.indexOf('data-testid="automation-days"'))
    expect(days).toContain('bg-accent-soft')
    expect(days.slice(0, days.indexOf('</div>'))).not.toContain('bg-accent ')
    // A single trigger has no × of its own: its card says which one it is.
    expect(out).not.toContain('Remove Pull request event')
    expect(out).toContain('Add another trigger')
  })

  it('with several triggers each one has its title and a remove button, the owner shows once', () => {
    const out = form({ form: base({ triggers: { chatChannelIds: ['C111'], prOwner: '', intervalMinutes: 30, prEvents: ['merged'] } }), shown: ['chat', 'prEvents', 'interval'], channels })
    expect(out).toContain('aria-label="Remove Slack message"')
    expect(out).toContain('aria-label="Remove Pull request event"')
    expect(out).toContain('aria-label="Remove Every N minutes"')
    expect(out.match(/data-testid="automation-pr-owner"/g)).toHaveLength(1)
    expect(out).toContain('value="30"')
    // All three are shown: nothing left to add.
    expect(out).not.toContain('automation-add-trigger')
    expect(out).toMatch(/aria-pressed="true"[^>]*>.*?#reviews/)
  })

  it('Slack with no watched channel: a button to set them up, and the channel ID only behind "Use a channel ID"', () => {
    const out = form({ form: base(), shown: ['chat'] })
    // Said once: in the fields, by the button that fixes it, no longer in the picked card too.
    expect(out.match(/You do not watch any channel yet\./g)).toHaveLength(1)
    expect(form({ form: base(), shown: ['prEvents'] }).match(/You do not watch any channel yet\./g)).toHaveLength(1)
    expect(out).toContain('Set up channels')
    expect(out).toContain('Use a channel ID')
    expect(out).not.toContain('C0123456789')
    // The settings path is no longer printed as text.
    expect(out).not.toContain('Settings →')
  })

  it('a channel the watcher does not read stays visible as a warning chip that removes it', () => {
    const out = form({ form: base({ triggers: { chatChannelIds: ['C999'], prOwner: '', intervalMinutes: null } }), shown: ['chat'], channels })
    expect(out).toContain('aria-label="C999 is not watched by the Slack watcher"')
    expect(out).toContain('text-warning')
  })

  it('a chip keeps its width when it is turned on: the check always takes its room', () => {
    const out = form({ form: base({ triggers: { chatChannelIds: [], prOwner: '', intervalMinutes: null, prEvents: ['ciFailed'] } }), shown: ['prEvents'] })
    const chips = out.slice(out.indexOf('data-testid="automation-pr-events"'))
    const on = chips.match(/data-check="on"/g) ?? []
    const off = chips.match(/data-check="off"/g) ?? []
    expect(on.length).toBeGreaterThan(0)
    expect(off.length).toBeGreaterThan(0)
    expect(chips).toMatch(/class="[^"]*invisible[^"]*"[^>]*data-check="off"/)
  })

  it('folds the limits into one line until "Change…" opens them', () => {
    const closed = form({ form: base() })
    expect(closed).toContain('aria-expanded="false"')
    expect(closed).toContain('6 every 5 min · 60 a day')
    expect(closed).toContain('Change…')
    expect(closed).not.toContain('At most (runs)')
    const open = form({ form: base(), limitsOpen: true })
    expect(open).toContain('aria-expanded="true"')
    expect(open).toContain('At most (runs)')
    expect(open).toContain('Hide')
  })

  it('offers the presets above the name', () => {
    const out = form({ form: base(), presets: [{ id: 'prReviews', label: 'PR reviews from Slack', build: () => base() }] })
    expect(out.indexOf('Fill from preset')).toBeLessThan(out.indexOf('>Name</label>'))
  })
})

describe('Automations scope', () => {
  it('says the scope in words, with the count of the automations other profiles hide', () => {
    const out = render(h(AutomationsScope, { showAll: false, hidden: 2, onScope: noop }))
    expect(out).toContain('role="radiogroup"')
    expect(out).toMatch(/aria-checked="true"[^>]*>.*?This profile/)
    // The tooltip of "This profile" says the scope, not the "Off: …" of the switch it replaced.
    expect(en('automations.scope.profileHint')).toBe('Only the automations of the profile open now, and those without a profile.')
    expect(es('automations.scope.profileHint')).not.toMatch(/^Apagado/)
    expect(out).toContain('All profiles')
    expect(out).toContain('2 more in other profiles')
    expect(render(h(AutomationsScope, { showAll: true, hidden: 0, onScope: noop }))).not.toContain('more in other profiles')
  })
})
