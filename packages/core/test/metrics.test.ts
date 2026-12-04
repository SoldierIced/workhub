import { describe, expect, it } from 'vitest'
import {
  metricAbsentIsZero,
  METRICS_MAX,
  METRIC_QUERY_PROVIDER,
  changedMetricIds,
  flowCoverage,
  flowMeasures,
  flowMetricParts,
  flowParts,
  mergeMetricHistory,
  METRIC_HISTORY_DAYS,
  METRIC_IMPORT_DAYS,
  metricDefinitions,
  metricHistoryGap,
  metricHistoryKey,
  metricKind,
  metricLagDays,
  metricRefreshMinutes,
  metricSamples,
  metricSettleDays,
  metricStored,
  parseFlowMap,
  parseMetricsDocument,
  PROFILE_CONNECTION_KINDS,
  ratioDays,
  type MetricHistory,
  type MetricsDocument,
  type MetricSpec
} from '../src'
import { addDays, localDay } from '../src/alerts/days'

const doc = (metrics: unknown[]): unknown => ({ format: 'workhub.metrics', version: 1, metrics })
const parsed = (metrics: unknown[]): MetricsDocument => {
  const r = parseMetricsDocument(doc(metrics))
  if (!r.ok) throw new Error(r.errors.join('; '))
  return r.document
}
const event = { id: 'checkout.done', label: 'Checkout done', connection: 'analytics', query: { type: 'mixpanel.event', event: 'Checkout Done' } }
const funnel = { id: 'signup.funnel', label: 'Sign-up funnel', connection: 'analytics', query: { type: 'mixpanel.funnel', funnelId: '42' } }
const campaign = { id: 'push.delivered', label: 'Push delivered', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'c-1', stat: 'delivered' } }
const count = { id: 'orders.created', label: 'Orders created', connection: 'elastic', query: { type: 'elastic.count', index: 'logs-*' } }
const ratio = { id: 'push.reach', label: 'Pushes per order', query: { type: 'ratio', numerator: 'push.delivered', denominator: 'orders.created' } }

// 10:00 on a Monday, local time.
const NOW = new Date(2026, 5, 15, 10).getTime()
const TODAY = localDay(NOW)

