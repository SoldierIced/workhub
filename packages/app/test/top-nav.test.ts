import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_MODULES, type TrackedThread } from '@workhub/core'
import { allNavItems, visibleNavItems, type Route } from '../src/renderer/lib/nav'
import {
  BAR_DEFAULT_ORDER,
  barLayout,
  canResetBar,
  moreAlerts,
  moreMenu,
  rowKeyAction,
  toggledOff,
  barNavItems,
  barPositions,
  barPref,
  barScreens,
  barShortcuts,
  barRoom,
  BAR_DRAG_GAP,
  fitCount,
  menuRoute,
  panelRows,
  slackUnreadCount,
  topNavLabel,
  worstHealthState
} from '../src/renderer/lib/topNav'
import { paletteSections, rankPalette, type PaletteItem } from '../src/renderer/lib/commandPalette'
import { topNavPref } from '../src/renderer/lib/prefs'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { BarButton, BarCount } from '../src/renderer/components/organisms/topbar/BarItem'
import { CommandField } from '../src/renderer/components/organisms/topbar/CommandField'
import { CustomizeBar } from '../src/renderer/components/organisms/topbar/CustomizeBar'
import { en } from '../src/renderer/i18n/en'
import { es } from '../src/renderer/i18n/es'

const thread = (over: Partial<TrackedThread>): TrackedThread => ({ ts: '1.0', replies: [], ...over }) as unknown as TrackedThread
const ALL_ON = { ...NO_MODULES, health: true, chatWatcher: true, automations: true, flowMaps: true, planner: true }
const keysOf = (items: { route: Route; shortcut?: { key: string } }[]) => items.map((i) => `${i.route}:${i.shortcut?.key ?? ''}`)

describe('top bar signals', () => {
  it('counts open Slack threads with replies from someone else since they were last seen', () => {
    const fresh = thread({ ts: '1.0', replies: [{ ts: '2.0', user: 'U2' }] as never })
    const seen = thread({ ts: '1.0', lastViewedReplyTs: '2.0', replies: [{ ts: '2.0', user: 'U2' }] as never })
    const mine = thread({ ts: '1.0', replies: [{ ts: '2.0', user: 'ME' }] as never })
    const closed = thread({ ts: '1.0', closed: true, replies: [{ ts: '2.0', user: 'U2' }] as never } as never)
    expect(slackUnreadCount([fresh, seen, mine, closed], 'ME')).toBe(1)
    expect(slackUnreadCount(undefined, 'ME')).toBe(0)
  })

  it("shows Health's worst environment, or nothing before a read", () => {
    const env = (state: string) => ({ snapshot: { state } }) as never
    expect(worstHealthState(null)).toBeNull()
    expect(worstHealthState({ environments: [] })).toBeNull()
    expect(worstHealthState({ environments: [env('healthy'), env('blind'), env('healthy')] })).toBe('blind')
    expect(worstHealthState({ environments: [env('blind'), env('degraded')] })).toBe('degraded')
  })

  it('gives every screen one label, whatever the room: short only for the session history', () => {
    expect(topNavLabel('history')).toBe('topNav.history')
    expect(topNavLabel('pullRequests')).toBe('nav.pullRequests')
    expect(topNavLabel('flowMaps')).toBe('nav.flowMaps')
    expect(topNavLabel('sessions')).toBe('nav.sessions')
    expect(en['topNav.history']).toBe('History')
    expect(es['topNav.history']).toBe('Historial')
    expect(es['nav.pullRequests']).toBe('Pull requests')
  })
})

