import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MetricRow, MetricsView, MetricViewInfo, PersonLookup, PersonLookupSource } from '../src/shared/metrics-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { MetricCellDetail } from '../src/renderer/screens/health/MetricCellDetail'
import { MetricsTable, viewPref } from '../src/renderer/screens/health/MetricsPanel'
import { PeopleResults } from '../src/renderer/screens/health/PeoplePanel'
import { linkHost, metricsOfView, metricTypeTag, personIdNote, pickMetricView } from '../src/renderer/lib/metricsViews'
import { takeFlowMapRequest, requestFlowMap } from '../src/renderer/lib/flowMapFocus'
import { DEFAULT_PREFS, parsePrefs } from '../src/renderer/lib/prefs'
import { en } from '../src/renderer/i18n/en'
import { es } from '../src/renderer/i18n/es'

const row = (id: string, over: Partial<MetricRow> = {}): MetricRow => ({ id, label: `Metric ${id}`, kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: [], ...over })
const rows = [row('a'), row('b'), row('c', { type: 'mixpanel.report' })]
const views: MetricViewInfo[] = [
  { id: 'flow', label: 'Sign-up flow', description: 'What a new customer meets.', link: 'https://dashboards.example.com/flow', metrics: ['c', 'a', 'gone'], logs: [{ id: 'l1', label: 'Backend errors' }], flowMap: 'checkout' },
  { id: 'other', label: 'Other', metrics: ['b'], logs: [] }
]
const view = (over: Partial<MetricsView> = {}): MetricsView => ({ enabled: true, demo: false, hasDocument: true, metrics: rows, views, ...over })
const wrap = (node: React.ReactElement) => renderToStaticMarkup(createElement(TooltipProvider, null, node))
const table = (props: Partial<Parameters<typeof MetricsTable>[0]> = {}, v = view()) => wrap(createElement(MetricsTable, { view: v, profileId: 'acme', layout: 'list', ...props }))
const ids = (html: string) => [...html.matchAll(/data-testid="metrics-row" data-metric="([^"]+)"/g)].map((m) => m[1])

describe('metric views', () => {
  it('keeps the view order and skips ids the file no longer has', () => {
    expect(metricsOfView(rows, views[0]).map((m) => m.id)).toEqual(['c', 'a'])
    expect(metricsOfView(rows, undefined).map((m) => m.id)).toEqual(['a', 'b', 'c'])
    expect(pickMetricView(views, 'other')?.label).toBe('Other')
    expect(pickMetricView(views, 'missing')).toBeUndefined()
    expect(pickMetricView(undefined, 'flow')).toBeUndefined()
  })

  it('shows the selector only when the file has views, with All metrics first', () => {
    const html = table({ onView: () => {} })
    expect(html).toContain('data-testid="metric-view-picker"')
    expect(html).not.toContain('metrics-view-switch')
    expect(html).toContain('metric-view-trigger')
    expect(html).toContain('All metrics')
    expect(ids(html)).toEqual(['a', 'b', 'c'])
    expect(table({ onView: () => {} }, view({ views: undefined }))).not.toContain('metric-view-picker')
    expect(table({}, view())).not.toContain('metric-view-picker')
  })

  it('a chosen view shows its metrics in order with its description, link host, flow map button and logs', () => {
    const html = table({ onView: () => {}, selectedView: 'flow', onOpenFlowMap: () => {} })
    expect(ids(html)).toEqual(['c', 'a'])
    expect(html).toContain('What a new customer meets.')
    expect(html).toContain('Open in dashboards.example.com')
    expect(html).toContain('data-testid="metrics-view-flowmap"')
    expect(html).toContain('Logs: Backend errors')
    expect(html).toContain('>2 metrics<')
  })

  it('an unknown remembered view falls back to all metrics, and a view without flow map or link has neither button', () => {
    expect(ids(table({ onView: () => {}, selectedView: 'deleted' }))).toEqual(['a', 'b', 'c'])
    const html = table({ onView: () => {}, selectedView: 'other', onOpenFlowMap: () => {} })
    expect(ids(html)).toEqual(['b'])
    expect(html).not.toContain('metrics-view-flowmap')
    expect(html).not.toContain('metrics-view-link')
  })

  it('remembers the chosen view per profile and forgets a bad value', () => {
    const saved = viewPref({}, 'acme', 'flow')
    expect(saved).toEqual({ acme: 'flow' })
    expect(viewPref(saved, 'other-profile', 'x')).toEqual({ acme: 'flow', 'other-profile': 'x' })
    expect(viewPref(saved, 'acme', undefined)).toEqual({})
    expect(parsePrefs(JSON.stringify({ metricsView: { acme: 'flow', bad: 3, empty: '' } })).metricsView).toEqual({ acme: 'flow' })
    expect(parsePrefs(JSON.stringify({ metricsView: ['x'] })).metricsView).toEqual({})
    expect(DEFAULT_PREFS.metricsView).toEqual({})
  })

  it('a flow map request is taken once', () => {
    expect(takeFlowMapRequest()).toBeNull()
    requestFlowMap('checkout')
    expect(takeFlowMapRequest()).toBe('checkout')
    expect(takeFlowMapRequest()).toBeNull()
  })

  it('names the host of a link', () => {
    expect(linkHost('https://dashboards.example.com/a/b?x=1')).toBe('dashboards.example.com')
    expect(linkHost('not a url')).toBe('not a url')
  })
})

