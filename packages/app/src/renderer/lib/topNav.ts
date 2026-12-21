import { hasUnread, type HealthState, type ModuleToggles, type TrackedThread } from '@workhub/core'
import { TOP_BAR_SLOT_PREFIX } from '@shared/api'
import type { HealthView } from '@shared/health-api'
import type { MessageKey } from '../i18n/translate'
import type { Tone } from '../components/atoms/Badge'
import { HEALTH_TONE, STATE_ORDER } from './health'
import { movedOneStep, sameOrder } from './metricCards'
import { SESSIONS_ITEM, SETTINGS_ITEM, visibleNavItems, type NavItem, type Route } from './nav'
import { ROUTE_LABEL } from './routes'
import type { Shortcut } from './shortcuts'

/** Open Slack threads with replies the user has not seen, for the Slack button's count. */
export function slackUnreadCount(threads: readonly TrackedThread[] | undefined, me: string): number {
  return (threads ?? []).filter((th) => !th.closed && hasUnread(th, me)).length
}

/** The worst state over the Health environments that were read; null before any read. */
export function worstHealthState(view: Pick<HealthView, 'environments'> | null | undefined): (typeof STATE_ORDER)[number] | null {
  const states = (view?.environments ?? []).map((e) => e.snapshot.state)
  if (!states.length) return null
  return [...states].sort((a, b) => STATE_ORDER.indexOf(a) - STATE_ORDER.indexOf(b))[0]!
}

/**
 * A screen's one label in the top bar, its "More" menu and the panel that arranges the bar. It
 * never changes with the room or the sidebar: short only where the sidebar's is long ("History"
 * for "Session history").
 */
export function topNavLabel(route: Route): MessageKey {
  return route === 'history' ? 'topNav.history' : ROUTE_LABEL[route]
}

/* ------------------------------------------------------------ the owner's bar */

/**
 * The screens the top bar can show, in the order of a profile that never arranged it: Sessions
 * first, then the screens in their old order. Home is not here (always first, an icon), nor
 * Settings (a button at the right).
 */
export const BAR_DEFAULT_ORDER: readonly Route[] = ['sessions', 'pullRequests', 'tickets', 'slack', 'automations', 'history', 'flowMaps', 'health', 'plan', 'usage']

/** The bar's screens the profile has: a screen whose module is off is not listed (Sessions always is). */
export function barScreens(modules: ModuleToggles | undefined): Route[] {
  const on = new Set(visibleNavItems(modules).map((i) => i.route))
  return BAR_DEFAULT_ORDER.filter((r) => r === 'sessions' || on.has(r))
}

/** A switched-off screen is stored with this mark in front, at its place in the list. */
const OFF = '-'

/**
 * How the profile arranged its bar: every screen it has, in its order (`order`), and the ones it
 * switched off. `shown` is what the bar shows, in order; `hidden` what only "More", ⌘K and the View
 * menu reach.
 */
export interface BarLayout {
  order: Route[]
  off: ReadonlySet<Route>
  shown: Route[]
  hidden: Route[]
  /** The profile arranged its bar (something is stored); otherwise the keys stay the ones it always had. */
  arranged: boolean
}

/**
 * The layout from the stored list (`prefs.topNav[profileId]`: routes, a switched-off one marked
 * `-route`). Unknown routes and screens whose module is off are skipped; a screen the list does
 * not name (nothing stored yet, or a module turned on since) is shown, at the end, so nothing
 * disappears for someone who never arranged the bar.
 */
export function barLayout(stored: readonly string[] | undefined, available: readonly Route[]): BarLayout {
  const has = new Set<string>(available)
  const order: Route[] = []
  const off = new Set<Route>()
  for (const entry of stored ?? []) {
    const hiddenEntry = entry.startsWith(OFF)
    const route = (hiddenEntry ? entry.slice(OFF.length) : entry) as Route
    if (!has.has(route) || order.includes(route)) continue
    order.push(route)
    if (hiddenEntry) off.add(route)
  }
  for (const r of available) if (!order.includes(r)) order.push(r)
  return {
    order,
    off,
    shown: order.filter((r) => !off.has(r)),
    hidden: order.filter((r) => off.has(r)),
    arranged: (stored?.length ?? 0) > 0
  }
}

