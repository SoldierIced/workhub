import { describe, expect, it } from 'vitest'
import { addDays, DEFAULT_HEALTH_THRESHOLDS, localDay, type MetricAlert } from '@workhub/core'
import type { HealthEnvironmentView } from '../src/shared/health-api'
import type { MetricRow, MetricViewInfo } from '../src/shared/metrics-api'
import { translate, translatePlural, type Locale } from '../src/renderer/i18n/translate'
import {
  alertChange,
  alertText,
  cardsDay,
  detailChart,
  environmentLine,
  lastDaysList,
  linkHost,
  metricCard,
  orderAlerts,
  orderEnvironments,
  parsePinnedViews,
  phoneSummary,
  pinnedView,
  silentTime,
  snoozedLine,
  statusWhy,
  templateSentences,
  todaySoFar,
  viewGroups,
  withoutReason,
  type Words
} from '../src/web/health-format'

const words = (locale: Locale): Words => ({
  locale,
  t: (key, params) => translate(locale, key, params),
  tn: (base, count, params) => translatePlural(locale, base, count, params),
  formatDate: (date, options) => new Intl.DateTimeFormat(locale, options).format(date),
  formatNumber: (n, options) => new Intl.NumberFormat(locale, options).format(n)
})
const es = words('es')
const en = words('en')

/** Saturday, 2026-12-05, 11:00 local. */
const NOW = new Date(2026, 11, 5, 11).getTime()
const TODAY = localDay(NOW)
const YESTERDAY = addDays(TODAY, -1)

function alert(key: string, over: Partial<MetricAlert> = {}): MetricAlert {
  return { key, kind: 'jump', severity: 'high', status: 'new', firstSeenDay: '2026-12-04', lastSeenDay: '2026-12-04', metric: 'demo.paymentErrors', subject: 'checkout-api', segment: 'Production', source: 'demo', lastValue: 130, baseline: 40.1, changePct: 224.2, history: [], ...over }
}

/** `n` days that end on `end`, each `value(i)` (oldest first). */
function days(n: number, end: string, value: (i: number) => number): MetricRow['days'] {
  return Array.from({ length: n }, (_, i) => ({ day: addDays(end, i - n + 1), value: value(i) }))
}

function row(over: Partial<MetricRow> = {}): MetricRow {
  return { id: 'signups', label: 'Sign-ups', kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: days(30, TODAY, (i) => 100 + i), fetchedAt: NOW, ...over }
}

describe('alerts on the phone', () => {
  it('reads a rate alert in points with the language decimals (F04) and a count in percent', () => {
    expect(alertChange({ changePoints: -11.62 }, es)).toBe('−11,6 pts')
    expect(alertChange({ changePoints: -11.62 }, en)).toBe('−11.6 pts')
    expect(alertChange({ changePct: 224.2 }, es)).toBe('+224 %')
    expect(alertChange({ changePct: 4.25 }, en)).toBe('+4.3 %')
    expect(alertChange({}, es)).toBeNull()
  })

  it('lists the waiting alerts by severity, the snoozed ones last, and leaves resolved ones out (F05)', () => {
    const list = [alert('a', { severity: 'low' }), alert('b', { severity: 'high', status: 'snoozed', snoozedUntil: NOW + 6 * 86_400_000 }), alert('c', { severity: 'medium' }), alert('d', { severity: 'high' }), alert('e', { status: 'resolved' }), alert('f', { severity: 'medium', status: 'snoozed', snoozedUntil: 'trendChange' })]
    const { active, snoozed } = orderAlerts(list)
    expect(active.map((a) => a.key)).toEqual(['d', 'c', 'a'])
    expect(snoozed.map((a) => a.key)).toEqual(['b', 'f'])
  })

  it('says until when an alert is snoozed, in a short date', () => {
    expect(snoozedLine(alert('x', { status: 'snoozed', snoozedUntil: new Date(2026, 11, 11, 9).getTime() }), NOW, es)).toBe('Pospuesta hasta el 11 dic')
    expect(snoozedLine(alert('x', { status: 'snoozed', snoozedUntil: 'trendChange' }), NOW, en)).toBe('Snoozed until the trend changes')
    expect(snoozedLine(alert('x'), NOW, es)).toBeNull()
  })

  it('names the alert, its severity and its days in Spanish (F03, F18, F19)', () => {
    const text = alertText(alert('x'), NOW, es)
    expect(text.name).toBe('Errores de pago')
    expect(text.severity).toBe('Alta')
    expect(text.where).toBe('checkout-api · Production')
    expect(text.status).toBe('Nueva · desde el 4 dic')
    expect(text.values).toBe('130 el 4 dic, contra 40,1 típico de los 7 días hábiles anteriores')
    expect(alertText(alert('y', { metric: 'acme.custom', label: 'Custom thing' }), NOW, es).name).toBe('Custom thing')
  })

  it('writes the values of a rate alert as percentages', () => {
    expect(alertText(alert('r', { metric: 'demo.checkoutConversion', changePct: undefined, changePoints: -7.8, lastValue: 24, baseline: 31.8 }), NOW, es).values).toBe('24 % el 4 dic, contra 31,8 % típico de los 7 días hábiles anteriores')
  })

  it('shows the host of an http link only', () => {
    expect(linkHost('https://dashboards.example.test/payments?x=1')).toBe('dashboards.example.test')
    expect(linkHost('javascript:alert(1)')).toBeNull()
    expect(linkHost('not a link')).toBeNull()
    expect(linkHost(undefined)).toBeNull()
  })
})

