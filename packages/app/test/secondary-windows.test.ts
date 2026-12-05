import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentChange } from '../src/shared/agent-changes-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { AgentChangesList } from '../src/renderer/screens/AgentChangesWindow'
import { FolderPath } from '../src/renderer/screens/FileViewerWindow'
import { reviewEscape, reviewHeaderActions } from '../src/renderer/screens/localReview/headerActions'
import { editFormOpen, planItemPlace, PlanItemBar } from '../src/renderer/screens/plan/PlanItemWindow'
import { DetailHeader } from '../src/renderer/screens/plan/PlanItemDetail'
import { sessionEscapeCloses, SessionWindowBar } from '../src/renderer/screens/SessionWindow'
import { TicketBar, ticketEscapeCloses, ticketMoreItems } from '../src/renderer/screens/TicketWindow'

const screens = join(__dirname, '../src/renderer/screens')
const source = (file: string) => readFileSync(join(screens, file), 'utf8')
const noop = () => {}

/** A bar rendered as the window draws it (WindowHeader reads the platform from the preload bridge). */
const renderBar = <P extends object>(bar: FunctionComponent<P>, props: P) => renderToStaticMarkup(createElement(TooltipProvider, null, createElement(bar, props)))

/** The buttons of the bar's actions that show a label, not only an icon (an icon button carries aria-label). */
function labelledButtons(html: string): string[] {
  const toolbar = html.slice(html.indexOf('role="toolbar"'))
  return [...toolbar.matchAll(/<button\b([^>]*)>/g)].map((m) => m[1]!).filter((attrs) => !attrs.includes('aria-label='))
}

/** The secondary windows of decision q12 B (the pull request window has its own part). */
const WINDOWS = ['TicketWindow.tsx', 'SessionWindow.tsx', 'plan/PlanItemWindow.tsx', 'flowMaps/FlowMapWindow.tsx', 'LocalReviewWindow.tsx', 'FileViewerWindow.tsx', 'AgentChangesWindow.tsx']

describe('the secondary windows', () => {
  // A smoke check that no window slipped back to a bar of its own; what each bar holds is rendered below.
  it.each(WINDOWS)('%s uses the shared 48 px bar and Esc to close', (file) => {
    const text = source(file)
    expect(text).toContain('<WindowHeader')
    expect(text).toContain('useCloseOnEscape(')
    expect(text).not.toMatch(/drag-region h-10/)
  })

  it('shows the flow map in the Flow maps screen\'s layout, with its controls in the bar and the environment named', () => {
    const text = source('flowMaps/FlowMapWindow.tsx')
    expect(text).toContain('layout="split"')
    expect(text).toContain('toolbar={toolbar}')
    // The map's row (description, standing, Map/Sequence and the controls) is in the bar, not in the body.
    expect(text).toContain('headerInToolbar')
    expect(text).toMatch(/data-testid="flow-map-window-controls"/)
    expect(text).toMatch(/context=\{env\?\.name\}/)
  })
})