/**
 * What to store for a new arrangement (`order` with `off` switched off), or null when it is the
 * default (every screen shown, in the default order), which is then forgotten. Entries of screens
 * the profile does not have now (a module turned off) are kept, so turning it on again restores them.
 */
export function barPref(order: readonly Route[], off: ReadonlySet<Route>, stored: readonly string[] | undefined, available: readonly Route[]): string[] | null {
  const has = new Set<string>(available)
  const kept = (stored ?? []).filter((e) => !has.has(e.startsWith(OFF) ? e.slice(OFF.length) : e))
  const isDefault = off.size === 0 && kept.length === 0 && order.length === available.length && order.every((r, i) => r === available[i])
  if (isDefault) return null
  return [...order.map((r) => (off.has(r) ? `${OFF}${r}` : r)), ...kept]
}

/** The keys every screen had before the bar could be arranged (Workhub 1's, then Flow maps, Health and Plan). */
const LEGACY_KEYS: Partial<Record<Route, string>> = {
  pullRequests: '2',
  tickets: '3',
  slack: '4',
  automations: '5',
  history: '6',
  flowMaps: '7',
  health: '8',
  plan: '9'
}

/**
 * The keys: Home ⌘1; Sessions ⌘0 wherever it sits; the other shown screens ⌘2 to ⌘9 in the bar's
 * order. A profile that never arranged its bar (`arranged` false) keeps the keys it always had
 * (Pull requests ⌘2 ... Plan ⌘9, even with a module off). Switched-off screens and those past the eighth get none.
 */
export function barShortcuts(shown: readonly Route[], arranged = true): Map<Route, Shortcut> {
  const keys = new Map<Route, Shortcut>([
    ['home', { key: '1' }],
    ['sessions', SESSIONS_ITEM.shortcut]
  ])
  let next = 2
  for (const r of shown) {
    if (r === 'sessions') continue
    const key = arranged ? (next <= 9 ? String(next++) : undefined) : LEGACY_KEYS[r]
    if (key) keys.set(r, { key })
  }
  return keys
}

/** The navigation of a profile: Home, the bar's screens (shown, then switched off) and Settings, each with its key. */
export function barNavItems(bar: Pick<BarLayout, 'shown' | 'hidden' | 'arranged'>): {
  home: NavItem
  shown: NavItem[]
  hidden: NavItem[]
  reachable: NavItem[]
} {
  const keys = barShortcuts(bar.shown, bar.arranged)
  const item = (route: Route): NavItem => {
    const shortcut = keys.get(route)
    return shortcut ? { route, shortcut } : { route }
  }
  const home = item('home')
  const shown = bar.shown.map(item)
  const hidden = bar.hidden.map(item)
  return {
    home,
    shown,
    hidden,
    reachable: [home, ...shown, ...hidden, SETTINGS_ITEM]
  }
}

/**
 * The route a View menu key stands for: `bar:<digit>` is the screen holding that key in this
 * window's bar (the menu does not know the order); a plain route is itself. Null when no screen has it.
 */
export function menuRoute(route: string, reachable: readonly NavItem[]): Route | null {
  if (route.startsWith(TOP_BAR_SLOT_PREFIX)) {
    const key = route.slice(TOP_BAR_SLOT_PREFIX.length)
    return reachable.find((i) => i.shortcut?.key === key && !i.shortcut.shift && !i.shortcut.alt)?.route ?? null
  }
  return reachable.find((i) => i.route === route)?.route ?? null
}

/* ------------------------------------------------------------ narrow windows */

/**
 * Empty bar kept between the screens and the search field, in px. The bar is the window's title bar:
 * on macOS a double-click on an empty part of it zooms the window, and a bar packed with buttons left
 * only slivers to double-click.
 */
export const BAR_DRAG_GAP = 80

/** The room the screens (and "More") have in the bar: what is left beside Home, the search field and the empty gap. */
export function barRoom(wrapWidth: number, fixedWidth: number, gap: number, fieldRoom: number): number {
  return Math.max(0, wrapWidth - fixedWidth - gap - fieldRoom - BAR_DRAG_GAP)
}

