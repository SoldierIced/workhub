import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { edgeId, flowCoverage, flowMetricErrorText, parseFlowMap, rankFlowParts, type FlowMap, type FlowMapReading, type FlowTrace, type FlowTraceLog } from '@workhub/core'
import { FlowMapSvg } from '../src/renderer/screens/flowMaps/FlowMapSvg'
import { FlowSequenceSvg, sequenceFitWidth, sequenceLayout } from '../src/renderer/screens/flowMaps/FlowSequenceSvg'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { FlowMapList } from '../src/renderer/screens/flowMaps/FlowMapList'
import { AlertsTab, PartDrawer, PartsTab, VerdictStrip } from '../src/renderer/screens/flowMaps/FlowMapView'
import { LogsSection } from '../src/renderer/screens/flowMaps/TracesPanel'
import { PartDetail } from '../src/renderer/screens/flowMaps/FlowSplitParts'
import { measuredParts } from '../src/renderer/screens/alerts/alertsForm'
import { flowMapPrompt } from '../src/renderer/screens/flowMaps/flowMapPrompt'
import { en } from '../src/renderer/i18n/en'
import { interpolate } from '../src/renderer/i18n/translate'

const map = (parseFlowMap(JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'docs', 'examples', 'flow-maps', 'checkout.json'), 'utf8'))) as { ok: true; map: FlowMap }).map
const hourly = [{ at: 0, count: 10, p50Ms: 100, p95Ms: 300 }]
const reading: FlowMapReading = {
  at: 1,
  windowHours: 24,
  nodes: { bff: { count: 120, p50Ms: 1234, p95Ms: 2500, errorRate: 0.01, hourly } },
  edges: { 'bff->orders': { count: 118, p50Ms: 880, p95Ms: 1900, hourly } },
  stages: {},
  errors: { 'orders->payments': 'no such index' }
}

