import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MetricRow, MetricsView, MetricViewInfo } from '../src/shared/metrics-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { DEMO_METRICS_DOCUMENT } from '../src/main/metrics-demo'
import { viewsOf } from '../src/main/metrics-service'
import { parseMetricsDocument } from '@workhub/core'
import { DEFAULT_PREFS, idListMap, parsePrefs } from '../src/renderer/lib/prefs'
import { groupMetricViews, splitViewFavorites, toggleViewFavorite, viewFavoritesPref, viewSparkValues, viewStatusCounts } from '../src/renderer/lib/metricsViews'
import { quickChips, VIEW_CHIPS_MAX, VIEW_SEARCH_FROM } from '../src/renderer/screens/health/MetricViewPicker'
import { MetricViewMenu, MetricViewPicker } from '../src/renderer/screens/health/MetricViewPicker'
import { MetricsTable } from '../src/renderer/screens/health/MetricsPanel'
import { en } from '../src/renderer/i18n/en'
import { es } from '../src/renderer/i18n/es'

type Light = 'good' | 'watch' | 'bad' | 'unknown'
const row = (id: string, light?: Light, values: number[] = []): MetricRow => ({
  id,
  label: `Metric ${id}`,
  kind: 'count',
  direction: 'downIsBad',
  type: 'mixpanel.event',
  days: values.map((value, i) => ({ day: `2026-01-${String(i + 1).padStart(2, '0')}`, value })),
  ...(light ? { status: { status: light, day: '2026-01-10', reasons: [] } } : {})
})
const rows = [row('a', 'good', [1, 2, 3]), row('b', 'watch', [4, 5]), row('c', 'bad'), row('d'), row('promo', 'good')]
const v = (id: string, label: string, over: Partial<MetricViewInfo> = {}): MetricViewInfo => ({ id, label, metrics: ['a'], logs: [], ...over })
const views: MetricViewInfo[] = [
  v('pay', 'Payments flow', { group: 'Payments', description: 'Cards and refunds' }),
  v('onb', 'Onboarding', { group: 'Growth' }),
  v('ret', 'Retention', { group: 'Growth' }),
  v('misc', 'Misc'),
  v('chk', 'Checkout', { group: 'Payments' }),
  v('alone', 'Árbol')
]

describe('grouping and ordering', () => {
  it('groups by heading, headings and views by name, the ungrouped last', () => {
    const groups = groupMetricViews(views)
    expect(groups.map((g) => g.name)).toEqual(['Growth', 'Payments', null])
    expect(groups.map((g) => g.views.map((x) => x.id))).toEqual([['onb', 'ret'], ['chk', 'pay'], ['alone', 'misc']])
  })

  it('search keeps views whose label, group, description or id has every word, ignoring accents and case', () => {
    expect(groupMetricViews(views, 'growth').flatMap((g) => g.views.map((x) => x.id))).toEqual(['onb', 'ret'])
    expect(groupMetricViews(views, 'cards refunds').flatMap((g) => g.views.map((x) => x.id))).toEqual(['pay'])
    expect(groupMetricViews(views, 'ARBOL').flatMap((g) => g.views.map((x) => x.id))).toEqual(['alone'])
    expect(groupMetricViews(views, 'zzz')).toEqual([])
  })

  it('puts the starred views first by name and ignores ids that name no view', () => {
    const { starred, rest } = splitViewFavorites(views, ['ret', 'gone', 'chk'])
    expect(starred.map((x) => x.id)).toEqual(['chk', 'ret'])
    expect(rest.map((x) => x.id)).toEqual(['pay', 'onb', 'misc', 'alone'])
  })
})

