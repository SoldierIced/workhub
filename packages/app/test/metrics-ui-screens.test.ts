import { createElement, createRef } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_MODULES, type Profile } from '@workhub/core'
import { METRIC_ERROR_CODES, type MetricRow, type MetricsView } from '../src/shared/metrics-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { MetricsTable } from '../src/renderer/screens/health/MetricsPanel'
import { MetricCell } from '../src/renderer/screens/health/MetricCell'
import { MetricLabel } from '../src/renderer/screens/health/MetricCard'
import { MetricCellDetail } from '../src/renderer/screens/health/MetricCellDetail'
import { MetricSheetPanel } from '../src/renderer/screens/health/MetricSheet'
import type { MetricAlert } from '@workhub/core'
import { MetricConnectionIds, MetricsFileSettings, MetricsListTable } from '../src/renderer/screens/settings/MetricsFileSettings'
import { METRICS_EXAMPLE } from '../src/renderer/lib/metricsFile'
import { en } from '../src/renderer/i18n/en'

const days = (values: number[]) => values.map((value, i) => ({ day: `2026-01-${String(i + 1).padStart(2, '0')}`, value }))
const row = (over: Partial<MetricRow> = {}): MetricRow => ({
  id: 'checkout.completed',
  label: 'Checkout completed',
  kind: 'count',
  direction: 'downIsBad',
  type: 'mixpanel.event',
  connectionId: 'acme-analytics',
  connectionName: 'Acme analytics',
  provider: 'mixpanel',
  today: 1204,
  yesterday: 31567,
  days: days([10, 20, 30, 25, 40]),
  fetchedAt: Date.now() - 5 * 60_000,
  ...over
})
const view = (over: Partial<MetricsView> = {}): MetricsView => ({ enabled: true, demo: false, hasDocument: true, metrics: [row()], updatedAt: Date.now() - 60_000, ...over })
const render = (v: MetricsView, props: Partial<Parameters<typeof MetricsTable>[0]> = {}) => renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricsTable, { view: v, profileId: 'acme', ...props })))

