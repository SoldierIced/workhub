import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '../src/renderer/components/atoms'
import type { SessionView } from '../src/shared/api'
import { boardBottomInset } from '../src/renderer/lib/boardPanel'
import { readPrefs, setPrefs } from '../src/renderer/lib/prefs'
import { AI_REVIEW_PANEL_WIDTH, chatTooNarrow, MIN_CHAT_WIDTH, monitorDragMax, monitorPanelWidth, monitorFoldState, monitorShown, monitorToggled, reportMonitorRoom, showMonitorPanel, toggleMonitorPanel } from '../src/renderer/lib/sessionMonitorFold'
import { BoardsButton } from '../src/renderer/screens/boards/ChatBoards'
import { SessionBar, type SessionBarProps } from '../src/renderer/screens/sessions/SessionHeader'
import { NoSessionPicked, SessionPicker } from '../src/renderer/screens/sessions/SessionPicker'
import type { SessionData } from '../src/renderer/store'

const view = (over: Partial<SessionView> = {}): SessionView =>
  ({
    id: 's1',
    agentId: 'claude',
    agentName: 'Claude Code',
    adapter: 'acp',
    cwd: '/work/acme/orders',
    mode: 'app',
    modes: ['app', 'shell'],
    screens: ['monitor'],
    state: 'ready',
    startedAt: 0,
    stateSince: 0,
    readOnly: false,
    permissionMode: null,
    ...over
  }) as unknown as SessionView

const session = (over: Partial<SessionView> = {}, rest: Partial<SessionData> = {}): SessionData => ({ view: view(over), items: [], monitor: {}, ...rest }) as unknown as SessionData

const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(TooltipProvider, null, el))

describe('the monitor folds by itself on a narrow window', () => {
  it('takes its saved width within its limits: at least 240 px, at most 45% of the row', () => {
    expect(monitorPanelWidth(320, 1184, 240)).toBe(320)
    expect(monitorPanelWidth(560, 1000, 240)).toBe(450)
    expect(monitorPanelWidth(320, 400, 240)).toBe(240)
  })

  it('folds when the chat beside it would drop under 560 px', () => {
    expect(MIN_CHAT_WIDTH).toBe(560)
    // 1440 and 1280 wide windows with the sidebar: the chat keeps 864 and 704 px.
    expect(chatTooNarrow(1184, 320)).toBe(false)
    expect(chatTooNarrow(1024, 320)).toBe(false)
    // 1024 wide: the row is 768 px, the chat would get 448.
    expect(chatTooNarrow(768, 320)).toBe(true)
    expect(chatTooNarrow(880, 320)).toBe(false)
    expect(chatTooNarrow(879, 320)).toBe(true)
    expect(chatTooNarrow(848, AI_REVIEW_PANEL_WIDTH)).toBe(false)
  })

  it('never lets a drag take the chat under its minimum', () => {
    expect(monitorDragMax(1184, 240, 560)).toBe(560)
    expect(monitorDragMax(1000, 240, 560)).toBe(440)
    expect(monitorDragMax(700, 240, 560)).toBe(240)
    expect(monitorDragMax(null, 240, 560)).toBe(560)
  })

  it('shows the panel unless the owner folded it, or the window is narrow and it was not opened by hand', () => {
    expect(monitorShown({ hidden: false, narrow: false, forced: false })).toBe(true)
    expect(monitorShown({ hidden: true, narrow: false, forced: false })).toBe(false)
    expect(monitorShown({ hidden: false, narrow: true, forced: false })).toBe(false)
    expect(monitorShown({ hidden: false, narrow: true, forced: true })).toBe(true)
    expect(monitorShown({ hidden: true, narrow: true, forced: true })).toBe(false)
  })

  it('keeps the toggle working: on a wide window it is the saved choice, on a narrow one an opening by hand', () => {
    // Wide: fold and unfold, kept.
    expect(monitorToggled({ hidden: false, narrow: false, forced: false })).toEqual({ hidden: true, forced: false })
    expect(monitorToggled({ hidden: true, narrow: false, forced: false })).toEqual({ hidden: false, forced: false })
    // Narrow and folded by itself: opens by hand, the saved choice untouched.
    expect(monitorToggled({ hidden: false, narrow: true, forced: false })).toEqual({ hidden: false, forced: true })
    // Narrow and opened by hand: back to folding by itself, so it returns on a wider window.
    expect(monitorToggled({ hidden: false, narrow: true, forced: true })).toEqual({ hidden: false, forced: false })
    // Narrow and folded by the owner: one click shows it.
    expect(monitorToggled({ hidden: true, narrow: true, forced: false })).toEqual({ hidden: false, forced: true })
  })
})

