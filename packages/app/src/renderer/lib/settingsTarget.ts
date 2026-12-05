/**
 * A Settings target as links and the menu bar name it: `general`, `general#updates` for one group
 * of a tab, or `profiles/<profileId>/<tab>` (also `profiles/<profileId>#<tab>`) for one tab of one
 * profile; `path` holds what follows the tab id.
 */
export function parseSettingsTarget(target: string | undefined): { tab?: string; group?: string; path?: string[] } {
  const [head = '', group] = (target ?? '').split('#', 2)
  const [tab, ...rest] = head.split('/')
  const path = rest.filter(Boolean)
  return { ...(tab ? { tab } : {}), ...(path.length ? { path } : {}), ...(group ? { group } : {}) }
}

/** The screens whose settings live on a profile's Screens page, by the anchor of their row. */
export const SCREEN_SETTINGS = ['pullRequests', 'tickets', 'slack', 'health', 'flowMaps', 'plan', 'aiReview'] as const
export type ScreenSettings = (typeof SCREEN_SETTINGS)[number]

/** The pages of Health's settings past its first one, by the anchor that opens each. */
export const HEALTH_SETTINGS_PAGES = ['elastic', 'mixpanel', 'moengage', 'file'] as const
export type HealthSettingsPage = (typeof HEALTH_SETTINGS_PAGES)[number]

/**
 * The target that opens the settings of one screen (for `window.hub.setup.openSettings`): the
 * profile's Screens page with that screen's row open and marked in the navigation. With
 * `profileId` it is that profile (`profiles/acme/screens#slack`); without, the active one
 * (`slack`). `healthPage` opens one page of Health's settings (`profiles/acme/screens#health-mixpanel`).
 */
export function screenSettingsTarget(screen: ScreenSettings, profileId?: string | null, healthPage?: HealthSettingsPage): string {
  const anchor = screen === 'health' && healthPage ? `health-${healthPage}` : screen
  if (profileId) return `profiles/${profileId}/screens#${anchor}`
  return anchor === screen ? screen : `${screen}#${anchor}`
}
