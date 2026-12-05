import type { ModuleToggles, OptionalModule } from '@workhub/core'
import { moduleScreens } from '@workhub/core'
import type { Shortcut } from './shortcuts'

export type Route =
  | 'home'
  | 'pullRequests'
  | 'tickets'
  | 'slack'
  | 'automations'
  | 'history'
  | 'usage'
  | 'flowMaps'
  | 'health'
  | 'plan'
  | 'sessions'
  | 'settings'

export interface NavItem {
  route: Route
  /** CmdOrCtrl key: Home ⌘1, Sessions ⌘0, Settings ⌘,; the top bar's screens get ⌘2-⌘9 in the order the profile set (`barShortcuts` in topNav.ts). */
  shortcut?: Shortcut
  /** The optional module that must be on in the active profile for the item to show. */
  module?: OptionalModule
}

/**
 * The screens and the module each needs, in Workhub 1's order (then Plan and Usage and reports).
 * Their keys and their order in the top bar come from the profile's arrangement (`barLayout` in topNav.ts).
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { route: 'home', shortcut: { key: '1' } },
  { route: 'pullRequests' },
  { route: 'tickets' },
  { route: 'slack', module: 'chatWatcher' },
  { route: 'automations', module: 'automations' },
  { route: 'history' },
  { route: 'flowMaps', module: 'flowMaps' },
  { route: 'health', module: 'health' },
  { route: 'plan', module: 'planner' },
  { route: 'usage' }
]

export const SESSIONS_ITEM: NavItem & { shortcut: Shortcut } = { route: 'sessions', shortcut: { key: '0' } }
export const SETTINGS_ITEM: NavItem & { shortcut: Shortcut } = { route: 'settings', shortcut: { key: ',' } }
/** Workhub 1's "new session" key. */
export const NEW_SESSION_SHORTCUT: Shortcut = { key: 't' }
/** Shows or hides the left sidebar. Not Option: on macOS it changes the key the event carries. */
export const SIDEBAR_SHORTCUT: Shortcut = { key: 's', shift: true }
/** Shows or hides the session monitor panel. */
export const MONITOR_SHORTCUT: Shortcut = { key: 'm', shift: true }
/** Find in the conversation of the session on screen (the Edit menu's Find; the session bar's search button says it). */
export const FIND_SHORTCUT: Shortcut = { key: 'f' }

/** Nav items the active profile shows: an item tied to a module is hidden while the module is off. */
export function visibleNavItems(modules: ModuleToggles | undefined): NavItem[] {
  const on = new Set(moduleScreens(modules))
  return NAV_ITEMS.filter((item) => !item.module || on.has(item.module))
}

/** Every screen the profile has, then Sessions and Settings. */
export function allNavItems(modules: ModuleToggles | undefined): NavItem[] {
  return [...visibleNavItems(modules), SESSIONS_ITEM, SETTINGS_ITEM]
}