describe('favorites', () => {
  it('toggles a view: a new one goes last, a starred one is removed', () => {
    expect(toggleViewFavorite(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleViewFavorite(['a', 'b'], 'a')).toEqual(['b'])
  })

  it('is kept per profile and a profile with none is dropped', () => {
    const all = { acme: ['x'], other: ['y'] }
    expect(viewFavoritesPref(all, 'acme', ['x', 'z'])).toEqual({ acme: ['x', 'z'], other: ['y'] })
    expect(viewFavoritesPref(all, 'acme', [])).toEqual({ other: ['y'] })
    expect(all).toEqual({ acme: ['x'], other: ['y'] })
  })

  it('persists in the prefs and is cleaned on load', () => {
    expect(DEFAULT_PREFS.favoriteMetricViews).toEqual({})
    const saved = parsePrefs(JSON.stringify({ favoriteMetricViews: { acme: ['a', 'a', '', 3, 'b'], empty: [], bad: 'x' }, metricViewsFavoritesOnly: true }))
    expect(saved.favoriteMetricViews).toEqual({ acme: ['a', 'b'] })
    expect(saved).not.toHaveProperty('metricViewsFavoritesOnly')
    expect(parsePrefs(JSON.stringify({ favoriteMetricViews: ['x'] })).favoriteMetricViews).toEqual({})
    expect(idListMap(null)).toEqual({})
  })
})

describe('the row summary', () => {
  it('counts the lights of the view metrics, without markers and skipping metrics the file lacks', () => {
    expect(viewStatusCounts({ metrics: ['a', 'b', 'c', 'd', 'gone'] }, rows)).toEqual({ good: 1, watch: 1, bad: 1, unknown: 1 })
    expect(viewStatusCounts({ metrics: ['a', 'promo'], markers: ['promo'] }, rows)).toEqual({ good: 1, watch: 0, bad: 0, unknown: 0 })
  })

  it('draws the first funnel step, else the first metric, from stored days', () => {
    expect(viewSparkValues({ metrics: ['b', 'a'] }, rows)).toEqual([4, 5])
    expect(viewSparkValues({ metrics: ['b', 'a'], funnel: { steps: [{ metric: 'a', label: 'A' }, { metric: 'b', label: 'B' }], reasons: [] } }, rows)).toEqual([1, 2, 3])
    expect(viewSparkValues({ metrics: ['gone'] }, rows)).toEqual([])
  })
})

const file = (over: Partial<MetricsView> = {}): MetricsView => ({ enabled: true, demo: false, hasDocument: true, metrics: rows, views, ...over })
const wrap = (node: React.ReactElement) => renderToStaticMarkup(createElement(TooltipProvider, null, node))
const table = (props: Partial<Parameters<typeof MetricsTable>[0]> = {}, view = file()) => wrap(createElement(MetricsTable, { view, profileId: 'acme', layout: 'list', onView: () => {}, onFavoriteView: () => {}, ...props }))

const rowIds = (html: string) => [...html.matchAll(/data-testid="metric-view-row" data-view="([^"]+)"/g)].map((m) => m[1])
const chipIds = (html: string) => [...html.matchAll(/data-testid="metric-view-chip" data-view="([^"]+)"/g)].map((m) => m[1])
const menu = (props: Partial<Parameters<typeof MetricViewPicker>[0]> = {}, list = views) =>
  wrap(createElement(MetricViewPicker, { views: list, rows, favorites: [], opened: null, onOpen: () => {}, onFavorite: () => {}, metricCount: rows.length, ...props }))

describe('the picker bar', () => {
  it('sits above the dashboard, full width, with the open view header below it and no column or grid', () => {
    const html = table({ selectedView: 'pay' })
    expect(html.indexOf('metric-view-picker')).toBeGreaterThan(-1)
    expect(html.indexOf('metric-view-picker')).toBeLessThan(html.indexOf('metrics-view-header'))
    expect(html.indexOf('metrics-view-header')).toBeLessThan(html.indexOf('metrics-table'))
    expect(html).toContain('data-testid="metrics-view-star"')
    expect(html).not.toContain('data-layout=')
    expect(html).not.toContain('metric-view-card')
    expect(html).not.toContain('metric-views-only-favorites')
  })

  it('shows All metrics, or the open view and its group, on the trigger', () => {
    expect(table()).toMatch(/metric-view-trigger[^>]*>.*All metrics/)
    const open = table({ selectedView: 'pay' })
    expect(open).toMatch(/metric-view-trigger[^>]*>.*Payments flow.*Payments/)
  })

  it('has no picker without views', () => {
    expect(table({}, file({ views: [] }))).not.toContain('metric-view-picker')
  })
})

describe('the quick chips', () => {
  it('are the favorite views in the order they were starred, the open one highlighted', () => {
    const html = table({ favoriteViews: ['ret', 'pay'], selectedView: 'pay' })
    expect(chipIds(html)).toEqual(['ret', 'pay'])
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="metric-view-chip" data-view="pay"/)
    expect(table()).not.toContain('metric-view-chips')
  })

  it('fold the overflow into +N and keep the open view among the shown ones', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `v${i}` }))
    expect(quickChips(many, null)).toEqual({ shown: many.slice(0, VIEW_CHIPS_MAX), hidden: 3 })
    const withActive = quickChips(many, 'v6')
    expect(withActive.shown.map((x) => x.id)).toEqual(['v0', 'v1', 'v2', 'v6'])
    expect(withActive.hidden).toBe(3)
    expect(quickChips(many.slice(0, 2), 'v1')).toEqual({ shown: many.slice(0, 2), hidden: 0 })
    const html = menu({ favorites: many.map((x) => x.id) }, many.map((x) => v(x.id, `View ${x.id}`)))
    expect(html).toContain('data-testid="metric-view-more"')
    expect(html).toContain('3 more favorite views')
  })
})

