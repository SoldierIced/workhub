import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CHAT_WATCHER, type Ticket } from '@workhub/core'
import type { HistoryItem } from '@shared/api'
import type { SlackSnapshot } from '@shared/chat-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { TicketRow, type TicketRowProps } from '../src/renderer/components/molecules/TicketRow'
import { HistoryRow, historyMoveTarget, historyRowKey, type HistoryRowProps } from '../src/renderer/screens/HistoryScreen'
import { SlackHeader, SlackStatus, slackMissing } from '../src/renderer/screens/SlackScreen'
import { TicketFilterBar } from '../src/renderer/screens/tickets/TicketFilterBar'

const noop = () => {}
const render = (node: ReactNode) => renderToStaticMarkup(h(TooltipProvider, null, node))
/** The class list of the element that carries `data-testid="<id>"`. */
const classOf = (html: string, id: string) => new RegExp(`<[^>]*class="([^"]*)"[^>]*data-testid="${id}"`).exec(html)?.[1] ?? ''

const entry: HistoryItem = {
  agentId: 'claude',
  agentName: 'Claude Code',
  accountId: null,
  agentSessionId: 'session-1',
  title: 'Add retries to the checkout client',
  cwd: '/work/acme/shop-api',
  gitBranch: 'feat/retries',
  lastModified: Date.UTC(2026, 11, 3, 14, 7),
  resumable: true
}
const rowProps: HistoryRowProps = {
  entry,
  selected: false,
  live: false,
  opening: null,
  busy: false,
  showFolder: false,
  onSelect: noop,
  onResume: noop,
  onReveal: noop,
  onCopyId: noop,
  onTags: noop,
  onMove: noop
}
const historyRow = (props: Partial<HistoryRowProps> = {}) => render(h('ul', null, h(HistoryRow, { ...rowProps, ...props })))

describe('a History row (q04 A)', () => {
  it('shows no button at rest: Resume and the "⋯" appear only with the pointer or the focus on the row', () => {
    const html = historyRow()
    expect(classOf(html, 'history-resume')).toContain('opacity-0')
    expect(classOf(html, 'history-resume')).toContain('group-hover/row:opacity-100')
    expect(classOf(html, 'history-resume')).toContain('group-focus-within/row:opacity-100')
    expect(classOf(html, 'history-more')).toContain('opacity-0')
    expect(html).toContain('group/row')
    // The terminal resume left the row for the menu.
    expect(html).not.toContain('aria-label="Resume in the terminal"')
  })

  it('keeps Resume and the "⋯" in view on the selected row, lit with the accent', () => {
    const html = historyRow({ selected: true })
    expect(classOf(html, 'history-resume')).not.toContain('opacity-0')
    expect(classOf(html, 'history-more')).not.toContain('opacity-0')
    expect(classOf(html, 'history-entry')).toContain('bg-accent-soft')
    expect(html).toContain('aria-current="true"')
  })

  it('is selected by a click on a button under its controls, named by the title, with a menu named after the row', () => {
    const html = historyRow()
    expect(html).toMatch(/<button type="button" data-history-row="claude:session-1" aria-label="Add retries to the checkout client"/)
    expect(html).toContain('aria-label="More actions for Add retries to the checkout client"')
  })

  it('has no Resume for a session that cannot be reopened, only the menu', () => {
    const html = historyRow({ entry: { ...entry, resumable: false } })
    expect(html).not.toContain('data-testid="history-resume"')
    expect(html).toContain('data-testid="history-more"')
  })

  it('disables Resume while another session starts, and keeps it in view while its own starts', () => {
    expect(historyRow({ busy: true })).toMatch(/<button[^>]*disabled=""[^>]*data-testid="history-resume"/)
    expect(classOf(historyRow({ busy: true, opening: 'console' }), 'history-resume')).not.toContain('opacity-0')
  })

  it('lists the folder in search results only', () => {
    expect(historyRow({ showFolder: true })).toContain('>shop-api<')
    expect(historyRow()).not.toContain('>shop-api<')
  })

  it('keeps the folder name above the row\'s click area in search results, so its full-path tooltip gets the hover', () => {
    expect(classOf(historyRow({ showFolder: true }), 'history-folder')).toContain('relative')
  })
})

describe('moving along the History rows with the keyboard', () => {
  const order = ['a', 'b', 'c']
  it('goes down and up one row, and stops at the ends', () => {
    expect(historyMoveTarget(order, 'a', 'ArrowDown')).toBe('b')
    expect(historyMoveTarget(order, 'b', 'ArrowUp')).toBe('a')
    expect(historyMoveTarget(order, 'c', 'ArrowDown')).toBeNull()
    expect(historyMoveTarget(order, 'a', 'ArrowUp')).toBeNull()
  })

  it('jumps to the first and the last row, and starts at the top from a row that left the list', () => {
    expect(historyMoveTarget(order, 'b', 'Home')).toBe('a')
    expect(historyMoveTarget(order, 'a', 'End')).toBe('c')
    expect(historyMoveTarget(order, 'gone', 'ArrowDown')).toBe('a')
    expect(historyMoveTarget([], 'a', 'ArrowDown')).toBeNull()
    expect(historyMoveTarget(order, 'a', 'Enter')).toBeNull()
  })

  it('keys a row by agent and session, with no character a CSS selector cannot match', () => {
    expect(historyRowKey(entry)).toBe('claude:session-1')
    expect(historyRowKey(entry)).not.toContain('\u0000')
  })
})

const ticket: Ticket = { key: 'DEMO-123', provider: 'jira', title: 'Retry saving a note', status: 'In Progress', category: 'inProgress', url: 'https://acme.example.com/browse/DEMO-123' }
const ticketRow = (props: Partial<TicketRowProps> = {}) => render(h(TicketRow, { ticket, onOpen: noop, ...props }))