describe('metrics file', () => {
  it('reads every query type and fills the defaults', () => {
    const d = parsed([event, funnel, campaign, count, ratio])
    expect(d.metrics.map((m) => m.direction)).toEqual(['downIsBad', 'downIsBad', 'downIsBad', 'downIsBad', 'downIsBad'])
    expect(d.metrics[0]!.query).toEqual({ type: 'mixpanel.event', event: 'Checkout Done', count: 'total' })
    expect(d.metrics[3]!.query).toEqual({ type: 'elastic.count', index: 'logs-*', query: '*', timeField: '@timestamp' })
    expect(d.metrics[4]!.query).toEqual({ type: 'ratio', numerator: 'push.delivered', denominator: 'orders.created', over100: false })
  })

  it('refuses a repeated id, a read metric without a connection and a ratio with one', () => {
    const r = parseMetricsDocument(doc([event, event, { ...count, connection: undefined }, campaign, count, { ...ratio, connection: 'x' }]))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.errors).toContain('metric "checkout.done" is defined twice')
    expect(r.errors).toContain('metric "orders.created": a elastic.count metric needs a "connection"')
    expect(r.errors).toContain('metric "push.reach": a ratio has no "connection"')
  })

  it('refuses a ratio of an unknown metric, of itself twice and of another ratio', () => {
    const other = { id: 'r2', label: 'R2', query: { type: 'ratio', numerator: 'push.reach', denominator: 'nope' } }
    const same = { id: 'r3', label: 'R3', query: { type: 'ratio', numerator: 'orders.created', denominator: 'orders.created' } }
    const r = parseMetricsDocument(doc([campaign, count, ratio, other, same]))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.errors).toContain('metric "r2": unknown metric "nope"')
    expect(r.errors).toContain('metric "r2": "push.reach" is a ratio; a ratio divides two read metrics')
    expect(r.errors).toContain('metric "r3": numerator and denominator are the same metric')
  })

  it('refuses another format, more than 200 metrics, a link that is not http and a lag outside 1 to 4', () => {
    expect(parseMetricsDocument({ format: 'workhub.board', version: 1, metrics: [] }).ok).toBe(false)
    expect(METRICS_MAX).toBe(200)
    expect(parseMetricsDocument(doc(Array.from({ length: METRICS_MAX + 1 }, (_, i) => ({ ...event, id: `m${i}` })))).ok).toBe(false)
    expect(parseMetricsDocument(doc(Array.from({ length: METRICS_MAX }, (_, i) => ({ ...event, id: `m${i}` })))).ok).toBe(true)
    expect(parseMetricsDocument(doc([{ ...event, link: 'javascript:alert(1)' }])).ok).toBe(false)
    expect(parseMetricsDocument(doc([{ ...event, lagDays: 0 }])).ok).toBe(false)
    expect(parseMetricsDocument(doc([{ ...event, lagDays: 5 }])).ok).toBe(false)
    expect(parseMetricsDocument(doc([{ ...event, lagDays: 4, settleDays: 45 }])).ok).toBe(true)
    // An empty list of environments would hide the metric on every map: left out means all of them.
    expect(parseMetricsDocument(doc([{ ...event, environments: [] }])).ok).toBe(false)
    expect(parseMetricsDocument(doc([{ ...event, environments: ['production'] }])).ok).toBe(true)
  })

  it('says what each metric is: kind, days open and days before it is scored', () => {
    const d = parsed([event, funnel, campaign, count, ratio, { id: 'big', label: 'Big', query: { type: 'ratio', numerator: 'signup.funnel', denominator: 'orders.created', over100: true } }])
    const by = (id: string): MetricSpec => d.metrics.find((m) => m.id === id)!
    expect(d.metrics.map(metricKind)).toEqual(['count', 'rate', 'count', 'count', 'rate', 'count'])
    expect(metricSettleDays(by('checkout.done'))).toBe(3)
    expect(metricSettleDays(by('signup.funnel'))).toBe(14)
    expect(metricSettleDays({ ...by('signup.funnel'), settleDays: 30 })).toBe(30)
    expect(metricLagDays(d, by('checkout.done'))).toBe(1)
    expect(metricLagDays(d, by('signup.funnel'))).toBe(3)
    // A ratio waits for the slower of its members.
    expect(metricLagDays(d, by('push.reach'))).toBe(1)
    expect(metricLagDays(d, by('big'))).toBe(3)
  })

  it('lists the metrics whose history no longer stands when the file changes', () => {
    const before = parsed([event, campaign, count, ratio])
    expect(changedMetricIds(undefined, before)).toEqual([])
    expect(changedMetricIds(before, before)).toEqual([])
    expect(changedMetricIds(before, undefined)).toEqual(['checkout.done', 'push.delivered', 'orders.created', 'push.reach'])
    // A label is not what the numbers are: nothing is forgotten.
    expect(changedMetricIds(before, parsed([{ ...event, label: 'Renamed' }, campaign, count, ratio]))).toEqual([])
    // A member that reads something else changes the ratio too; a removed metric is gone.
    const after = parsed([campaign, { ...count, query: { type: 'elastic.count', index: 'other-*' } }, ratio])
    expect(changedMetricIds(before, after)).toEqual(['checkout.done', 'orders.created', 'push.reach'])
    expect(changedMetricIds(before, parsed([{ ...event, connection: 'other' }, campaign, count, ratio]))).toEqual(['checkout.done'])
  })
})

describe('metric connections', () => {
  it('are not bound by a profile and refresh between 15 minutes and a day', () => {
    expect(PROFILE_CONNECTION_KINDS).not.toContain('metrics')
    expect(metricRefreshMinutes({ kind: 'metrics', settings: {} })).toBe(60)
    expect(metricRefreshMinutes({ kind: 'metrics', settings: { refreshMinutes: '5' } })).toBe(15)
    expect(metricRefreshMinutes({ kind: 'metrics', settings: { refreshMinutes: '99999' } })).toBe(1440)
    expect(metricRefreshMinutes({ kind: 'metrics', settings: { refreshMinutes: 'soon' } })).toBe(60)
    // An Elastic health connection has no metrics setting of its own.
    expect(metricRefreshMinutes({ kind: 'health', settings: { refreshMinutes: '1' } })).toBe(30)
  })
})