describe('the menu content', () => {
  const open = (props: Partial<Parameters<typeof MetricViewMenu>[0]> = {}, list = views) =>
    wrap(createElement(MetricViewMenu, { views: list, rows, favorites: [], opened: null, onChoose: () => {}, onFavorite: () => {}, metricCount: rows.length, query: '', onQuery: () => {}, ...props }))

  it('lists All metrics, the starred views under Favorites, then the groups, ungrouped last as Other', () => {
    const html = open({ favorites: ['ret'] })
    expect(rowIds(html)).toEqual(['ret', 'onb', 'chk', 'pay', 'alone', 'misc'])
    expect(html.indexOf('metric-view-all')).toBeLessThan(html.indexOf('metric-view-favorites'))
    expect(html.indexOf('metric-view-favorites')).toBeLessThan(html.indexOf('>Growth<'))
    expect(html.indexOf('>Payments<')).toBeLessThan(html.indexOf('>Other<'))
  })

  it('gives every row a star with its own label and the lights as small pills', () => {
    const html = open({ favorites: ['ret'] })
    expect(html).toContain('aria-label="Add Onboarding to Favorites"')
    expect(html).toContain('aria-label="Remove Retention from Favorites"')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('metric-view-count-good')
    expect(html).toContain('title="1 on track"')
  })

  it('has a search box only from more than 6 views', () => {
    expect(open()).not.toContain('metric-view-search')
    const many = Array.from({ length: VIEW_SEARCH_FROM }, (_, i) => v(`v${i}`, `View ${i}`))
    expect(open({}, many)).toContain('data-testid="metric-view-search"')
  })
})

describe('the demo file', () => {
  it('is valid, with at least 4 views in 2 groups, one without a group, and views that carry the group', () => {
    const r = parseMetricsDocument(DEMO_METRICS_DOCUMENT)
    expect(r.ok).toBe(true)
    const list = viewsOf(DEMO_METRICS_DOCUMENT)
    expect(list.length).toBeGreaterThanOrEqual(4)
    expect(new Set(list.flatMap((x) => (x.group ? [x.group] : []))).size).toBeGreaterThanOrEqual(2)
    expect(list.some((x) => !x.group)).toBe(true)
    expect(list.length).toBeGreaterThanOrEqual(VIEW_SEARCH_FROM)
  })
})

describe('copy', () => {
  it('has every view list string in English and Spanish with the same placeholders', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('metrics.views.'))
    expect(keys.length).toBeGreaterThan(15)
    for (const k of keys) {
      expect(es, k).toHaveProperty(k)
      const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
      expect(holes((es as Record<string, string>)[k]!), k).toEqual(holes((en as Record<string, string>)[k]!))
    }
  })
})