describe('Health → Metrics tab', () => {
  it('lists each metric with its label, source, today so far, yesterday, a 14-day sparkline and when it was read', () => {
    const html = render(view())
    expect(html).toContain('Checkout completed')
    expect(html).toContain('checkout.completed')
    expect(html).toContain('Acme analytics')
    expect(html).toContain('Mixpanel')
    expect(html).toContain('Today (so far)')
    expect(html).toMatch(/data-testid="metrics-today">1,204</)
    expect(html).toMatch(/data-testid="metrics-yesterday">31,567</)
    expect(html).toContain('aria-label="Last 14 days of Checkout completed"')
    expect(html).toContain('Read 5 minutes ago')
    expect(html).toContain('1 metric')
  })

  it('shows a rate as a percentage and a missing day as a dash', () => {
    const html = render(view({ metrics: [row({ kind: 'rate', type: 'mixpanel.funnel', today: 12.34, yesterday: undefined, days: [] })] }))
    expect(html).toMatch(/data-testid="metrics-today">12\.3 %</)
    expect(html).toMatch(/data-testid="metrics-yesterday">–</)
    expect(html).not.toContain('aria-label="Last 14 days')
  })

  it('says a ratio has no connection, and a metric never read', () => {
    const html = render(view({ metrics: [row({ type: 'ratio', connectionId: undefined, connectionName: undefined, provider: undefined, fetchedAt: undefined })] }))
    expect(html).toContain('ratio')
    expect(html).toContain('Never read')
    // Never read is not "Read": the status stays empty until a read happened.
    expect(html).not.toMatch(/data-testid="metrics-status"[^>]*>(<[^>]+>)*Read</)
    expect(render(view())).toMatch(/>Read</)
  })

  it('translates the error code, keeps the source\'s own words in a tooltip and keeps the stored values on screen', () => {
    const html = render(view({ metrics: [row({ error: { code: 'auth', detail: 'HTTP 401 from the source' } })] }))
    expect(html).toContain('The source refused the credentials.')
    expect(html).toContain('title="HTTP 401 from the source"')
    expect(html).toMatch(/data-testid="metrics-today">1,204</)
  })

  it('has a text for every error code, both stale reasons and the ratio warning', () => {
    for (const code of METRIC_ERROR_CODES) expect(render(view({ metrics: [row({ error: { code } })] }))).toContain(en[`metrics.error.${code}`].replace(/'/g, '&#x27;'))
    expect(render(view({ metrics: [row({ stale: 'budget' })] }))).toContain('hourly query budget ran out')
    expect(render(view({ metrics: [row({ stale: 'backoff' })] }))).toContain('waiting before it tries again')
    expect(render(view({ metrics: [row({ kind: 'rate', type: 'ratio', warning: 'ratioOver100' })] }))).toContain('passed 100 %')
    expect(render(view())).not.toContain('metrics-error')
  })

  it('leaves the demo badge, the age of the read and Refresh to the screen header (one row of its own)', () => {
    const html = render(view({ demo: true, updatedAt: Date.now() }), { layout: 'cards', onLayout: () => {} })
    expect(html).not.toContain('Demo data')
    expect(html).not.toContain('metrics-updated')
    expect(html).not.toContain('>Refresh<')
    // The intro takes its own line when narrow (a basis), and the count and Cards / List stay together at the right.
    const toolbar = html.slice(html.indexOf('data-testid="metrics-toolbar"'), html.indexOf('data-testid="metrics-all"'))
    expect(toolbar).toMatch(/<p class="[^"]*\bbasis-80\b/)
    expect(toolbar).toContain('data-testid="metrics-count"')
    expect(toolbar).toContain('role="radiogroup" aria-label="Layout" data-testid="metrics-layout"')
  })

  it('has a link button that names the metric', () => {
    const html = render(view({ metrics: [row({ link: 'https://example.com/board' })] }))
    expect(html).toContain('aria-label="Open the link of Checkout completed"')
    expect(render(view())).not.toContain('Open the link')
  })

  it('points to Settings when the profile has no metrics file', () => {
    const html = render(view({ hasDocument: false, metrics: [] }), { onOpenSettings: () => {} })
    expect(html).toContain('No metrics file')
    expect(html).toContain('Open Health settings')
    expect(html).not.toContain('metrics-table')
  })

  it('lists why a stored file cannot be used, and says when a file has no metrics', () => {
    expect(render(view({ documentErrors: ['version: 2 is newer than this Workhub reads'] }))).toContain('version: 2 is newer than this Workhub reads')
    expect(render(view({ metrics: [] }))).toContain('The metrics file has no metrics.')
  })
})

describe('Health → Metrics as cells', () => {
  // The stored days are 2026-01-01..05; on the 6th, yesterday is the 5th (40) and the typical day the mean of the four before (21.25).
  const NOW = new Date(2026, 0, 6, 12).getTime()
  const TODAY = '2026-01-06'
  const wrapped = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(TooltipProvider, null, el))
  const cell = (r: MetricRow, props: Partial<Parameters<typeof MetricCell>[0]> = {}) =>
    wrapped(createElement(MetricCell, { row: r, profileId: 'acme', today: TODAY, range: 'yesterday', chart: 'bars', open: false, onToggle: () => {}, ...props }))
  const detail = (r: MetricRow, props: Partial<Parameters<typeof MetricCellDetail>[0]> = {}) =>
    wrapped(createElement(MetricCellDetail, { row: r, profileId: 'acme', today: TODAY, rows: [r], now: NOW, ...props }))
  const alert = (over: Partial<MetricAlert> = {}): MetricAlert => ({ key: 'k', kind: 'drop', severity: 'medium', status: 'open', firstSeenDay: '2026-01-05', lastSeenDay: '2026-01-05', metric: 'metrics.checkout.completed', subject: 'checkout.completed', source: 'metrics', lastValue: 1, baseline: 2, history: [], ...over }) as MetricAlert

  it('says on the closed cell that its read fails, waits or needs a look, with the reason on hover', () => {
    const stored = { days: days([10, 20, 30, 25, 40]) }
    const failed = cell(row({ ...stored, error: { code: 'auth', detail: '401 from the source' } }))
    expect(failed).toMatch(/data-testid="metric-cell-problem" data-kind="error"/)
    expect(failed).toContain('401 from the source')
    // The stored number stays: the mark is what says it is not fresh.
    expect(failed).toMatch(/data-testid="metric-card-yesterday">40</)
    expect(cell(row({ ...stored, stale: 'budget' }))).toMatch(/data-testid="metric-cell-problem" data-kind="stale"/)
    expect(cell(row({ ...stored, warning: 'ratioOver100' }))).toMatch(/data-testid="metric-cell-problem" data-kind="warning"/)
    expect(cell(row(stored))).not.toContain('metric-cell-problem')
  })

  it('draws a line cell in runs, so a day without a value is a gap', () => {
    const gap = [...days([10, 20]), { day: '2026-01-04', value: 30 }, { day: '2026-01-05', value: 25 }]
    const html = cell(row({ days: gap }), { chart: 'line' })
    expect(html.match(/data-testid="metric-cell-run"/g)).toHaveLength(2)
  })

  it('leads with yesterday and how it moves against a typical day, in the color of good or bad for the metric', () => {
    const html = cell(row({ days: [...days([10, 20, 30, 25, 40]), { day: '2026-01-06', value: 7 }] }))
    expect(html).toMatch(/data-testid="metric-card-yesterday">40</)
    expect(html).toContain('+88 %')
    expect(html).toContain('typical 21.3')
    expect(html).toMatch(/data-testid="metric-card-change" data-tone="good"/)
    expect(html).toContain('lucide-arrow-up-right')
    // The same move on a metric where up is bad.
    const bad = cell(row({ direction: 'upIsBad' }))
    expect(bad).toMatch(/data-tone="bad"/)
    expect(bad).toContain('text-danger')
    expect(cell(row({ days: [{ day: '2026-01-05', value: 3 }] }))).toContain('Nothing to compare with yet')
  })

  it('has no border or shadow of its own, and keeps the handles of the card', () => {
    const html = cell(row())
    const root = html.match(/<article class="([^"]*)"[^>]*data-testid="metric-card" data-metric="checkout.completed"/)
    expect(root).not.toBeNull()
    expect(root![1]).toContain('rounded-md p-3')
    expect(root![1]).not.toMatch(/\bborder\b|shadow/)
  })

  it('keeps label, value, context and chart in one toggle button, with the actions beside it and never inside', () => {
    const html = cell(row(), { onAsk: () => {} })
    const start = html.indexOf('data-testid="metric-cell-toggle"')
    const button = html.slice(html.lastIndexOf('<button', start), html.indexOf('</button>', start))
    expect(button).toContain('aria-expanded="false"')
    expect(button).toContain('data-testid="metric-card-yesterday"')
    expect(button).toContain('data-testid="metric-cell-chart"')
    expect(button.slice(1)).not.toContain('<button')
    expect(html).toContain('data-testid="metric-cell-ask"')
    expect(html).toContain('aria-label="Ask Claude about Checkout completed"')
    expect(html).toContain('data-testid="metric-cell-menu"')
    expect(html).toContain('aria-label="More actions for Checkout completed"')
    expect(html).not.toContain('data-testid="metric-cell-handle"')
    expect(cell(row(), { drag: { dragging: false, side: null, onStart: () => {}, onEnd: () => {}, onOver: () => {}, onDrop: () => {} } })).toContain('data-testid="metric-cell-handle"')
    expect(cell(row())).not.toContain('metric-cell-ask')
  })

  it('draws the last 14 days in the chosen type: bars, a line with a dot, or an area', () => {
    const r = row({ days: [...days([10, 20, 30, 25, 40]), { day: '2026-01-06', value: 7 }] })
    const bars = cell(r)
    expect(bars.match(/data-testid="metric-cell-bar"/g)).toHaveLength(14)
    expect(bars).toContain('data-chart="bars"')
    const line = cell(r, { chart: 'line' })
    expect(line).toContain('data-testid="metric-cell-line"')
    expect(line).toContain('data-testid="metric-cell-dot"')
    expect(line).not.toContain('<polygon')
    const area = cell(r, { chart: 'area' })
    expect(area).toContain('<polygon')
    expect(area).toContain('data-chart="area"')
  })

  it('shows a dash for a metric never read, truncates a long label with its title and keeps the status', () => {
    const never = cell(row({ days: [], fetchedAt: undefined, today: undefined, yesterday: undefined }))
    expect(never).toMatch(/data-testid="metric-card-yesterday">–</)
    expect(never).toContain('Not enough data')
    const long = cell(row({ label: 'A very long metric name that cannot possibly fit in one narrow cell', description: 'What it counts' }))
    expect(long).toMatch(/class="[^"]*truncate[^"]*" title="A very long metric name that cannot possibly fit in one narrow cell · What it counts"/)
  })

  it('names the open alerts of the metric in its bottom row', () => {
    const two = cell(row(), { alerts: [alert(), alert({ key: 'k2' })] })
    expect(two).toContain('aria-label="2 open alerts"')
    expect(cell(row())).not.toContain('metric-card-alerts')
  })

  it('follows the Last 7 days switch with the week against the 7 days before', () => {
    const week = cell(row({ days: days([10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 20]) }), { today: '2026-01-15', range: 'week' })
    expect(week).toContain('week before 70')
    expect(week).toMatch(/data-testid="metric-card-yesterday">80</)
  })

  it('stays where it is when its metric is open in the sheet: marked with the accent edge, its button controls the detail', () => {
    const html = cell(row(), { open: true })
    expect(html).toMatch(/<article class="[^"]*\bp-3\b[^"]*bg-surface-raised ring-1 ring-accent ring-inset/)
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('aria-controls="metric-panel-checkout.completed"')
    // The detail is not under the card any more: it is in the sheet.
    expect(html).not.toContain('data-testid="metric-cell-detail"')
    expect(html).not.toContain('col-span-full')
    const closed = cell(row())
    expect(closed).not.toContain('ring-1 ring-accent ring-inset')
    expect(closed).not.toContain('aria-controls')
  })

  it('opens a metric in the side sheet: name, status and source as its title, Ask Claude and the menu, then the detail in one column', () => {
    const sheet = (r: MetricRow, props: Partial<Parameters<typeof MetricSheetPanel>[0]> = {}) =>
      wrapped(createElement(MetricSheetPanel, { row: r, profileId: 'acme', today: TODAY, rows: [r], chart: 'bars', panelId: 'metric-panel-checkout.completed', width: 640, onWidth: () => {}, onClose: () => {}, now: NOW, top: 48, ...props }))
    const html = sheet(row({ days: [...days([10, 20, 30, 25, 40]), { day: '2026-01-06', value: 7 }], description: 'Orders that reached the end' }), { onAsk: () => {} })
    expect(html).toContain('<aside aria-label="Metric Checkout completed"')
    expect(html).toContain('data-testid="metric-sheet"')
    expect(html).toMatch(/<h2 class="truncate text-text font-semibold"[^>]*>Checkout completed<\/h2>/)
    expect(html).toContain('aria-label="Rename Checkout completed"')
    expect(html).toContain('data-testid="source-badge"')
    expect(html).toContain('data-testid="metric-sheet-ask"')
    expect(html).toContain('>Ask Claude<')
    expect(html).toContain('data-testid="metric-cell-menu"')
    expect(html).toContain('data-testid="side-sheet-widen"')
    expect(html).toContain('data-testid="side-sheet-close"')
    // The detail the card's button controls, with its numbers, trend and causes, in one column.
    expect(html).toContain('<div id="metric-panel-checkout.completed" class="flex min-w-0 flex-col gap-5" data-testid="metric-cell-detail"')
    expect(html).toContain('Orders that reached the end')
    expect(html).toMatch(/data-testid="metric-card-yesterday"><span class="font-semibold">40</)
    expect(html).toMatch(/data-testid="metric-card-today">7</)
    expect(html).toContain('data-testid="dashboard-trend"')
    expect(html).toContain('Possible causes')
    expect(html).not.toContain('lg:grid-cols')
    // No chat to open: no Ask Claude.
    expect(sheet(row())).not.toContain('metric-sheet-ask')
  })

  it('lets the name win the sheet title: it keeps its width, and the pills that do not fit drop out whole', () => {
    const html = wrapped(createElement(MetricSheetPanel, { row: row(), profileId: 'acme', today: TODAY, rows: [row()], chart: 'bars', panelId: 'p', width: 640, onWidth: () => {}, onClose: () => {}, onAsk: () => {}, now: NOW, top: 48 }))
    expect(html).toMatch(/<span class="group\/label flex min-w-0 items-center gap-1\.5 max-w-full shrink-0 text-lg">/)
    // One line high, wrapping: a pill without room goes to the hidden second line instead of being cut.
    expect(html).toMatch(/<span class="flex h-6 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 gap-y-3 overflow-hidden" data-testid="metric-sheet-pills">[\s\S]*?data-testid="source-badge"/)
    // Ask Claude explains itself in the Tooltip atom, not in a native title.
    expect(html).toMatch(/<button[^>]*data-testid="metric-sheet-ask"/)
    expect(html).not.toMatch(/<button[^>]*title="[^"]*"[^>]*data-testid="metric-sheet-ask"/)
  })

  it('makes the sheet heading a focus target (not a Tab stop) when the sheet asks for it, for an open from the keyboard', () => {
    const ref = createRef<HTMLHeadingElement>()
    const focusable = wrapped(createElement(MetricLabel, { row: row(), profileId: 'acme', as: 'h2', nameRef: ref }))
    expect(focusable).toMatch(/<h2 tabindex="-1" class="truncate text-text rounded-sm focus-visible:outline-none focus-visible:ring-2/)
    expect(wrapped(createElement(MetricLabel, { row: row(), profileId: 'acme', as: 'h2' }))).not.toContain('tabindex')
    expect(wrapped(createElement(MetricLabel, { row: row(), profileId: 'acme', nameRef: ref }))).not.toContain('tabindex')
  })

  it('shows the id and source of the metric in the details', () => {
    const html = detail(row())
    expect(html).toContain('checkout.completed')
    expect(html).toContain('Acme analytics · Mixpanel')
    expect(html).toContain('Possible causes')
    expect(html).toContain('Nothing else stands out in what is stored.')
  })

  it('says why a metric could not be read, and when it never was', () => {
    expect(detail(row({ error: { code: 'auth' } }))).toContain('The source refused the credentials.')
    expect(detail(row())).not.toContain('metrics-error')
    const never = detail(row({ days: [], fetchedAt: undefined }))
    expect(never).toContain('data-testid="metric-cell-never-read"')
    expect(never).toContain('Never read')
  })

  it('shows the cells or the table, with a switch for each and none for the days', () => {
    const cards = render(view(), { layout: 'cards', onLayout: () => {}, onInvestigate: () => {} })
    expect(cards).toContain('data-testid="metrics-all"')
    expect(cards).toContain('data-testid="metrics-cards"')
    expect(cards).toContain('All metrics')
    expect(cards).not.toContain('data-testid="metrics-table"')
    expect(cards).not.toContain('metrics-range')
    expect(cards).not.toContain('90 days')
    const list = render(view(), { layout: 'list', onLayout: () => {}, onInvestigate: () => {} })
    expect(list).toContain('data-testid="metrics-table"')
    expect(list).not.toContain('data-testid="metrics-cards"')
    expect(list).toContain('aria-label="Rename Checkout completed"')
    expect(list).toContain('data-testid="metrics-ask"')
    expect(render(view(), { layout: 'list' })).not.toContain('metrics-ask')
  })
})

describe('Settings → Metrics', () => {
  const profile = (modules: Partial<Profile['modules']> = {}): Profile => ({ id: 'acme', name: 'Acme web', connections: {}, accountIds: [], modules: { ...NO_MODULES, ...modules } })
  beforeEach(() => {
    vi.stubGlobal('window', { hub: { metrics: { view: async () => view(), onChanged: () => () => {} } } })
  })
  afterEach(() => vi.unstubAllGlobals())
  const settings = (p: Profile) => renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MetricsFileSettings, { profile: p, editable: true })))

  it('offers import by file, by paste and by drop, export and remove, and explains the file with an example to copy', () => {
    const html = settings(profile({ health: true }))
    expect(html).toContain('data-testid="metrics-drop"')
    expect(html).toContain('Import file…')
    expect(html).toContain('Paste JSON')
    expect(html).toContain('drop a .json file on this box')
    expect(html).toContain('>Export<')
    expect(html).toContain('Remove file')
    expect(html).toContain('names the daily numbers Health reads')
    expect(html).toContain('Copy example')
    expect(html).toContain('acme-analytics')
    expect(html).toContain('Checkout Completed')
    expect(METRICS_EXAMPLE).toContain('workhub.metrics')
    // Nothing is stored yet while the view loads: export and remove wait for a file.
    expect(html).toContain('disabled="" data-testid="metrics-export"')
    expect(html).toContain('disabled="" data-testid="metrics-remove"')
  })

  it('says metrics need Health when the profile has it off, and stays quiet when it is on', () => {
    expect(settings(profile())).toContain('Metrics are read for profiles with the Health screen on')
    expect(settings(profile({ health: true }))).not.toContain('metrics-needs-health')
  })

  it('lists the metrics of the file with their type, connection and row error', () => {
    const html = renderToStaticMarkup(
      createElement(MetricsListTable, {
        metrics: [row(), row({ id: 'push.reach', label: 'Pushes per order', type: 'ratio', connectionId: undefined, connectionName: undefined, provider: undefined }), row({ id: 'orders', label: 'Orders', type: 'elastic.count', error: { code: 'noConnection', detail: 'no connection "gone"' } })]
      })
    )
    expect(html.match(/data-testid="metrics-list-row"/g)).toHaveLength(3)
    expect(html).toContain('mixpanel.event')
    expect(html).toContain('Acme analytics · Mixpanel')
    expect(html).toContain('none (a ratio of two metrics)')
    expect(html).toContain('The connection this metric names does not exist.')
    expect(html).toContain('title="no connection &quot;gone&quot;"')
  })

  it('lists the ids a metric can name: metric sources and the Elasticsearch connections of Health, nothing else', () => {
    const html = renderToStaticMarkup(
      createElement(MetricConnectionIds, {
        connections: [
          { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', name: 'Acme analytics', settings: {} },
          { id: 'acme-logs', kind: 'health', provider: 'elastic-apm', name: 'Acme logs', settings: {} },
          { id: 'acme-github', kind: 'codeHost', provider: 'github', name: 'Acme code', settings: {} }
        ]
      })
    )
    expect(html.match(/data-testid="metrics-connection-id-row"/g)).toHaveLength(2)
    expect(html).toContain('>acme-analytics<')
    expect(html).toContain('Acme analytics · Mixpanel')
    expect(html).toContain('>acme-logs<')
    expect(html).not.toContain('acme-github')
    expect(renderToStaticMarkup(createElement(MetricConnectionIds, { connections: [] }))).toContain('No metric source is connected yet')
  })
})
