// The bottom bar the person arranges («Más» → Edit tabs): up to four
// screens pinned in their order, the rest listed in «Más» in theirs, Settings always last there.
// Kept on the phone (localStorage), not on the desktop: two phones can arrange it differently.
import { useCallback, useSyncExternalStore } from 'react'
import type { RemoteCapability } from '../shared/remote-api'
import type { Route } from './routes'

/** The screens that can be pinned, in the order «Más» lists them when nothing was arranged. */
export const NAV_SCREENS = ['home', 'sessions', 'health', 'plan', 'pullRequests', 'automations', 'history'] as const
export type NavScreen = (typeof NAV_SCREENS)[number]

/** How many screens the bottom bar holds besides «Más». */
export const MAX_PINS = 4

/**
 * The bar of a phone that never arranged it. Inicio first and Sessions second (decision 2: Inicio
 * is what the app opens on), Health and Plan after them; Pull requests, Automations and History
 * wait in «Más».
 */
export const DEFAULT_LAYOUT: NavLayout = { bar: ['home', 'sessions', 'health', 'plan'], more: ['pullRequests', 'automations', 'history'] }

/** The capability a screen needs; Inicio needs none (each of its blocks checks its own). */
export const NAV_NEEDS: Readonly<Record<NavScreen, RemoteCapability | null>> = {
  home: null,
  sessions: 'sessions',
  health: 'health',
  plan: 'plan',
  pullRequests: 'pullRequests',
  automations: 'automations',
  history: 'sessions'
}

/** Where every screen is: `bar` (at most `MAX_PINS`) and `more`, each in its order; every screen in exactly one. */
export interface NavLayout {
  bar: NavScreen[]
  more: NavScreen[]
}

/** What the phone shows with the capabilities its desktop granted: the layout with the screens it may not open left out. */
export interface VisibleTabs {
  bar: NavScreen[]
  more: NavScreen[]
}

/** The slot of the bottom bar a screen lights: one of its pinned screens, or «Más». */
export type BarSlot = NavScreen | 'more'

const isNavScreen = (v: unknown): v is NavScreen => typeof v === 'string' && (NAV_SCREENS as readonly string[]).includes(v)

/**
 * A stored layout made whole: unknown names and repeats dropped, the bar cut to `MAX_PINS` (the
 * rest go first in «Más»), and any screen it does not name (one a newer version added) appended
 * to «Más». Anything that is not a layout gives the default.
 */
export function normalizeLayout(raw: unknown): NavLayout {
  if (!raw || typeof raw !== 'object') return cloneLayout(DEFAULT_LAYOUT)
  const o = raw as { bar?: unknown; more?: unknown }
  if (!Array.isArray(o.bar) || !Array.isArray(o.more)) return cloneLayout(DEFAULT_LAYOUT)
  const seen = new Set<NavScreen>()
  const take = (list: unknown[]) =>
    list.filter((v): v is NavScreen => {
      if (!isNavScreen(v) || seen.has(v)) return false
      seen.add(v)
      return true
    })
  const bar = take(o.bar)
  const more = [...bar.slice(MAX_PINS), ...take(o.more)]
  for (const s of NAV_SCREENS) if (!seen.has(s)) more.push(s)
  return { bar: bar.slice(0, MAX_PINS), more }
}

function cloneLayout(l: NavLayout): NavLayout {
  return { bar: [...l.bar], more: [...l.more] }
}

/** The layout as the phone with these capabilities shows it. */
export function visibleTabs(layout: NavLayout, capabilities: readonly string[]): VisibleTabs {
  const allowed = (s: NavScreen) => {
    const need = NAV_NEEDS[s]
    return need === null || capabilities.includes(need)
  }
  return { bar: layout.bar.filter(allowed), more: layout.more.filter(allowed) }
}

/** Pins a screen at the end of the bar; unchanged when the bar is full or it is already there. */
export function pinScreen(layout: NavLayout, screen: NavScreen): NavLayout {
  if (layout.bar.includes(screen) || layout.bar.length >= MAX_PINS) return layout
  return { bar: [...layout.bar, screen], more: layout.more.filter((s) => s !== screen) }
}

