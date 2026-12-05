import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CodeHostLists } from '@shared/codehost-api'
import type { CalendarEvent, Ticket } from '@workhub/core'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { HomeCard } from '../src/renderer/components/molecules/HomeCard'
import { ticketsCount } from '../src/renderer/components/organisms/HomeTickets'
import { translate, translatePlural, type MessageKey, type Params, type PluralKey } from '../src/renderer/i18n/translate'
import { needsYou, type SessionSummary } from '../src/renderer/lib/home'
import { arrangeHomeCards, hideCard, HOME_CARDS, showCards, storedLayout, togglePin, type HomeCardId } from '../src/renderer/screens/home/cardLayout'
import { focusAfter, HiddenCardsLine, HomeCardsView, type HomeCardEntry } from '../src/renderer/screens/home/HomeCards'
import { NeedsYou } from '../src/renderer/screens/home/NeedsYou'
import { HomeMeetingsList, meetingMarker } from '../src/renderer/screens/plan/HomeMeetingsCard'
import { homePullRequests, pullRequestCount } from '../src/renderer/screens/pullRequests/HomeCards'
import type { SessionData } from '../src/renderer/store'

const render = (node: ReactNode) => renderToStaticMarkup(h(TooltipProvider, null, node))
const ALL = HOME_CARDS.map((c) => c.id)
const layout = (pinned: string[] = [], hidden: string[] = [], order: string[] = []) => ({ order, pinned, hidden })
const t = (key: MessageKey, params?: Params) => translate('en', key, params)
const tn = (base: PluralKey, count: number, params?: Params) => translatePlural('en', base, count, params)

describe('Home card layout', () => {
  it('puts the PRs to review and the next meeting first, two columns by default', () => {
    const out = arrangeHomeCards(ALL, undefined, 2)
    expect(out.columns).toEqual([
      ['reviewPrs', 'myPrs', 'tickets'],
      ['meetings', 'alerts', 'milestones', 'inbox']
    ])
    expect(out.hidden).toEqual([])
  })

  it('keeps the order of what needs the owner in one column', () => {
    expect(arrangeHomeCards(ALL, undefined, 1).columns).toEqual([['reviewPrs', 'meetings', 'alerts', 'myPrs', 'milestones', 'tickets', 'inbox']])
  })

  it('puts pinned cards first in their own column, in the order they were pinned', () => {
    const out = arrangeHomeCards(ALL, layout(['tickets', 'alerts', 'myPrs']), 2)
    expect(out.columns).toEqual([
      ['tickets', 'myPrs', 'reviewPrs'],
      ['alerts', 'meetings', 'milestones', 'inbox']
    ])
    expect([...out.pinned]).toEqual(['tickets', 'alerts', 'myPrs'])
    expect(arrangeHomeCards(ALL, layout(['tickets', 'alerts']), 1).columns[0]!.slice(0, 3)).toEqual(['tickets', 'alerts', 'reviewPrs'])
  })

  it('takes hidden cards out of the columns; a pinned card is never hidden', () => {
    const out = arrangeHomeCards(ALL, layout(['tickets'], ['inbox', 'tickets', 'meetings']), 2)
    expect(out.hidden).toEqual(['inbox', 'meetings'])
    expect(out.columns.flat()).not.toContain('inbox')
    expect(out.columns[0]![0]).toBe('tickets')
  })

  it('skips cards that are not available and ids it does not know', () => {
    const available: HomeCardId[] = ['reviewPrs', 'myPrs', 'tickets']
    const out = arrangeHomeCards(available, layout(['alerts', 'gone'], ['inbox', 'old']), 2)
    expect(out.columns).toEqual([['reviewPrs', 'myPrs', 'tickets'], []])
    expect(out.hidden).toEqual([])
  })

  it('follows a stored order for the cards that are not pinned', () => {
    expect(arrangeHomeCards(ALL, layout([], [], ['tickets', 'myPrs']), 2).columns[0]).toEqual(['tickets', 'myPrs', 'reviewPrs'])
  })

  it('pins, unpins, hides and shows', () => {
    let l = layout()
    l = togglePin(l, 'tickets')
    expect(l.pinned).toEqual(['tickets'])
    l = hideCard(l, 'tickets')
    expect(l).toEqual(layout([], ['tickets']))
    l = togglePin(l, 'tickets')
    expect(l).toEqual(layout(['tickets'], []))
    l = togglePin(hideCard(l, 'inbox'), 'tickets')
    expect(l).toEqual(layout([], ['inbox']))
    expect(showCards(l, ['inbox'])).toEqual(layout())
  })

  it('stores nothing for the default layout', () => {
    expect(storedLayout(layout())).toBeNull()
    expect(storedLayout(layout(['tickets']))).toEqual(layout(['tickets']))
  })
})

