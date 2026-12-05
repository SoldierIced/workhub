import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { MetricRow, MetricsView } from '../src/shared/metrics-api'
import { en } from '../src/renderer/i18n/en'
import { es } from '../src/renderer/i18n/es'
import { translate, type MessageKey } from '../src/renderer/i18n/translate'
import { ToastProvider } from '../src/renderer/components/molecules'
import { I18nProvider } from '../src/renderer/i18n/I18nProvider'
import { groupBySource, metricSourceOfType, SOURCE_PROVIDER } from '../src/renderer/screens/settings/health-sources'
import { HEALTH_PAGE_GROUP, HEALTH_PAGE_LABEL, HEALTH_PAGES, healthPageOfGroup, issueTarget, LEGACY_TABS, settingsTarget, type SettingsSectionId } from '../src/renderer/screens/settings/sections'
import { entryBreadcrumb, hitKey, searchSettings, SETTINGS_INDEX, type SettingsIndexEntry } from '../src/renderer/screens/settings/settings-index'
import { SourcePage } from '../src/renderer/screens/settings/HealthPages'
import { SettingsNav } from '../src/renderer/screens/settings/SettingsNav'
import { TooltipProvider } from '../src/renderer/components/atoms'

const row = (id: string, type: string, extra: Partial<MetricRow> = {}): MetricRow => ({ id, label: id, kind: 'count', direction: 'downIsBad', type, days: [], ...extra })

const view = (): MetricsView => ({
  enabled: true,
  demo: false,
  hasDocument: true,
  metrics: [
    row('signups', 'mixpanel.event', { connectionId: 'acme-mp' }),
    row('checkout', 'mixpanel.funnel', { connectionId: 'gone', error: { code: 'noConnection' } }),
    row('delivered', 'moengage.campaign', { connectionId: 'acme-mo' }),
    row('errors', 'elastic.count', { connectionId: 'acme-es' }),
    row('conversion', 'ratio', { kind: 'rate' })
  ],
  logSources: [{ id: 'api-errors', label: 'API errors' }],
  personSources: [
    { id: 'users:mixpanel.user:acme-mp', label: 'Mixpanel people', kind: 'events', provider: 'mixpanel' },
    { id: 'users:moengage.user:acme-mo', label: 'MoEngage people', kind: 'profile', provider: 'moengage' },
    { id: 'logs:api-errors', label: 'API errors', kind: 'logs', provider: 'elastic-apm' }
  ]
})

describe('Health pages', () => {
  it('has General, one page per metric source and the metrics file, each with its own anchor', () => {
    expect([...HEALTH_PAGES]).toEqual(['general', 'elastic', 'mixpanel', 'moengage', 'file'])
    expect(new Set(HEALTH_PAGES.map((p) => HEALTH_PAGE_GROUP[p])).size).toBe(HEALTH_PAGES.length)
    // General keeps the anchor the whole Health row always had.
    expect(HEALTH_PAGE_GROUP.general).toBe('health')
    for (const page of HEALTH_PAGES) {
      expect(healthPageOfGroup(HEALTH_PAGE_GROUP[page])).toBe(page)
      expect(en[HEALTH_PAGE_LABEL[page]], page).toBeTruthy()
      expect(es[HEALTH_PAGE_LABEL[page]], page).toBeTruthy()
    }
    expect(healthPageOfGroup('plan')).toBeUndefined()
    expect(healthPageOfGroup(undefined)).toBeUndefined()
    // The group of the metrics file before the split.
    expect(healthPageOfGroup('metrics')).toBe('file')
  })

  it('opens a page by its legacy id, or by profile path and anchor', () => {
    for (const [tab, page] of [['healthElastic', 'elastic'], ['healthMixpanel', 'mixpanel'], ['healthMoengage', 'moengage'], ['healthFile', 'file']] as const) {
      expect(settingsTarget(tab)).toEqual({ section: 'profiles', profile: { tab: 'screens' }, group: HEALTH_PAGE_GROUP[page] })
      expect(LEGACY_TABS[tab]!.group).toBe(HEALTH_PAGE_GROUP[page])
    }
    expect(settingsTarget('profiles/acme/screens#health-mixpanel')).toEqual({ section: 'profiles', profile: { id: 'acme', tab: 'screens' }, group: 'health-mixpanel' })
    // An anchor that names a page opens the Screens tab, like one that names a screen.
    expect(settingsTarget('profiles/acme#health-moengage')).toEqual({ section: 'profiles', profile: { id: 'acme', tab: 'screens' }, group: 'health-moengage' })
    expect(settingsTarget('health')).toEqual({ section: 'profiles', profile: { tab: 'screens' }, group: 'health' })
  })

  it('sends a Health connection problem to the Elastic page', () => {
    expect(issueTarget({ tab: 'health', id: 'es-acme' })).toEqual({ section: 'profiles', profile: { tab: 'screens' }, group: 'health-elastic' })
  })
})