describe('the window keeps one fold state for the toggle and ⇧⌘M', () => {
  afterEach(() => {
    reportMonitorRoom(false)
    vi.unstubAllGlobals()
  })
  const stub = () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
    setPrefs({ monitorHidden: false })
  }
  // What the pane draws, from the saved choice and the window's state.
  const shown = () => monitorShown({ hidden: readPrefs().monitorHidden, ...monitorFoldState() })

  it('opens by hand on a narrow window without saving a choice, and forgets it once there is room', () => {
    stub()
    reportMonitorRoom(true)
    expect(shown()).toBe(false)
    toggleMonitorPanel()
    expect(shown()).toBe(true)
    expect(readPrefs().monitorHidden).toBe(false)
    // Toggled again: folded by itself, not saved as hidden.
    toggleMonitorPanel()
    expect(shown()).toBe(false)
    expect(readPrefs().monitorHidden).toBe(false)
    // Opened by hand, then the window widens and narrows again: it folds by itself again.
    toggleMonitorPanel()
    reportMonitorRoom(false)
    expect(shown()).toBe(true)
    reportMonitorRoom(true)
    expect(shown()).toBe(false)
  })

  it('saves the choice on a wide window, and a section that needs the panel opens it even when narrow', () => {
    stub()
    reportMonitorRoom(false)
    toggleMonitorPanel()
    expect(readPrefs().monitorHidden).toBe(true)
    reportMonitorRoom(true)
    showMonitorPanel()
    expect(readPrefs().monitorHidden).toBe(false)
    expect(shown()).toBe(true)
  })
})

describe('the live board stops above the prompt box', () => {
  it('ends where the conversation ends', () => {
    expect(boardBottomInset({ bottom: 900 }, { bottom: 800, width: 864, height: 708 })).toBe(100)
    // Questions waiting above the prompt box shorten the conversation: the board stops above them too.
    expect(boardBottomInset({ bottom: 900 }, { bottom: 620.4, width: 864, height: 528 })).toBe(280)
  })

  it('covers the whole column over the terminal or the shell, where the chat is not drawn', () => {
    expect(boardBottomInset({ bottom: 900 }, { bottom: 0, width: 0, height: 0 })).toBe(0)
    expect(boardBottomInset({ bottom: 900 }, null)).toBe(0)
  })
})