describe('the view Salud shows', () => {
  const views: MetricViewInfo[] = [
    { id: 'a', label: 'A', group: 'Growth', metrics: [], logs: [] },
    { id: 'b', label: 'B', metrics: [], logs: [] },
    { id: 'c', label: 'C', group: 'Payments', metrics: [], logs: [] },
    { id: 'd', label: 'D', group: 'Growth', metrics: [], logs: [] }
  ]

  it('is the one opened last while the file has it, else the first', () => {
    expect(pinnedView(views, 'c')?.id).toBe('c')
    expect(pinnedView(views, 'gone')?.id).toBe('a')
    expect(pinnedView(views, undefined)?.id).toBe('a')
    expect(pinnedView([], 'a')).toBeUndefined()
  })

  it('reads whatever was stored without failing', () => {
    expect(parsePinnedViews('{"p1":"a","p2":3}')).toEqual({ p1: 'a' })
    expect(parsePinnedViews('[1]')).toEqual({})
    expect(parsePinnedViews('{nope')).toEqual({})
    expect(parsePinnedViews(null)).toEqual({})
  })

  it('lists the views under their groups in the file order, the ungrouped last', () => {
    expect(viewGroups(views, 'Other').map((g) => [g.label, g.views.map((v) => v.id)])).toEqual([
      ['Growth', ['a', 'd']],
      ['Payments', ['c']],
      ['Other', ['b']]
    ])
    expect(viewGroups([views[1]!], 'Other')).toEqual([{ label: null, views: [views[1]] }])
    expect(viewGroups([], 'Other')).toEqual([])
  })
})

