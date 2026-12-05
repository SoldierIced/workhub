import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { emptyConfig, NO_MODULES, type Profile } from '@workhub/core'
import type { ConfigSnapshot } from '../src/shared/api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { ToastProvider } from '../src/renderer/components/molecules'
import { UnsavedChangesProvider } from '../src/renderer/components/organisms/UnsavedChanges'
import { I18nProvider } from '../src/renderer/i18n/I18nProvider'
import { createUnsavedChanges } from '../src/renderer/lib/unsavedChanges'
import { ProfileEditor } from '../src/renderer/screens/settings/ProfileSections'
import { EMPTY_NAV_MEMORY, NAV_SCREENS, rememberOpenProfile, SettingsNav, type SettingsNavProps } from '../src/renderer/screens/settings/SettingsNav'
import { needsSavedProfile, PROFILE_CHILD_PAGES, PROFILE_TABS, type ProfileTab, type SettingsSectionId } from '../src/renderer/screens/settings/sections'

const profile = (id: string, name: string): Profile => ({ id, name, connections: {}, accountIds: [], modules: { ...NO_MODULES } })
const profiles = [profile('acme', 'Acme'), profile('demo', 'Demo team')]

const nav = (props: Partial<SettingsNavProps> = {}) =>
  renderToStaticMarkup(
    createElement(
      I18nProvider,
      null,
      createElement(
        TooltipProvider,
        null,
        createElement(SettingsNav, {
          section: 'profiles',
          onSection: () => undefined,
          withIssues: new Set<SettingsSectionId>(),
          profiles,
          activeProfileId: 'acme',
          openProfileId: 'acme',
          onProfile: () => undefined,
          openProfileTab: 'identity',
          onProfilePage: () => undefined,
          currentScreen: null,
          onScreen: () => undefined,
          healthPage: null,
          onHealthPage: () => undefined,
          query: '',
          onQuery: () => undefined,
          onSearchKey: () => undefined,
          searchRef: { current: null },
          groupLabel: (g) => g,
          ...props
        })
      )
    )
  )

/** The `data-testid`s of the entries marked as the current page. */
const currentOf = (html: string) => [...html.matchAll(/aria-current="page"[^>]*data-testid="([^"]+)"/g)].map((m) => m[1])