const card = (id: HomeCardId, name: string, detail?: string): HomeCardEntry => ({ id, name, detail, card: h(HomeCard, { title: name, id: `card-${id}`, children: 'body' }) })
const CARDS = [card('reviewPrs', 'Waiting for my review'), card('myPrs', 'My pull requests'), card('tickets', 'Tickets'), card('inbox', 'Inbox', '4 to review')]

describe('Home cards view', () => {
  it('gives each card a pin and a hide control, shown on hover or focus without moving anything', () => {
    const out = render(h(HomeCardsView, { cards: CARDS, layout: undefined, columnCount: 2, onLayout: () => {} }))
    expect(out).toContain('aria-label="Pin Tickets to the top"')
    expect(out).toContain('aria-label="Hide Inbox from Home"')
    expect(out).toContain('aria-pressed="false"')
    expect(out).toContain('opacity-0')
    expect(out).toContain('group-hover/card:opacity-100')
    expect(out).toContain('focus-within:opacity-100')
    expect(out).toContain('data-columns="2"')
  })

  it('shows a pinned card first with a filled pin that unpins it', () => {
    const out = render(h(HomeCardsView, { cards: CARDS, layout: layout(['tickets']), columnCount: 2, onLayout: () => {} }))
    expect(out.indexOf('card-tickets')).toBeLessThan(out.indexOf('card-reviewPrs'))
    expect(out).toContain('aria-label="Unpin Tickets"')
    expect(out).toMatch(/aria-label="Unpin Tickets"[^>]*aria-pressed="true"/)
  })

  it('gathers hidden cards in one line at the end, with their count and "Show"', () => {
    const out = render(h(HomeCardsView, { cards: CARDS, layout: layout([], ['inbox']), columnCount: 2, onLayout: () => {} }))
    expect(out).not.toContain('card-inbox')
    expect(out).toContain('data-testid="home-hidden-cards"')
    expect(out).toContain('1 hidden card:')
    expect(out).toContain('4 to review')
    expect(out).toMatch(/data-testid="home-hidden-show"[^>]*>Show</)
  })

  it('offers each hidden card, and all of them, when several are hidden', () => {
    const out = render(h(HiddenCardsLine, { hidden: [CARDS[3]!, CARDS[2]!], onShow: () => {} }))
    expect(out).toContain('2 hidden cards:')
    expect(out).toContain('aria-haspopup="menu"')
  })

  it('keeps the hidden names in one run of text that ends in an ellipsis, with counts only for one or two cards', () => {
    const all: HomeCardEntry[] = [
      card('inbox', 'Inbox', '4 to review'),
      card('milestones', 'Milestones at risk', '2 at risk'),
      card('alerts', 'Alerts', '2 high of 15'),
      card('reviewPrs', 'Waiting for my review', '4 waiting for you'),
      card('meetings', 'Meetings', '5 left today'),
      card('myPrs', 'My pull requests', '5 open'),
      card('tickets', 'Tickets', '4 of 6 in progress')
    ]
    const out = render(h(HiddenCardsLine, { hidden: all, onShow: () => {} }))
    expect(out).toContain('7 hidden cards:')
    const names = out.match(/<span class="([^"]*)" data-testid="home-hidden-names">(.*?)<\/span><button/)
    expect(names?.[1]).toBe('block min-w-0 flex-1 truncate')
    // Every name is there, in one inline run (no flex item that would cut it without an ellipsis).
    for (const c of all) expect(names?.[2]).toContain(c.name)
    expect(names?.[2]).not.toContain('shrink-0')
    expect(out).not.toContain('4 to review')
    const two = render(h(HiddenCardsLine, { hidden: all.slice(0, 2), onShow: () => {} }))
    expect(two).toContain('Inbox</span><span class="text-subtle"> 4 to review</span>')
    expect(two).toContain(' 2 at risk')
  })

  it('moves the focus after a pin, hide or show only when it came from the keyboard', () => {
    expect(focusAfter('pin', 'tickets', true)).toEqual({ kind: 'pin', id: 'tickets' })
    expect(focusAfter('hide', 'tickets', true)).toEqual({ kind: 'hidden' })
    expect(focusAfter('show', 'inbox', true)).toEqual({ kind: 'pin', id: 'inbox' })
    expect(focusAfter('pin', 'tickets', false)).toBeNull()
    expect(focusAfter('hide', 'tickets', false)).toBeNull()
    expect(focusAfter('show', 'inbox', false)).toBeNull()
  })

  it('has no controls and no hidden line without a profile', () => {
    const out = render(h(HomeCardsView, { cards: CARDS, layout: layout([], ['inbox']), columnCount: 1, onLayout: undefined }))
    expect(out).not.toContain('home-card-pin')
    expect(out).not.toContain('home-hidden-cards')
  })
})

const session = (id: string, state: SessionData['view']['state'], items: SessionData['items'], startedAt: number, extra: Partial<SessionData['view']> = {}): SessionData =>
  ({ view: { id, state, cwd: '/work/acme-web', startedAt, agentName: 'Demo agent', ...extra }, items, monitor: {} }) as unknown as SessionData
