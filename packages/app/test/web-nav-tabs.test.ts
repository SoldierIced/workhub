import { describe, expect, it } from 'vitest'
import { barSlotOf, DEFAULT_LAYOUT, dragTarget, MAX_PINS, moveScreen, NAV_SCREENS, navScreenOf, normalizeLayout, pinScreen, readLayout, screenRoute, startRoute, unpinScreen, visibleTabs, writeLayout, type NavLayout } from '../src/web/nav-tabs'
import { moreCount } from '../src/web/tab-counts'
import { partMenuItems } from '../src/web/header'

const ALL = ['sessions', 'pullRequests', 'automations', 'health', 'plan']

function memory() {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data }
}

describe('the bottom bar layout', () => {
  it('starts with Inicio, Sessions, Health and Plan, and every other screen in «Más»', () => {
    expect(DEFAULT_LAYOUT.bar).toEqual(['home', 'sessions', 'health', 'plan'])
    expect([...DEFAULT_LAYOUT.bar, ...DEFAULT_LAYOUT.more].sort()).toEqual([...NAV_SCREENS].sort())
    expect(DEFAULT_LAYOUT.bar.length).toBe(MAX_PINS)
  })

  it('makes a stored layout whole: drops unknown names and repeats, cuts the bar to four, appends screens it lacks', () => {
    const l = normalizeLayout({ bar: ['plan', 'plan', 'nope', 'history', 'sessions', 'home', 'health'], more: ['automations', 'history'] })
    expect(l.bar).toEqual(['plan', 'history', 'sessions', 'home'])
    expect(l.more).toEqual(['health', 'automations', 'pullRequests'])
    expect(normalizeLayout(null)).toEqual(DEFAULT_LAYOUT)
    expect(normalizeLayout({ bar: 'home' })).toEqual(DEFAULT_LAYOUT)
  })

  it('pins up to four, unpins to the top of «Más», and reorders inside a section', () => {
    const full = DEFAULT_LAYOUT
    expect(pinScreen(full, 'pullRequests')).toBe(full)
    const three = unpinScreen(full, 'health')
    expect(three).toEqual({ bar: ['home', 'sessions', 'plan'], more: ['health', 'pullRequests', 'automations', 'history'] })
    expect(pinScreen(three, 'history')).toEqual({ bar: ['home', 'sessions', 'plan', 'history'], more: ['health', 'pullRequests', 'automations'] })
    expect(moveScreen(full, 'bar', 0, 3).bar).toEqual(['sessions', 'health', 'plan', 'home'])
    expect(moveScreen(full, 'more', 2, -5).more).toEqual(['history', 'pullRequests', 'automations'])
    expect(moveScreen(full, 'bar', 9, 0)).toBe(full)
  })

  it('places a dragged row by how far it moved', () => {
    expect(dragTarget(0, 0, 56, 4)).toBe(0)
    expect(dragTarget(0, 80, 56, 4)).toBe(1)
    expect(dragTarget(0, 500, 56, 4)).toBe(3)
    expect(dragTarget(2, -120, 56, 4)).toBe(0)
  })

  it('leaves out the screens the desktop did not grant', () => {
    expect(visibleTabs(DEFAULT_LAYOUT, ALL)).toEqual(DEFAULT_LAYOUT)
    // Inicio needs no capability; History needs Sessions.
    expect(visibleTabs(DEFAULT_LAYOUT, ['plan'])).toEqual({ bar: ['home', 'plan'], more: [] })
    expect(visibleTabs(DEFAULT_LAYOUT, [])).toEqual({ bar: ['home'], more: [] })
  })

  it('lights the pinned screen a route belongs to, else «Más»', () => {
    const bar = DEFAULT_LAYOUT.bar
    expect(barSlotOf({ screen: 'session', id: 's' }, bar)).toBe('sessions')
    expect(barSlotOf({ screen: 'metric', id: 'm', viewId: 'v' }, bar)).toBe('health')
    expect(barSlotOf({ screen: 'alert', key: 'k' }, bar)).toBe('health')
    expect(barSlotOf({ screen: 'milestone', id: 'm' }, bar)).toBe('plan')
    expect(barSlotOf({ screen: 'pullRequests' }, bar)).toBe('more')
    expect(barSlotOf({ screen: 'settings' }, bar)).toBe('more')
    expect(barSlotOf({ screen: 'tabs' }, bar)).toBe('more')
    expect(barSlotOf({ screen: 'start' }, bar)).toBe('home')
    expect(barSlotOf({ screen: 'pair' }, bar)).toBeNull()
    expect(navScreenOf({ screen: 'history' })).toBe('history')
  })

  it('opens the first pinned screen at the bare address', () => {
    expect(startRoute(['plan', 'home'])).toEqual({ screen: 'plan', tab: 'today' })
    expect(startRoute([])).toEqual({ screen: 'more' })
    expect(screenRoute('health')).toEqual({ screen: 'health' })
  })

  it('is kept on the phone, and a broken stored value gives the default', () => {
    const store = memory()
    expect(readLayout(store)).toEqual(DEFAULT_LAYOUT)
    const mine: NavLayout = { bar: ['sessions', 'pullRequests'], more: ['home', 'health', 'plan', 'automations', 'history'] }
    writeLayout(store, mine)
    expect(readLayout(store)).toEqual(mine)
    store.setItem('workhub-remote-tabs', '{not json')
    expect(readLayout(store)).toEqual(DEFAULT_LAYOUT)
  })
})

describe('the numbers of the bar', () => {
  it('sums the counts of the screens «Más» lists', () => {
    expect(moreCount({ sessions: 2, history: 1, pullRequests: 3 }, ['pullRequests', 'history'])).toBe(4)
    expect(moreCount({}, ['history'])).toBe(0)
  })
})

describe('the header parts', () => {
  it('lists the parts as choices, the one on screen checked', () => {
    const picked: string[] = []
    const items = partMenuItems([{ id: 'today', label: 'Today', detail: '5 meetings' }, { id: 'inbox', label: 'Inbox' }], 'today', (id) => picked.push(id))
    expect(items.map((i) => [i.id, i.checked, i.detail])).toEqual([
      ['today', true, '5 meetings'],
      ['inbox', false, undefined]
    ])
    items[1]!.onSelect()
    expect(picked).toEqual(['inbox'])
  })
})