describe('metric history', () => {
  const q = { type: 'mixpanel.event', event: 'A', count: 'total' } as const

  it('keys a query by its content, whatever the order of its fields', () => {
    expect(metricHistoryKey(q)).toBe(metricHistoryKey({ count: 'total', event: 'A', type: 'mixpanel.event' }))
    expect(metricHistoryKey(q)).not.toBe(metricHistoryKey({ ...q, count: 'unique' }))
  })

  it('asks for 45 days the first time, then only for the days not final', () => {
    expect(metricHistoryGap(undefined, NOW)).toEqual({ fromDay: addDays(TODAY, -(METRIC_IMPORT_DAYS - 1)), toDay: TODAY })
    const first = mergeMetricHistory(undefined, [{ day: addDays(TODAY, -10), value: 5 }, { day: TODAY, value: 2 }], addDays(TODAY, -44), NOW, 3)
    expect(first).toEqual({ days: [{ day: addDays(TODAY, -10), value: 5 }, { day: TODAY, value: 2 }], readFrom: addDays(TODAY, -44), settledUntil: addDays(TODAY, -4), fetchedAt: NOW })
    // Days up to four days ago are final with settleDays 3: the next read starts three days ago.
    expect(metricHistoryGap(first, NOW)).toEqual({ fromDay: addDays(TODAY, -3), toDay: TODAY })
  })

  it('replaces the days read again, keeps the final ones and drops what the source no longer reports', () => {
    const stored: MetricHistory = { days: [{ day: addDays(TODAY, -6), value: 9 }, { day: addDays(TODAY, -2), value: 4 }, { day: addDays(TODAY, -1), value: 7 }], readFrom: addDays(TODAY, -44), settledUntil: addDays(TODAY, -4), fetchedAt: NOW - 3_600_000 }
    const next = mergeMetricHistory(stored, [{ day: addDays(TODAY, -1), value: 8, base: 20 }, { day: TODAY, value: 1 }], addDays(TODAY, -3), NOW, 3)
    expect(next.days).toEqual([{ day: addDays(TODAY, -6), value: 9 }, { day: addDays(TODAY, -1), value: 8, base: 20 }, { day: TODAY, value: 1 }])
    expect(next.readFrom).toBe(addDays(TODAY, -44))
    expect(next.settledUntil).toBe(addDays(TODAY, -4))
  })

  it('ignores days outside the range asked, future days and bad values, and forgets days older than the retention', () => {
    const old: MetricHistory = { days: [{ day: addDays(TODAY, -(METRIC_HISTORY_DAYS + 5)), value: 1 }, { day: addDays(TODAY, -20), value: 2 }], readFrom: addDays(TODAY, -(METRIC_HISTORY_DAYS + 5)), settledUntil: addDays(TODAY, -4), fetchedAt: 0 }
    const next = mergeMetricHistory(
      old,
      [{ day: addDays(TODAY, -9), value: 3 }, { day: addDays(TODAY, 1), value: 3 }, { day: TODAY, value: Number.NaN }, { day: 'yesterday', value: 3 }, { day: addDays(TODAY, -1), value: -1 }],
      addDays(TODAY, -3),
      NOW,
      3
    )
    expect(next.days).toEqual([{ day: addDays(TODAY, -20), value: 2 }])
    expect(next.readFrom).toBe(addDays(TODAY, -(METRIC_HISTORY_DAYS - 1)))
  })

  it('asks for fewer days when the provider allows fewer per read', () => {
    expect(metricHistoryGap(undefined, NOW, 14)).toEqual({ fromDay: addDays(TODAY, -13), toDay: TODAY })
    const stale: MetricHistory = { days: [{ day: addDays(TODAY, -40), value: 6 }], readFrom: addDays(TODAY, -44), settledUntil: addDays(TODAY, -30), fetchedAt: 0 }
    expect(metricHistoryGap(stale, NOW, 14).fromDay).toBe(addDays(TODAY, -13))
    expect(metricHistoryGap(stale, NOW).fromDay).toBe(addDays(TODAY, -29))
  })

  it('does not call the days it skipped read: after a long pause, what was read starts again', () => {
    const stale: MetricHistory = { days: [{ day: addDays(TODAY, -40), value: 6 }], readFrom: addDays(TODAY, -44), settledUntil: addDays(TODAY, -30), fetchedAt: 0 }
    // A read that reaches back to the day after the last final one joins the two stretches.
    expect(mergeMetricHistory(stale, [], addDays(TODAY, -29), NOW, 3).readFrom).toBe(addDays(TODAY, -44))
    // A shorter read leaves a hole: the old value stays, the days in the hole are not counted as read.
    const next = mergeMetricHistory(stale, [{ day: addDays(TODAY, -1), value: 2 }], addDays(TODAY, -13), NOW, 3)
    expect(next.days).toEqual([{ day: addDays(TODAY, -40), value: 6 }, { day: addDays(TODAY, -1), value: 2 }])
    expect(next.readFrom).toBe(addDays(TODAY, -13))
  })

  it('keeps a funnel day open for two weeks', () => {
    const h = mergeMetricHistory(undefined, [], addDays(TODAY, -44), NOW, 14)
    expect(h.settledUntil).toBe(addDays(TODAY, -15))
    expect(metricHistoryGap(h, NOW).fromDay).toBe(addDays(TODAY, -14))
  })
})

