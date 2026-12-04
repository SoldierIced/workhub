import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { DayBreakdown, DayLogs, MetricDayDetail, MetricRow, PersonLookup, PersonLookupSource } from '../src/shared/metrics-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { MetricChart, chartKey } from '../src/renderer/screens/health/MetricChart'
import { MetricDayBody, type DayDetailState } from '../src/renderer/screens/health/MetricDayPanel'
import { PeopleResults, PeopleScreen } from '../src/renderer/screens/health/PeoplePanel'
import { MetricsTable } from '../src/renderer/screens/health/MetricsPanel'
import { breakdownTitle, changeOf, dayDraft, isPersonalAttribute, metricDayStats, personDraft, timelineGroups, whatElseMoved } from '../src/renderer/lib/metricsInsight'
import { metricChartDays } from '../src/renderer/lib/metricsUi'

const wrap = (node: React.ReactElement) => renderToStaticMarkup(createElement(TooltipProvider, null, node))
const series = (values: number[], from = 1) => values.map((value, i) => ({ day: `2026-03-${String(from + i).padStart(2, '0')}`, value }))
const row = (over: Partial<MetricRow> = {}): MetricRow => ({
  id: 'checkout.completed',
  label: 'Checkout completed',
  kind: 'count',
  direction: 'downIsBad',
  type: 'mixpanel.event',
  connectionId: 'acme-analytics',
  connectionName: 'Acme analytics',
  provider: 'mixpanel',
  days: series([100, 100, 100, 100, 100, 100, 100, 60]),
  ...over
})
const DAY = '2026-03-08'

describe('day statistics and "what else moved"', () => {
  it('compares a day with the mean of the 7 days before it', () => {
    const s = metricDayStats(row(), DAY)
    expect(s.value).toBe(60)
    expect(s.typical).toBe(100)
    expect(s.change).toEqual({ value: -40, unit: 'pct' })
  })
  it('writes a rate change in points and leaves a count off a typical 0 without a percentage', () => {
    expect(changeOf(40, 50, 'rate')).toEqual({ value: -10, unit: 'pts' })
    expect(changeOf(5, 0, 'count')).toBeUndefined()
    expect(changeOf(5, undefined, 'rate')).toBeUndefined()
  })
  it('sorts the other metrics by relative change, top 8, with no-value ones last and the metric itself left out', () => {
    const others = Array.from({ length: 10 }, (_, i) => row({ id: `m${i}`, label: `Metric ${i}`, days: series([100, 100, 100, 100, 100, 100, 100, 100 - i * 5]) }))
    const noValue = row({ id: 'gap', label: 'Gap', days: series([10, 10]) })
    const moved = whatElseMoved([row(), noValue, ...others], 'checkout.completed', DAY)
    expect(moved).toHaveLength(8)
    expect(moved.map((m) => m.id)).not.toContain('checkout.completed')
    expect(moved[0]!.id).toBe('m9')
    const withGap = whatElseMoved([row(), noValue, others[0]!, others[1]!], 'checkout.completed', DAY)
    expect(withGap.at(-1)!.id).toBe('gap')
    expect(withGap.at(-1)!.value).toBeUndefined()
  })
  it('names the splits', () => {
    expect(breakdownTitle('$steps').key).toBe('metrics.day.by.steps')
    expect(breakdownTitle('$platforms').key).toBe('metrics.day.by.platforms')
    expect(breakdownTitle('$failures').key).toBe('metrics.day.by.failures')
    expect(breakdownTitle('os')).toEqual({ key: 'metrics.day.by.property', params: { property: 'os' } })
  })
})

const breakdown: DayBreakdown = { by: 'os', kind: 'count', segments: [{ segment: 'android', value: 20, typical: 60 }, { segment: 'ios', value: 40, typical: 40 }], truncated: true }
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `user-${1001 + i}`, count: n - i }))
const logs = (n: number): DayLogs => ({ id: 'logs:api', label: 'API logs', total: { segment: 'total', value: 300, typical: 100 }, groups: [{ segment: 'timeout', value: 250, typical: 20 }], people: people(n), hasPeople: true })
const detail = (over: Partial<MetricDayDetail> = {}): MetricDayDetail => ({ metricId: 'checkout.completed', day: DAY, breakdowns: [breakdown], logs: [logs(3)], readAt: Date.now() - 60_000, ...over })
const body = (state: DayDetailState, extra: Partial<Parameters<typeof MetricDayBody>[0]> = {}) =>
  wrap(createElement(MetricDayBody, { row: row(), rows: [row(), row({ id: 'signup', label: 'Signups', days: series([10, 10, 10, 10, 10, 10, 10, 20]) })], day: DAY, state, ...extra }))

