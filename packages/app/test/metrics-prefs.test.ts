import { METRICS_MAX } from '@workhub/core'
import { describe, expect, it } from 'vitest'
import {
  CARD_CHART_KEYS_MAX,
  CARD_ORDER_IDS_MAX,
  CARD_ORDER_KEYS_MAX,
  cardChartPref,
  cardOrderPref,
  defaultCardChart,
  funnelTabPref,
  funnelTabShown,
  metricChartKey,
  metricsViewKey,
  movedBefore,
  movedBy,
  orderedIds,
  parseCardChartPrefs,
  parseCardOrderPrefs,
  parseFunnelTabPrefs, HEALTH_TAB_KEYS_MAX, healthTabPref, healthTabShown, OPEN_METRIC_KEYS_MAX, openMetricPref, parseHealthTabPrefs, parseOpenMetricPrefs } from '../src/renderer/lib/metricsPrefs'
import { parsePrefs } from '../src/renderer/lib/prefs'

describe('the order of a view\'s metric cells', () => {
  it('shows the remembered ids first and every other metric after them, in the file\'s order', () => {
    expect(orderedIds(['a', 'b', 'c', 'd'], ['c', 'a'])).toEqual(['c', 'a', 'b', 'd'])
    expect(orderedIds(['a', 'b'], undefined)).toEqual(['a', 'b'])
    // A metric that left the file is skipped; one added later goes last.
    expect(orderedIds(['a', 'b', 'new'], ['gone', 'b', 'a'])).toEqual(['b', 'a', 'new'])
  })

  it('moves a cell before another, to the end, or one place', () => {
    expect(movedBefore(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
    expect(movedBefore(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a'])
    expect(movedBefore(['a', 'b', 'c'], 'a', 'a')).toEqual(['a', 'b', 'c'])
    expect(movedBefore(['a', 'b', 'c'], 'x', 'a')).toEqual(['a', 'b', 'c'])
    expect(movedBy(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(movedBy(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b'])
    expect(movedBy(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
    expect(movedBy(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c'])
  })

  it('keeps one order per profile and view, and forgets it on null', () => {
    const key = metricsViewKey('p1', 'checkout')
    expect(metricsViewKey('p1', undefined)).toBe('p1/$all')
    const saved = cardOrderPref({}, key, ['b', 'a', 'b'])
    expect(saved).toEqual({ [key]: ['b', 'a'] })
    expect(cardOrderPref(saved, key, null)).toEqual({})
    expect(cardOrderPref(saved, key, [])).toEqual({})
  })

  it('forgets the least recently changed view past the limit, and cuts a long order', () => {
    let all: Record<string, string[]> = {}
    for (let i = 0; i <= CARD_ORDER_KEYS_MAX; i++) all = cardOrderPref(all, `p/v${i}`, ['a'])
    expect(Object.keys(all)).toHaveLength(CARD_ORDER_KEYS_MAX)
    expect(all['p/v0']).toBeUndefined()
    expect(all[`p/v${CARD_ORDER_KEYS_MAX}`]).toEqual(['a'])
    // Changing a view again makes it the newest.
    all = cardOrderPref(all, 'p/v1', ['b'])
    all = cardOrderPref(all, 'p/extra', ['a'])
    expect(all['p/v1']).toEqual(['b'])
    expect(all['p/v2']).toBeUndefined()
    const long = Array.from({ length: CARD_ORDER_IDS_MAX + 20 }, (_, i) => `m${i}`)
    expect(cardOrderPref({}, 'p/v', long)['p/v']).toHaveLength(CARD_ORDER_IDS_MAX)
  })

  it('reads back only what it could have written', () => {
    expect(parseCardOrderPrefs({ 'p/v': ['a', 7, '', 'a', 'b'], bad: 'x', empty: [] })).toEqual({ 'p/v': ['a', 'b'] })
    expect(parseCardOrderPrefs(null)).toEqual({})
    expect(parseCardOrderPrefs(['a'])).toEqual({})
  })
})

describe('the chart of a metric cell', () => {
  it('draws a count as bars and a rate as a line unless one was chosen', () => {
    expect(defaultCardChart('count')).toBe('bars')
    expect(defaultCardChart('rate')).toBe('line')
    const key = metricChartKey('p1', 'orders')
    const saved = cardChartPref({}, key, 'area')
    expect(saved).toEqual({ 'p1/orders': 'area' })
    expect(cardChartPref(saved, key, null)).toEqual({})
  })

  it('reads back known charts only, within the limit', () => {
    expect(parseCardChartPrefs({ a: 'bars', b: 'pie', c: 'line', d: 3 })).toEqual({ a: 'bars', c: 'line' })
    const many = Object.fromEntries(Array.from({ length: CARD_CHART_KEYS_MAX + 5 }, (_, i) => [`k${i}`, 'area']))
    expect(Object.keys(parseCardChartPrefs(many))).toHaveLength(CARD_CHART_KEYS_MAX)
  })
})

describe('the funnel tab of a view', () => {
  it('opens on Daily totals unless another tab was picked and is still offered', () => {
    expect(funnelTabShown(undefined, ['people', 'totals', 'saved'])).toBe('totals')
    expect(funnelTabShown('people', ['people', 'totals'])).toBe('people')
    expect(funnelTabShown('saved', ['people', 'totals'])).toBe('totals')
    // A view with a people funnel only.
    expect(funnelTabShown(undefined, ['people', 'saved'])).toBe('people')
    expect(funnelTabShown(undefined, [])).toBeUndefined()
  })

  it('stores a picked tab and forgets Daily totals', () => {
    const saved = funnelTabPref({}, 'p/v', 'people')
    expect(saved).toEqual({ 'p/v': 'people' })
    expect(funnelTabPref(saved, 'p/v', 'totals')).toEqual({})
    expect(parseFunnelTabPrefs({ a: 'people', b: 'totals', c: 'saved', d: 'x' })).toEqual({ a: 'people', c: 'saved' })
  })
})

describe('preferences stored before these existed', () => {
  it('get no order, no chart choice and no funnel tab', () => {
    const prefs = parsePrefs(JSON.stringify({ metricsLayout: 'list' }))
    expect(prefs.metricsCardOrder).toEqual({})
    expect(prefs.metricsCardChart).toEqual({})
    expect(prefs.metricsFunnelTab).toEqual({})
    expect(prefs.metricsLayout).toBe('list')
  })

  it('keep what was stored', () => {
    const prefs = parsePrefs(JSON.stringify({ metricsCardOrder: { 'p/v': ['b', 'a'] }, metricsCardChart: { 'p/m': 'area' }, metricsFunnelTab: { 'p/v': 'people' } }))
    expect(prefs.metricsCardOrder).toEqual({ 'p/v': ['b', 'a'] })
    expect(prefs.metricsCardChart).toEqual({ 'p/m': 'area' })
    expect(prefs.metricsFunnelTab).toEqual({ 'p/v': 'people' })
  })
})

describe('where Health was left', () => {
  it('remembers the tab of a profile, and forgets Environments, which is where it opens anyway', () => {
    const one = healthTabPref({}, 'work', 'metrics')
    expect(one).toEqual({ work: 'metrics' })
    expect(healthTabPref(one, 'home', 'people')).toEqual({ work: 'metrics', home: 'people' })
    expect(healthTabPref(one, 'work', 'environments')).toEqual({})
    let all: Record<string, 'metrics'> = {}
    for (let i = 0; i < HEALTH_TAB_KEYS_MAX + 5; i++) all = healthTabPref(all, `p${i}`, 'metrics') as Record<string, 'metrics'>
    expect(Object.keys(all)).toHaveLength(HEALTH_TAB_KEYS_MAX)
    expect(all['p0']).toBeUndefined()
  })

  it('shows the remembered tab only with the module on, and never a key that is not a profile', () => {
    const all = healthTabPref({}, 'work', 'metrics')
    expect(healthTabShown(all, 'work', true)).toBe('metrics')
    expect(healthTabShown(all, 'home', true)).toBe('environments')
    // The module is off: the screen has no tabs, only the page that says so.
    expect(healthTabShown(all, 'work', false)).toBe('environments')
    expect(healthTabShown(all, undefined, true)).toBe('environments')
    expect(healthTabShown(all, 'constructor', true)).toBe('environments')
    expect(healthTabShown(all, 'toString', true)).toBe('environments')
  })

  it('reads the tabs back: known tabs only', () => {
    expect(parseHealthTabPrefs({ work: 'metrics', home: 'alerts', a: 'people', b: 'environments', c: 'nope', d: 5 })).toEqual({ work: 'metrics', home: 'alerts', a: 'people' })
    expect(parseHealthTabPrefs(null)).toEqual({})
    expect(parseHealthTabPrefs(['metrics'])).toEqual({})
    expect(parseHealthTabPrefs({ ['x'.repeat(500)]: 'metrics' })).toEqual({})
  })

  it('remembers the metric left open in a view, and nothing when every cell is closed', () => {
    const one = openMetricPref({}, 'work/checkout', 'orders')
    expect(one).toEqual({ 'work/checkout': 'orders' })
    expect(openMetricPref(one, 'work/checkout', 'errors')).toEqual({ 'work/checkout': 'errors' })
    expect(openMetricPref(one, 'work/checkout', null)).toEqual({})
    expect(openMetricPref(one, 'work/other', 'x'.repeat(300))).toEqual(one)
    let all: Record<string, string> = {}
    for (let i = 0; i < OPEN_METRIC_KEYS_MAX + 3; i++) all = openMetricPref(all, `v${i}`, 'm')
    expect(Object.keys(all)).toHaveLength(OPEN_METRIC_KEYS_MAX)
  })

  it('reads the open metrics back: one short id per view', () => {
    expect(parseOpenMetricPrefs({ a: 'orders', b: '', c: 5, d: 'x'.repeat(300) })).toEqual({ a: 'orders' })
    expect(parseOpenMetricPrefs('orders')).toEqual({})
  })
})

describe('the order of a view with every metric of a file', () => {
  it('remembers as many cells as a file may have metrics', () => {
    expect(CARD_ORDER_IDS_MAX).toBe(METRICS_MAX)
    const ids = Array.from({ length: METRICS_MAX }, (_, i) => `m${i}`)
    const moved = movedBefore(ids, 'm5', 'm151')
    const stored = cardOrderPref({}, 'work/$all', moved)['work/$all']!
    expect(stored).toHaveLength(METRICS_MAX)
    expect(stored.indexOf('m5')).toBe(150)
    expect(parseCardOrderPrefs({ 'work/$all': moved })['work/$all']).toEqual(moved)
  })
})