describe('the board button has a fixed place', () => {
  const bar = (over: Partial<SessionBarProps> = {}) =>
    wrap(
      createElement(SessionBar, {
        data: session(),
        title: 'Add retries to the orders client',
        now: 60_000,
        slackCount: 0,
        branch: undefined,
        counts: undefined,
        canCreatePr: false,
        onCreatePr: () => undefined,
        monitorHidden: false,
        boards: () => createElement('button', { 'data-testid': 'toggle-board-panel' }),
        ...over
      })
    )

  it('comes before the Chat / Shell switch, so its arrival moves nothing at the right of the row', () => {
    const out = bar()
    const board = out.indexOf('data-testid="toggle-board-panel"')
    expect(board).toBeGreaterThan(-1)
    expect(board).toBeLessThan(out.indexOf('data-testid="mode-app"'))
    expect(out.indexOf('data-testid="mode-app"')).toBeLessThan(out.indexOf('data-testid="local-review-button"'))
    expect(out.indexOf('data-testid="toggle-monitor"')).toBeGreaterThan(out.indexOf('data-testid="session-more"'))
  })

  it('marks the monitor toggle folded when the panel is not shown', () => {
    expect(bar({ monitorHidden: true })).toMatch(/data-testid="toggle-monitor"[^>]*data-panel="hidden"/)
    expect(bar()).toMatch(/data-testid="toggle-monitor"[^>]*data-panel="shown"/)
  })

  it('is a bordered accent button when pressed, set apart from the switch, with the same weight and a live dot', () => {
    const closed = wrap(createElement(BoardsButton, { count: 1, live: true, open: false, compact: false, onToggle: () => undefined }))
    const open = wrap(createElement(BoardsButton, { count: 1, live: true, open: true, compact: false, onToggle: () => undefined }))
    expect(closed).toContain('aria-pressed="false"')
    expect(closed).not.toContain('bg-accent-soft')
    expect(open).toContain('aria-pressed="true"')
    expect(open).toContain('bg-accent-soft')
    expect(open).toContain('border-accent/50')
    // The same border width on and off: a click does not resize it.
    expect(closed).toMatch(/class="[^"]*\bborder\b[^"]*border-transparent/)
    expect(open).not.toContain('font-semibold')
    // The divider after it keeps it apart from the Chat / Shell switch.
    expect(closed.indexOf('data-testid="board-divider"')).toBeGreaterThan(closed.indexOf('data-testid="toggle-board-panel"'))
    expect(open).toContain('aria-label="Board · Live"')
    expect(open).toContain('animate-ping')
    const several = wrap(createElement(BoardsButton, { count: 2, live: false, open: false, compact: false, onToggle: () => undefined }))
    expect(several).toContain('Boards (2)')
    expect(several).not.toContain('animate-ping')
    // Folded bar: icon only, the name in a tooltip and the accessible name.
    const compact = wrap(createElement(BoardsButton, { count: 1, live: false, open: false, compact: true, onToggle: () => undefined }))
    expect(compact).toContain('aria-label="Board"')
    expect(compact).not.toContain('>Board<')
  })
})

describe('Sessions with nothing picked', () => {
  const none = () => undefined
  const rows = [session({ id: 'a', state: 'busy' }, { items: [{ id: 'i1', kind: 'user', text: 'Fix the flaky checkout test' }] } as unknown as Partial<SessionData>), session({ id: 'b', state: 'stopped', cwd: '/work/acme/web' })]

  it('lists the sessions right there when the sidebar is hidden', () => {
    const out = wrap(createElement(NoSessionPicked, { sessions: rows, sidebarHidden: true, onNewSession: none, onOpen: none }))
    expect(out).toContain('>Sessions</h1>')
    expect(out).toContain('Pick one to carry on where it left off.')
    expect(out).toContain('data-testid="session-picker"')
    expect(out).toContain('Fix the flaky checkout test')
    expect(out.match(/data-testid="session-pick"/g)).toHaveLength(2)
    expect(out).not.toContain('sidebar')
  })

  it('points at the sidebar only while it is on screen', () => {
    const out = wrap(createElement(NoSessionPicked, { sessions: rows, sidebarHidden: false, onNewSession: none, onOpen: none }))
    expect(out).toContain('Pick a session')
    expect(out).toContain('pick one from the sidebar')
    expect(out).not.toContain('data-testid="session-picker"')
  })

  it('with no session at all, says how to start one, whatever the sidebar', () => {
    for (const sidebarHidden of [true, false]) {
      const out = wrap(createElement(NoSessionPicked, { sessions: [], sidebarHidden, onNewSession: none, onOpen: none }))
      expect(out).toContain('No sessions yet')
      expect(out).toContain('Start a session with any agent.')
      expect(out).not.toContain('top bar')
    }
  })

  it('keeps its New session button secondary: the top bar holds the filled one', () => {
    for (const sidebarHidden of [true, false]) {
      const out = wrap(createElement(NoSessionPicked, { sessions: rows, sidebarHidden, onNewSession: none, onOpen: none }))
      expect(out).toContain('data-testid="sessions-new"')
      expect(out).not.toContain('bg-accent text-accent-fg')
    }
  })

  it('shows each session with its folder and state', () => {
    const out = wrap(createElement(SessionPicker, { sessions: rows, onOpen: none }))
    expect(out).toContain('aria-label="Open sessions"')
    expect(out).toContain('/work/acme/web')
    expect(out).toContain('data-session-pick="a"')
    expect(out).toContain('>Stopped<')
  })

  it('is one Tab stop, with its focus outline drawn inside the clipped list', () => {
    const out = wrap(createElement(SessionPicker, { sessions: rows, onOpen: none }))
    expect(out.match(/tabindex="0"/gi)).toHaveLength(1)
    expect(out.match(/tabindex="-1"/gi)).toHaveLength(1)
    expect(out).toMatch(/data-session-pick="a"[^>]*tabindex="0"|tabindex="0"[^>]*data-session-pick="a"/i)
    expect(out).toContain('-outline-offset-2')
  })
})