describe('the window bars', () => {
  beforeEach(() => vi.stubGlobal('window', { hub: { platform: 'mac' } }))
  afterEach(() => vi.unstubAllGlobals())

  it('gives the ticket window its key, its title and one labelled, filled action', () => {
    const html = renderBar(TicketBar, { ticketKey: 'DEMO-123', title: 'Add sign-in with a single provider', liveSession: false, browseUrl: 'https://example.com/DEMO-123', onTalk: noop, onOpenSession: noop, onNewSession: noop, onCopyLink: noop, onOpenExternal: noop, onShowInWorkhub: noop, onReload: noop })
    expect(html).toContain('DEMO-123')
    expect(html.match(/<h1\b/g)).toHaveLength(1)
    expect(html).toContain('Add sign-in with a single provider</h1>')
    const labelled = labelledButtons(html)
    expect(labelled).toHaveLength(1)
    expect(labelled[0]).toContain('data-testid="ticket-talk-claude"')
    expect(labelled[0]).toContain('bg-accent text-accent-fg')
    expect(html).toContain('data-testid="window-more"')
  })

  it('gives the plan item window one labelled action, Edit, and Show in Plan as an icon', () => {
    const html = renderBar(PlanItemBar, { place: 'Inbox', title: 'Front-end errors', found: true, onEdit: noop, onShowInPlan: noop })
    const labelled = labelledButtons(html)
    expect(labelled).toHaveLength(1)
    expect(labelled[0]).toContain('data-testid="plan-item-edit"')
    expect(labelled[0]).not.toContain('bg-accent text-accent-fg')
    expect(html).toContain('data-testid="plan-item-show-in-plan"')
    expect(html).not.toContain('data-testid="milestone-move"')
    // An item that is gone (or still loading) has nothing to edit.
    expect(labelledButtons(renderBar(PlanItemBar, { title: 'Plan', found: false, onEdit: noop, onShowInPlan: noop }))).toHaveLength(0)
    // No milestone to move: no "More" menu.
    expect(html).not.toContain('data-testid="window-more"')
  })

  it('puts "Move to profile" of a milestone in the plan item window\'s "More", not in a second labelled button', () => {
    const html = renderBar(PlanItemBar, { place: 'Milestones', title: 'Checkout v2', found: true, onEdit: noop, onShowInPlan: noop, onMove: noop })
    expect(labelledButtons(html)).toHaveLength(1)
    expect(html).toContain('data-testid="window-more"')
    // A milestone that is gone has nothing to move either.
    expect(renderBar(PlanItemBar, { title: 'Plan', found: false, onEdit: noop, onShowInPlan: noop, onMove: noop })).not.toContain('data-testid="window-more"')
  })

  it('titles the session window with the session, the folder muted after it, and one labelled action', () => {
    const html = renderBar(SessionWindowBar, { title: 'Fix the login form', folder: '/work/acme/apps/web/src', onDock: noop })
    expect(html).toContain('Fix the login form</h1>')
    expect(html).not.toMatch(/<h1[^>]*>[^<]*\/work/)
    expect(html).toMatch(/data-testid="session-window-folder"[^>]*>\/…\/web\/src</)
    const labelled = labelledButtons(html)
    expect(labelled).toHaveLength(1)
    expect(labelled[0]).toContain('data-testid="move-to-main"')
    expect(labelled[0]).not.toContain('bg-accent text-accent-fg')
  })
})

describe('Esc in the windows', () => {
  it('keeps the ticket window open while a comment is half written', () => {
    expect(ticketEscapeCloses('')).toBe(true)
    expect(ticketEscapeCloses('  \n ')).toBe(true)
    expect(ticketEscapeCloses('Looks like the')).toBe(false)
  })

  it('keeps Esc for "interrupt" while the session works', () => {
    expect(sessionEscapeCloses({ shown: true, working: false })).toBe(true)
    expect(sessionEscapeCloses({ shown: true, working: true })).toBe(false)
    expect(sessionEscapeCloses({ shown: false, working: false })).toBe(false)
  })

  it('closes the review\'s comment box first, and the window only with no comment waiting', () => {
    expect(reviewEscape({ composerOpen: true, dialogOpen: false, comments: 2 })).toBe('composer')
    expect(reviewEscape({ composerOpen: false, dialogOpen: false, comments: 0 })).toBe('window')
    expect(reviewEscape({ composerOpen: false, dialogOpen: false, comments: 1 })).toBeNull()
    expect(reviewEscape({ composerOpen: true, dialogOpen: true, comments: 0 })).toBeNull()
  })
})

describe('the ticket window\'s "More"', () => {
  it('starts with the session work and ends with the screen it comes from', () => {
    expect(ticketMoreItems({ liveSession: true, hasUrl: true })).toEqual(['openSession', 'newSession', 'separator', 'copyLink', 'openInBrowser', 'showInWorkhub', 'refresh'])
  })

  it('offers the live session and the link only when there are some', () => {
    expect(ticketMoreItems({ liveSession: false, hasUrl: false })).toEqual(['newSession', 'separator', 'showInWorkhub', 'refresh'])
  })
})