describe('Metrics by source', () => {
  it('names the source of each query type; a ratio has none', () => {
    expect(metricSourceOfType('mixpanel.event')).toBe('mixpanel')
    expect(metricSourceOfType('mixpanel.funnel')).toBe('mixpanel')
    expect(metricSourceOfType('mixpanel.report')).toBe('mixpanel')
    expect(metricSourceOfType('moengage.campaign')).toBe('moengage')
    expect(metricSourceOfType('elastic.count')).toBe('elastic')
    expect(metricSourceOfType('ratio')).toBeNull()
    expect(SOURCE_PROVIDER).toEqual({ elastic: 'elastic-apm', mixpanel: 'mixpanel', moengage: 'moengage' })
  })

  it('groups the metrics, log sources and people sources of the file by source, keeping each row as it is', () => {
    const v = view()
    const { sources, ratios } = groupBySource(v)
    expect(sources.mixpanel.metrics.map((m) => m.id)).toEqual(['signups', 'checkout'])
    // The row keeps its error: the page shows the same message the table always did.
    expect(sources.mixpanel.metrics[1]!.error).toEqual({ code: 'noConnection' })
    expect(sources.moengage.metrics.map((m) => m.id)).toEqual(['delivered'])
    expect(sources.elastic.metrics.map((m) => m.id)).toEqual(['errors'])
    expect(ratios.map((m) => m.id)).toEqual(['conversion'])
    expect(sources.elastic.logs).toEqual([{ id: 'api-errors', label: 'API errors' }])
    expect(sources.mixpanel.users.map((u) => u.label)).toEqual(['Mixpanel people'])
    expect(sources.moengage.users.map((u) => u.label)).toEqual(['MoEngage people'])
    // A log source with a userField is a person source too, but it is listed with the logs only.
    expect(sources.elastic.users).toEqual([])
    // Every metric lands in exactly one place.
    const all = [...sources.mixpanel.metrics, ...sources.moengage.metrics, ...sources.elastic.metrics, ...ratios]
    expect(all.length).toBe(v.metrics.length)
  })

  it('handles a file not read yet', () => {
    const { sources, ratios } = groupBySource(null)
    expect(ratios).toEqual([])
    for (const s of Object.values(sources)) expect(s).toEqual({ metrics: [], logs: [], users: [] })
  })
})

describe('Health pages in the Settings search', () => {
  const t = (key: MessageKey) => translate('en', key)
  const groupLabel = (g: string) => g
  const find = (query: string) => searchSettings(SETTINGS_INDEX, query, { t, groupLabel })

  const landing = (entry: SettingsIndexEntry) => entry.healthPage
  it('puts every Health row on a page, and only Health rows have one', () => {
    for (const e of SETTINGS_INDEX) {
      if (e.healthPage) expect(e.screen, e.label).toBe('health')
      if (e.screen === 'health') expect(e.healthPage, e.label).toBeTruthy()
    }
  })

  it('finds the rows that moved, each on its new page', () => {
    expect(landing(find('Elasticsearch URL')[0]!.entry)).toBe('elastic')
    expect(landing(find('Refresh every')[0]!.entry) ?? landing(find('refresh')[0]!.entry)).toBe('general')
    expect(landing(find('Import file')[0]!.entry)).toBe('file')
    expect(landing(find('Paste')[0]!.entry)).toBe('file')
    expect(find('quiet hours').some((h) => landing(h.entry) === 'general')).toBe(true)
  })

  it('finds each source page by its name, with its page in the breadcrumb', () => {
    for (const [query, page] of [['mixpanel', 'mixpanel'], ['moengage', 'moengage'], ['elastic (elk)', 'elastic']] as const) {
      const hit = find(query).find((h) => h.entry.healthPage === page)
      expect(hit, query).toBeTruthy()
    }
    const people = find('people sources')[0]!
    expect(people.entry.healthPage).toBe('mixpanel')
    expect(people.breadcrumb).toContain('Mixpanel')
    const add = find('Connect MoEngage').find((h) => h.entry.healthPage === 'moengage')
    expect(add).toBeTruthy()
  })

  it('finds them in Spanish too', () => {
    const hits = searchSettings(SETTINGS_INDEX, 'archivo de metricas', { t: (k) => translate('es', k), groupLabel })
    expect(hits.some((h) => h.entry.healthPage === 'file')).toBe(true)
  })

  it('tells the same label on two pages apart', () => {
    const a: SettingsIndexEntry = { section: 'profiles', tab: 'screens', screen: 'health', healthPage: 'general', label: 'module.health' }
    const b = { ...a, healthPage: 'file' as const }
    expect(hitKey(a)).not.toBe(hitKey(b))
    expect(entryBreadcrumb(b, { t, groupLabel })).toContain('Metrics file')
  })
})