describe('metrics as an alert source', () => {
  const d = parsed([event, funnel, campaign, count, ratio])
  const history = (days: [number, number][], fetchedAt = NOW): MetricHistory => ({ days: days.map(([back, value]) => ({ day: addDays(TODAY, -back), value })), readFrom: addDays(TODAY, -44), settledUntil: addDays(TODAY, -4), fetchedAt })

  it('describes each metric to the alert rules', () => {
    expect(metricDefinitions(parsed([{ ...event, expectDaily: true, link: 'https://example.com/b' }, funnel, ratio, campaign, count]))).toEqual([
      { id: 'metrics.checkout.done', label: 'Checkout done', source: 'metrics', direction: 'downIsBad', kind: 'count', absentIsZero: true, expectDaily: true, link: 'https://example.com/b' },
      { id: 'metrics.signup.funnel', label: 'Sign-up funnel', source: 'metrics', direction: 'downIsBad', kind: 'rate' },
      { id: 'metrics.push.reach', label: 'Pushes per order', source: 'metrics', direction: 'downIsBad', kind: 'rate' },
      { id: 'metrics.push.delivered', label: 'Push delivered', source: 'metrics', direction: 'downIsBad', kind: 'count', absentIsZero: true },
      { id: 'metrics.orders.created', label: 'Orders created', source: 'metrics', direction: 'downIsBad', kind: 'count', absentIsZero: true }
    ])
  })

  it('never sends the day in course, and waits three days for a funnel', () => {
    const stored: Record<string, MetricHistory> = { 'checkout.done': history([[2, 90], [1, 100], [0, 12]]), 'signup.funnel': history([[4, 40], [3, 41], [2, 20], [1, 5], [0, 1]]) }
    const got = metricSamples(d, (spec) => stored[spec.id], NOW)
    const of = (metric: string) => got.samples.filter((s) => s.metric === metric).map((s) => [s.day, s.value])
    expect(of('metrics.checkout.done')).toEqual([[addDays(TODAY, -2), 90], [addDays(TODAY, -1), 100]])
    expect(of('metrics.signup.funnel')).toEqual([[addDays(TODAY, -4), 40], [addDays(TODAY, -3), 41]])
    expect(got.samples.every((s) => s.source === 'metrics' && s.subject === s.metric.slice('metrics.'.length))).toBe(true)
    // Covered: every day read up to the newest day scored, so a count's empty day is a zero and today is unknown.
    const covered = (metric: string) => got.covered!.filter((c) => c.metric === metric).map((c) => c.day)
    expect(covered('metrics.checkout.done')).toHaveLength(44)
    expect(covered('metrics.checkout.done').at(-1)).toBe(addDays(TODAY, -1))
    expect(covered('metrics.signup.funnel').at(-1)).toBe(addDays(TODAY, -3))
    // Never read: nothing is said about it.
    expect(covered('metrics.orders.created')).toEqual([])
  })

  it('stamps a sample with the moment its day could be scored, so a silent metric is seen as missing', () => {
    const stored: Record<string, MetricHistory> = { 'checkout.done': history([[3, 90], [1, 100]]), 'signup.funnel': history([[3, 41]]) }
    const got = metricSamples(d, (spec) => stored[spec.id], NOW)
    const midnight = new Date(2026, 5, 15).getTime()
    expect(got.samples.find((s) => s.metric === 'metrics.checkout.done' && s.day === addDays(TODAY, -1))!.at).toBe(midnight)
    expect(got.samples.find((s) => s.metric === 'metrics.checkout.done' && s.day === addDays(TODAY, -3))!.at).toBe(midnight - 2 * 86_400_000)
    // The funnel's newest scored day is three days old and counts as fresh today.
    expect(got.samples.find((s) => s.metric === 'metrics.signup.funnel')!.at).toBe(midnight)
  })

  it('computes a ratio from its members, for the days both have and the denominator is not zero', () => {
    expect(ratioDays([{ day: 'a', value: 30 }, { day: 'b', value: 5 }, { day: 'c', value: 1 }, { day: 'd', value: 250 }], [{ day: 'a', value: 40 }, { day: 'b', value: 0 }, { day: 'd', value: 100 }])).toEqual([
      { day: 'a', value: 75, base: 40 },
      { day: 'd', value: 250, base: 100 }
    ])
    const stored: Record<string, MetricHistory> = { 'push.delivered': history([[2, 30], [1, 45]]), 'orders.created': history([[2, 40], [1, 50]], NOW - 86_400_000) }
    const got = metricSamples(d, (spec) => stored[spec.id], NOW)
    // The ratio is scored and covered only as far as the member read longest ago was read complete:
    // the orders were last read yesterday, so yesterday's ratio is not final yet.
    expect(got.samples.filter((s) => s.metric === 'metrics.push.reach').map((s) => [s.day, s.value, s.base])).toEqual([[addDays(TODAY, -2), 75, 40]])
    expect(got.covered!.filter((c) => c.metric === 'metrics.push.reach').at(-1)!.day).toBe(addDays(TODAY, -2))
    const fresh: Record<string, MetricHistory> = { ...stored, 'orders.created': history([[2, 40], [1, 50]]) }
    expect(metricSamples(d, (spec) => fresh[spec.id], NOW).samples.filter((s) => s.metric === 'metrics.push.reach').map((s) => [s.day, s.value, s.base])).toEqual([[addDays(TODAY, -2), 75, 40], [addDays(TODAY, -1), 90, 50]])
    // One member never read: no ratio.
    expect(metricSamples(d, (spec) => (spec.id === 'push.delivered' ? stored[spec.id] : undefined), NOW).samples.filter((s) => s.metric === 'metrics.push.reach')).toEqual([])
  })
})