describe('the plan item window', () => {
  it('names where in Plan the item lives', () => {
    expect(planItemPlace('inbox', 'pending')).toBe('planner.tab.inbox')
    expect(planItemPlace('inbox', 'local')).toBe('planner.tab.tasks')
    // Not "Tasks" while the item is still being read, then "Inbox".
    expect(planItemPlace('inbox', undefined)).toBeUndefined()
    expect(planItemPlace('milestone', undefined)).toBe('planner.tab.milestones')
  })

  it('shows the item\'s title once, in the bar: the body starts with its badges, without Edit or Move', () => {
    const header = (inWindow: boolean) =>
      renderToStaticMarkup(createElement(DetailHeader, { inWindow, title: 'Checkout v2', badges: createElement('span', null, 'On track'), actions: createElement('button', null, 'Edit') }))
    expect(header(false)).toContain('Checkout v2</h1>')
    expect(header(false)).toContain('Edit')
    expect(header(true)).toContain('On track')
    expect(header(true)).not.toContain('<h1')
    expect(header(true)).not.toContain('Checkout v2')
    expect(header(true)).not.toContain('Edit')
    expect(source('plan/PlanItemWindow.tsx')).toMatch(/<PlanItemDetail [^>]*inWindow/)
  })

  it('does not close on Esc while an edit form is open', () => {
    const doc = (found: string | null) => ({ querySelector: (sel: string) => (found && sel.includes(found) ? ({} as Element) : null) })
    expect(editFormOpen(doc('plan-item-editor'))).toBe(true)
    expect(editFormOpen(doc('milestone-editor'))).toBe(true)
    expect(editFormOpen(doc(null))).toBe(false)
  })
})

describe('the review window bar', () => {
  it('offers "Looks good" when there is something to review and nothing written', () => {
    expect(reviewHeaderActions({ comments: 0, writing: false, hasChanges: true })).toEqual({ primary: 'looksGood', refresh: true, looksGoodInMenu: false })
  })

  it('makes sending the comments the labelled action and moves "Looks good" into More', () => {
    expect(reviewHeaderActions({ comments: 2, writing: false, hasChanges: true })).toEqual({ primary: 'send', refresh: true, looksGoodInMenu: true })
    expect(reviewHeaderActions({ comments: 0, writing: true, hasChanges: true })).toEqual({ primary: 'send', refresh: true, looksGoodInMenu: true })
  })

  it('gives no verdict and no second refresh when there is nothing to review', () => {
    expect(reviewHeaderActions({ comments: 0, writing: false, hasChanges: false })).toEqual({ primary: null, refresh: false, looksGoodInMenu: false })
    // Comments written before still go out.
    expect(reviewHeaderActions({ comments: 1, writing: false, hasChanges: false })).toEqual({ primary: 'send', refresh: false, looksGoodInMenu: false })
  })
})

describe('the file viewer bar', () => {
  it('shows the folder after the title, cut from its start, with the whole path for the tooltip', () => {
    const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(FolderPath, { path: '/work/acme/web/src/app.ts' })))
    expect(html).toContain('/work/acme/web/src/')
    expect(html).not.toContain('app.ts')
    expect(html).toContain('[direction:rtl]')
  })
})

describe('the agent changes window', () => {
  const change: AgentChange = {
    id: 'c1',
    at: Date.UTC(2026, 11, 3, 10),
    kind: 'automation',
    action: 'update',
    object: { id: 'a1', name: 'Morning digest' },
    session: { id: 's1', name: 'Plan grooming', agent: 'Demo agent' },
    fields: ['prompt'],
    before: { prompt: 'Summarize' },
    after: { prompt: 'Summarize the inbox' },
    check: 'x'
  }

  it('leaves the title to the bar and has no filled button in a list of rows', () => {
    const html = renderToStaticMarkup(createElement(AgentChangesList, { changes: [change, { ...change, id: 'c2' }], now: Date.UTC(2026, 11, 3, 11) }))
    expect(html).not.toContain('<h1')
    expect(html).not.toContain('bg-accent text-accent-fg')
    expect(html.match(/data-testid="agent-change-keep"/g)).toHaveLength(2)
  })
})