describe('day panel body', () => {
  it('shows the day against its typical day and what else moved while the detail loads', () => {
    const html = body({ status: 'loading' })
    expect(html).toContain('That day')
    expect(html).toContain('−40 %')
    expect(html).toContain('What else moved that day')
    expect(html).toContain('Signups')
    expect(html).toContain('+100 %')
    expect(html).toContain('data-testid="metric-day-loading"')
    expect(html).toContain('Asking the sources')
  })
  it('says a metric without a value that day has none', () => {
    const html = body({ status: 'loading' }, { rows: [row(), row({ id: 'gap', label: 'Gap', days: [] })] })
    expect(html).toContain('No value that day')
  })
  it('shows the splits, the log groups and the people chips', () => {
    const html = body({ status: 'ready', detail: detail() }, { onLookupPerson: () => {} })
    expect(html).toContain('By os')
    expect(html).toContain('android')
    expect(html).toContain('Only the top segments are shown.')
    expect(html).toContain('Logs: API logs')
    expect(html).toContain('timeout')
    expect(html).toContain('People that day')
    expect(html).toContain('user-1001')
    expect(html).toContain('Look up user-1001 (3)')
    expect(html).not.toContain('metric-day-none')
  })
  it('puts the member of a ratio in the title of its split', () => {
    expect(body({ status: 'ready', detail: detail({ breakdowns: [{ ...breakdown, of: 'Signups' }], logs: [] }) })).toContain('By os · Signups')
  })
  it('does not list people for a source without a user field', () => {
    expect(body({ status: 'ready', detail: detail({ logs: [{ ...logs(3), hasPeople: false }] }) })).not.toContain('People that day')
  })
  it('shows the error with the existing texts and the budget as a message with an icon', () => {
    const html = body({ status: 'ready', detail: detail({ breakdowns: [{ ...breakdown, error: { code: 'auth' } }, { ...breakdown, by: 'plan', stale: 'budget' }], logs: [] }) })
    expect(html).toContain('The source refused the credentials.')
    expect(html).toContain('hourly query budget ran out')
  })
  it('says how to configure splits and logs when the answer has none', () => {
    const html = body({ status: 'ready', detail: detail({ breakdowns: [], logs: [] }) })
    expect(html).toContain('metric-day-none')
    expect(html).toContain('&quot;breakdowns&quot;')
    expect(html).toContain('&quot;logs&quot;')
    expect(html).toContain('Metric sources')
  })
  it('shows a failed read with a retry', () => {
    const html = body({ status: 'failed', message: 'boom' }, { onRetry: () => {} })
    expect(html).toContain('The day could not be read: boom')
    expect(html).toContain('Try again')
  })
})

describe('day draft', () => {
  const input = (d?: MetricDayDetail, locale: 'en' | 'es' = 'en') => ({
    locale,
    row: row(),
    day: DAY,
    source: 'Acme analytics · Mixpanel',
    stats: metricDayStats(row(), DAY),
    moved: whatElseMoved([row(), row({ id: 'signup', label: 'Signups', days: series([10, 10, 10, 10, 10, 10, 10, 20]) })], 'checkout.completed', DAY),
    detail: d
  })
  it('carries the metric, the day, the comparison, the movers, the splits and the logs', () => {
    const text = dayDraft(input(detail()))
    expect(text).toContain('Checkout completed')
    expect(text).toContain('checkout.completed')
    expect(text).toContain('Acme analytics · Mixpanel')
    expect(text).toContain(DAY)
    expect(text).toContain('60 against 100 (−40 %)')
    expect(text).toContain('Signups (signup): 20 against 10 (+100 %)')
    expect(text).toContain('android: 20 against 60')
    expect(text).toContain('API logs')
    expect(text).toContain('Say what you could not check')
  })
  it('names people ids only when there are 5 or fewer', () => {
    expect(dayDraft(input(detail({ logs: [logs(5)] })))).toContain('user-1001 (5)')
    const many = dayDraft(input(detail({ logs: [logs(6)] })))
    expect(many).not.toContain('user-1001')
    expect(many).toContain('People in those documents: 6 (their ids are not included)')
  })
  it('is written in Spanish when asked', () => {
    const text = dayDraft(input(detail(), 'es'))
    expect(text).toContain('Investiga qué le pasó a la métrica')
    expect(text).toContain('frente a')
    expect(text).toContain('Di qué no pudiste revisar')
  })
  it('says when the detail did not load or nothing is configured', () => {
    expect(dayDraft(input(undefined))).toContain('did not load')
    expect(dayDraft(input(detail({ breakdowns: [], logs: [] })))).toContain('configures no splits or logs')
  })
})