describe('the bar the owner arranges', () => {
  it('lists Sessions first, then the screens whose module is on, in the old order (Home and Settings are fixed)', () => {
    expect(barScreens(undefined)).toEqual(['sessions', 'pullRequests', 'tickets', 'history', 'usage'])
    expect(barScreens(ALL_ON)).toEqual(BAR_DEFAULT_ORDER)
    expect(barScreens({ ...NO_MODULES, chatWatcher: true })).toEqual(['sessions', 'pullRequests', 'tickets', 'slack', 'history', 'usage'])
  })

  it('shows every screen in the default order when nothing is stored, so nothing disappears', () => {
    const bar = barLayout(undefined, barScreens(ALL_ON))
    expect(bar.shown).toEqual(BAR_DEFAULT_ORDER)
    expect(bar.hidden).toEqual([])
  })

  it("follows the stored order, keeps switched-off screens out of the bar, and shows a screen the list doesn't name at the end", () => {
    const available = barScreens(ALL_ON)
    const bar = barLayout(['sessions', 'health', 'pullRequests', 'plan', 'tickets', 'flowMaps', '-slack', '-automations', '-history'], available)
    expect(bar.shown).toEqual(['sessions', 'health', 'pullRequests', 'plan', 'tickets', 'flowMaps', 'usage'])
    expect(bar.hidden).toEqual(['slack', 'automations', 'history'])
    expect(panelRows(bar)).toEqual([...bar.shown, ...bar.hidden])
  })

  it('skips unknown routes, repeats and screens whose module is off', () => {
    const bar = barLayout(['boards', 'plan', 'tickets', 'tickets', '-sessions', 'settings'], barScreens(undefined))
    expect(bar.order).toEqual(['tickets', 'sessions', 'pullRequests', 'history', 'usage'])
    expect(bar.hidden).toEqual(['sessions'])
  })

  it('stores a switched-off screen with a mark at its place, keeps entries of modules that are off, and forgets the default', () => {
    const available = barScreens(undefined)
    expect(barPref([...available], new Set(), undefined, available)).toBeNull()
    expect(barPref(['tickets', 'sessions', 'pullRequests', 'history', 'usage'], new Set<Route>(['history']), ['plan'], available)).toEqual(['tickets', 'sessions', 'pullRequests', '-history', 'usage', 'plan'])
    // Turning the module on again brings Plan back where it was stored.
    expect(barLayout(['tickets', 'sessions', '-history', 'plan'], barScreens({ ...NO_MODULES, planner: true })).shown).toEqual(['tickets', 'sessions', 'plan', 'pullRequests', 'usage'])
    // What the prefs keep: the default goes away, an arrangement stays per profile.
    expect(topNavPref({ acme: ['tickets'] }, 'acme', null)).toEqual({})
    expect(topNavPref({}, 'acme', ['tickets', '-history'])).toEqual({ acme: ['tickets', '-history'] })
  })

  it('keeps today’s keys for someone who never arranges the bar: Home ⌘1, Pull requests ⌘2 … Plan ⌘9, Sessions ⌘0', () => {
    const nav = barNavItems(barLayout(undefined, barScreens(ALL_ON)))
    expect(keysOf([nav.home, ...nav.shown])).toEqual(['home:1', 'sessions:0', 'pullRequests:2', 'tickets:3', 'slack:4', 'automations:5', 'history:6', 'flowMaps:7', 'health:8', 'plan:9', 'usage:'])
    expect(nav.reachable.at(-1)?.route).toBe('settings')
    // With a module off, the others keep their old keys: History stays on ⌘6.
    expect(keysOf(barNavItems(barLayout(undefined, barScreens(undefined))).shown)).toEqual(['sessions:0', 'pullRequests:2', 'tickets:3', 'history:6', 'usage:'])
  })

  it('gives ⌘2-⌘9 to the shown screens in the owner’s order; a switched-off screen gets none, Sessions keeps ⌘0', () => {
    const bar = barLayout(['health', 'sessions', 'plan', '-pullRequests', 'tickets'], barScreens(ALL_ON))
    const nav = barNavItems(bar)
    expect(keysOf(nav.shown).slice(0, 4)).toEqual(['health:2', 'sessions:0', 'plan:3', 'tickets:4'])
    expect(keysOf(nav.hidden)).toEqual(['pullRequests:'])
    expect(barShortcuts(['sessions']).get('home')).toEqual({ key: '1' })
    // Switched off, Sessions still has ⌘0.
    expect(barShortcuts([]).get('sessions')).toEqual({ key: '0' })
  })

  it("resolves the View menu's ⌘2-⌘9 to the screen in that place of the bar", () => {
    const nav = barNavItems(barLayout(['health', 'sessions', 'plan'], barScreens(ALL_ON)))
    expect(menuRoute('bar:2', nav.reachable)).toBe('health')
    expect(menuRoute('bar:3', nav.reachable)).toBe('plan')
    expect(menuRoute('usage', nav.reachable)).toBe('usage')
    expect(menuRoute('bar:9', barNavItems(barLayout(['-tickets'], barScreens(undefined))).reachable)).toBeNull()
    expect(menuRoute('slack', barNavItems(barLayout(undefined, barScreens(undefined))).reachable)).toBeNull()
  })

  it('numbers the shown rows of the panel by their place in the bar', () => {
    expect([...barPositions(['sessions', 'slack', 'health'], new Set<Route>(['slack']))]).toEqual([
      ['sessions', 1],
      ['health', 2]
    ])
  })
})