/**
 * How many of the shown screens fit (`widths`, each with its gap) in `room` beside the "More" button
 * (`more`), which is always there. The rest go behind "More", last ones first.
 */
export function fitCount(widths: readonly number[], room: number, more: number): number {
  let used = more
  let n = 0
  for (const w of widths) {
    if (used + w > room) break
    used += w
    n += 1
  }
  return n
}

/* ------------------------------------------------------------ arranging */

/** The rows of the arranging panel when it opens: the shown screens in order, then the switched-off ones. */
export const panelRows = (bar: Pick<BarLayout, 'shown' | 'hidden'>): Route[] => [...bar.shown, ...bar.hidden]

/** The 1-based place of each shown row in the bar (switched-off rows have none). */
export function barPositions(rows: readonly Route[], off: ReadonlySet<Route>): Map<Route, number> {
  const out = new Map<Route, number>()
  for (const r of rows) if (!off.has(r)) out.set(r, out.size + 1)
  return out
}

/** What a key does on a row of the panel: move the row one place (Alt+↑/↓), or move the focus to another row (↑/↓, Home, End). */
export type RowKeyAction = { kind: 'move'; rows: Route[]; position: number } | { kind: 'focus'; target: Route }

export function rowKeyAction(rows: readonly Route[], id: Route, e: { key: string; altKey?: boolean; metaKey?: boolean; ctrlKey?: boolean }): RowKeyAction | null {
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const result = movedOneStep(rows, id, e.key === 'ArrowUp' ? -1 : 1)
    return result.position === undefined
      ? null
      : {
          kind: 'move',
          rows: result.ids as Route[],
          position: result.position
        }
  }
  if (e.altKey || e.metaKey || e.ctrlKey) return null
  const at = rows.indexOf(id)
  const target = e.key === 'ArrowUp' ? rows[at - 1] : e.key === 'ArrowDown' ? rows[at + 1] : e.key === 'Home' ? rows[0] : e.key === 'End' ? rows[rows.length - 1] : undefined
  return target && target !== id ? { kind: 'focus', target } : null
}

/** The switched-off screens after a row's switch is set to `show`. */
export function toggledOff(off: ReadonlySet<Route>, id: Route, show: boolean): Set<Route> {
  const next = new Set(off)
  if (show) next.delete(id)
  else next.add(id)
  return next
}

/** Reset has something to undo: a screen is switched off, or the order is not the default. */
export const canResetBar = (rows: readonly Route[], off: ReadonlySet<Route>, defaultRows: readonly Route[]): boolean => off.size > 0 || !sameOrder(rows, defaultRows)

/**
 * "More": the shown screens that do not fit (`fit` is how many do), then the switched-off ones.
 * It is always drawn, since it also holds "Customize the bar…" (a bar with every screen switched on and
 * fitting would otherwise leave no visible way to arrange it), and lit while the screen on view is one of its items.
 */
export function moreMenu<T extends { route: Route }>(shown: readonly T[], hidden: readonly T[], fit: number, route: Route): { overflow: T[]; hidden: T[]; drawn: boolean; active: boolean } {
  const overflow = shown.slice(fit)
  return {
    overflow,
    hidden: [...hidden],
    drawn: true,
    active: [...overflow, ...hidden].some((i) => i.route === route)
  }
}

/**
 * The signal "More" carries for the screens it hides from the bar: how many of them have one (a
 * count above zero, Health in a state other than healthy) and the dot's tone: Health's when Health
 * is among them and not healthy, otherwise the accent. Null tone when none has a signal.
 */
export function moreAlerts(overflow: readonly Route[], counts: Partial<Record<Route, number>>, health: HealthState | null): { count: number; tone: Tone | null } {
  let count = 0
  let healthTone: Tone | null = null
  for (const r of overflow) {
    if (r === 'health') {
      if (health && health !== 'healthy') {
        count += 1
        healthTone = HEALTH_TONE[health]
      }
    } else if ((counts[r] ?? 0) > 0) count += 1
  }
  return { count, tone: healthTone ?? (count > 0 ? 'accent' : null) }
}