const src = (over: Partial<PersonLookupSource> = {}): PersonLookupSource => ({ id: 'users:events:acme-analytics', label: 'App events', kind: 'events', provider: 'mixpanel', count: 2, ...over })
const lookup = (over: Partial<PersonLookup> = {}): PersonLookup => ({
  personId: 'user-1001',
  days: 7,
  fromMs: new Date(2026, 2, 1).getTime(),
  toMs: new Date(2026, 2, 8).getTime(),
  readAt: Date.now() - 30_000,
  sources: [src(), src({ id: 'users:profile:acme-campaigns', label: 'Campaign profile', kind: 'profile', provider: 'moengage', count: 0, profile: { plan: 'premium', platform: 'ios' } }), src({ id: 'logs:api', label: 'API logs', kind: 'logs', provider: 'elastic', count: 1 })],
  events: [
    { at: new Date(2026, 2, 8, 10, 30).getTime(), title: 'Checkout Completed', source: 'users:events:acme-analytics', properties: { plan: 'premium' } },
    { at: new Date(2026, 2, 8, 10, 31).getTime(), title: 'Payment declined', detail: 'card_declined', level: 'error', source: 'logs:api' },
    { at: new Date(2026, 2, 7, 9, 0).getTime(), title: 'Slow response', level: 'warning', source: 'logs:api' }
  ],
  ...over
})
const results = (l: PersonLookup, only: string | null = null) => wrap(createElement(PeopleResults, { lookup: l, only, onOnly: () => {}, onInvestigate: () => {} }))