describe('narrow windows', () => {
  it('shows every screen that fits, and moves the last ones behind “More”, keeping room for it', () => {
    // "More" is always there, so its width is always kept.
    expect(fitCount([100, 100, 100], 350, 50)).toBe(3)
    expect(fitCount([100, 100, 100], 349, 50)).toBe(2)
    expect(fitCount([100, 100, 100], 300, 50)).toBe(2)
    expect(fitCount([100, 100, 100], 249, 50)).toBe(1)
    expect(fitCount([100, 100, 100], 120, 50)).toBe(0)
    expect(fitCount([], 0, 50)).toBe(0)
  })
})

describe('"More"', () => {
  const item = (route: Route) => ({ route })
  const shown = (['sessions', 'pullRequests', 'health', 'plan'] as Route[]).map(item)
  const off = (['slack'] as Route[]).map(item)

  it('lists the screens that do not fit, then the switched-off ones, and is always drawn, so the bar can always be customized', () => {
    const m = moreMenu(shown, off, 2, 'home')
    expect(m.overflow.map((i) => i.route)).toEqual(['health', 'plan'])
    expect(m.hidden.map((i) => i.route)).toEqual(['slack'])
    expect(m.drawn).toBe(true)
    expect(m.active).toBe(false)
    expect(moreMenu(shown, off, 4, 'slack').drawn).toBe(true)
    expect(moreMenu(shown, [], 4, 'home').drawn).toBe(true)
  })

  it('is lit while the screen on view is one of its items, not one of the bar', () => {
    expect(moreMenu(shown, off, 2, 'plan').active).toBe(true)
    expect(moreMenu(shown, off, 2, 'slack').active).toBe(true)
    expect(moreMenu(shown, off, 2, 'pullRequests').active).toBe(false)
  })

  it('carries a dot for the screens it hides that have a signal: Health’s tone when Health is not healthy, otherwise the accent', () => {
    expect(moreAlerts(['health', 'plan'], { plan: 4 }, 'degraded')).toEqual({ count: 2, tone: 'danger' })
    expect(moreAlerts(['health', 'plan'], { plan: 4 }, 'healthy')).toEqual({ count: 1, tone: 'accent' })
    expect(moreAlerts(['health', 'plan'], { plan: 0 }, 'healthy')).toEqual({ count: 0, tone: null })
    expect(moreAlerts(['usage'], { plan: 4, sessions: 2 }, 'degraded')).toEqual({ count: 0, tone: null })
    expect(moreAlerts([], {}, null)).toEqual({ count: 0, tone: null })
    expect(en['shell.moreAlerts.other']).toBe('More screens, {count} need a look')
    expect(es['shell.moreAlerts.one']).toBe('Más pantallas, {count} pide atención')
  })
})

