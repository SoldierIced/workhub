import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HEALTH_SETTINGS_PAGES, parseSettingsTarget, SCREEN_SETTINGS, screenSettingsTarget } from '../src/renderer/lib/settingsTarget'
import { SettingsGroup } from '../src/renderer/screens/settings/SettingsLayout'
import { HEALTH_PAGE_GROUP, PROFILE_SCREENS, settingsTarget } from '../src/renderer/screens/settings/sections'
import { SCREEN_ROWS } from '../src/renderer/screens/settings/profileSummary'

describe('Settings targets', () => {
  it('reads a tab, and a group of it after #', () => {
    expect(parseSettingsTarget('general#updates')).toEqual({ tab: 'general', group: 'updates' })
    expect(parseSettingsTarget('profiles')).toEqual({ tab: 'profiles' })
    expect(parseSettingsTarget(undefined)).toEqual({})
    expect(parseSettingsTarget('#updates')).toEqual({ group: 'updates' })
    expect(parseSettingsTarget('profiles/acme/screens#health')).toEqual({ tab: 'profiles', path: ['acme', 'screens'], group: 'health' })
    expect(parseSettingsTarget('profiles//')).toEqual({ tab: 'profiles' })
  })

  it('maps a target to its section, keeping the group to point at', () => {
    expect(settingsTarget('general#updates')).toEqual({ section: 'general', group: 'updates' })
    expect(settingsTarget('trackers')).toEqual({ section: 'connections', group: 'tickets' })
    expect(settingsTarget('appearance')).toEqual({ section: 'general', group: 'appearance' })
    expect(settingsTarget('health#x')).toEqual({ section: 'profiles', profile: { tab: 'screens' }, group: 'x' })
    expect(settingsTarget('#updates')).toEqual({ section: 'general', group: 'updates' })
    expect(settingsTarget(null)).toEqual({ section: 'general' })
  })

  it('names a group for the spotlight, and marks every group so the others can dim', () => {
    const named = renderToStaticMarkup(createElement(SettingsGroup, { title: 'Updates', anchor: 'updates', children: 'rows' }))
    expect(named).toContain('data-settings-group="updates"')
    const plain = renderToStaticMarkup(createElement(SettingsGroup, { title: 'Other', children: 'rows' }))
    expect(plain).toContain('data-settings-group=""')
  })
})

describe('The settings page of a screen', () => {
  it('has an address for every screen with settings, for one profile or the active one', () => {
    expect([...SCREEN_SETTINGS].sort()).toEqual(SCREEN_ROWS.filter((r) => r.settings).map((r) => r.key).sort())
    for (const screen of SCREEN_SETTINGS) {
      expect(PROFILE_SCREENS).toContain(screen)
      expect(settingsTarget(screenSettingsTarget(screen, 'acme'))).toEqual({ section: 'profiles', profile: { id: 'acme', tab: 'screens' }, group: screen })
      expect(settingsTarget(screenSettingsTarget(screen))).toEqual({ section: 'profiles', profile: { tab: 'screens' }, group: screen })
    }
  })

  it('names the targets other screens link to', () => {
    expect(screenSettingsTarget('slack', 'acme')).toBe('profiles/acme/screens#slack')
    expect(screenSettingsTarget('pullRequests')).toBe('pullRequests')
    expect(screenSettingsTarget('flowMaps', null)).toBe('flowMaps')
    expect(screenSettingsTarget('health', 'acme', 'mixpanel')).toBe('profiles/acme/screens#health-mixpanel')
    expect(screenSettingsTarget('health', undefined, 'file')).toBe('health#health-file')
  })

  it('opens each page of Health', () => {
    for (const page of HEALTH_SETTINGS_PAGES) {
      expect(settingsTarget(screenSettingsTarget('health', 'acme', page)).group).toBe(HEALTH_PAGE_GROUP[page])
      expect(settingsTarget(screenSettingsTarget('health', null, page))).toEqual({ section: 'profiles', profile: { tab: 'screens' }, group: HEALTH_PAGE_GROUP[page] })
    }
  })
})