/** Moves a pinned screen to the top of «Más». */
export function unpinScreen(layout: NavLayout, screen: NavScreen): NavLayout {
  if (!layout.bar.includes(screen)) return layout
  return { bar: layout.bar.filter((s) => s !== screen), more: [screen, ...layout.more] }
}

/** Moves the screen at `from` to `to` inside one section (dragging a row, or the move buttons). */
export function moveScreen(layout: NavLayout, section: keyof NavLayout, from: number, to: number): NavLayout {
  const list = [...layout[section]]
  if (from < 0 || from >= list.length) return layout
  const target = Math.max(0, Math.min(list.length - 1, to))
  if (target === from) return layout
  const [moved] = list.splice(from, 1)
  list.splice(target, 0, moved!)
  return { ...layout, [section]: list }
}

/** The pinned screen a route belongs to: a chat belongs to Sessions, an alert to Health, an item to Plan. Null for the start, Settings, «Más» and pairing. */
export function navScreenOf(route: Route): NavScreen | null {
  switch (route.screen) {
    case 'home':
      return 'home'
    case 'sessions':
    case 'session':
    case 'new':
    case 'subagent':
    case 'changes':
      return 'sessions'
    case 'history':
      return 'history'
    case 'health':
    case 'alerts':
    case 'alert':
    case 'metricViews':
    case 'metricView':
    case 'metric':
      return 'health'
    case 'pullRequests':
      return 'pullRequests'
    case 'plan':
    case 'planItem':
    case 'newItem':
    case 'milestone':
      return 'plan'
    case 'automations':
      return 'automations'
    case 'start':
    case 'settings':
    case 'more':
    case 'tabs':
    case 'pair':
      return null
  }
}

/** The slot a route lights: its screen when pinned, else «Más» (Settings, the editor, a screen kept in «Más»); null while pairing. */
export function barSlotOf(route: Route, bar: readonly NavScreen[]): BarSlot | null {
  if (route.screen === 'pair') return null
  if (route.screen === 'start') return bar[0] ?? 'more'
  const screen = navScreenOf(route)
  return screen && bar.includes(screen) ? screen : 'more'
}

/** The route a screen of the bar opens. */
export function screenRoute(screen: NavScreen): Route {
  return screen === 'plan' ? { screen: 'plan', tab: 'today' } : { screen }
}

/** What the bare address opens: the first pinned screen, else «Más» (nothing pinned the desktop allows). */
export function startRoute(bar: readonly NavScreen[]): Route {
  return bar[0] ? screenRoute(bar[0]) : { screen: 'more' }
}

// ---- Kept on the phone

export const NAV_LAYOUT_KEY = 'workhub-remote-tabs'

export interface LayoutStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function readLayout(storage: LayoutStorage): NavLayout {
  const raw = storage.getItem(NAV_LAYOUT_KEY)
  if (!raw) return cloneLayout(DEFAULT_LAYOUT)
  try {
    return normalizeLayout(JSON.parse(raw))
  } catch {
    return cloneLayout(DEFAULT_LAYOUT)
  }
}

export function writeLayout(storage: LayoutStorage, layout: NavLayout): void {
  storage.setItem(NAV_LAYOUT_KEY, JSON.stringify(normalizeLayout(layout)))
}

const listeners = new Set<() => void>()
let cached: { raw: string | null; layout: NavLayout } | null = null

function snapshot(): NavLayout {
  const raw = localStorage.getItem(NAV_LAYOUT_KEY)
  if (!cached || cached.raw !== raw) cached = { raw, layout: readLayout(localStorage) }
  return cached.layout
}

/** The phone's layout of the bottom bar, and how to change it (saved at once; every screen showing it follows). */
export function useNavLayout(): [NavLayout, (next: NavLayout) => void] {
  const layout = useSyncExternalStore((l) => {
    listeners.add(l)
    return () => void listeners.delete(l)
  }, snapshot)
  const set = useCallback((next: NavLayout) => {
    writeLayout(localStorage, next)
    for (const l of listeners) l()
  }, [])
  return [layout, set]
}

/** Where a row dragged `dy` pixels from index `from` lands, rows being `rowHeight` tall, in a list of `count`. */
export function dragTarget(from: number, dy: number, rowHeight: number, count: number): number {
  if (count <= 0 || rowHeight <= 0) return from
  return Math.max(0, Math.min(count - 1, from + Math.round(dy / rowHeight)))
}
