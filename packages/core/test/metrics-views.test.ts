import { describe, expect, it } from 'vitest'
import { changedMetricIds, METRIC_QUERY_PROVIDER, METRIC_VIEWS_MAX, metricKind, metricLagDays, metricSettleDays, parseMetricsDocument, type MetricsDocument } from '../src'

const file = (extra: Record<string, unknown>, metrics: unknown[] = [event, report]): unknown => ({ format: 'workhub.metrics', version: 1, metrics, ...extra })
const ok = (input: unknown): MetricsDocument => {
  const r = parseMetricsDocument(input)
  if (!r.ok) throw new Error(r.errors.join('; '))
  return r.document
}
const errors = (input: unknown): string[] => {
  const r = parseMetricsDocument(input)
  return r.ok ? [] : r.errors
}

const event = { id: 'checkout.done', label: 'Checkout done', connection: 'analytics', query: { type: 'mixpanel.event', event: 'Checkout Done' } }
const report = { id: 'checkout.report', label: 'Checkout (report)', connection: 'analytics', query: { type: 'mixpanel.report', bookmarkId: '987654' } }
const logs = [{ id: 'backend-errors', label: 'Backend errors', connection: 'elastic', index: 'logs-*', userField: 'user.id' }]
const mixpanelUser = { type: 'mixpanel.user', connection: 'analytics' }

describe('a saved Mixpanel report as a metric', () => {
  it('reads with its defaults and is answered by Mixpanel', () => {
    const document = ok(file({}))
    expect(document.metrics[1]!.query).toEqual({ type: 'mixpanel.report', bookmarkId: '987654', as: 'count' })
    expect(METRIC_QUERY_PROVIDER['mixpanel.report']).toBe('mixpanel')
  })

  it('is a count unless it says rate, and settles like a count either way', () => {
    const rate = { ...report, query: { ...report.query, series: 'Conversion', segment: 'iOS', as: 'rate' } }
    const document = ok(file({}, [report, { ...rate, id: 'checkout.rate' }]))
    expect(document.metrics.map((m) => metricKind(m))).toEqual(['count', 'rate'])
    expect(document.metrics.map((m) => metricSettleDays(m))).toEqual([3, 3])
    expect(document.metrics.map((m) => metricLagDays(document, m))).toEqual([1, 1])
  })

  it('refuses an id that is not a number, an unknown "as" and breakdowns', () => {
    expect(errors(file({}, [{ ...report, query: { type: 'mixpanel.report', bookmarkId: 'abc' } }])).join('\n')).toMatch(/a report id is a number/)
    expect(errors(file({}, [{ ...report, query: { type: 'mixpanel.report', bookmarkId: '1', as: 'share' } }]))).not.toEqual([])
    expect(errors(file({}, [{ ...report, breakdowns: ['$os'] }]))).toEqual(['metric "checkout.report": only a mixpanel.event or an elastic.count metric has "breakdowns"'])
  })

  it('starts a new history when it reads another series', () => {
    const before = ok(file({}))
    const after = ok(file({}, [event, { ...report, query: { ...report.query, series: 'B' } }]))
    expect(changedMetricIds(before, after)).toEqual(['checkout.report'])
  })
})

describe('idFrom', () => {
  it('is accepted on a log source with a userField and on a moengage.user source, with a mixpanel.user source', () => {
    const document = ok(file({ logs: [{ ...logs[0], idFrom: 'customer_id' }], users: [mixpanelUser, { type: 'moengage.user', connection: 'engage', idFrom: '$distinct_id' }] }))
    expect(document.logs![0]!.idFrom).toBe('customer_id')
    expect(document.users![1]!.idFrom).toBe('$distinct_id')
  })

  it('needs a mixpanel.user source', () => {
    expect(errors(file({ logs: [{ ...logs[0], idFrom: 'customer_id' }], users: [{ type: 'moengage.user', connection: 'engage', idFrom: 'customer_id' }] }))).toEqual([
      'users: "moengage.user" on "engage": "idFrom" needs a mixpanel.user entry in "users"',
      'log source "backend-errors": "idFrom" needs a mixpanel.user entry in "users"'
    ])
  })

  it('is refused on a mixpanel.user source and on a log source without a userField', () => {
    expect(errors(file({ logs: [{ ...logs[0], userField: undefined, idFrom: 'customer_id' }], users: [{ ...mixpanelUser, idFrom: 'customer_id' }] }))).toEqual([
      'users: "mixpanel.user" on "analytics": only a moengage.user source has "idFrom"',
      'log source "backend-errors": "idFrom" needs a "userField"'
    ])
  })

  it('is a property name: no quotes, backslashes or control characters', () => {
    for (const bad of ['a"b', 'a\\b', 'a\nb', '', 'x'.repeat(201)]) expect(errors(file({ logs: [{ ...logs[0], idFrom: bad }], users: [mixpanelUser] }))).not.toEqual([])
  })
})

describe('views', () => {
  const view = { id: 'checkout', label: 'Checkout', description: 'From cart to paid order.', link: 'https://example.com/boards/checkout', metrics: ['checkout.report', 'checkout.done'], logs: ['backend-errors'], flowMap: 'checkout-flow' }

  it('group metrics, log sources and a flow map, and change no read', () => {
    const document = ok(file({ logs, views: [view] }))
    expect(document.views).toEqual([view])
    expect(changedMetricIds(ok(file({ logs })), document)).toEqual([])
  })

  it('refuse a repeated id, unknown metrics or log sources and a metric listed twice', () => {
    expect(errors(file({ logs, views: [view, { ...view, metrics: ['nope', 'checkout.done', 'checkout.done'], logs: ['gone'] }] }))).toEqual([
      'view "checkout" is defined twice',
      'view "checkout": unknown metric "nope"',
      'view "checkout": metric "checkout.done" is listed twice',
      'view "checkout": unknown log source "gone"'
    ])
  })

  it('keep an optional group, trimmed, up to 60 characters', () => {
    expect(ok(file({ logs, views: [{ ...view, group: '  Payments ' }] })).views![0]!.group).toBe('Payments')
    expect(ok(file({ logs, views: [{ ...view, group: 'g'.repeat(60) }] })).views![0]!.group).toHaveLength(60)
    expect(ok(file({ logs, views: [view] })).views![0]!.group).toBeUndefined()
  })

  it('refuse no metrics, too many of them, a long description, a link that is not http and too many views', () => {
    const many = Array.from({ length: 31 }, () => 'checkout.done')
    for (const bad of [{ metrics: [] }, { metrics: many }, { description: 'x'.repeat(301) }, { group: 'g'.repeat(61) }, { group: '   ' }, { link: 'ftp://example.com' }, { logs: Array.from({ length: 11 }, () => 'backend-errors') }, { flowMap: 'has space' }]) {
      expect(errors(file({ logs, views: [{ ...view, ...bad }] }))).not.toEqual([])
    }
    const views = Array.from({ length: METRIC_VIEWS_MAX + 1 }, (_, i) => ({ ...view, id: `v${i}` }))
    expect(errors(file({ logs, views })).join('\n')).toMatch(/views/)
  })
})