describe('a metric card (q4 A)', () => {
  it('leads with the last complete day, its change against a typical day, 14 days of bars and its state', () => {
    const r = row({ goal: { min: 50, max: 200 }, status: { status: 'watch', day: YESTERDAY, reasons: ['nearGoal', 'asTypical'] } })
    const card = metricCard(r, NOW, es)
    expect(card.day).toBe(YESTERDAY)
    expect(card.value).toBe('128')
    expect(card.change).toBe('+3,2 %')
    expect(card.tone).toBe('good')
    expect(card.direction).toBe('up')
    expect(card.statusWord).toBe('Vigilar')
    expect(card.context).toBe('Objetivo 50–200 · típico 124')
    expect(card.bars).toHaveLength(14)
    expect(card.bars.at(-1)).toBe(128)
    expect(card.band).toEqual([50, 200])
    expect(card.unread).toBe(false)
  })

  it('gives a rate its change in points, leaves a missing day as a gap and names a later day first', () => {
    const rate = row({ id: 'funnel', kind: 'rate', lagDays: 3, days: days(20, TODAY, (i) => (i === 15 ? NaN : 60 + (i % 3))).filter((d) => !Number.isNaN(d.value)) })
    const card = metricCard(rate, NOW, es)
    expect(card.day).toBe(addDays(TODAY, -3))
    expect(card.change).toMatch(/pts$/)
    expect(card.bars.filter((b) => b === null)).toHaveLength(1)
    expect(card.context.startsWith('2 dic')).toBe(true)
  })

  it('reads a drop of a metric where down is bad as bad', () => {
    const card = metricCard(row({ days: days(10, TODAY, (i) => (i === 8 ? 50 : 100)) }), NOW, en)
    expect(card.tone).toBe('bad')
    expect(card.direction).toBe('down')
    expect(card.change).toBe('−50 %')
  })

  it('says a source was never read, and a failed read, instead of empty numbers', () => {
    expect(metricCard(row({ days: [], fetchedAt: undefined }), NOW, es).unread).toBe(true)
    expect(metricCard(row({ days: [], fetchedAt: undefined }), NOW, es).value).toBe('–')
    expect(metricCard(row({ error: { code: 'auth' } }), NOW, en).problem).toBe(translate('en', 'metrics.error.auth'))
    expect(metricCard(row({ days: days(1, TODAY, () => 5) }), NOW, en).context).toBe(translate('en', 'metrics.dash.noCompare'))
  })

  it('heads a list with the day most of its cards speak of', () => {
    expect(cardsDay([row(), row({ id: 'b' }), row({ id: 'c', lagDays: 3 })], NOW, es)).toBe('ayer, 4 dic')
    expect(cardsDay([row({ lagDays: 3 })], NOW, en)).toBe('Dec 2')
    expect(cardsDay([], NOW, en)).toBeNull()
  })
})

describe('a metric in detail', () => {
  it('draws the range up to the last complete day with the goal band and the typical day inside the scale', () => {
    const r = row({ goal: { min: 50, max: 500 } })
    const chart = detailChart(r, NOW, 30)
    expect(chart.days).toHaveLength(30)
    expect(chart.days.at(-1)).toBe(YESTERDAY)
    expect(chart.values.at(-1)).toBe(128)
    expect(chart.band).toEqual([50, 500])
    expect(chart.max).toBeGreaterThan(500)
    expect(chart.min).toBeGreaterThanOrEqual(0)
    expect(chart.typical).toBeCloseTo(124, 0)
    expect(detailChart(r, NOW, 90).values.filter((v) => v === null).length).toBe(61)
  })

  it('lists the last days newest first, each against its own typical day, without today', () => {
    const list = lastDaysList(row(), NOW, en, 3)
    expect(list.map((d) => d.day)).toEqual([YESTERDAY, addDays(TODAY, -2), addDays(TODAY, -3)])
    expect(list[0]).toEqual({ day: YESTERDAY, value: '128', change: '+3.2 %', tone: 'good' })
    expect(todaySoFar(row(), NOW)).toBe(129)
  })

  it('says why a metric is in its state', () => {
    expect(statusWhy(row({ status: { status: 'watch', day: YESTERDAY, reasons: ['nearGoal', 'asTypical'] } }), es)).toBe('Dentro de su objetivo, cerca del borde · Como un día típico')
    expect(statusWhy(row(), es)).toBeNull()
  })
})