describe('arranging the bar from the keyboard', () => {
  const rows: Route[] = ['sessions', 'pullRequests', 'health', 'slack']

  it('moves the focused row one place with Alt+↑/↓, and tells its new place', () => {
    expect(rowKeyAction(rows, 'pullRequests', { key: 'ArrowDown', altKey: true })).toEqual({ kind: 'move', rows: ['sessions', 'health', 'pullRequests', 'slack'], position: 3 })
    expect(rowKeyAction(rows, 'pullRequests', { key: 'ArrowUp', altKey: true })).toEqual({ kind: 'move', rows: ['pullRequests', 'sessions', 'health', 'slack'], position: 1 })
  })

  it('does nothing when the row cannot move that way', () => {
    expect(rowKeyAction(rows, 'sessions', { key: 'ArrowUp', altKey: true })).toBeNull()
    expect(rowKeyAction(rows, 'slack', { key: 'ArrowDown', altKey: true })).toBeNull()
  })

  it('moves the focus between rows with ↑/↓, Home and End, and leaves other keys alone', () => {
    expect(rowKeyAction(rows, 'health', { key: 'ArrowUp' })).toEqual({ kind: 'focus', target: 'pullRequests' })
    expect(rowKeyAction(rows, 'health', { key: 'ArrowDown' })).toEqual({ kind: 'focus', target: 'slack' })
    expect(rowKeyAction(rows, 'health', { key: 'Home' })).toEqual({ kind: 'focus', target: 'sessions' })
    expect(rowKeyAction(rows, 'health', { key: 'End' })).toEqual({ kind: 'focus', target: 'slack' })
    expect(rowKeyAction(rows, 'sessions', { key: 'ArrowUp' })).toBeNull()
    expect(rowKeyAction(rows, 'slack', { key: 'End' })).toBeNull()
    expect(rowKeyAction(rows, 'health', { key: 'ArrowDown', metaKey: true })).toBeNull()
    expect(rowKeyAction(rows, 'health', { key: ' ' })).toBeNull()
  })

  it('switches a screen off and on again, and stores the switched-off one with its mark at its place', () => {
    const off = toggledOff(new Set(), 'health', false)
    expect([...off]).toEqual(['health'])
    expect(barPref(rows, off, undefined, rows)).toEqual(['sessions', 'pullRequests', '-health', 'slack'])
    expect([...toggledOff(off, 'health', true)]).toEqual([])
    expect(barPref(rows, toggledOff(off, 'health', true), undefined, rows)).toBeNull()
  })

  it('lets Reset act only when a screen is off or the order is not the default', () => {
    expect(canResetBar(rows, new Set(), rows)).toBe(false)
    expect(canResetBar(rows, new Set<Route>(['slack']), rows)).toBe(true)
    expect(canResetBar(['pullRequests', 'sessions', 'health', 'slack'], new Set(), rows)).toBe(true)
  })
})

describe('the old navigation lists', () => {
  it('keeps the modules of each screen; keys now come from the bar', () => {
    const modules = { flows: false, health: true, chatWatcher: true, automations: true, flowMaps: false, planner: false, boards: false }
    expect(visibleNavItems(modules).map((i) => i.route)).toEqual(['home', 'pullRequests', 'tickets', 'slack', 'automations', 'history', 'health', 'usage'])
    expect(allNavItems(modules).map((i) => i.route)).toContain('sessions')
  })
})

describe('command palette', () => {
  const items: PaletteItem[] = [
    { id: 'home', kind: 'screen', label: 'Home' },
    { id: 'plan', kind: 'screen', label: 'Plan' },
    { id: 's1', kind: 'session', label: 'Fix login bug', detail: 'acme-api' },
    { id: 'new', kind: 'action', label: 'New session' },
    { id: 'bar', kind: 'action', label: 'Customize the bar…' }
  ]

  it('lists the screens first, under headings by kind, while nothing is typed', () => {
    const sections = paletteSections(rankPalette(items, ''), '')
    expect(sections.map((s) => [s.kind, s.start, s.items.map((i) => i.id)])).toEqual([
      ['screen', 0, ['home', 'plan']],
      ['session', 2, ['s1']],
      ['action', 3, ['new', 'bar']]
    ])
  })

  it('shows one ranked list without headings once something is typed', () => {
    const sections = paletteSections(rankPalette(items, 'bar'), 'bar')
    expect(sections).toHaveLength(1)
    expect(sections[0]!.kind).toBeNull()
    expect(sections[0]!.items[0]!.id).toBe('bar')
    expect(paletteSections([], 'zzz')).toEqual([])
  })

  it('says where it is in both languages', () => {
    expect(en['palette.placeholder']).toBe('Search screens, sessions, messages and settings…')
    expect(es['palette.placeholder']).toBe('Buscar pantallas, sesiones, mensajes y ajustes…')
    expect(es['shell.search']).toBe('Buscar o ir a…')
  })
})