describe('FlowMapSvg', () => {
  it('draws every lane, node and edge of the example, with the measured p50 as labels', () => {
    const html = renderToStaticMarkup(createElement(FlowMapSvg, { map, reading, flow: false, picked: null, onPick: () => {} }))
    for (const lane of map.lanes) expect(html).toContain(lane.label)
    for (const node of map.nodes) expect(html).toContain(node.label)
    expect(html).toContain('Checkout · sync')
    expect(html).toContain('Shipped')
    // A measured node shows its numbers instead of its subtitle; a measured edge its p50; a wait edge is dashed red.
    expect(html).toContain('p50 1.2 s · p95 2.5 s')
    expect(html).toContain('880 ms')
    expect(html).toContain('stroke-dasharray="3 4"')
    expect((html.match(/marker-end="url\(#fm-/g) ?? []).length).toBe(map.edges.length)
  })

  it('renders without a reading: subtitles and the edge labels of the file', () => {
    const html = renderToStaticMarkup(createElement(FlowMapSvg, { map, flow: false, picked: null, onPick: () => {} }))
    expect(html).toContain('POST /checkout')
    expect(html).toContain('queue wait')
    expect(html).not.toContain('p95')
  })
})

describe('FlowMapSvg: ranks, coverage, picks and executions', () => {
  const ranks = rankFlowParts(map, reading)
  const coverage = flowCoverage(map, reading)

  it('marks the slowest parts with their rank, hatches measured parts without data and fades unmeasured ones', () => {
    const noData: FlowMapReading = { ...reading, nodes: { ...reading.nodes, orders: { count: 0, p50Ms: 0, p95Ms: 0, hourly: [] } } }
    const html = renderToStaticMarkup(createElement(FlowMapSvg, { map, reading: noData, flow: false, picked: null, onPick: () => {}, ranks: rankFlowParts(map, noData), coverage: flowCoverage(map, noData) }))
    // Rank 1 is the bff node (p95 2.5 s), rank 2 the bff->orders hop.
    expect(html).toContain('>1</text>')
    expect(html).toContain('>2</text>')
    expect(html).toContain('fill="url(#fm-hatch)"')
    // An unmeasured node (acquirer) has a faded, dotted outline.
    expect(html).toMatch(/stroke-opacity="0.4" stroke-dasharray="2 3"/)
    expect(coverage.unmeasured.map((p) => p.key)).toContain('acquirer')
  })

  it('lights the picked part and dims the rest, keeping the edges that touch a picked node', () => {
    const html = renderToStaticMarkup(createElement(FlowMapSvg, { map, reading, flow: false, picked: { of: 'nodes', key: 'bff' }, onPick: () => {}, ranks, coverage }))
    expect(html).toContain('opacity="1" data-part="nodes:bff"')
    expect(html).toContain('opacity="0.3" data-part="nodes:orders"')
    expect(html).toContain('opacity="1" data-part="edges:bff-&gt;orders"')
    expect(html).toContain('opacity="0.3" data-part="edges:orders-&gt;payments"')
    expect(html).toContain('filter="url(#fm-glow)"')
  })

  it('with an execution, labels show what each part took and parts it never touched fade', () => {
    const trace: FlowTrace = { traceId: 't1', at: 0, durationMs: 1500, outcome: 'success', hops: { bff: { key: 'bff', of: 'nodes', startMs: 0, durationMs: 1500, count: 1, failed: false }, 'bff->orders': { key: 'bff->orders', of: 'edges', startMs: 20, durationMs: 700, count: 1, failed: true } }, missing: ['orders'], unmapped: [] }
    const html = renderToStaticMarkup(createElement(FlowMapSvg, { map, reading, trace, flow: false, picked: null, onPick: () => {}, ranks, coverage }))
    expect(html).toContain('1.5 s · +0 ms')
    expect(html).toContain('>700 ms<')
    // The window numbers leave the labels (the hover title keeps them).
    expect(html).not.toContain('>p50 1.2 s · p95 2.5 s<')
    expect(html).toContain('opacity="0.25" data-part="nodes:orders"')
  })

  it('drafts the Claude prompt with the ranked numbers, the gaps and the selected execution', () => {
    const t = (key: string, params?: Record<string, string | number>) => interpolate(en[key as keyof typeof en] ?? key, params)
    const trace: FlowTrace = { traceId: 't1', at: 0, durationMs: 1500, outcome: 'failure', hops: { bff: { key: 'bff', of: 'nodes', startMs: 0, durationMs: 1500, count: 1, failed: true } }, missing: ['bff->orders'], unmapped: [{ event: 'span', service: 'orders', name: 'INSERT', destination: 'postgresql', startMs: 40, durationMs: 300, count: 3 }] }
    const draft = flowMapPrompt(t as never, { map, file: '/data/flow-maps/checkout.json', environment: 'Production', reading, trace, locale: 'en' })
    expect(draft).toContain('# Flow map "Checkout" on Production')
    expect(draft).toContain('/data/flow-maps/checkout.json')
    expect(draft).toContain('- shop-bff: 120 calls, p50 1.2 s, p95 2.5 s, 1.0 % failed (56.8 % of the flow\'s time)')
    expect(draft).toContain('- shop-bff → orders: 118 calls, p50 880 ms, p95 1.9 s (43.2 % of the flow\'s time)')
    expect(draft).toMatch(/Parts drawn but not measured \(no `measure` in the file\): .*Acquirer.*Shipped\./)
    expect(draft).toContain('could not be read: orders → payments (no such index)')
    expect(draft).toContain('trace t1')
    expect(draft).toContain('never touched: shop-bff → orders')
    expect(draft).toContain('orders → postgresql 300 ms ×3')
    expect(draft.trim().endsWith('Ask before changing anything.')).toBe(true)
  })
})

const rich: FlowMapReading = {
  ...reading,
  nodes: {
    bff: {
      count: 1000,
      p50Ms: 400,
      p95Ms: 2400,
      p99Ms: 4100,
      failed: 30,
      errorRate: 0.03,
      perMinute: 41.7,
      codes: [{ code: 'HTTP 2xx', count: 481 }, { code: 'HTTP 4xx', count: 189 }],
      previous: { count: 900, p50Ms: 380, p95Ms: 2000, errorRate: 0.01 },
      weekly: { count: 6000, p50Ms: 300, p95Ms: 1000, errorRate: 0.01 },
      hourly
    }
  },
  edges: {}
}
const noop = () => {}

describe('Parts tab: richer numbers', () => {
  it('shows p99, per minute, failures and the ratios against the previous window and the week', () => {
    const ranks = rankFlowParts(map, rich)
    const html = renderToStaticMarkup(createElement(PartsTab, { map, reading: rich, ranks, coverage: flowCoverage(map, rich), picked: null, onPick: noop }))
    expect(html).toContain('4.1 s')
    expect(html).toContain('>42<')
    expect(html).toContain('30 · 3.0 %')
    expect(html).toContain('×1.2')
    expect(html).toContain('×2.4')
    expect(html).toContain('text-danger')
  })

  it('shows a dash when there is no baseline', () => {
    const plain: FlowMapReading = { ...rich, nodes: { bff: { ...rich.nodes.bff!, previous: undefined, weekly: undefined } } }
    const html = renderToStaticMarkup(createElement(PartsTab, { map, reading: plain, ranks: rankFlowParts(map, plain), coverage: flowCoverage(map, plain), picked: null, onPick: noop }))
    expect(html).not.toContain('×')
    expect(html).toContain('>–<')
  })

  it('picks a part from its row with the keyboard as well as the pointer', () => {
    const html = renderToStaticMarkup(createElement(PartsTab, { map, reading: rich, ranks: rankFlowParts(map, rich), coverage: flowCoverage(map, rich), picked: { of: 'nodes', key: 'bff' }, onPick: noop }))
    expect(html).toContain('role="button" tabindex="0" aria-pressed="true"')
    // The detail moved to the drawer beside the diagram.
    expect(html).not.toContain('flow-part-detail')
  })
})

describe('Part drawer', () => {
  const drawer = (props: Partial<Parameters<typeof PartDrawer>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(TooltipProvider, null, createElement(PartDrawer, { map, reading: rich, ranks: rankFlowParts(map, rich), coverage: flowCoverage(map, rich), trace: null, picked: { of: 'nodes', key: 'bff' }, collapsed: false, onToggle: noop, onInvestigate: noop, ...props }))
    )

  it('shows the picked part with its kind, rank, stats, result codes as tags and both baselines', () => {
    const html = drawer()
    expect(html).toContain('shop-bff')
    expect(html).toContain('>app<')
    expect(html).toContain('#1 of 1 · 100 % of the flow&#x27;s time')
    expect(html).toContain('flow-part-stats')
    expect(html).toContain('400 ms / 2.4 s')
    expect(html).toContain('30 · 3.0 %')
    expect(html).toContain('×1.2')
    expect(html).toContain('×2.4')
    expect(html).toContain('flow-part-codes')
    expect(html).toContain('HTTP 4xx · 18.9 %')
    expect(html).toContain('Previous window: p50 380 ms')
    expect(html).toContain('Last 7 days: p50 300 ms · p95 1.0 s · 6,000 calls · 1.0 % failed')
    expect(html).toContain('Investigate this part')
  })

  it('lists the limits, flags the exceeded ones and links to adjust them', () => {
    const limited: FlowMap = { ...map, alerts: { p95Ms: 2000, errorRate: 0.05, parts: {} } }
    const html = drawer({ map: limited, onAdjust: noop })
    expect(html).toContain('p95 up to 2.0 s')
    expect(html).toContain('failures up to 5.0 %')
    expect((html.match(/>exceeded</g) ?? []).length).toBe(1)
    expect(html).toContain('>adjust<')
    expect(drawer({ map: { ...map, alerts: undefined } })).toContain('No limits for this part.')
  })

  it('hints when nothing is picked, folds to a rail, and says when there are no numbers', () => {
    expect(drawer({ picked: null })).toContain('Pick a service, a hop or a stage')
    const folded = drawer({ collapsed: true })
    expect(folded).toContain('data-collapsed')
    expect(folded).toContain('aria-label="Show the part detail"')
    expect(folded).not.toContain('flow-part-stats')
    const off = drawer({ reading: undefined, ranks: [], coverage: flowCoverage(map), onTurnOnHealth: noop })
    expect(off).toContain('no numbers')
    expect(off).toContain('turn on Health')
  })
})

describe('Verdict tiles', () => {
  const tiles = (props: Partial<Parameters<typeof VerdictStrip>[0]> = {}) =>
    renderToStaticMarkup(createElement(VerdictStrip, { map, reading: rich, coverage: flowCoverage(map, rich), ranks: rankFlowParts(map, rich), breached: 0, onTab: noop, onPick: noop, ...props }))

  it('shows coverage with a link to its tab, the slowest part, the alerts and the worst deviation', () => {
    const html = tiles()
    const c = flowCoverage(map, rich)
    expect(html).toContain(`${c.measured} / ${c.total} measured`)
    expect(html).toMatch(/without a measure.*→/)
    expect(html).toContain('p95 2.4 s · 100 % of the flow&#x27;s time')
    expect(html).toContain('Within the limits')
    expect(tiles({ map: { ...map, alerts: undefined } })).toContain('No limits set')
    expect(html).toContain('1 deviation')
    expect(html).toContain('«shop-bff» is ×2.4 slower than its 7-day usual')
    expect(html).toMatch(/data-testid="flow-tile-usual" data-tone="danger"/)
  })

  it('turns the alerts tile red when parts are over their limits', () => {
    const html = tiles({ breached: 2 })
    expect(html).toContain('2 parts over their limits')
    expect(html).toMatch(/data-testid="flow-tile-alerts" data-tone="danger"/)
  })

  it('says nothing deviates when every part is near its usual', () => {
    const calm: FlowMapReading = { ...rich, nodes: { bff: { ...rich.nodes.bff!, weekly: { count: 6000, p50Ms: 400, p95Ms: 2300, errorRate: 0.03 } } } }
    const html = tiles({ reading: calm, ranks: rankFlowParts(map, calm) })
    expect(html).toContain('In line with its 7 days')
    expect(html).toContain('No part deviates from its 7-day usual.')
  })

  it('words a failure-share deviation in points', () => {
    const failing: FlowMapReading = { ...rich, nodes: { bff: { ...rich.nodes.bff!, weekly: { count: 6000, p50Ms: 400, p95Ms: 2300, errorRate: -0.01 } } } }
    expect(tiles({ reading: failing })).toContain('«shop-bff» fails 4 pts more than usual')
  })

  it('without Health keeps the coverage of the file and says the rest has no numbers', () => {
    const html = tiles({ reading: undefined, ranks: [], coverage: flowCoverage(map), healthOff: true, onTurnOnHealth: noop })
    expect(html).toContain(`${flowCoverage(map).measured} / ${flowCoverage(map).total} measured`)
    expect((html.match(/turn on Health/g) ?? []).length).toBe(3)
  })
})

describe('Alerts tab', () => {
  it('explains the alerts block when the map has none', () => {
    const html = renderToStaticMarkup(createElement(AlertsTab, { map: { ...map, alerts: undefined }, reading: rich, onPick: noop }))
    expect(html).toContain('<pre')
    expect(html).toContain('&quot;p95Ms&quot;: 3000')
    expect(html).toContain('once an hour')
  })

  it('lists each measured part with its limits and flags the ones above', () => {
    const limited: FlowMap = { ...map, alerts: { p95Ms: 2000, errorRate: 0.05, parts: {} } }
    const html = renderToStaticMarkup(createElement(AlertsTab, { map: limited, reading: rich, onPick: noop }))
    expect(html).not.toContain('<pre')
    expect(html).toContain('Above limit')
    expect(html).toContain('2.0 s')
    expect(html).toContain('5.0 %')
    expect(html).toContain('2.4 s')
  })

  it('marks a part under its limits as OK', () => {
    const limited: FlowMap = { ...map, alerts: { p95Ms: 9000, errorRate: 0.5, parts: {} } }
    const html = renderToStaticMarkup(createElement(AlertsTab, { map: limited, reading: rich, onPick: noop }))
    expect(html).toContain('>OK<')
    expect(html).not.toContain('Above limit')
  })
})

describe('Logs of an execution', () => {
  const logs: FlowTraceLog[] = [
    { at: 1240, service: 'orders', level: 'error', message: 'insert failed: duplicate key', type: 'DbError', culprit: 'OrderRepo.save', source: 'apm.error' },
    { at: 1500, service: 'shop-bff', level: 'info', message: 'order accepted', source: 'logs' }
  ]
  const render = (props: Parameters<typeof LogsSection>[0]) => renderToStaticMarkup(createElement(LogsSection, props))

  it('lists the lines with their offset, service, level and, for APM errors, type and culprit', () => {
    const html = render({ trace: { at: 0 }, logs: { ok: true, logs }, loading: false })
    expect(html).toContain('+1.24 s')
    expect(html).toContain('orders')
    expect(html).toContain('insert failed: duplicate key')
    expect(html).toContain('DbError · OrderRepo.save')
    expect(html).toContain('>info<')
    expect(html).not.toContain('only for logs')
  })

  it('shows the loading, error and empty states', () => {
    expect(render({ trace: { at: 0 }, logs: null, loading: true })).toContain('Reading logs')
    expect(render({ trace: { at: 0 }, logs: { ok: false, error: 'boom' }, loading: false })).toContain('The logs could not be read: boom')
    expect(render({ trace: { at: 0 }, logs: { ok: true, logs: [] }, loading: false })).toContain('No logs or errors for this execution')
  })
})

describe('Claude draft: deviations, codes, alerts and logs', () => {
  const t = (key: string, params?: Record<string, string | number>) => interpolate(en[key as keyof typeof en] ?? key, params)
  const limited: FlowMap = { ...map, alerts: { p95Ms: 2000, errorRate: 0.02, parts: {} } }
  const trace: FlowTrace = { traceId: 't1', at: 1000, durationMs: 1500, outcome: 'failure', hops: {}, missing: [], unmapped: [] }
  const lines: FlowTraceLog[] = Array.from({ length: 20 }, (_, i) => ({ at: 1000 + i * 10, service: 'orders', level: 'error', message: `line ${i}`, source: 'logs' as const }))
  const draft = flowMapPrompt(t as never, { map: limited, file: '/data/flow-maps/checkout.json', environment: 'Production', reading: rich, trace, logs: lines, locale: 'en' })

  it('adds the worst deviations with their ratio', () => {
    expect(draft).toContain('the parts that deviate most')
    expect(draft).toContain('- shop-bff: p95 ×2.4 (2.4 s now, 1.0 s usual), 2.0 pts more failures')
  })

  it('adds the result codes of the entry and the alert breaches', () => {
    expect(draft).toContain('Results of the entry (shop-bff): HTTP 2xx 481, HTTP 4xx 189.')
    expect(draft).toContain('shop-bff p95 2.4 s (limit 2.0 s)')
    expect(draft).toContain('shop-bff failures 3.0 % (limit 2.0 %)')
  })

  it('passes the first 15 log lines of the selected execution', () => {
    expect(draft).toContain('(first 15)')
    expect(draft).toContain('- +0.00 s orders error: line 0')
    expect(draft).toContain('line 14')
    expect(draft).not.toContain('line 15')
  })

  it('leaves the sections out without data', () => {
    const bare = flowMapPrompt(t as never, { map, file: 'x.json', environment: 'Production', reading, locale: 'en' })
    expect(bare).not.toContain('deviate most')
    expect(bare).not.toContain('alert limits')
    expect(bare).not.toContain('Logs and errors')
  })
})

describe('FlowSequenceSvg', () => {
  it('draws one lifeline per node, one arrow per edge in file order, and the execution order with a trace', () => {
    const base = sequenceLayout(map)
    expect(base.participants.map((p) => p.id)[0]).toBe('bff')
    expect(base.messages.map((m) => m.key)).toEqual(map.edges.map((_, i) => edgeId(map, i)))
    const trace: FlowTrace = { traceId: 't1', at: 1, durationMs: 900, outcome: 'success', missing: [], unmapped: [], hops: { 'orders->payments': { key: 'orders->payments', of: 'edges', startMs: 10, durationMs: 300, count: 1, failed: false }, 'bff->orders': { key: 'bff->orders', of: 'edges', startMs: 200, durationMs: 100, count: 1, failed: false } } }
    const ordered = sequenceLayout(map, trace)
    expect(ordered.messages[0]!.key).toBe('orders->payments')
    expect(ordered.messages[1]!.key).toBe('bff->orders')
    const html = renderToStaticMarkup(createElement(FlowSequenceSvg, { map, reading, flow: false, picked: { of: 'edges', key: 'bff->orders' }, onPick: () => {} } as never))
    expect(html).toContain('data-testid="flow-sequence-svg"')
    expect(html).toContain('data-part="nodes:bff"')
    expect(html).toContain('data-part="edges:bff-&gt;orders"')
    expect(html).toContain('880 ms')
  })
})

describe('Keyboard access and fitting', () => {
  it('makes every node, hop and stage of both views a focusable button named after the part', () => {
    const html = renderToStaticMarkup(createElement(FlowMapSvg, { map, reading, flow: false, picked: null, onPick: noop }))
    expect(html).toContain('data-part="nodes:bff" role="button" tabindex="0" aria-label="shop-bff"')
    expect(html).toContain('data-part="edges:bff-&gt;orders" role="button" tabindex="0" aria-label="shop-bff → orders')
    expect((html.match(/role="button"/g) ?? []).length).toBe(map.nodes.length + map.edges.length + map.stages.length)
    const seq = renderToStaticMarkup(createElement(FlowSequenceSvg, { map, reading, picked: null, onPick: noop }))
    expect((seq.match(/role="button"/g) ?? []).length).toBe(map.nodes.length + map.edges.length)
  })

  it('fits the whole sequence up to eight services, and the first eight lifelines beyond that', () => {
    const base = sequenceLayout(map)
    expect(sequenceFitWidth(base)).toBe(base.width)
    const many: FlowMap = { ...map, nodes: Array.from({ length: 12 }, (_, i) => ({ ...map.nodes[0]!, id: `n${i}`, label: `n${i}`, measure: undefined })), edges: [], stages: [] }
    const wide = sequenceLayout(many)
    expect(sequenceFitWidth(wide)).toBeLessThan(wide.width)
    expect(sequenceFitWidth(wide)).toBe(sequenceFitWidth(sequenceLayout({ ...many, nodes: many.nodes.slice(0, 8) })))
  })
})

describe('Map list', () => {
  it('shows how many parts are over their limits next to the state dot', () => {
    const maps = [
      { id: 'checkout', name: 'Checkout', file: 'checkout.json', nodes: 3, edges: 2 },
      { id: 'refunds', name: 'Refunds', file: 'refunds.json', nodes: 2, edges: 1 }
    ]
    const html = renderToStaticMarkup(createElement(FlowMapList, { maps, states: { checkout: 'alert', refunds: 'ok' }, alerts: { checkout: 3 }, opened: 'checkout', query: '', onQuery: noop, onOpen: noop }))
    expect((html.match(/data-testid="flow-map-over"/g) ?? []).length).toBe(1)
    expect(html).toContain('title="3 parts over their limits"')
    expect(html).toContain('w-[300px]')
  })

  it('shows no dot for a map whose state is unknown, so nothing looks live without a fresh reading', () => {
    const maps = [
      { id: 'checkout', name: 'Checkout', file: 'checkout.json', nodes: 3, edges: 2 },
      { id: 'refunds', name: 'Refunds', file: 'refunds.json', nodes: 2, edges: 1 }
    ]
    const html = renderToStaticMarkup(createElement(FlowMapList, { maps, states: { checkout: 'ok' }, opened: null, query: '', onQuery: noop, onOpen: noop }))
    expect((html.match(/data-testid="flow-map-no-state"/g) ?? []).length).toBe(1)
    expect(html).toContain('no limits or no stored data')
  })
})

describe('Claude draft focused on one part', () => {
  const t = (key: string, params?: Record<string, string | number>) => interpolate(en[key as keyof typeof en] ?? key, params)
  it('names the part and its numbers before the closing ask', () => {
    const draft = flowMapPrompt(t as never, { map, file: 'x.json', environment: 'Production', reading: rich, focus: { of: 'nodes', key: 'bff' }, locale: 'en' })
    expect(draft).toContain('Start with «shop-bff» (1,000 calls, p50 400 ms, p95 2.4 s, 3.0 % failed)')
    expect(draft.indexOf('Start with')).toBeLessThan(draft.indexOf('Please:'))
    const bare = flowMapPrompt(t as never, { map, file: 'x.json', environment: 'Production', focus: { of: 'nodes', key: 'acquirer' }, locale: 'en' })
    expect(bare).toContain('no numbers in this window')
  })
})

describe('Parts that show a metric: the latency views stay as they were', () => {
  // The example with its unmeasured parts turned into metric parts: two nodes, one hop and one stage.
  const metricMap: FlowMap = {
    ...map,
    nodes: map.nodes.map((n) => (n.id === 'acquirer' ? { ...n, measure: { type: 'metric' as const, id: 'acquirer.calls' } } : n.id === 'events' ? { ...n, measure: { type: 'metric' as const, id: 'events.published' } } : n)),
    edges: map.edges.map((e) => (e.from === 'acquirer' ? { ...e, measure: { type: 'metric' as const, id: 'webhooks.received' } } : e)),
    stages: map.stages.map((st) => (st.id === 'shipped' ? { ...st, measure: { type: 'metric' as const, id: 'orders.shipped' } } : st))
  }
  const webhookKey = edgeId(metricMap, 3)
  const day = (i: number) => `2026-02-${String(i + 1).padStart(2, '0')}`
  const metricReading: FlowMapReading = {
    ...reading,
    metrics: {
      acquirer: { id: 'acquirer.calls', label: 'Acquirer calls', kind: 'count', today: 1204, yesterday: 31567, days: Array.from({ length: 14 }, (_, i) => ({ day: day(i), value: 30000 + i * 100 })), fetchedAt: Date.now() - 60_000 },
      shipped: { id: 'orders.shipped', label: 'Shipped orders', kind: 'rate', today: 12.5, yesterday: 14, days: [] }
    },
    errors: { ...reading.errors, events: flowMetricErrorText('unknownMetric'), [webhookKey]: flowMetricErrorText('notInEnvironment') }
  }
  const metricCoverage = flowCoverage(metricMap, metricReading)
  const metricRanks = rankFlowParts(metricMap, metricReading)

  it('ranks, limits and the Alerts table are the ones of the same map without them', () => {
    expect(metricRanks).toEqual(rankFlowParts(map, reading))
    expect(measuredParts(metricMap)).toEqual(measuredParts(map))
    expect(measuredParts(metricMap).map((p) => p.key)).not.toContain('acquirer')
    const limited = (m: FlowMap) => ({ ...m, alerts: { p95Ms: 2000, errorRate: 0.05, parts: {} } })
    const table = (m: FlowMap, r: FlowMapReading) => renderToStaticMarkup(createElement(AlertsTab, { map: limited(m), reading: r, onPick: noop }))
    expect(table(metricMap, metricReading)).toBe(table(map, reading))
  })

  it('counts them apart: not unmeasured, not without data, not failed', () => {
    expect(metricCoverage.metrics).toBe(4)
    const listed = [...metricCoverage.unmeasured, ...metricCoverage.noData, ...metricCoverage.failed].map((p) => p.key)
    for (const key of ['acquirer', 'events', 'shipped', webhookKey]) expect(listed).not.toContain(key)
    expect(metricCoverage.measured).toBe(flowCoverage(map, reading).measured)
  })

  it('the Parts table keeps the metric parts out of the latency rows and lists them under it as day values', () => {
    const html = renderToStaticMarkup(createElement(PartsTab, { map: metricMap, reading: metricReading, ranks: metricRanks, coverage: metricCoverage, picked: null, onPick: noop }))
    const [latency, metrics] = html.split('data-testid="flow-metric-parts"')
    expect(latency).toContain('shop-bff')
    for (const label of ['Acquirer', 'order-events', 'Shipped']) expect(latency).not.toContain('>' + label + '<')
    expect(metrics).toContain('Acquirer calls')
    expect(metrics).toContain('1,204')
    expect(metrics).toContain('31,567')
    expect(metrics).toContain('12.5 %')
    expect(metrics).toContain('unknown metric')
    expect(metrics).toContain('not in this environment')
    expect(metrics).toContain('aria-label="Last 14 days of Acquirer calls"')
    expect(metrics).toContain('Day values from the metrics file')
  })

  it('a map without metric parts has no metric table, mark or text anywhere', () => {
    const parts = renderToStaticMarkup(createElement(PartsTab, { map, reading, ranks: rankFlowParts(map, reading), coverage: flowCoverage(map, reading), picked: null, onPick: noop }))
    const svg = renderToStaticMarkup(createElement(FlowMapSvg, { map, reading, flow: false, picked: null, onPick: noop }))
    const sequence = renderToStaticMarkup(createElement(FlowSequenceSvg, { map, reading, picked: null, onPick: noop }))
    const tiles = renderToStaticMarkup(createElement(VerdictStrip, { map, reading, coverage: flowCoverage(map, reading), ranks: rankFlowParts(map, reading), breached: 0, onTab: noop, onPick: noop }))
    for (const html of [parts, svg, sequence, tiles]) expect(html).not.toMatch(/metric/i)
  })

  it('the diagram writes today / yesterday and the metric\'s label on the part, or the reason, and marks it as a metric', () => {
    const html = renderToStaticMarkup(createElement(FlowMapSvg, { map: metricMap, reading: metricReading, flow: false, picked: null, onPick: noop, ranks: metricRanks, coverage: metricCoverage }))
    expect(html).toContain('>1,204 / 31,567<')
    expect(html).toContain('>Acquirer calls<')
    expect(html).toContain('>today / yest.<')
    expect(html).toContain('>12.5 % / 14 %<')
    expect(html).toContain('>unknown metric<')
    expect(html).toContain('metric · today / yesterday')
    expect(html).toContain('data-part="nodes:acquirer" data-metric=""')
    expect(html).toContain('stroke-dasharray="6 3"')
    // Not a latency: no p50 / p95 on a metric part, and the APM parts keep theirs.
    expect(html).not.toMatch(/data-part="nodes:acquirer"[^]*?p50[^]*?data-part="nodes:orders"/)
    expect(html).toContain('p50 1.2 s · p95 2.5 s')
    // The hop's pill shows the metric's day values (its reason when it has none).
    expect(html).toContain('not in this environment')
    // Ranks are still the APM ones.
    expect(html).toContain('>1</text>')
  })

  it('a part with a metric but no reading at all (Health off) shows a dash, not a latency', () => {
    const html = renderToStaticMarkup(createElement(FlowMapSvg, { map: metricMap, flow: false, picked: null, onPick: noop, coverage: flowCoverage(metricMap) }))
    expect(html).toContain('data-part="nodes:acquirer" data-metric=""')
    expect(html).toContain('metric · today / yesterday')
    expect(html).not.toContain('p50')
  })

  it('the sequence view writes the same day values and no timing for them', () => {
    const html = renderToStaticMarkup(createElement(FlowSequenceSvg, { map: metricMap, reading: metricReading, picked: null, onPick: noop, ranks: metricRanks, coverage: metricCoverage }))
    expect(html).toContain('· 1,204 / 31,567')
    expect(html).toContain('data-part="nodes:acquirer" data-metric=""')
    expect(html).toContain('p50 1.2 s · p95 2.5 s')
    const trace: FlowTrace = { traceId: 't1', at: 0, durationMs: 100, outcome: 'success', hops: { bff: { key: 'bff', of: 'nodes', startMs: 0, durationMs: 100, count: 1, failed: false } }, missing: [], unmapped: [] }
    const traced = renderToStaticMarkup(createElement(FlowSequenceSvg, { map: metricMap, reading: metricReading, trace, picked: null, onPick: noop }))
    expect(traced).toContain('data-part="nodes:acquirer" data-metric=""')
    expect(traced).not.toContain('opacity="0.25" data-part="nodes:acquirer"')
  })

  it('the coverage tile counts them apart and the key explains the dashed label', () => {
    const html = renderToStaticMarkup(createElement(VerdictStrip, { map: metricMap, reading: metricReading, coverage: metricCoverage, ranks: metricRanks, breached: 0, onTab: noop, onPick: noop }))
    expect(html).toContain(`${metricCoverage.measured} / ${metricCoverage.total - metricCoverage.metrics} measured`)
    expect(html).toContain('4 parts show a metric')
  })

  it('the drawer shows a metric part with its label, today, yesterday and 14 days, and none of the latency blocks', () => {
    const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(PartDrawer, { map: metricMap, reading: metricReading, ranks: metricRanks, coverage: metricCoverage, trace: null, picked: { of: 'nodes', key: 'acquirer' }, collapsed: false, onToggle: noop, onInvestigate: noop, onAdjust: noop })))
    expect(html).toContain('flow-metric-detail')
    expect(html).toContain('>Metric<')
    expect(html).toContain('Acquirer calls')
    expect(html).toContain('Today so far')
    expect(html).toContain('>1,204<')
    expect(html).toContain('Yesterday')
    expect(html).toContain('>31,567<')
    expect(html).toContain('Last 14 days')
    expect(html).toContain('Day values from the metrics file. The window above does not change them.')
    expect(html).toContain('aria-label="Last 14 days of Acquirer calls"')
    expect(html).toContain('<li class="flex justify-between gap-2"><span>02-14</span>')
    for (const absent of ['flow-part-stats', 'flow-part-limits', 'flow-part-codes', 'p50 / p95', 'no APM data', 'no measure']) expect(html).not.toContain(absent)
  })

  it('the drawer says why a metric part has no numbers, in plain words', () => {
    const detail = (key: string, r: FlowMapReading | undefined) =>
      renderToStaticMarkup(createElement(TooltipProvider, null, createElement(PartDrawer, { map: metricMap, reading: r, ranks: [], coverage: flowCoverage(metricMap, r), trace: null, picked: { of: 'nodes', key }, collapsed: false, onToggle: noop, onInvestigate: noop })))
    expect(detail('events', metricReading)).toContain('unknown metric. The profile&#x27;s metrics file has no metric with this id.')
    expect(detail('events', { ...metricReading, errors: { events: flowMetricErrorText('failed') } })).toContain('could not be read. The metric could not be read and nothing is stored for it.')
    expect(detail('events', { ...metricReading, errors: {} })).toContain('not read yet.')
    expect(detail('events', undefined)).toContain('No numbers yet: metrics need Health on for this profile.')
  })

  it('the opened row of the split layout is the metric detail, without chart, limits or executions', () => {
    const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(PartDetail, { map: metricMap, reading: metricReading, trace: null, part: { of: 'stages', key: 'shipped' }, onInvestigate: noop, onExecutions: noop, onAdjust: noop })))
    expect(html).toContain('flow-metric-detail')
    expect(html).toContain('Shipped orders')
    expect(html).toContain('12.5 %')
    expect(html).not.toContain('flow-part-chart')
    expect(html).not.toContain('flow-part-limits')
    expect(html).not.toContain('Executions')
  })

  it('the Claude draft lists them as metric parts with their values, never among the unmeasured or without data', () => {
    const t = (key: string, params?: Record<string, string | number>) => interpolate(en[key as keyof typeof en] ?? key, params)
    const draft = flowMapPrompt(t as never, { map: metricMap, file: '/data/flow-maps/checkout.json', environment: 'Production', reading: metricReading, locale: 'en' })
    expect(draft).toContain('Parts that show a metric of the metrics file (day values, not APM and not the window above)')
    expect(draft).toContain('Acquirer («Acquirer calls»: 1,204 today so far, 31,567 yesterday)')
    expect(draft).toContain('Shipped («Shipped orders»: 12.5 % today so far, 14 % yesterday)')
    expect(draft).toContain('order-events («events.published»: unknown metric)')
    const unmeasured = draft.split('\n').find((l) => l.startsWith('Parts drawn but not measured')) ?? ''
    expect(unmeasured).not.toMatch(/(: |, )(Acquirer|order-events|Shipped)(,|\.)/)
    // The APM numbers are those of the map without metric parts.
    expect(draft).toContain('- shop-bff: 120 calls, p50 1.2 s, p95 2.5 s, 1.0 % failed (56.8 % of the flow\'s time)')
    const focused = flowMapPrompt(t as never, { map: metricMap, file: 'x.json', environment: 'Production', reading: metricReading, focus: { of: 'nodes', key: 'acquirer' }, locale: 'en' })
    expect(focused).toContain('Start with «Acquirer», which shows the metric «Acquirer calls» (1,204 today so far, 31,567 yesterday; day values, not APM latency)')
    expect(focused).not.toContain('where its time goes')
  })
})