describe('a Tickets row (q04 A)', () => {
  it('opens the ticket from anywhere on the row and holds new session, browser and copy link in a "⋯" hidden at rest', () => {
    const html = ticketRow({ onStartSession: noop, onOpenExternal: noop, onCopyLink: noop })
    expect(html).toContain('aria-label="Open DEMO-123"')
    expect(html).toMatch(/<button type="button" aria-label="Open DEMO-123" class="absolute inset-0/)
    expect(html).toContain('aria-label="More actions for DEMO-123"')
    expect(classOf(html, 'ticket-more')).toContain('opacity-0')
    // No icon buttons left on the row.
    expect(html).not.toContain('aria-label="Open in the browser"')
    expect(html).not.toContain('aria-label="Start a session about DEMO-123"')
  })

  it('keeps Home\'s row (open only) without a menu, its last column still reserved', () => {
    const html = ticketRow()
    expect(html).not.toContain('data-testid="ticket-more"')
    expect(html).toContain('<span class="size-7 shrink-0" aria-hidden="true"></span>')
    expect(html).toContain('aria-label="Open DEMO-123"')
  })

  it('has no menu when its only actions need a link the ticket lacks', () => {
    const html = ticketRow({ ticket: { ...ticket, url: undefined }, onOpenExternal: noop, onCopyLink: noop })
    expect(html).not.toContain('data-testid="ticket-more"')
  })
})

describe('the Tickets scope switch', () => {
  it('is the shared segmented control, with the backlog count\'s room kept while it loads', () => {
    const html = render(
      h(TicketFilterBar, {
        scope: { value: 'mine', onChange: noop, counts: { mine: 6 } },
        filter: {},
        onChange: noop,
        facets: { projects: [], assignees: [], statuses: [], unassigned: 0 },
        showAssignee: false,
        shown: 6,
        total: 6
      })
    )
    expect(html).toContain('role="radiogroup" aria-label="Which tickets"')
    expect(html).toContain('data-testid="ticket-scope"')
    expect(html).toMatch(/data-testid="ticket-scope-mine"[^>]*>.*>6<\/span><\/button>/)
    // The backlog's count slot is there, empty, so the control does not grow when it arrives.
    expect(html).toMatch(/data-testid="ticket-scope-backlog".*min-w-\[2ch\][^>]*><\/span><\/button>/)
  })
})

const snapshot = (patch: Partial<SlackSnapshot> = {}): SlackSnapshot => ({
  settings: { ...DEFAULT_CHAT_WATCHER },
  demo: true,
  health: 'off',
  messages: [],
  threads: [],
  runs: [],
  me: 'U1',
  hooks: [],
  ...patch
})

describe('Slack (q03 A, q05 A)', () => {
  it('names what keeps the watcher from reading, once', () => {
    expect(slackMissing({ enabled: false, channels: [] })).toBe('both')
    expect(slackMissing({ enabled: false, channels: [{}] })).toBe('off')
    expect(slackMissing({ enabled: true, channels: [] })).toBe('channels')
    expect(slackMissing({ enabled: true, channels: [{}] })).toBeNull()
  })

  it('keeps the header to its title while nothing is watched: no Read now, no second Settings', () => {
    const html = render(h(SlackHeader, { snap: snapshot(), quiet: true, onOpenSettings: noop }))
    expect(html).toContain('<h1 class="truncate text-2xl font-semibold tracking-tight">Slack</h1>')
    expect(html).not.toContain('data-testid="slack-run-now"')
    expect(html).not.toContain('data-testid="slack-settings"')
    expect(html).not.toContain('bg-accent text-accent-fg')
  })

  it('shows Read now as the refresh, not filled, only while the watcher is on; Settings is an icon', () => {
    const on = render(h(SlackHeader, { snap: snapshot({ settings: { ...DEFAULT_CHAT_WATCHER, enabled: true, channels: [{ id: 'C1', name: 'reviews', purpose: '' }] }, health: 'watching' }), quiet: false, onOpenSettings: noop }))
    expect(on).toContain('data-testid="slack-run-now"')
    expect(on).toContain('aria-label="Slack settings"')
    expect(on).toContain('data-testid="slack-health"')
    expect(on).not.toContain('bg-accent text-accent-fg')
    const offWithThreads = render(h(SlackHeader, { snap: snapshot(), quiet: false, onOpenSettings: noop }))
    expect(offWithThreads).not.toContain('data-testid="slack-run-now"')
    expect(offWithThreads).toContain('data-testid="slack-settings"')
  })

  it('says what is missing under the header when a followed thread hides the empty state', () => {
    const off = render(h(SlackStatus, { snap: snapshot({ settings: { ...DEFAULT_CHAT_WATCHER, enabled: false, channels: [{ id: 'C1', name: 'reviews', purpose: '' }] } }), now: Date.now() }))
    expect(off).toContain('data-testid="slack-missing"')
    expect(off).toContain('The watcher is off: turn it on in Slack settings to read your channels.')
    const on = render(h(SlackStatus, { snap: snapshot({ settings: { ...DEFAULT_CHAT_WATCHER, enabled: true, channels: [{ id: 'C1', name: 'reviews', purpose: '' }] }, health: 'watching' }), now: Date.now() }))
    expect(on).not.toContain('data-testid="slack-missing"')
  })

  it('writes no settings path in the status lines', () => {
    const html = render(h(SlackStatus, { snap: snapshot(), now: Date.now() }))
    expect(html).not.toContain('→')
    expect(html).toContain('the tracking hook is not installed')
  })
})
