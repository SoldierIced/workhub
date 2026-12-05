import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HistoryMessage } from '@workhub/core'
import { withBacklog, withoutStale, type ChatItem, type SessionData } from '../src/renderer/store'
import { translate } from '../src/renderer/i18n/translate'
import type { SessionView } from '../src/shared/api'
import { BASE_TEXT_SIZE } from '../src/renderer/lib/prefs'
import { PHONE_CHAT_BASE_PX, phoneChatFontPx, phoneTextScale, TEXT_SIZE_CHOICES } from '../src/web/appearance'
import { backlogStep, desktopStoresConversation } from '../src/web/session-chat'
import { handOffChangedFile, peekChangedFile, takeChangedFile } from '../src/web/session-handoff'
import { PermissionBadge, showsPermissionBadge } from '../src/web/screens/PermissionBadge'
import { sessionMenu } from '../src/web/screens/SessionScreen'

type View = Pick<SessionView, 'capabilities' | 'agentSessionId'>
const demo: View = { capabilities: { history: false } as SessionView['capabilities'] } // the demo agent: no stored conversation, no agent session id
const acp: View = { capabilities: { history: false } as SessionView['capabilities'], agentSessionId: 'acp-1' } // an ACP agent that does not store conversations
const stored: View = { capabilities: { history: true } as SessionView['capabilities'], agentSessionId: 'conv-1' }
const empty = { messages: [] as HistoryMessage[] }

const said = (id: number, kind: 'user' | 'agent', text: string): ChatItem => ({ id, kind, text })
const chat = (items: ChatItem[]): SessionData => ({ view: { id: 's1' }, items, monitor: {} }) as unknown as SessionData

/** What the chat shows once the history page of a reopened chat arrived, as SessionScreen applies it. */
function reopen(s: SessionData, page: { messages: HistoryMessage[] }, view: View, asked: number): ChatItem[] {
  let seq = 100
  const step = backlogStep(page, view)
  if (step === 'load') return withBacklog(s, page.messages, () => ++seq).items
  if (step === 'dropStale') return withoutStale(s, asked).items
  return s.items
}

describe('a chat opened again on the phone (the chat that came back empty)', () => {
  const live = chat([said(1, 'user', 'Compare signups with last week'), said(2, 'agent', 'done: Compare signups with last week')])

  it('keeps what arrived live when the desktop stores nothing for the agent: the demo agent, an ACP agent', () => {
    expect(reopen(live, empty, demo, 2).map((i) => i.id)).toEqual([1, 2])
    expect(reopen(live, empty, acp, 2).map((i) => i.id)).toEqual([1, 2])
    // A view that did not arrive whole (too large for one frame) carries no capabilities: nothing is dropped either.
    expect(backlogStep(empty, undefined)).toBe('keep')
  })

  it('still drops what the chat showed when the stored conversation is empty, keeping a message sent since', () => {
    const items = reopen(chat([...live.items, said(3, 'user', 'and on mobile?')]), empty, stored, 2)
    expect(items.map((i) => i.id)).toEqual([3])
  })

  it('replaces the live messages with the stored ones when there are any', () => {
    expect(backlogStep({ messages: [{ kind: 'user', text: 'hi' }] }, demo)).toBe('load')
    const items = reopen(live, { messages: [{ kind: 'user', text: 'Compare signups with last week' }, { kind: 'agent', text: 'Here is the comparison' }] }, stored, 2)
    expect(items.map((i) => i.kind)).toEqual(['user', 'agent', 'replayStart'])
  })

  it('tells an agent the desktop reads back by its history capability and its agent session id', () => {
    expect(desktopStoresConversation(stored)).toBe(true)
    expect(desktopStoresConversation({ ...stored, agentSessionId: '' })).toBe(false)
    expect(desktopStoresConversation(acp)).toBe(false)
    expect(desktopStoresConversation(undefined)).toBe(false)
  })
})

describe('the session header on the phone', () => {
  const t = (key: Parameters<typeof translate>[1]) => translate('es', key)

  it('puts Close session in the «⋯», last and in red, after Changes', () => {
    const items = sessionMenu({ t, changes: true, onChanges: () => {}, onClose: () => {} })
    expect(items.map((i) => [i.id, i.label, Boolean(i.danger)])).toEqual([
      ['changes', 'Cambios', false],
      ['close', 'Cerrar sesión', true]
    ])
    expect(sessionMenu({ t, changes: false, onChanges: () => {}, onClose: () => {} }).map((i) => i.id)).toEqual(['close'])
  })

  it('shows the permission mode only while tools run without asking, in the warning tint', () => {
    const base = { id: 's1', agentName: 'Demo agent', capabilities: {}, modes: [], screens: [] } as unknown as SessionView
    expect(showsPermissionBadge({ permissionMode: null })).toBe(false)
    expect(renderToStaticMarkup(createElement(PermissionBadge, { view: { ...base, permissionMode: null } }))).toBe('')
    expect(renderToStaticMarkup(createElement(PermissionBadge, { view: { ...base, permissionMode: { id: 'default', label: 'Default', unattended: false } } as SessionView }))).toBe('')
    const html = renderToStaticMarkup(createElement(PermissionBadge, { view: { ...base, permissionMode: { id: 'bypassPermissions', label: 'Bypass permissions', unattended: true } } as SessionView }))
    expect(html).toContain('data-testid="permission-badge"')
    expect(html).toContain('bg-warning-soft')
  })
})

describe('the chat text on the phone', () => {
  it('follows Text size, at the lists’ size or larger at every choice', () => {
    const css = readFileSync(new URL('../src/web/web.css', import.meta.url), 'utf8')
    expect(css).toMatch(new RegExp(`--wh-chat-font-size:\\s*calc\\(${PHONE_CHAT_BASE_PX}px \\* var\\(--wh-text-scale\\)\\)`))
    const sizes = TEXT_SIZE_CHOICES.map((c) => phoneChatFontPx(c.size))
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes)
    // At the normal size it reads as the lists (text-md: 14 px scaled), no longer a fixed 15 px.
    expect(phoneChatFontPx(BASE_TEXT_SIZE)).toBeCloseTo(14 * phoneTextScale(BASE_TEXT_SIZE))
    expect(phoneChatFontPx(17)).toBeGreaterThan(20)
  })
})

describe('a changed file picked in the changes sheet', () => {
  it('waits for the Changes screen of its session, which takes it once', () => {
    const file = { repo: 'acme-web', path: 'src/signup.ts', status: 'modified', additions: 1, deletions: 0, binary: false, untracked: false, hiddenLines: 0 } as const
    handOffChangedFile('s1', file)
    expect(peekChangedFile('s2')).toBeNull()
    expect(peekChangedFile('s1')).toEqual(file)
    expect(takeChangedFile('s1')).toEqual(file)
    expect(takeChangedFile('s1')).toBeNull()
  })
})
