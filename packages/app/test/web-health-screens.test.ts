import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { addDays, DEFAULT_HEALTH_THRESHOLDS, localDay, type MetricAlert } from '@workhub/core'
import type { HealthEnvironmentView } from '../src/shared/health-api'
import type { MetricRow } from '../src/shared/metrics-api'
import { translate, translatePlural } from '../src/renderer/i18n/translate'
import { EMPHASIS_CLOSE, EMPHASIS_OPEN } from '../src/renderer/lib/metricsDashboard'
import { alertText, metricCard, type Words } from '../src/web/health-format'
import { AlertDetail } from '../src/web/screens/health/AlertScreen'
import { EnvironmentCard } from '../src/web/screens/health/HealthScreen'
import { lineLayout } from '../src/web/screens/health/LineChart'
import { MetricDetail } from '../src/web/screens/health/MetricScreen'
import { AlertRow, MetricLine, MetricTile, SummaryText } from '../src/web/screens/health/parts'

// Rendered without the app's provider: the screens speak English, as `useI18n()` does by default.
const en: Words = {
  locale: 'en',
  t: (key, params) => translate('en', key, params),
  tn: (base, count, params) => translatePlural('en', base, count, params),
  formatDate: (date, options) => new Intl.DateTimeFormat('en', options).format(date),
  formatNumber: (n, options) => new Intl.NumberFormat('en', options).format(n)
}
const NOW = new Date(2026, 11, 5, 11).getTime()
const TODAY = localDay(NOW)
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el)

function alert(over: Partial<MetricAlert> = {}): MetricAlert {
  const history = Array.from({ length: 14 }, (_, i) => ({ day: addDays('2026-12-04', i - 13), value: i === 13 ? 130 : 40 }))
  return { key: 'k1', kind: 'jump', severity: 'high', status: 'new', firstSeenDay: '2026-12-04', lastSeenDay: '2026-12-04', metric: 'demo.paymentErrors', subject: 'checkout-api', segment: 'Production', source: 'demo', lastValue: 130, baseline: 40.1, changePct: 224, history, link: 'https://dashboards.example.test/payments', ...over }
}

function row(over: Partial<MetricRow> = {}): MetricRow {
  return { id: 'signups', label: 'Sign-ups', kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: Array.from({ length: 30 }, (_, i) => ({ day: addDays(TODAY, i - 29), value: 100 + i })), fetchedAt: NOW, goal: { min: 50, max: 200 }, status: { status: 'watch', day: addDays(TODAY, -1), typical: 124.5, reasons: ['nearGoal', 'asTypical'] }, ...over }
}

describe('the phone alert list rows', () => {
  it('shows severity, name, where and the change, and opens the alert (a button, 44 px tall)', () => {
    const a = alert()
    const out = html(createElement(AlertRow, { alert: a, text: alertText(a, NOW, en), onClick: () => {} }))
    expect(out).toContain('High')
    expect(out).toContain('Payment errors')
    expect(out).toContain('checkout-api · Production')
    expect(out).toContain('+224 %')
    expect(out).toContain('<button')
    expect(out).toContain('min-h-11')
    expect(out).not.toContain('alert-snoozed')
  })

  it('marks a snoozed alert with until when', () => {
    const a = alert({ status: 'snoozed', snoozedUntil: new Date(2026, 11, 11, 9).getTime() })
    const out = html(createElement(AlertRow, { alert: a, text: alertText(a, NOW, en), onClick: () => {} }))
    expect(out).toContain('data-testid="alert-snoozed"')
    expect(out).toContain('Snoozed until Dec 11')
  })
})

describe('the phone alert detail (decision 8 A: look only)', () => {
  it('shows the change against typical, its facts and the source as a button, and says the actions are on the computer', () => {
    const out = html(createElement(AlertDetail, { alert: alert(), w: en, now: NOW }))
    expect(out).toContain('+224 %')
    expect(out).toContain('130 on Dec 4, against 40.1 typical of the previous 7 business days')
    expect(out).toContain('data-testid="alert-chart"')
    expect(out).toContain('Open in dashboards.example.test')
    expect(out).toContain('Resolving, pinning or snoozing is done on the computer. The phone only looks.')
    expect(out).toContain('First seen')
    for (const action of ['Resolve', 'Snooze', 'Track', 'Reopen']) expect(out).not.toContain(`>${action}<`)
  })

  it('has no source button without an http link', () => {
    const out = html(createElement(AlertDetail, { alert: alert({ link: 'javascript:alert(1)' }), w: en, now: NOW }))
    expect(out).not.toContain('alert-open-source')
  })
})