describe('an environment on Salud', () => {
  const env = (id: string, snapshot: Partial<HealthEnvironmentView['snapshot']>): HealthEnvironmentView => ({
    id,
    name: id,
    snapshot: { environmentId: id, state: 'healthy', podVisibility: 'visible', reasons: [], blindSpots: [], errorServices: [], pods: [], events: [], silentServices: [], reportingServiceCount: 4, slow: [], containerStderr: [], stale: false, ...snapshot },
    kibanaUrl: null,
    serviceUrls: {},
    errorUrls: {},
    podUrls: {},
    slowFlowHours: 24,
    errorWindowHours: 24,
    thresholds: DEFAULT_HEALTH_THRESHOLDS,
    hasKubeState: true,
    k8sIndexSuffix: ''
  })

  it('says what makes it degraded, why it is blind, or how many services report', () => {
    expect(environmentLine(env('develop', { state: 'degraded', reasons: [{ code: 'podsNotReady', count: 1 }, { code: 'errorsWorsening', count: 3 }] }), es).line).toBe('1 pod no listo · 3 señales de error empeorando')
    expect(environmentLine(env('staging', { state: 'blind', silentServices: [{ service: 'report-batch', lastSeen: 0, silentMinutes: 1260, isReporting: false }] }), es).line).toBe('report-batch · sin reportar hace 21 h')
    expect(environmentLine(env('staging', { state: 'blind', blindSpots: [{ code: 'apmOff' }] }), en).line).toBe(translate('en', 'health.blind.apmOff'))
    const healthy = environmentLine(env('production', {}), es)
    expect(healthy).toMatchObject({ stateWord: 'Saludable', tone: 'success', line: '4 servicios · 0 con errores nuevos' })
  })

  it('puts the worst first', () => {
    const list = orderEnvironments([env('p', { state: 'healthy' }), env('s', { state: 'blind' }), env('d', { state: 'degraded' }), env('u', { state: 'unreachable' })])
    expect(list.map((e) => e.id)).toEqual(['d', 'u', 's', 'p'])
  })

  it('writes how long a service is silent in a readable unit', () => {
    expect(silentTime(45, en.formatNumber)).toBe('45 min')
    expect(silentTime(1260, en.formatNumber)).toBe('21 h')
    expect(silentTime(4320, en.formatNumber)).toBe('3 d')
  })
})

describe('the summary of a view without funnel reasons', () => {
  const template = '{day}, {orders} orders were placed, {orders:delta} than a typical day. {funnel:per100} people finished sign-up, {funnel:goal}, and the top reason an order was lost is {reason} ({reason:share} of the loss).'

  it('cuts sentences at their end, not at the dots of a metric id', () => {
    expect(templateSentences('{demo.orders} went up. Then {demo.x:delta}!')).toEqual(['{demo.orders} went up. ', 'Then {demo.x:delta}!'])
  })

  it('drops the clause that needs a reason, and a sentence that opens with one', () => {
    expect(withoutReason(template)).toBe('{day}, {orders} orders were placed, {orders:delta} than a typical day. {funnel:per100} people finished sign-up, {funnel:goal}.')
    expect(withoutReason('{reason} lost most orders. {orders} were placed.')).toBe('{orders} were placed.')
    expect(withoutReason('Plain {orders}.')).toBe('Plain {orders}.')
  })

  it('never shows a sentence with a dash: the reason clause goes, and a missing number falls back to the rows', () => {
    const rows: MetricRow[] = [row({ id: 'orders', label: 'Orders' }), row({ id: 'funnel', label: 'Funnel', kind: 'rate', goal: { min: 60 }, days: days(30, TODAY, () => 65) })]
    const view: MetricViewInfo = { id: 'v', label: 'Onboarding', metrics: ['orders', 'funnel'], logs: [], summary: template }
    const opts = { locale: 'en' as const, now: NOW, formatDay: (d: string) => d }
    const content = phoneSummary(view, rows, opts)
    expect(content.kind).toBe('sentence')
    expect(content.kind === 'sentence' && content.text).not.toContain('—')
    expect(content.kind === 'sentence' && content.text.replace(/[-]/g, '')).toBe('Yesterday, 128 orders were placed, 3.2 % more than a typical day. 65 out of 100 people finished sign-up, within the goal.')
    const missing = phoneSummary({ ...view, summary: '{gone} orders, {orders} placed.' }, rows, opts)
    expect(missing.kind).toBe('rows')
  })
})