const asked = (text: string) => ({ kind: 'user', text }) as SessionData['items'][number]
const answered = { kind: 'agent', text: 'done' } as SessionData['items'][number]
const permission = { kind: 'permission', answer: undefined } as unknown as SessionData['items'][number]

describe('Needs you', () => {
  const sessions = [
    session('ready', 'ready', [asked('Fix the login form'), answered], 3),
    session('failed', 'error', [asked('Upgrade the router')], 2),
    session('asking', 'busy', [asked('Rename the invoice enum'), permission], 1),
    session('busy', 'busy', [asked('Write the tests')], 4)
  ]

  it('lists an answer first, then a failure, then a turn to read, and only counts working sessions', () => {
    const { rows, working } = needsYou(sessions as unknown as SessionSummary[])
    expect(rows.map((r) => r.attention)).toEqual(['needsReply', 'error', 'ready'])
    expect(working).toBe(1)
  })

  it('names a session as the sidebar does, with its agent on the second line', () => {
    const out = render(h(NeedsYou, { sessions, onOpenSession: () => {} }))
    expect(out).toContain('Rename the invoice enum')
    expect(out).toContain('Demo agent · acme-web · Working')
    expect(out).toContain('sessions · 3 · 1 working')
    expect(out.indexOf('Rename the invoice enum')).toBeLessThan(out.indexOf('Upgrade the router'))
  })

  it('uses two columns only when two or more sessions wait', () => {
    const one = render(h(NeedsYou, { sessions: [sessions[0]!], onOpenSession: () => {} }))
    expect(one).toContain('data-testid="home-needs-you-list"')
    expect(one).not.toContain('grid-cols-2')
    expect(render(h(NeedsYou, { sessions, onOpenSession: () => {} }))).toContain('@min-[760px]:grid-cols-2')
  })

  it('collapses to its heading line when nothing waits', () => {
    const out = render(h(NeedsYou, { sessions: [], onOpenSession: () => {} }))
    expect(out).toContain('sessions · all quiet')
    expect(out).not.toContain('<ul')
  })
})

describe('Home card counts', () => {
  const item = (url: string, stale = false, status = 'waitingReview') => ({ pr: { url }, stale, status })
  const lists = { state: 'ready', mine: [item('a'), item('b'), item('c', true)], toReview: [item('d'), item('e', true)] } as unknown as CodeHostLists

  it('counts what each PR card lists: stale PRs of mine apart, every PR waiting for review', () => {
    expect(homePullRequests('mine', lists)!.items).toHaveLength(2)
    expect(pullRequestCount('mine', lists, tn)).toBe('2 open · 1 with no activity')
    expect(pullRequestCount('toReview', lists, tn)).toBe('2 waiting for you')
    expect(pullRequestCount('mine', null, tn)).toBeUndefined()
  })

  it('counts tickets in progress of all assigned', () => {
    const tickets = [{ category: 'inProgress' }, { category: 'todo' }, { category: 'inProgress' }] as Ticket[]
    expect(ticketsCount({ state: 'demo' } as never, tickets, t)).toBe('2 of 3 in progress')
    expect(ticketsCount(undefined, tickets, t)).toBeUndefined()
  })

  it('gives only the meeting on now or next a filled Join, with its marker', () => {
    const now = 1_000_000_000_000
    const meeting = (id: string, startIn: number): CalendarEvent =>
      ({ id, title: `Meeting ${id}`, start: now + startIn * 60_000, end: now + (startIn + 30) * 60_000, meetingUrl: `https://meet.example.com/${id}` }) as CalendarEvent
    const out = render(h(HomeMeetingsList, { events: [meeting('a', 11), meeting('b', 90), meeting('c', 180)], now, onJoin: () => {} }))
    const joins = out.match(/<button[^>]*data-testid="home-meeting-join"[^>]*>/g) ?? []
    expect(joins).toHaveLength(3)
    expect(joins.filter((b) => b.includes('bg-accent text-accent-fg'))).toHaveLength(1)
    expect(joins[0]).toContain('bg-accent text-accent-fg')
    expect(out.indexOf('in 11 min')).toBeGreaterThan(out.indexOf('Meeting a'))
    expect(out.indexOf('in 11 min')).toBeLessThan(out.indexOf('Meeting b'))
    expect(out.match(/in \d+ min/g)).toHaveLength(1)
  })

  it('marks the meeting that is on now or starts within the hour', () => {
    const now = 1_000_000_000_000
    expect(meetingMarker({ start: now - 60_000, end: now + 60_000 }, now)).toEqual({ kind: 'now' })
    expect(meetingMarker({ start: now + 11 * 60_000 - 5_000, end: now + 3_600_000 }, now)).toEqual({ kind: 'in', minutes: 11 })
    expect(meetingMarker({ start: now + 2 * 3_600_000, end: now + 3 * 3_600_000 }, now)).toBeNull()
  })
})