describe('report tag', () => {
  it('tags a mixpanel.report metric in the list and in its open cell, and no other', () => {
    expect(metricTypeTag(row('x', { type: 'mixpanel.report' }))).toBe('metrics.tag.report')
    expect(metricTypeTag(row('x'))).toBeNull()
    expect(table().match(/data-testid="metric-type-tag"/g)).toHaveLength(1)
    const detail = (r: MetricRow) => wrap(createElement(MetricCellDetail, { row: r, profileId: 'acme', today: '2026-03-20', rows, onCollapse: () => {}, menu: null }))
    expect(detail(rows[2]!)).toContain('>report<')
    expect(detail(rows[0]!)).not.toContain('metric-type-tag')
  })
})

describe('People id notes', () => {
  const src = (over: Partial<PersonLookupSource> = {}): PersonLookupSource => ({ id: 'users:profile:acme-campaigns', label: 'Campaign profile', kind: 'profile', provider: 'moengage', count: 0, ...over })
  const lookup = (sources: PersonLookupSource[]): PersonLookup => ({ personId: 'user-1001', days: 7, fromMs: 0, toMs: 1, readAt: Date.now(), sources, events: [] })
  const html = (sources: PersonLookupSource[]) => wrap(createElement(PeopleResults, { lookup: lookup(sources), only: null, onOnly: () => {} }))

  it('folds the notes into one short line, with where the id came from or why there was none in its tooltip, without ever showing the id', () => {
    const found = html([src({ idFound: { property: 'customer_id', from: 'profile' } })])
    expect(found).toContain('Looked up in Campaign profile by the id found in Mixpanel.')
    expect(found).toContain('title="Campaign profile: id from profile (customer_id)"')
    expect(html([src({ idFound: { property: 'customer_id', from: 'event', event: 'Signed Up' } })])).toContain('id from event Signed Up (customer_id)')
    expect(html([src({ noId: { property: 'customer_id', reason: 'missing' } })])).toContain('Looked up in Campaign profile with the id as typed: Mixpanel had no customer_id for it.')
    expect(html([src({ noId: { property: 'customer_id', reason: 'profileUnread' } })])).toContain('customer_id not in the events and the Mixpanel profile could not be read')
    expect(html([src({ noId: { property: 'customer_id', reason: 'unread' } })])).toContain('Mixpanel could not be read, so customer_id is unknown')
    expect(html([src(), src({ id: 'b', label: 'Backend', noId: { property: 'customer_id', reason: 'missing' } })]).match(/data-testid="people-id-notes"/g)).toHaveLength(1)
    expect(html([src()])).not.toContain('people-id-notes')
    expect(personIdNote(src())).toBeNull()
  })

  it('hides the id line when the lookup found events', () => {
    const withEvents: PersonLookup = { ...lookup([src({ noId: { property: 'customer_id', reason: 'missing' } })]), events: [{ at: 1, source: 'users:profile:acme-campaigns', title: 'App Open' }] }
    expect(wrap(createElement(PeopleResults, { lookup: withEvents, only: null, onOnly: () => {} }))).not.toContain('people-id-notes')
  })

  it('has the same notes in Spanish', () => {
    const note = personIdNote(src({ noId: { property: 'customer_id', reason: 'unread' } }))!
    expect(es[note.key]).toContain('{property}')
    expect(en[note.key]).toContain('{property}')
  })
})
