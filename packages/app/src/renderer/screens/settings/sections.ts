import type { MessageKey } from '../../i18n/translate'
import type { IssueTarget } from '../../lib/configIssues'
import { parseSettingsTarget } from '../../lib/settingsTarget'

/** The three groups of the Settings navigation: what holds for the whole app, what each profile has, and the rest. */
export type SettingsNavGroup = 'app' | 'profile' | 'advanced'

export type SettingsSectionId = 'general' | 'notifications' | 'agents' | 'connections' | 'remote' | 'profiles' | 'prompts' | 'advanced'

export interface SettingsSectionMeta {
  id: SettingsSectionId
  group: SettingsNavGroup
  label: MessageKey
}

/** Every section in navigation order. Only Profiles edits a profile: the one opened from its list. */
export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  { id: 'general', group: 'app', label: 'settings.nav.general' },
  { id: 'notifications', group: 'app', label: 'settingsV2.nav.notifications' },
  { id: 'agents', group: 'app', label: 'settingsV2.nav.agents' },
  { id: 'connections', group: 'app', label: 'settings.nav.connections' },
  { id: 'remote', group: 'app', label: 'settingsV2.nav.remote' },
  { id: 'profiles', group: 'profile', label: 'settingsV2.nav.profiles' },
  { id: 'prompts', group: 'advanced', label: 'settingsV2.nav.prompts' },
  { id: 'advanced', group: 'advanced', label: 'settingsV2.nav.advanced' }
]

export const SETTINGS_GROUPS: readonly SettingsNavGroup[] = ['app', 'profile', 'advanced']

export const sectionMeta = (id: SettingsSectionId): SettingsSectionMeta => SETTINGS_SECTIONS.find((s) => s.id === id)!

/**
 * The pages of an open profile, listed under it in the navigation: its own page (name, colour,
 * symbol, delete; the profile's entry opens it), then Folders, Screens, Agents, Sessions and links.
 */
export type ProfileTab = 'identity' | 'folders' | 'screens' | 'agents' | 'sessions'

export const PROFILE_TABS: readonly { id: ProfileTab; label: MessageKey }[] = [
  { id: 'identity', label: 'settingsV2.tab.identity' },
  { id: 'folders', label: 'settingsV2.tab.folders' },
  { id: 'screens', label: 'settingsV2.tab.screens' },
  { id: 'agents', label: 'settingsV2.tab.agents' },
  { id: 'sessions', label: 'settingsV2.tab.sessions' }
]

export const isProfileTab = (tab: string | undefined): tab is ProfileTab => PROFILE_TABS.some((x) => x.id === tab)

/** The pages listed as children of a profile in the navigation (its own page is the profile's entry). */
export const PROFILE_CHILD_PAGES: readonly ProfileTab[] = ['folders', 'screens', 'agents', 'sessions']

/** A new profile has only its own form until it is saved: these pages wait for the save. */
export const needsSavedProfile = (tab: ProfileTab) => tab === 'screens' || tab === 'agents'

/** The rows of a profile's Screens tab, by the key their row (and a `#anchor` pointing at it) uses. */
export const PROFILE_SCREENS = ['pullRequests', 'tickets', 'slack', 'automations', 'health', 'flowMaps', 'plan', 'boards', 'aiReview'] as const
export type ProfileScreen = (typeof PROFILE_SCREENS)[number]

/** The title of each screen's row (and of its place in a search result). */
export const PROFILE_SCREEN_LABEL: Readonly<Record<ProfileScreen, MessageKey>> = {
  pullRequests: 'nav.pullRequests',
  tickets: 'nav.tickets',
  slack: 'module.chatWatcher',
  automations: 'module.automations',
  health: 'module.health',
  flowMaps: 'module.flowMaps',
  plan: 'module.planner',
  boards: 'module.boards',
  aiReview: 'settingsV2.screens.aiReview'
}

export const isProfileScreen = (key: string | undefined): key is ProfileScreen => (PROFILE_SCREENS as readonly string[]).includes(key ?? '')

/**
 * The pages of the Health screen's settings: what is not tied to one source, one page per metric
 * source (each with its connections, the metrics of the file that read from it and how to add
 * more) and the metrics file itself.
 */
export const HEALTH_PAGES = ['general', 'elastic', 'mixpanel', 'moengage', 'file'] as const
export type HealthPage = (typeof HEALTH_PAGES)[number]

/** The anchor (`#health-mixpanel`) that points at each page; General keeps the old `#health`. */
export const HEALTH_PAGE_GROUP: Readonly<Record<HealthPage, string>> = {
  general: 'health',
  elastic: 'health-elastic',
  mixpanel: 'health-mixpanel',
  moengage: 'health-moengage',
  file: 'health-file'
}

/** The title of each page, in the navigation, the page's tabs and a search result. */
export const HEALTH_PAGE_LABEL: Readonly<Record<HealthPage, MessageKey>> = {
  general: 'healthPages.general',
  elastic: 'healthPages.elastic',
  mixpanel: 'healthPages.mixpanel',
  moengage: 'healthPages.moengage',
  file: 'healthPages.file'
}

/** The Health page an anchor points at (`health` is General; `metrics`, the group of the metrics file before the split, is the file's page). */
export function healthPageOfGroup(group: string | undefined): HealthPage | undefined {
  if (group === 'metrics') return 'file'
  return HEALTH_PAGES.find((page) => HEALTH_PAGE_GROUP[page] === group)
}