describe('days that were not read complete', () => {
  const d = parsed([event, funnel, campaign, count, ratio])
  const history = (days: [number, number][], fetchedAt = NOW): MetricHistory => ({ days: days.map(([back, value]) => ({ day: addDays(TODAY, -back), value })), readFrom: addDays(TODAY, -44), settledUntil: addDays(TODAY, -4), fetchedAt })
  const YESTERDAY_AFTERNOON = NOW - 86_400_000

  it('does not score a day whose last read happened before it ended', () => {
    // Read yesterday, when yesterday had counted 70 of its usual 100: that is not yesterday's value.
    const stored: Record<string, MetricHistory> = { 'checkout.done': history([[2, 90], [1, 70]], YESTERDAY_AFTERNOON) }
    const got = metricSamples(d, (spec) => stored[spec.id], NOW)
    expect(got.samples.filter((s) => s.metric === 'metrics.checkout.done').map((s) => [s.day, s.value])).toEqual([[addDays(TODAY, -2), 90]])
    expect(got.covered!.filter((c) => c.metric === 'metrics.checkout.done').at(-1)!.day).toBe(addDays(TODAY, -2))
    // Read again today: yesterday is complete and is scored.
    const after: Record<string, MetricHistory> = { 'checkout.done': history([[2, 90], [1, 100]]) }
    expect(metricSamples(d, (spec) => after[spec.id], NOW).samples.filter((s) => s.metric === 'metrics.checkout.done').map((s) => [s.day, s.value])).toEqual([[addDays(TODAY, -2), 90], [addDays(TODAY, -1), 100]])
  })

  it('does not fill a count with a zero for a day that was not read after it ended', () => {
    // Read ten minutes into yesterday: nothing counted yet, and nothing can be said about yesterday.
    const stored: Record<string, MetricHistory> = { 'checkout.done': history([[3, 95], [2, 90]], YESTERDAY_AFTERNOON) }
    expect(metricSamples(d, (spec) => stored[spec.id], NOW).covered!.some((c) => c.metric === 'metrics.checkout.done' && c.day === addDays(TODAY, -1))).toBe(false)
  })

  it('does not call a metric missing while its newest days wait for a read', () => {
    const upToDate: Record<string, MetricHistory> = { 'checkout.done': history([[3, 95], [2, 90], [1, 70]], YESTERDAY_AFTERNOON) }
    const waiting = metricSamples(d, (spec) => upToDate[spec.id], NOW).samples.filter((s) => s.metric === 'metrics.checkout.done')
    // It had the last complete day at its last read and nobody tried since (the app was closed): the clock of "missing data" starts now.
    expect(waiting.at(-1)).toMatchObject({ day: addDays(TODAY, -2), at: NOW })
    // Its reads fail since three hours ago: the clock started then, and does not move with every evaluation.
    const failingSince = NOW - 3 * 3_600_000
    for (const at of [NOW, NOW + 3_600_000, NOW + 20 * 3_600_000]) {
      const day = addDays(TODAY, -2)
      expect(metricSamples(d, (spec) => upToDate[spec.id], at, () => failingSince).samples.filter((s) => s.metric === 'metrics.checkout.done' && s.day === day).at(-1)!.at).toBe(failingSince)
    }
    // A metric that was already silent at its last read keeps its real clock.
    const silent: Record<string, MetricHistory> = { 'checkout.done': history([[3, 95]], YESTERDAY_AFTERNOON) }
    const midnight = new Date(2026, 5, 15).getTime()
    expect(metricSamples(d, (spec) => silent[spec.id], NOW).samples.filter((s) => s.metric === 'metrics.checkout.done').at(-1)).toMatchObject({ day: addDays(TODAY, -3), at: midnight - 2 * 86_400_000 })
  })

  it('gives a ratio 0 % on a read day when its numerator count stopped', () => {
    expect(ratioDays([{ day: '2026-06-09', value: 480 }], [{ day: '2026-06-09', value: 500 }, { day: '2026-06-10', value: 510 }, { day: '2026-06-12', value: 9 }], { from: '2026-06-01', through: '2026-06-11' })).toEqual([
      { day: '2026-06-09', value: 96, base: 500 },
      { day: '2026-06-10', value: 0, base: 510 }
    ])
    // Pushes stop while orders go on: the ratio drops to zero instead of having no value.
    const stored: Record<string, MetricHistory> = { 'push.delivered': history([[2, 30]]), 'orders.created': history([[2, 40], [1, 50]]) }
    expect(metricSamples(d, (spec) => stored[spec.id], NOW).samples.filter((s) => s.metric === 'metrics.push.reach').map((s) => [s.day, s.value, s.base])).toEqual([[addDays(TODAY, -2), 75, 40], [addDays(TODAY, -1), 0, 50]])
  })

  it('does not call a ratio 0 % on a day its numerator was not read after it ended', () => {
    // The pushes were last read ten minutes into yesterday; the orders today, with all of yesterday.
    const stored: Record<string, MetricHistory> = { 'push.delivered': history([[2, 30]], YESTERDAY_AFTERNOON), 'orders.created': history([[2, 40], [1, 50]]) }
    expect(metricStored(d, d.metrics.find((m) => m.id === 'push.reach')!, (spec) => stored[spec.id])!.days).toEqual([{ day: addDays(TODAY, -2), value: 75, base: 40 }])
  })
})