describe('People', () => {
  it('shows a chip per source, the profile attributes and the timeline newest first by day', () => {
    const html = results(lookup())
    expect(html).toContain('App events')
    expect(html).toContain('Mixpanel')
    expect(html).toContain('2 events')
    expect(html).toContain('Campaign profile')
    expect(html).toContain('profile')
    expect(html).toContain('premium')
    expect(html).toContain('Timeline')
    expect(html.indexOf('Payment declined')).toBeLessThan(html.indexOf('Checkout Completed'))
    expect(html.indexOf('Checkout Completed')).toBeLessThan(html.indexOf('Slow response'))
    expect(html.match(/data-testid="people-day"/g)).toHaveLength(2)
    expect(html).toContain('Investigate with Claude')
  })
  it('names the level of an event as text beside its icon', () => {
    const html = results(lookup())
    expect(html).toMatch(/people-level"[^>]*>(<svg[^>]*>.*?<\/svg>)Error</)
    expect(html).toMatch(/people-level"[^>]*>(<svg[^>]*>.*?<\/svg>)Warning</)
  })
  it('filters the timeline to one source', () => {
    const html = results(lookup(), 'logs:api')
    expect(html).not.toContain('Checkout Completed')
    expect(html).toContain('Payment declined')
    expect(html).toContain('aria-pressed="true"')
  })
  it('shows not found, and an error or a used budget in words on the chips (with the source\'s own message), not only "error"', () => {
    const html = results(lookup({ sources: [src({ notFound: true, count: 0 }), src({ id: 'b', label: 'Budgeted', stale: 'budget', count: 0 }), src({ id: 'e', label: 'Broken', error: { code: 'auth', detail: 'HTTP 401' }, count: 0 })] }))
    expect(html).toContain('not found')
    expect(html).toMatch(/people-source-state">Not read: the connection&#x27;s hourly query budget ran out/)
    expect(html).toMatch(/people-source-state">The source refused the credentials\. · HTTP 401</)
    expect(html).not.toContain('· error<')
  })

  it('says on a signed-in Mixpanel chip that a person\'s events are counts per hour', () => {
    const html = results(lookup({ sources: [src({ signIn: true })] }))
    expect(html).toContain('counts per hour')
    expect(html).toContain('with “Sign in with Mixpanel”')
  })
  it('says when the newest events are shown, and when nothing was found', () => {
    expect(results(lookup({ sources: [src({ truncated: true })] }))).toContain('Showing the newest 3.')
    const none = results(lookup({ events: [], sources: [src({ count: 0 }), src({ id: 'p', kind: 'profile', notFound: true, count: 0 })] }))
    expect(none).toContain('Nothing found for user-1001')
    expect(none).not.toContain('data-testid="people-timeline"')
  })
  it('groups by local day and keeps one source when asked', () => {
    const groups = timelineGroups(lookup().events)
    expect(groups.map((g) => g.events.length)).toEqual([2, 1])
    expect(timelineGroups(lookup().events, 'users:events:acme-analytics')).toHaveLength(1)
  })
  const screen = (view: Parameters<typeof PeopleScreen>[0]['view']) => wrap(createElement(PeopleScreen, { profileId: 'acme', view }))
  const view = (over = {}) => ({ enabled: true, demo: false, hasDocument: true, metrics: [], personSources: [{ id: 'users:events:acme-analytics', label: 'App events', kind: 'events' as const, provider: 'mixpanel' }], ...over })
  it('explains each empty state', () => {
    expect(screen(null)).toContain('Reading the metrics')
    expect(screen(view({ hasDocument: false, personSources: undefined }))).toContain('No metrics file')
    const none = screen(view({ personSources: [] }))
    expect(none).toContain('No source names people')
    expect(none).toContain('&quot;users&quot;')
    expect(none).toContain('&quot;userField&quot;')
    expect(none).toContain('Metric sources')
    const ready = screen(view())
    expect(ready).toContain('role="radiogroup"')
    expect(ready).toContain('1 day')
    expect(ready).toContain('30 days')
    expect(ready).toContain('Type an id to look it up in: App events')
  })
})

describe('person draft', () => {
  it('lists the sources, the profile attributes and the timeline newest first', () => {
    const text = personDraft({ locale: 'en', lookup: lookup() })
    expect(text).toContain('user-1001')
    expect(text).toContain('7 days')
    expect(text).toContain('App events (mixpanel): 2 events')
    expect(text).toContain('plan: premium')
    expect(text.indexOf('Payment declined')).toBeLessThan(text.indexOf('Checkout Completed'))
    expect(text).toContain('Error')
    expect(text).toContain('Say what you could not check')
  })
  it('caps the attributes at 20 and the timeline at the newest 120', () => {
    const profile = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`attr${i}`, 'v']))
    const events = Array.from({ length: 150 }, (_, i) => ({ at: 1_000_000 + i * 1000, title: `Event ${i}`, source: 'users:events:acme-analytics' }))
    const text = personDraft({ locale: 'en', lookup: lookup({ events, sources: [src({ profile })] }) })
    expect(text).toContain('attr19: v')
    expect(text).not.toContain('attr20: v')
    expect(text).toContain('Event 149')
    expect(text).toContain('Event 30')
    expect(text).not.toContain('Event 29 ')
    expect(text).toContain('The newest 120 of 150 events')
  })
  it('is written in Spanish and says what could not be read', () => {
    const text = personDraft({ locale: 'es', lookup: lookup({ sources: [src({ error: { code: 'auth' } })], events: [] }) })
    expect(text).toContain('Investiga qué le pasó a la persona')
    expect(text).toContain('No se pudo leer')
    expect(text).toContain('No se encontraron eventos')
  })
})

describe('person draft: contact details', () => {
  it('leaves out attributes that identify or reach the person, and keeps the rest', () => {
    const profile = { $email: 'a@example.com', phone_number: '555-0100', first_name: 'Ann', $city: 'Springfield', $ip: '203.0.113.9', plan: 'pro', push_opt_in: 'true' }
    const text = personDraft({ locale: 'en', lookup: lookup({ sources: [src({ kind: 'profile', count: 0, profile })], events: [] }) })
    for (const hidden of ['a@example.com', '555-0100', 'Ann', 'Springfield', '203.0.113.9']) expect(text).not.toContain(hidden)
    expect(text).toContain('plan: pro')
    expect(text).toContain('push_opt_in: true')
  })

  it('reads the words of a name, not substrings: contact and place fields go, useful ones stay', () => {
    const personal = ['$email', 'e-mail', 'Email', 'userEmail', '$phone', 'phone_number', 'tel', 'whatsapp', 'mobile', 'mobile_number', 'name', '$name', 'first_name', '$first_name', 'lastName', 'username', 'surname',
      '$city', '$region', 'zip', 'street_address', '$ip', 'last_ip', '$last_ip', '$latitude', '$longitude', 'geo_location', '$avatar', 'birthday', 'dob', 'dni', 'tax_id', 'national_id', 'document', 'document_number', 'passport',
      '$ios_devices', '$android_devices', 'push_token', 'u_em', 'u_mb', 'u_fn']
    const useful = ['plan', 'plan_name', 'app_name', 'os_name', 'device_name', 'campaign_name', 'document_status', 'kyc_document_verified', 'mobile_app_version', 'is_mobile', 'capacity', 'ethnicity_group', 'adobe_id',
      '$os', '$app_version_string', '$last_seen', 'country', 'ship_type', 'zipper_color']
    expect(personal.filter((k) => !isPersonalAttribute(k, 'x'))).toEqual([])
    expect(useful.filter((k) => isPersonalAttribute(k, 'x'))).toEqual([])
    // A yes/no says nothing about who the person is.
    expect(isPersonalAttribute('has_push_token', 'true')).toBe(false)
    expect(isPersonalAttribute('push_token', 'f00d-beef')).toBe(true)
  })
})

describe('chart: looking into a day', () => {
  const days = metricChartDays({ days: series([1, 2, 3]) }, '2026-03-03', 3)
  const chart = (onPick?: (day: string) => void) => wrap(createElement(MetricChart, { days, kind: 'count', label: 'Checkout', onPick }))
  it('offers the readout button only when a day can be picked', () => {
    expect(chart()).not.toContain('metric-chart-look')
    const html = chart(() => {})
    expect(html).toContain('metric-chart-look')
    expect(html).toContain('Look into')
    expect(html).toContain('cursor-pointer')
  })
  it('never offers today (still counting) to look into: only complete days get a pointer', () => {
    const html = chart(() => {})
    // Three columns, the last is today: two clickable hit areas.
    expect(html.match(/cursor-pointer/g)).toHaveLength(2)
    const onlyToday = wrap(createElement(MetricChart, { days: metricChartDays({ days: [{ day: '2026-03-03', value: 5 }] }, '2026-03-03', 1), kind: 'count', label: 'Checkout', onPick: () => {} }))
    expect(onlyToday).not.toContain('metric-chart-look')
  })

  it('maps keys to the picked column and to looking into it', () => {
    expect(chartKey('ArrowLeft', null, 3, 1)).toEqual({ picked: 1 })
    expect(chartKey('ArrowRight', 0, 3, 0)).toEqual({ picked: 1 })
    expect(chartKey('Escape', 1, 3, 1)).toEqual({ picked: null })
    expect(chartKey('Enter', 2, 3, 2)).toEqual({ picked: 2, look: 2 })
    expect(chartKey(' ', null, 3, 1)).toEqual({ picked: null, look: 1 })
    expect(chartKey('Enter', null, 3, null)).toBeNull()
    expect(chartKey('a', 1, 3, 1)).toBeNull()
    expect(chartKey('Enter', 0, 0, 0)).toBeNull()
  })
  it('puts a look-into button on each row of the list when a handler is given', () => {
    const view = { enabled: true, demo: false, hasDocument: true, metrics: [row()] }
    expect(wrap(createElement(MetricsTable, { view, profileId: 'acme', onLook: () => {} }))).toContain('Look into yesterday of Checkout completed')
    expect(wrap(createElement(MetricsTable, { view, profileId: 'acme' }))).not.toContain('Look into yesterday')
  })
})
