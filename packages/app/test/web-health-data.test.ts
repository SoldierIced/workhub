import { describe, expect, it } from 'vitest'
import { DEFAULT_HEALTH_THRESHOLDS, type MetricAlert } from '@workhub/core'
import { highAlerts, lastDays, metricRow, openAlerts, parseHealthView, parseMetricAlerts, parseMetricsView, viewRows, viewsOf, viewSummary } from '../src/web/health-data'
import { buildSummary } from '../src/renderer/lib/metricsSummary'
import { miniBarsLayout } from '../src/web/charts'
import type { MetricRow, MetricsView } from '../src/shared/metrics-api'

function alert(key: string, over: Partial<MetricAlert> = {}): MetricAlert {
  return { key, kind: 'jump', severity: 'high', status: 'new', firstSeenDay: '2026-12-01', lastSeenDay: '2026-12-04', metric: 'errors', subject: 'checkout-api', source: 'health', lastValue: 130, baseline: 40, history: [{ day: '2026-12-04', value: 130 }], ...over }
}

function days(n: number, from = 100): MetricRow['days'] {
  return Array.from({ length: n }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, value: from + i }))
}

const metrics: MetricsView = {
  enabled: true,
  demo: true,
  hasDocument: true,
  metrics: [
    { id: 'signups', label: 'Sign-ups', kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: days(20) },
    { id: 'orders', label: 'Orders', kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: days(20, 300) }
  ],
  views: [{ id: 'onboarding', label: 'Onboarding', metrics: ['orders', 'gone', 'signups'], logs: [], summary: 'Sign-ups: {signups}.' }]
}

describe('the phone reads Health answers defensively', () => {
  it('keeps environments with a known state and gives every list as an array', () => {
    const env = { id: 'prod', name: 'Production', snapshot: { state: 'blind', reasons: null }, kibanaUrl: null, serviceUrls: {}, errorUrls: {}, podUrls: {}, slowFlowHours: 24, errorWindowHours: 24, thresholds: DEFAULT_HEALTH_THRESHOLDS, hasKubeState: false, k8sIndexSuffix: '' }
    const view = parseHealthView({ state: 'demo', refreshMinutes: 0, environments: [env, { id: 'x', name: 'X', snapshot: { state: 'weird' } }, 'nope'] })
    expect(view?.refreshMinutes).toBe(15)
    expect(view?.environments.map((e) => e.id)).toEqual(['prod'])
    expect(view?.environments[0]!.snapshot.reasons).toEqual([])
    expect(view?.environments[0]!.snapshot.pods).toEqual([])
    expect(parseHealthView({ state: 'what', environments: [] })).toBeNull()
    expect(parseHealthView(null)).toBeNull()
  })

  it('drops malformed alerts and metric rows', () => {
    const alerts = parseMetricAlerts({ enabled: true, alerts: [alert('a'), { key: 'b' }, alert('c', { history: [{ day: 1 }] as never })] })
    expect(alerts?.alerts.map((a) => a.key)).toEqual(['a', 'c'])
    expect(alerts?.alerts[1]!.history).toEqual([])
    expect(parseMetricAlerts({ alerts: 'x' })).toBeNull()
    const view = parseMetricsView({ enabled: true, metrics: [metrics.metrics[0], { id: 'bad' }, { ...metrics.metrics[1], days: [{ day: '2026-11-01', value: 'x' }] }], views: [{ id: 'v', label: 'V', metrics: ['signups', 3] }, { id: 'w' }] })
    expect(view?.metrics.map((r) => r.id)).toEqual(['signups', 'orders'])
    expect(view?.metrics[1]!.days).toEqual([])
    expect(view?.views).toEqual([{ id: 'v', label: 'V', metrics: ['signups'], logs: [] }])
  })
})

describe('what the screens pick out', () => {
  it('counts open high alerts that are not snoozed', () => {
    const view = { enabled: true, demo: false, alerts: [alert('a'), alert('b', { status: 'snoozed' }), alert('c', { severity: 'medium' }), alert('d', { status: 'resolved' }), alert('e', { status: 'tracking' })] }
    expect(openAlerts(view).map((a) => a.key)).toEqual(['a', 'b', 'c', 'e'])
    expect(highAlerts(view).map((a) => a.key)).toEqual(['a', 'e'])
    expect(highAlerts(null)).toEqual([])
  })

  it('gives a view’s metrics in its order, and a metric’s last days', () => {
    expect(viewsOf(metrics).map((v) => v.id)).toEqual(['onboarding'])
    expect(viewRows(metrics, 'onboarding').map((r) => r.id)).toEqual(['orders', 'signups'])
    expect(viewRows(metrics, 'nope')).toEqual([])
    expect(lastDays(metricRow(metrics, 'signups')!, 14)).toHaveLength(14)
    expect(lastDays(metricRow(metrics, 'signups')!, 14).at(-1)).toEqual({ day: '2026-11-20', value: 119 })
  })

  it('writes a view’s summary with the desktop’s own code', () => {
    const now = new Date(2026, 10, 21, 12).getTime()
    const formatDay = (d: string) => d
    const view = metrics.views![0]!
    const content = viewSummary(view, metrics.metrics, { locale: 'en', now, formatDay })
    const direct = buildSummary(view.summary, { locale: 'en', range: 'yesterday', today: '2026-11-21', viewLabel: 'Onboarding', rows: viewRows(metrics, 'onboarding'), allRows: metrics.metrics, formatDay })
    expect(content).toEqual(direct)
    expect(content.kind).toBe('sentence')
  })
})

describe('the small bars', () => {
  it('scales columns to the largest value and the band, leaving gaps for missing days', () => {
    const l = miniBarsLayout([10, null, 20], 60, 30, [0, 40])
    expect(l.bars).toHaveLength(3)
    expect(l.bars[0]!.height).toBeCloseTo(7.5)
    expect(l.bars[1]!.height).toBe(0)
    expect(l.bars[2]!.height).toBeCloseTo(15)
    expect(l.band).toEqual({ top: 0, bottom: 30 })
    expect(miniBarsLayout([], 60, 30).bars).toEqual([])
    expect(miniBarsLayout([0, 0], 60, 30).bars.every((b) => b.height === 0)).toBe(true)
  })
})