describe('Settings navigation: a profile is a section with its pages', () => {
  it('lists the four pages of the open profile under it, and Screens lists each screen with settings', () => {
    const html = nav()
    for (const page of PROFILE_CHILD_PAGES) expect(html).toContain(`data-testid="settings-nav-page-${page}"`)
    expect(PROFILE_CHILD_PAGES).toEqual(PROFILE_TABS.map((x) => x.id).filter((id) => id !== 'identity'))
    const screens = [...html.matchAll(/data-testid="settings-nav-(?:screen-(\w+)|health-toggle)"/g)].map((m) => m[1] ?? 'health')
    expect(screens).toEqual(NAV_SCREENS.map((s) => s.key))
    expect(screens).toEqual(['pullRequests', 'tickets', 'slack', 'health', 'flowMaps', 'plan', 'aiReview'])
    // The pages are in the navigation now: no tab strip and no identity card above every page.
    expect(html).not.toContain('profile-tabs')
  })

  it('marks the profile itself on its own page, and the page or the screen otherwise', () => {
    expect(currentOf(nav())).toEqual(['settings-nav-profile-acme'])
    expect(currentOf(nav({ openProfileTab: 'folders' }))).toEqual(['settings-nav-page-folders'])
    expect(currentOf(nav({ openProfileTab: 'screens' }))).toEqual(['settings-nav-page-screens'])
    expect(currentOf(nav({ openProfileTab: 'screens', currentScreen: 'slack' }))).toEqual(['settings-nav-screen-slack'])
    expect(currentOf(nav({ openProfileTab: 'screens', currentScreen: 'health', healthPage: 'elastic' }))).toEqual(['settings-nav-health-elastic'])
    // Only one entry is current, and never Profiles while a profile is open.
    expect(nav({ openProfileTab: 'sessions' })).not.toMatch(/aria-current="page"[^>]*data-testid="settings-nav-profiles"/)
  })

  it('lists every profile under Profiles, the pages only under the open one', () => {
    const html = nav()
    expect(html).toContain('data-testid="settings-nav-profile-demo"')
    expect(html.match(/data-testid="settings-nav-profile-pages"/g)).toHaveLength(1)
    // With the list of profiles on screen, Profiles is current and no profile shows its pages.
    const list = nav({ openProfileId: undefined, openProfileTab: undefined })
    expect(currentOf(list)).toEqual(['settings-nav-profiles'])
    expect(list).toContain('data-testid="settings-nav-profile-acme"')
    expect(list).not.toContain('settings-nav-profile-pages')
    // Elsewhere in Settings the profiles stay listed, closed.
    const general = nav({ section: 'general', openProfileId: undefined, openProfileTab: undefined })
    expect(currentOf(general)).toEqual(['settings-nav-general'])
    expect(general).not.toContain('settings-nav-profile-pages')
  })

  it('lets a new profile open Screens and Agents only once it is saved, and says so', () => {
    const html = nav({ openProfileId: null, openProfileTab: 'identity' })
    expect(currentOf(html)).toEqual(['settings-nav-profile-new'])
    for (const page of PROFILE_CHILD_PAGES) {
      // Unavailable entries stay focusable (no `disabled`), so their tooltip can explain why.
      const unavailable = new RegExp(`aria-disabled="true"[^>]*data-testid="settings-nav-page-${page}"`).test(html)
      expect(unavailable, page).toBe(needsSavedProfile(page))
    }
    expect(html).not.toMatch(/disabled=""[^>]*data-testid="settings-nav-page-/)
    expect(html).toMatch(/data-state="closed"[^>]*data-testid="settings-nav-page-screens"|data-testid="settings-nav-page-screens"[^>]*data-state="closed"/)
    expect(html).not.toContain('settings-nav-screens"')
  })

  it("gives a new profile's entry the colour its form holds", () => {
    const html = nav({ openProfileId: null, openProfileTab: 'identity', newProfileColor: '#a855f7' })
    expect(html).toMatch(/style="background:#a855f7"[^>]*data-testid="settings-nav-profile-new-dot"/)
  })

  it('marks Screens as the current page while its list of screens is folded', () => {
    const folded = { ...EMPTY_NAV_MEMORY, screensFolded: ['acme'] }
    const html = nav({ openProfileTab: 'screens', currentScreen: 'slack', initialMemory: folded })
    expect(currentOf(html)).toEqual(['settings-nav-page-screens'])
    expect(html).not.toContain('settings-nav-screen-slack')
  })

  it('keeps the pages of a profile opened before, so opening another one moves nothing above it', () => {
    // Demo was open before (with Health on its Mixpanel page); Acme is open now.
    const memory = rememberOpenProfile(rememberOpenProfile(EMPTY_NAV_MEMORY, 'demo', 'mixpanel'), 'acme', null)
    expect(memory.kept).toEqual(['demo', 'acme'])
    const html = nav({ openProfileTab: 'folders', initialMemory: memory })
    expect(html.match(/data-testid="settings-nav-profile-pages"/g)).toHaveLength(2)
    // Demo keeps its Health pages listed, unmarked; only Acme's page is current.
    expect(html).toContain('data-testid="settings-nav-health-mixpanel"')
    expect(currentOf(html)).toEqual(['settings-nav-page-folders'])
    // Elsewhere in Settings the profiles opened before stay as they were.
    const general = nav({ section: 'general', openProfileId: undefined, openProfileTab: undefined, initialMemory: memory })
    expect(general.match(/data-testid="settings-nav-profile-pages"/g)).toHaveLength(2)
    expect(currentOf(general)).toEqual(['settings-nav-general'])
  })

  it('remembers each opened profile once, with the Health page it had', () => {
    const once = rememberOpenProfile(EMPTY_NAV_MEMORY, 'acme', 'elastic')
    expect(rememberOpenProfile(once, 'acme', 'elastic')).toBe(once)
    expect(rememberOpenProfile(once, undefined, null)).toBe(once)
    expect(rememberOpenProfile(once, null, null)).toBe(once)
    expect(rememberOpenProfile(once, 'acme', null)).toEqual({ ...once, health: { acme: null } })
  })

  it('explains the red dot of a section with a tooltip, and shows an edge under the search box only once scrolled', () => {
    const html = nav({ withIssues: new Set<SettingsSectionId>(['agents']) })
    expect(html).toMatch(/data-state="closed"[^>]*data-testid="settings-nav-issue-agents"|data-testid="settings-nav-issue-agents"[^>]*data-state="closed"/)
    expect(html).not.toMatch(/title="/)
    expect(html).toMatch(/border-transparent[^"]*"[^>]*data-testid="settings-nav-scroll"/)
  })

  it('keeps Advanced out of the part that scrolls, so it is always reachable', () => {
    const html = nav()
    const scroll = html.slice(html.indexOf('data-testid="settings-nav-scroll"'), html.indexOf('data-testid="settings-nav-pinned"'))
    const pinned = html.slice(html.indexOf('data-testid="settings-nav-pinned"'))
    expect(scroll).toContain('settings-nav-profiles')
    expect(scroll).not.toContain('settings-nav-advanced')
    expect(pinned).toContain('data-testid="settings-nav-prompts"')
    expect(pinned).toContain('data-testid="settings-nav-advanced"')
    expect(html).toContain('overflow-y-auto')
  })

  it('hides the profiles while searching', () => {
    expect(nav({ query: 'slack' })).not.toContain('settings-nav-profile-acme')
  })

  it('folds and unfolds the screens under Screens with a labelled button', () => {
    const html = nav({ openProfileTab: 'screens' })
    expect(html).toMatch(/aria-label="Hide the screens"[^>]*aria-expanded="true"|aria-expanded="true"[^>]*aria-label="Hide the screens"/)
  })
})

describe('A profile page', () => {
  const original = (globalThis as { window?: unknown }).window
  beforeAll(() => {
    const store = { list: async () => [], save: async () => true }
    ;(globalThis as { window?: unknown }).window = { hub: { profileEnv: store, accountEnv: store, platform: 'mac' } }
  })
  afterAll(() => {
    ;(globalThis as { window?: unknown }).window = original
  })

  const snap = { config: { ...emptyConfig(), profiles, activeProfileId: 'acme' }, issues: [], providers: [] } as unknown as ConfigSnapshot
  const page = (tab: ProfileTab, profileId: string | null = 'acme') =>
    renderToStaticMarkup(
      createElement(
        I18nProvider,
        null,
        createElement(
          TooltipProvider,
          null,
          createElement(ToastProvider, {
            label: 'Notifications',
            children: createElement(UnsavedChangesProvider, {
              store: createUnsavedChanges(),
              children: createElement(ProfileEditor, { snap, run: async () => true, profileId, tab, onCreated: () => undefined, onDeleted: () => undefined })
            })
          })
        )
      )
    )

  it("holds the name, colour and symbol on the profile's own page, with deleting apart at its end", () => {
    const html = page('identity')
    expect(html).toContain('data-testid="profile-tab-identity"')
    expect(html).toContain('data-testid="profile-delete"')
    expect(html.indexOf('profile-tab-identity')).toBeLessThan(html.indexOf('profile-delete'))
    expect(html).not.toContain('data-testid="profile-tab-folders"')
  })

  it('shows the folders alone on Folders: no identity card above them', () => {
    const html = page('folders')
    expect(html).toContain('data-testid="profile-tab-folders"')
    expect(html).not.toContain('profile-tab-identity')
    expect(html).not.toContain('profile-delete')
    expect(html).not.toContain('form-delete')
  })

  it('offers no delete for a profile not saved yet', () => {
    const html = page('identity', null)
    expect(html).toContain('data-testid="profile-tab-identity"')
    expect(html).not.toContain('profile-delete')
  })
})