describe('top bar pieces', () => {
  const render = (node: ReactNode) => renderToStaticMarkup(h(TooltipProvider, null, node))
  beforeEach(() => vi.stubGlobal('window', { hub: { platform: 'mac' } }))
  afterEach(() => vi.unstubAllGlobals())

  it('marks the screen on view and keeps the width of the bold label, so lighting it moves nothing', () => {
    const on = render(h(BarButton, { route: 'sessions', label: 'Sessions', active: true, onClick: () => {} }))
    expect(on).toContain('aria-current="page"')
    expect(on).toContain('data-route="sessions"')
    expect(on).toContain('bg-accent-soft')
    expect(on).toContain('invisible col-start-1 row-start-1 font-medium')
    const off = render(h(BarButton, { route: 'plan', label: 'Plan', active: false }))
    expect(off).not.toContain('aria-current')
    expect(off).toContain('text-muted')
  })

  it('reads a count once: the sentence that holds the number, not the number and then the sentence', () => {
    const out = render(h(BarCount, { value: 4, label: '4 pull requests to review' }))
    expect(out).toContain('<span aria-hidden="true">4</span>')
    expect(out).toContain('<span class="sr-only"> 4 pull requests to review</span>')
    expect(render(h(BarCount, { value: 120, label: 'x' }))).toContain('>99+</span>')
  })

  it('draws "Search or go to…" as a field that opens the palette, with ⌘K, and lets it shrink but not go', () => {
    const out = render(h(CommandField, { onOpen: () => {} }))
    expect(out).toContain('data-testid="command-field"')
    expect(out).toContain('Search or go to…')
    expect(out).toContain('>⌘K</kbd>')
    expect(out).toContain('min-w-36')
    expect(out).toContain('aria-haspopup="dialog"')
  })

  it('lists one row per screen with a switch, a handle and its place in the bar; Reset waits until something changed', () => {
    const props = {
      initialRows: ['sessions', 'health', 'slack'] as Route[],
      initialOff: new Set<Route>(['slack']),
      defaultRows: ['sessions', 'slack', 'health'] as Route[],
      labelOf: (r: Route) => r,
      onChange: () => {},
      onReset: () => {},
      platform: 'mac' as const
    }
    const out = render(h(CustomizeBar, props))
    expect(out.match(/data-bar-row=/g)).toHaveLength(3)
    expect(out.match(/role="switch"/g)).toHaveLength(3)
    expect(out).toContain('aria-label="Show slack in the bar"')
    expect(out).toContain('data-bar-row="slack" data-shown="false"')
    expect(out).toContain('Drag, or ⌥↑ ↓')
    expect(out).toContain('opens from ⌘K')
    expect(out).toContain('role="status"')
    expect(out).not.toMatch(/data-testid="customize-bar-reset"[^>]*disabled/)
    const untouched = render(h(CustomizeBar, { ...props, initialRows: props.defaultRows, initialOff: new Set<Route>() }))
    expect(untouched).toMatch(/disabled=""[^>]*data-testid="customize-bar-reset"|data-testid="customize-bar-reset"[^>]*disabled/)
    expect(render(h(CustomizeBar, { ...props, platform: 'windows' }))).toContain('Alt+↑ ↓')
  })
})

describe('the empty part of the bar', () => {
  it('always keeps a gap to double-click or drag the window by', () => {
    expect(BAR_DRAG_GAP).toBeGreaterThanOrEqual(64)
    expect(barRoom(1471, 60, 2, 152)).toBe(1471 - 60 - 2 - 152 - BAR_DRAG_GAP)
    expect(barRoom(200, 60, 2, 152)).toBe(0)
  })
})