describe('a flow map part that shows a metric', () => {
  const map = (over: Record<string, unknown> = {}): unknown => ({
    version: 1,
    id: 'checkout',
    name: 'Checkout',
    lanes: [{ id: 'app', label: 'App' }],
    nodes: [
      { id: 'bff', lane: 'app', label: 'BFF', measure: { type: 'apm.transaction', service: 'shop-bff', transaction: 'POST /checkout' } },
      { id: 'event', lane: 'app', label: 'Checkout done', measure: { type: 'metric', id: 'checkout.done' } },
      { id: 'plain', lane: 'app', label: 'Plain' }
    ],
    edges: [{ from: 'bff', to: 'event', measure: { type: 'metric', id: 'push.delivered' } }],
    stages: [{ id: 'sent', label: 'Sent', measure: { type: 'metric', id: 'push.reach' } }],
    ...over
  })

  it('is kept apart from the APM measures', () => {
    const r = parseFlowMap(map())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(flowMeasures(r.map).map((m) => m.key)).toEqual(['bff'])
    expect(flowMetricParts(r.map)).toEqual([
      { key: 'bff->event', of: 'edges', id: 'push.delivered' },
      { key: 'event', of: 'nodes', id: 'checkout.done' },
      { key: 'sent', of: 'stages', id: 'push.reach' }
    ])
    expect(flowParts(r.map).map((p) => [p.key, p.measured, p.metric])).toEqual([
      ['bff->event', false, 'push.delivered'],
      ['bff', true, undefined],
      ['event', false, 'checkout.done'],
      ['plain', false, undefined],
      ['sent', false, 'push.reach']
    ])
    const coverage = flowCoverage(r.map, { at: 0, windowHours: 24, edges: {}, nodes: {}, stages: {}, errors: {} })
    expect(coverage).toMatchObject({ total: 5, measured: 1, metrics: 3 })
    expect(coverage.unmeasured.map((p) => p.key)).toEqual(['plain'])
    expect(coverage.noData.map((p) => p.key)).toEqual(['bff'])
  })

  it('cannot be the entry of the flow nor carry limits', () => {
    expect(parseFlowMap(map({ entry: { type: 'metric', id: 'checkout.done' } })).ok).toBe(false)
    const limited = parseFlowMap(map({ alerts: { parts: { event: { p95Ms: 100 } } } }))
    expect(limited.ok).toBe(false)
    if (!limited.ok) expect(limited.errors).toEqual(['alerts.parts: part "event" shows a metric; limits apply to APM measures'])
    expect(parseFlowMap(map({ alerts: { parts: { bff: { p95Ms: 100 } } } })).ok).toBe(true)
  })
})

