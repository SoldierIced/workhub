import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, homeCardsMap, homeCardsPref, parsePrefs, SIZE_RANGES, topNavPref } from '../src/renderer/lib/prefs'

const parse = (v: object) => parsePrefs(JSON.stringify(v))

describe('top bar preference', () => {
  it('is empty by default: every profile shows the default order', () => {
    expect(DEFAULT_PREFS.topNav).toEqual({})
  })

  it('keeps each profile its routes in order, without repeats or empty ones', () => {
    expect(parse({ topNav: { work: ['plan', 'prs', 'plan', '', 'health'], home: ['home'] } }).topNav).toEqual({ work: ['plan', 'prs', 'health'], home: ['home'] })
  })

  it('drops what is malformed', () => {
    expect(parse({ topNav: ['plan'] }).topNav).toEqual({})
    expect(parse({ topNav: 'plan' }).topNav).toEqual({})
    expect(parse({ topNav: { work: 'plan', home: [1, null], other: [] } }).topNav).toEqual({})
  })

  it('sets and clears a profile', () => {
    const map = topNavPref({ home: ['home'] }, 'work', ['prs', 'prs', 'plan'])
    expect(map).toEqual({ home: ['home'], work: ['prs', 'plan'] })
    expect(topNavPref(map, 'work', null)).toEqual({ home: ['home'] })
    expect(topNavPref(map, 'work', [])).toEqual({ home: ['home'] })
  })
})

describe('Home cards preference', () => {
  it('is empty by default', () => {
    expect(DEFAULT_PREFS.homeCards).toEqual({})
  })

  it('keeps the order, the pinned and the hidden cards of each profile', () => {
    expect(parse({ homeCards: { work: { order: ['meetings', 'prs'], pinned: ['prs'], hidden: ['usage'] } } }).homeCards).toEqual({ work: { order: ['meetings', 'prs'], pinned: ['prs'], hidden: ['usage'] } })
  })

  it('fills a missing list, and a card both pinned and hidden stays pinned', () => {
    expect(homeCardsMap({ work: { pinned: ['prs', 'prs'], hidden: ['prs', 'usage', 3] } })).toEqual({ work: { order: [], pinned: ['prs'], hidden: ['usage'] } })
  })

  it('drops what is malformed and profiles with nothing to keep', () => {
    expect(parse({ homeCards: [] }).homeCards).toEqual({})
    expect(parse({ homeCards: { work: ['prs'], home: null, other: { order: [], pinned: 'x' } } }).homeCards).toEqual({})
  })

  it('sets and clears a profile', () => {
    const map = homeCardsPref({}, 'work', { order: ['prs'], pinned: [], hidden: ['usage'] })
    expect(map).toEqual({ work: { order: ['prs'], pinned: [], hidden: ['usage'] } })
    expect(homeCardsPref(map, 'work', null)).toEqual({})
    expect(homeCardsPref(map, 'work', { order: [], pinned: [], hidden: [] })).toEqual({})
  })
})

describe('sheet widths', () => {
  it('default to 520 and 640 px, within their ranges', () => {
    expect(DEFAULT_PREFS.planSheetWidth).toBe(520)
    expect(DEFAULT_PREFS.metricSheetWidth).toBe(640)
    expect(SIZE_RANGES.planSheetWidth).toEqual([380, 900])
    expect(SIZE_RANGES.metricSheetWidth).toEqual([480, 900])
  })

  it('are clamped into their ranges and rounded; anything else is the default', () => {
    expect(parse({ planSheetWidth: 100, metricSheetWidth: 5000 })).toMatchObject({ planSheetWidth: 380, metricSheetWidth: 900 })
    expect(parse({ planSheetWidth: 600.4, metricSheetWidth: 700.6 })).toMatchObject({ planSheetWidth: 600, metricSheetWidth: 701 })
    expect(parse({ planSheetWidth: '600', metricSheetWidth: null })).toMatchObject({ planSheetWidth: 520, metricSheetWidth: 640 })
  })
})

describe('Usage tab', () => {
  it('opens on the report unless the week was chosen', () => {
    expect(DEFAULT_PREFS.usageTab).toBe('report')
    expect(parse({ usageTab: 'week' }).usageTab).toBe('week')
    expect(parse({ usageTab: 'month' }).usageTab).toBe('report')
    expect(parse({}).usageTab).toBe('report')
  })
})

describe('older preferences', () => {
  it('load with the new keys at their defaults', () => {
    const p = parse({ theme: 'dark', sidebarWidth: 300 })
    expect(p).toMatchObject({ theme: 'dark', sidebarWidth: 300, topNav: {}, homeCards: {}, planSheetWidth: 520, metricSheetWidth: 640, usageTab: 'report' })
  })
})
