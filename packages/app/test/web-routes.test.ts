import { describe, expect, it } from 'vitest'
import { hidesTabBar, isAboutOpenSession, parseRoute, routeFromNotification, routeHash, splitDesktop, type Route } from '../src/web/routes'

describe('web routes', () => {
  it('parses every screen and round-trips its hash', () => {
    expect(parseRoute('')).toEqual({ screen: 'start' })
    expect(parseRoute('#')).toEqual({ screen: 'start' })
    expect(parseRoute('#home')).toEqual({ screen: 'home' })
    expect(parseRoute('#sessions')).toEqual({ screen: 'sessions' })
    expect(parseRoute('#health')).toEqual({ screen: 'health' })
    expect(parseRoute('#views')).toEqual({ screen: 'metricViews' })
    expect(parseRoute('#more')).toEqual({ screen: 'more' })
    expect(parseRoute('#more/tabs')).toEqual({ screen: 'tabs' })
    expect(parseRoute('#new')).toEqual({ screen: 'new' })
    expect(parseRoute('#prs')).toEqual({ screen: 'pullRequests' })
    expect(parseRoute('#alerts')).toEqual({ screen: 'alerts' })
    expect(parseRoute('#automations')).toEqual({ screen: 'automations' })
    expect(parseRoute('#settings')).toEqual({ screen: 'settings' })
    expect(parseRoute('#session/abc%2F1')).toEqual({ screen: 'session', id: 'abc/1' })
    expect(parseRoute('#pair=eyJ2IjoxfQ')).toEqual({ screen: 'pair' })
    expect(parseRoute('#pair')).toEqual({ screen: 'pair' })
    expect(parseRoute('#plan')).toEqual({ screen: 'plan', tab: 'today' })
    expect(parseRoute('#plan/today')).toEqual({ screen: 'plan', tab: 'today' })
    expect(parseRoute('#plan/nope')).toEqual({ screen: 'plan', tab: 'today' })
    expect(parseRoute('#item/new')).toEqual({ screen: 'newItem' })
    expect(parseRoute('#item/i%2F1')).toEqual({ screen: 'planItem', id: 'i/1' })
    expect(parseRoute('#milestone/m1')).toEqual({ screen: 'milestone', id: 'm1' })
    expect(parseRoute('#session/s%2F1/agent/a1')).toEqual({ screen: 'subagent', sessionId: 's/1', id: 'a1' })
    for (const hash of ['#', '#home', '#sessions', '#health', '#views', '#more', '#more/tabs', '#pair', '#history', '#session/s%2F1/agent/a1', '#new', '#prs', '#alerts', '#automations', '#settings', '#session/abc%2F1', '#plan/inbox', '#item/new', '#item/i%2F1', '#milestone/m1']) expect(routeHash(parseRoute(hash))).toBe(hash)
  })

  it('opens a session’s changes, and round-trips the hash', () => {
    expect(parseRoute('#session/s%2F1/changes')).toEqual({ screen: 'changes', sessionId: 's/1' })
    expect(routeHash({ screen: 'changes', sessionId: 's/1' })).toBe('#session/s%2F1/changes')
    expect(parseRoute('#session/%E0/changes')).toEqual({ screen: 'start' })
  })

  it('splits the desktop a notification names off the hash', () => {
    const fp = 'a'.repeat(32)
    expect(splitDesktop(`#d/${fp}/session/s1`)).toEqual({ desktop: fp, hash: '#session/s1' })
    expect(splitDesktop(`#d/${fp}/`)).toEqual({ desktop: fp, hash: '#' })
    expect(splitDesktop('#session/s1')).toEqual({ hash: '#session/s1' })
    expect(parseRoute(`#d/${fp}/plan/inbox`)).toEqual({ screen: 'plan', tab: 'inbox' })
  })

  it('opens a notification on its session, and the start when the route is unknown', () => {
    expect(routeFromNotification('#session/s1')).toEqual({ screen: 'session', id: 's1' })
    expect(routeFromNotification(undefined)).toEqual({ screen: 'start' })
    expect(routeFromNotification('#nowhere')).toEqual({ screen: 'start' })
    // A name every object has is not a route.
    expect(parseRoute('#constructor')).toEqual({ screen: 'start' })
    expect(parseRoute('#__proto__')).toEqual({ screen: 'start' })
  })

  it('goes to the start on a malformed percent-encoding instead of throwing', () => {
    expect(parseRoute('#session/%E0')).toEqual({ screen: 'start' })
    expect(parseRoute('#item/%')).toEqual({ screen: 'start' })
    expect(parseRoute('#milestone/%E0%A4%A')).toEqual({ screen: 'start' })
    expect(parseRoute('#alert/%E0')).toEqual({ screen: 'start' })
    expect(parseRoute('#view/v1/metric/%E0')).toEqual({ screen: 'start' })
    expect(parseRoute('#session/a%20b')).toEqual({ screen: 'session', id: 'a b' })
  })

  it('opens the Health screens by their ids, and round-trips their hashes', () => {
    const routes: [string, Route][] = [
      ['#alert/metrics%3Asignups%2Fweb', { screen: 'alert', key: 'metrics:signups/web' }],
      ['#view/onboarding', { screen: 'metricView', id: 'onboarding' }],
      ['#metric/sign%20ups', { screen: 'metric', id: 'sign ups' }],
      ['#view/onboarding/metric/signups', { screen: 'metric', id: 'signups', viewId: 'onboarding' }]
    ]
    for (const [hash, route] of routes) {
      expect(parseRoute(hash)).toEqual(route)
      expect(routeHash(route)).toBe(hash)
    }
  })

  it('hides the bottom bar on every screen of a session, and only there', () => {
    const without: Route[] = [{ screen: 'session', id: 's' }, { screen: 'changes', sessionId: 's' }, { screen: 'subagent', sessionId: 's', id: 'a' }, { screen: 'new' }, { screen: 'newItem' }]
    for (const route of without) expect(hidesTabBar(route), route.screen).toBe(true)
    const withBar: Route[] = [{ screen: 'start' }, { screen: 'home' }, { screen: 'sessions' }, { screen: 'health' }, { screen: 'alert', key: 'k' }, { screen: 'metric', id: 'm' }, { screen: 'more' }, { screen: 'tabs' }, { screen: 'settings' }, { screen: 'plan', tab: 'today' }]
    for (const route of withBar) expect(hidesTabBar(route), route.screen).toBe(false)
  })

  it('knows when a notification is about the session already open', () => {
    const open = { screen: 'session', id: 's/1' } as const
    expect(isAboutOpenSession('#session/s%2F1', undefined, open, undefined)).toBe(true)
    expect(isAboutOpenSession('#session/s%2F2', undefined, open, undefined)).toBe(false)
    // Its changes and its sub-agents are the same session, on either side.
    expect(isAboutOpenSession('#session/s%2F1/changes', undefined, open, undefined)).toBe(true)
    expect(isAboutOpenSession('#session/s%2F1', undefined, { screen: 'changes', sessionId: 's/1' }, undefined)).toBe(true)
    expect(isAboutOpenSession('#session/s%2F1', undefined, { screen: 'subagent', sessionId: 's/1', id: 'a' }, undefined)).toBe(true)
    // A request for an answer is shown only by the session's own screen: Changes and sub-agents keep the toast.
    expect(isAboutOpenSession('#session/s%2F1', undefined, { screen: 'changes', sessionId: 's/1' }, undefined, 'needsAnswer')).toBe(false)
    expect(isAboutOpenSession('#session/s%2F1', undefined, { screen: 'subagent', sessionId: 's/1', id: 'a' }, undefined, 'needsAnswer')).toBe(false)
    expect(isAboutOpenSession('#session/s%2F1', undefined, open, undefined, 'needsAnswer')).toBe(true)
    // No session open, no route, or another computer's session with the same id.
    expect(isAboutOpenSession('#session/s%2F1', undefined, { screen: 'sessions' }, undefined)).toBe(false)
    expect(isAboutOpenSession(undefined, undefined, open, undefined)).toBe(false)
    expect(isAboutOpenSession('#session/s%2F1', 'b'.repeat(32), open, 'a'.repeat(32))).toBe(false)
    expect(isAboutOpenSession('#session/s%2F1', 'a'.repeat(32), open, 'a'.repeat(32))).toBe(true)
  })
})