describe('a chart of a MoEngage dashboard as a metric', () => {
  const chart = (query: object) => parseMetricsDocument({ format: 'workhub.metrics', version: 1, metrics: [{ id: 'cr', label: 'Conversion', connection: 'engage', query: { type: 'moengage.chart', dashboardId: 'a'.repeat(24), chartId: 'b'.repeat(24), ...query } }] })

  it('takes a dashboard and a chart id, a series and what it is a share of', () => {
    const plain = chart({})
    expect(plain.ok).toBe(true)
    expect(plain.ok && metricKind(plain.document.metrics[0]!)).toBe('count')
    const rate = chart({ series: '3', over: '1' })
    expect(rate.ok && metricKind(rate.document.metrics[0]!)).toBe('rate')
    expect(chart({ series: 'B' }).ok).toBe(true)
    expect(METRIC_QUERY_PROVIDER['moengage.chart']).toBe('moengage')
  })

  it('does not read a day without a value as zero (the chart has its own period), and settles a conversion like a funnel', () => {
    const count = chart({ series: 'A' })
    const rate = chart({ series: '3', over: '1' })
    if (!count.ok || !rate.ok) throw new Error('not parsed')
    expect(metricAbsentIsZero(count.document.metrics[0]!)).toBe(false)
    expect(metricAbsentIsZero(rate.document.metrics[0]!)).toBe(false)
    // A plain count read over the days asked is still a zero when nothing is stored.
    const plain = parseMetricsDocument(doc([event]))
    expect(plain.ok && metricAbsentIsZero(plain.document.metrics[0]!)).toBe(true)
    expect(metricSettleDays(rate.document.metrics[0]!)).toBe(14)
    expect(metricLagDays(rate.document, rate.document.metrics[0]!)).toBe(3)
    expect(metricSettleDays(count.document.metrics[0]!)).toBe(3)
    expect(metricLagDays(count.document, count.document.metrics[0]!)).toBe(1)
  })

  it('refuses ids that are not 24 hex characters and a series that is not a step or a letter', () => {
    expect(chart({ dashboardId: 'xyz' }).ok).toBe(false)
    expect(chart({ chartId: 'a'.repeat(23) }).ok).toBe(false)
    expect(chart({ series: 'step 3' }).ok).toBe(false)
    expect(chart({ over: '' }).ok).toBe(false)
  })
})
