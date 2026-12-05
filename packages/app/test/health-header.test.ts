import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Tabs as RTabs } from 'radix-ui'
import { describe, expect, it } from 'vitest'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { PageHeader } from '../src/renderer/components/molecules'
import { healthHeaderStatus, type HealthHeaderSources } from '../src/renderer/lib/healthHeader'
import { HealthRefresh, HealthStatus } from '../src/renderer/screens/health/HealthHeader'
import { HealthTabs } from '../src/renderer/screens/health/HealthTabs'

describe('the Health header: one status and Refresh for the open tab', () => {
  const base: HealthHeaderSources = { tab: 'environments', healthDemo: false, healthUpdatedAt: 1000, hasEnvironments: true, alertsUpdatedAt: 2000 }

  it('speaks of the environments read on Environments, and refreshes it when there are environments', () => {
    expect(healthHeaderStatus(base)).toEqual({ demo: false, updated: { kind: 'updated', at: 1000 }, refresh: 'health' })
    expect(healthHeaderStatus({ ...base, hasEnvironments: false }).refresh).toBe('none')
    expect(healthHeaderStatus({ ...base, healthUpdatedAt: undefined }).updated).toBeUndefined()
  })

  it('on Alerts says when the rules last ran (not the environments read) and runs them again', () => {
    expect(healthHeaderStatus({ ...base, tab: 'alerts' })).toEqual({ demo: false, updated: { kind: 'checked', at: 2000 }, refresh: 'alerts' })
  })

  it('on Metrics speaks of the metrics read, with their demo badge, and refreshes them', () => {
    expect(healthHeaderStatus({ ...base, tab: 'metrics' })).toEqual({ demo: false, refresh: 'metrics' })
    expect(healthHeaderStatus({ ...base, tab: 'metrics', metricsDemo: true, metricsUpdatedAt: 3000 })).toEqual({ demo: true, updated: { kind: 'updated', at: 3000 }, refresh: 'metrics' })
  })

  it('on People shows no age and keeps the button room empty: each search reads live', () => {
    expect(healthHeaderStatus({ ...base, tab: 'people', healthDemo: true })).toEqual({ demo: true, refresh: 'none' })
  })
})

describe('the Health tabs as the page title', () => {
  const render = (tab: string, openAlerts = 0) =>
    renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(RTabs.Root, { value: tab }, createElement(PageHeader, { title: 'Health', titleSlot: createElement(HealthTabs, { openAlerts }), status: 'Updated now', refresh: createElement('button', null, 'Refresh') }))
      )
    )

  it('keeps the name as a hidden heading, and the four tabs in the title row with the cluster at their right', () => {
    const html = render('metrics', 3)
    expect(html).toContain('<h1 class="sr-only">Health</h1>')
    expect(html).toMatch(/role="tablist"[^>]*aria-label="Health sections"/)
    expect(html.match(/role="tab"/g)).toHaveLength(4)
    expect([...html.matchAll(/data-testid="health-tab-(\w+)"/g)].map((m) => m[1])).toEqual(['environments', 'alerts', 'metrics', 'people'])
    // The cluster comes after the tabs, in the same row (one rule under both).
    expect(html.indexOf('data-page-actions')).toBeGreaterThan(html.indexOf('health-tab-people'))
    expect(html).not.toContain('<p class="mt-0.5')
  })

  it('marks the open tab, a little larger than other tabs, with the bold width kept so nothing moves', () => {
    const html = render('metrics')
    expect(html).toMatch(/aria-selected="true"[^>]*data-state="active"[^>]*data-testid="health-tab-metrics"/)
    expect(html).toMatch(/aria-selected="false"[^>]*data-testid="health-tab-environments"/)
    expect(html).toContain('text-lg')
    // Each label is drawn twice: the shown one and an invisible bold copy that holds the width.
    expect(html.match(/aria-hidden="true" class="invisible col-start-1 row-start-1 h-0 font-semibold"/g)).toHaveLength(4)
    // Its own bottom rule would double the header's.
    expect(html).not.toMatch(/role="tablist"[^>]*class="[^"]*border-b/)
  })

  it('counts the open alerts on the Alerts tab, and shows nothing there without them', () => {
    expect(render('environments', 15)).toMatch(/data-testid="health-tab-alerts"[\s\S]*?>15</)
    const none = render('environments', 0)
    const alerts = none.slice(none.indexOf('health-tab-alerts'), none.indexOf('health-tab-metrics'))
    expect(alerts).not.toMatch(/>\d+</)
  })
})

describe('the Health header cluster: the same slots on every tab, so nothing in it moves', () => {
  const sources: HealthHeaderSources = { tab: 'environments', healthDemo: true, healthUpdatedAt: 1000, hasEnvironments: true, alertsUpdatedAt: 2000 }
  const cluster = (tab: HealthHeaderSources['tab'], extra: Partial<HealthHeaderSources> = {}) => {
    const status = healthHeaderStatus({ ...sources, ...extra, tab })
    const html = renderToStaticMarkup(
      createElement(TooltipProvider, null, createElement(PageHeader, { title: 'Health', titleSlot: 'tabs', status: createElement(HealthStatus, { status, now: 5000 }), refresh: createElement(HealthRefresh, { status, busy: false }) }))
    )
    return html.slice(html.indexOf('data-page-actions'))
  }
  // The markup without its words, and without what only says whether Refresh can be pressed.
  const slots = (html: string) => html.replace(/>[^<]*</g, '><').replace(/ (disabled|aria-hidden|tabindex)="[^"]*"/g, '').replace(/ ?invisible/g, '')

  it('draws the badge, an age slot of fixed width and Refresh on all four tabs, an empty age on People and before Metrics is read', () => {
    const shapes = (['environments', 'alerts', 'metrics', 'people'] as const).map((tab) => slots(cluster(tab)))
    expect(new Set(shapes).size).toBe(1)
    expect(slots(cluster('metrics', { metricsUpdatedAt: 4000 }))).toBe(shapes[0])
    const people = cluster('people')
    expect(people).toMatch(/class="hidden w-44 truncate text-right whitespace-nowrap xl:inline-block" data-testid="health-updated"><\/span>/)
    expect(cluster('metrics')).toMatch(/data-testid="health-updated"><\/span>/)
    expect(cluster('alerts')).toMatch(/data-testid="health-updated">Checked /)
    expect(cluster('environments')).toMatch(/data-testid="health-updated">Updated /)
  })

  it('keeps People\'s Refresh room, invisible and out of the Tab order', () => {
    const button = cluster('people').match(/<button[^>]*data-testid="health-refresh"/)?.[0] ?? ''
    for (const part of ['disabled=""', 'aria-hidden="true"', 'tabindex="-1"', ' invisible"']) expect(button).toContain(part)
    expect(cluster('environments')).not.toContain('invisible')
  })
})