describe('Settings navigation: Health', () => {
  const nav = (props: { page: (typeof HEALTH_PAGES)[number] | null; tab: 'screens' | 'folders'; screen?: 'health' | 'slack' | null }) =>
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
            profiles: [{ id: 'acme', name: 'Acme', modules: {}, connections: {}, accountIds: [] } as never],
            activeProfileId: 'acme',
            openProfileId: 'acme',
            onProfile: () => undefined,
            openProfileTab: props.tab,
            currentScreen: props.screen === undefined ? (props.page ? 'health' : null) : props.screen,
            healthPage: props.page,
            onHealthPage: () => undefined,
            query: '',
            onQuery: () => undefined,
            onSearchKey: () => undefined,
            searchRef: { current: null },
            groupLabel: (g) => g
          })
        )
      )
    )

  it('lists Health under Screens of the open profile, closed by default', () => {
    const html = nav({ page: null, tab: 'screens' })
    expect(html).toContain('data-testid="settings-nav-health-toggle"')
    expect(html).toMatch(/aria-expanded="false"[^>]*data-testid="settings-nav-health-toggle"/)
    expect(html).not.toContain('settings-nav-health-mixpanel')
  })

  it('expands into its five pages and marks the current one', () => {
    const html = nav({ page: 'mixpanel', tab: 'screens' })
    for (const page of HEALTH_PAGES) expect(html).toContain(`data-testid="settings-nav-health-${page}"`)
    expect(html).toMatch(/aria-current="page"[^>]*data-testid="settings-nav-health-mixpanel"/)
    expect(html).toMatch(/aria-expanded="true"[^>]*data-testid="settings-nav-health-toggle"/)
  })

  it('marks no page of Health while another page or another screen is the current one', () => {
    expect(nav({ page: 'general', tab: 'folders' })).not.toMatch(/aria-current="page"[^>]*data-testid="settings-nav-health-/)
    const slack = nav({ page: 'general', tab: 'screens', screen: 'slack' })
    expect(slack).not.toMatch(/aria-current="page"[^>]*data-testid="settings-nav-health-/)
    expect(slack).toMatch(/aria-current="page"[^>]*data-testid="settings-nav-screen-slack"/)
  })
})

describe('A source page', () => {
  const profile = { id: 'acme', name: 'Acme', modules: { health: true }, connections: {}, accountIds: [] } as never
  const page = (source: 'mixpanel' | 'elastic', v: MetricsView | null, error?: string, p = profile) => {
    const content = groupBySource(v).sources[source]
    return renderToStaticMarkup(
      createElement(
        I18nProvider,
        null,
        createElement(
          ToastProvider,
          { label: 'n', children: null },
          createElement(SourcePage, { source, profile: p, content, view: v, error, connections: createElement('div', { 'data-testid': 'connections-slot' }) })
        )
      )
    )
  }

  it('shows the connections first, then the metrics of that source, then how to add more', () => {
    const html = page('mixpanel', view())
    expect(html.indexOf('connections-slot')).toBeGreaterThan(-1)
    expect(html.indexOf('connections-slot')).toBeLessThan(html.indexOf('metrics-list'))
    expect(html.indexOf('metrics-list')).toBeLessThan(html.indexOf('source-add-hint'))
    // Only the Mixpanel metrics, never another source's or a ratio.
    expect(html).toContain('signups')
    expect(html).toContain('checkout')
    expect(html).not.toContain('delivered')
    expect(html).not.toContain('conversion')
    expect(html).toContain('data-testid="source-users"')
    expect(html).not.toContain('data-testid="source-logs"')
  })

  it('keeps the error of a row, as the metrics table words it', () => {
    const html = page('mixpanel', view())
    expect(html).toContain(en['metrics.error.noConnection'])
  })

  it('lists the log sources on the Elastic page', () => {
    const html = page('elastic', view())
    expect(html).toContain('data-testid="source-logs"')
    expect(html).toContain('api-errors')
    expect(html).toContain('errors')
    expect(html).not.toContain('data-testid="source-users"')
  })

  it('says so when the source has no metric, the file is missing or cannot be read', () => {
    const none = { ...view(), metrics: [row('r', 'ratio')], personSources: [] }
    expect(page('mixpanel', none)).toContain('data-testid="source-metrics-empty"')
    expect(page('mixpanel', { ...view(), hasDocument: false, metrics: [] })).toContain(en['healthPages.noFile'])
    expect(page('mixpanel', null, 'boom')).toContain('boom')
    expect(page('mixpanel', null)).toContain(en['metrics.settings.loading'])
  })

  it('warns that metrics are read only while Health is on', () => {
    const off = { id: 'acme', name: 'Acme', modules: { health: false }, connections: {}, accountIds: [] } as never
    expect(page('mixpanel', view(), undefined, off)).toContain('data-testid="metrics-needs-health"')
    expect(page('mixpanel', view())).not.toContain('data-testid="metrics-needs-health"')
  })
})