/**
 * Where Settings opens: a section and, inside Profiles, a profile (`id` absent: the active one) and
 * one of its pages; `group` points at one group (on the Screens page, one screen's row, opened).
 */
export interface SettingsTarget {
  section: SettingsSectionId
  group?: string
  profile?: { id?: string; tab: ProfileTab }
}

/**
 * The tab ids callers used before Settings v2 (`openSettings('trackers')`, setup fixes, the menu
 * bar icon, every old section id), each mapped to the place that now holds what it held. Old
 * per-profile sections open the active profile on the tab (and screen) that holds them.
 */
export const LEGACY_TABS: Readonly<Record<string, SettingsTarget>> = {
  appearance: { section: 'general', group: 'appearance' },
  alerts: { section: 'notifications' },
  accounts: { section: 'agents' },
  usage: { section: 'agents' },
  trackers: { section: 'connections', group: 'tickets' },
  profile: { section: 'profiles', profile: { tab: 'identity' } },
  modules: { section: 'profiles', profile: { tab: 'screens' } },
  pullRequests: { section: 'profiles', profile: { tab: 'screens' }, group: 'pullRequests' },
  tickets: { section: 'profiles', profile: { tab: 'screens' }, group: 'tickets' },
  health: { section: 'profiles', profile: { tab: 'screens' }, group: 'health' },
  healthElastic: { section: 'profiles', profile: { tab: 'screens' }, group: 'health-elastic' },
  healthMixpanel: { section: 'profiles', profile: { tab: 'screens' }, group: 'health-mixpanel' },
  healthMoengage: { section: 'profiles', profile: { tab: 'screens' }, group: 'health-moengage' },
  healthFile: { section: 'profiles', profile: { tab: 'screens' }, group: 'health-file' },
  flowMaps: { section: 'profiles', profile: { tab: 'screens' }, group: 'flowMaps' },
  plan: { section: 'profiles', profile: { tab: 'screens' }, group: 'plan' },
  boards: { section: 'profiles', profile: { tab: 'screens' }, group: 'boards' },
  slack: { section: 'profiles', profile: { tab: 'screens' }, group: 'slack' },
  aiReview: { section: 'profiles', profile: { tab: 'screens' }, group: 'aiReview' },
  storage: { section: 'advanced', group: 'data' },
  import: { section: 'advanced', group: 'data' }
}

const SECTION_IDS: ReadonlySet<string> = new Set(SETTINGS_SECTIONS.map((s) => s.id))

/** The place a tab id (old or new) opens; anything unknown opens General. */
function tabTarget(tab: string | undefined | null): SettingsTarget {
  if (!tab) return { section: 'general' }
  if (Object.hasOwn(LEGACY_TABS, tab)) {
    const legacy = LEGACY_TABS[tab]!
    return { ...legacy, ...(legacy.profile ? { profile: { ...legacy.profile } } : {}) }
  }
  return SECTION_IDS.has(tab) ? { section: tab as SettingsSectionId } : { section: 'general' }
}

/** The section a tab id (old or new) opens; anything unknown opens General. */
export function settingsSection(tab: string | undefined | null): SettingsSectionId {
  return tabTarget(tab).section
}

/**
 * A target as callers name it: a section (or old tab) id, optionally with `#anchor` for one of its
 * groups (`general#updates`), or `profiles/<profileId>[/<page>][#<anchor>]` for one profile
 * (`profiles/acme/screens#health`; `profiles/acme#agents` also opens a page; `profiles/acme`
 * opens the profile's own page). `screenSettingsTarget` builds the one of a screen's settings.
 */
export function settingsTarget(target: string | undefined | null): SettingsTarget {
  const { tab, group, path } = parseSettingsTarget(target ?? undefined)
  const base = tabTarget(tab)
  if (base.section === 'profiles' && !base.profile && path?.[0]) {
    const [id, maybeTab] = path
    if (isProfileTab(maybeTab)) return { section: 'profiles', profile: { id, tab: maybeTab }, ...(group ? { group } : {}) }
    // `profiles/acme#agents`: an anchor that names a tab opens that tab.
    if (isProfileTab(group)) return { section: 'profiles', profile: { id, tab: group } }
    return { section: 'profiles', profile: { id, tab: isProfileScreen(group) || healthPageOfGroup(group) ? 'screens' : 'identity' }, ...(group ? { group } : {}) }
  }
  return group ? { ...base, group } : base
}

/** The place a "Fix" button of a stored-config problem opens: a profile's problem opens that profile. */
export function issueTarget(target: IssueTarget): SettingsTarget {
  const id = target.id ? { id: target.id } : {}
  switch (target.tab) {
    case 'profiles':
      // A profile's own problem (its id or name) is fixed on its own page.
      return { section: 'profiles', profile: { ...id, tab: target.profileTab ?? 'identity' } }
    case 'modules':
      return { section: 'profiles', profile: { ...id, tab: target.profileTab ?? 'screens' } }
    case 'health':
      // A Health connection (Elasticsearch) problem: its form is the Elastic page.
      return { section: 'profiles', profile: { tab: 'screens' }, group: HEALTH_PAGE_GROUP.elastic }
    case 'plan':
      return { section: 'profiles', profile: { tab: 'screens' }, group: 'plan' }
    case 'trackers':
    case 'connections':
      return { section: 'connections' }
    case 'accounts':
      return { section: 'agents' }
  }
}

/** The section a "Fix" button of a stored-config problem opens. */
export function issueSection(target: IssueTarget): SettingsSectionId {
  return issueTarget(target).section
}