describe('the phone metric card and row', () => {
  it('a card shows the number, the change, its bars and its state in words', () => {
    const r = row()
    const out = html(createElement(MetricTile, { row: r, card: metricCard(r, NOW, en), onClick: () => {} }))
    expect(out).toContain('Sign-ups')
    expect(out).toContain('128')
    expect(out).toContain('+3.2 %')
    expect(out).toContain('Watch')
    expect(out).toContain('Sign-ups, last 14 days')
    expect(out).toContain('data-status="watch"')
  })

  it('a card of a source never read says so instead of bars', () => {
    const r = row({ days: [], fetchedAt: undefined, status: undefined })
    const out = html(createElement(MetricTile, { row: r, card: metricCard(r, NOW, en), onClick: () => {} }))
    expect(out).toContain(translate('en', 'health.blind.notReadYet'))
    expect(out).not.toContain('Sign-ups, last 14 days')
  })

  it('a row of Salud names the state when it needs a look, with the goal and the typical day', () => {
    const r = row()
    const out = html(createElement(MetricLine, { row: r, card: metricCard(r, NOW, en), onClick: () => {} }))
    expect(out).toContain('Watch · </span>Goal 50–200 · typical 124')
  })
})

describe('the phone metric detail', () => {
  it('offers 7, 30 and 90 days, draws the goal and the typical day, and lists the last days', () => {
    const out = html(createElement(MetricDetail, { row: row(), w: en, now: NOW }))
    expect(out).toContain('role="radiogroup"')
    for (const n of [7, 30, 90]) expect(out).toContain(`>${n} days<`)
    expect(out).toContain('aria-checked="true"')
    expect(out).toContain('data-testid="line-chart-band"')
    expect(out).toContain('data-testid="line-chart-typical"')
    expect(out).toContain('Today so far')
    expect(out).toContain('Typical day</dt><dd class="min-w-0 text-right text-md break-words tabular-nums">124<')
    expect(out).toContain('Watch:</span>')
    expect(out).toContain(translate('en', 'metrics.status.reason.nearGoal'))
    expect(out).toContain('Yesterday, Friday, December 4')
    expect(out).toContain('Fri Dec 4')
  })
})

describe('the summary sentence of a view', () => {
  it('draws the key numbers in bold and never the raw marks', () => {
    const out = html(createElement(SummaryText, { content: { kind: 'sentence', text: `Yesterday ${EMPHASIS_OPEN}247${EMPHASIS_CLOSE} orders.` } }))
    expect(out).toContain('font-semibold')
    expect(out).toContain('247')
    expect(out).not.toMatch(/[-]/)
  })
})

describe('an environment of Salud', () => {
  const env: HealthEnvironmentView = {
    id: 'develop',
    name: 'Develop',
    snapshot: {
      environmentId: 'develop',
      state: 'degraded',
      podVisibility: 'visible',
      reasons: [{ code: 'podsCrashLooping', count: 1 }],
      blindSpots: [],
      errorServices: [{ service: 'orders-api', stats: { state: 'new', recent: 42, typicalDay: 0, daysWithData: 3, streakDays: 1 } as never }],
      pods: [{ pod: 'orders-api-7f9', notReady: true, restarts: 9, recentRestarts: 4, backOff: true, kind: 'crashLoop' }],
      events: [],
      silentServices: [{ service: 'report-batch', lastSeen: 0, silentMinutes: 1260, isReporting: false }],
      reportingServiceCount: 3,
      slow: [],
      containerStderr: [],
      stale: true
    },
    kibanaUrl: null,
    serviceUrls: {},
    errorUrls: {},
    podUrls: {},
    slowFlowHours: 24,
    errorWindowHours: 24,
    thresholds: DEFAULT_HEALTH_THRESHOLDS,
    hasKubeState: true,
    k8sIndexSuffix: ''
  }

  it('is closed at first, with its state and one line', () => {
    const out = html(createElement(EnvironmentCard, { env, w: en }))
    expect(out).toContain('aria-expanded="false"')
    expect(out).toContain('Degraded')
    expect(out).toContain('1 pod crash-looping')
    expect(out).not.toContain('health-env-detail')
  })

  it('opened, lists its errors and pods, says the figures are old, and that the rest is on the computer', () => {
    const out = html(createElement(EnvironmentCard, { env, w: en, initiallyOpen: true }))
    expect(out).toContain('health-env-detail')
    expect(out).toContain('orders-api')
    expect(out).toContain('orders-api-7f9')
    expect(out).toContain('silent for 21 h')
    expect(out).not.toMatch(/\{\w+\}/)
    expect(out).toContain(translate('en', 'web.health.env.stale'))
    expect(out).toContain(translate('en', 'web.health.env.detail'))
  })
})

describe('the day chart layout', () => {
  it('puts the highest value at the top, leaves a gap for a missing day and keeps the band and typical line on the scale', () => {
    const layout = lineLayout([0, null, 100], 112, 112, 0, 100, [25, 75], 50, 6)
    expect(layout.points[0]).toEqual([6, 106])
    expect(layout.points[1]).toBeNull()
    expect(layout.points[2]).toEqual([106, 6])
    expect(layout.band).toEqual({ top: 31, bottom: 81 })
    expect(layout.typicalY).toBe(56)
  })
})
