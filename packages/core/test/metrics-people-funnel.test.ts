import { describe, expect, it } from 'vitest'
import { parseMetricsDocument, peopleFunnelSteps, PEOPLE_FUNNEL_WINDOW_DAYS, resolvePeopleFunnel, type MetricsDocument } from '../src'

const ev = (id: string, event: string, connection = 'analytics', label = id) => ({ id, label, connection, query: { type: 'mixpanel.event', event } })
const base = [ev('a', 'Event A', 'analytics', 'Metric A'), ev('b', 'Event B'), ev('c', 'Event C'), ev('d', 'Event D', 'other'), ev('e', 'Event E', 'other'), ev('f', 'Event F', 'other')]
const count = { id: 'n', label: 'Backend count', connection: 'es', query: { type: 'elastic.count', index: 'orders-*', query: '*', timeField: '@timestamp' } }
const file = (view: Record<string, unknown>, metrics: unknown[] = base): unknown => ({
  format: 'workhub.metrics',
  version: 1,
  metrics,
  views: [{ id: 'v', label: 'View', metrics: (metrics as { id: string }[]).map((m) => m.id), ...view }]
})
const ok = (input: unknown): MetricsDocument => {
  const r = parseMetricsDocument(input)
  if (!r.ok) throw new Error(r.errors.join('; '))
  return r.document
}
const errors = (input: unknown): string[] => {
  const r = parseMetricsDocument(input)
  return r.ok ? [] : r.errors
}
const funnel = (...ids: string[]) => ({ steps: ids.map((metric) => ({ metric })) })
const plan = (view: Record<string, unknown>, metrics?: unknown[]) => {
  const document = ok(file(view, metrics))
  return resolvePeopleFunnel(document, document.views![0]!)
}

describe('the people funnel in the file', () => {
  it('is valid with steps, with a saved report, or with a funnel of two app events on its connection', () => {
    expect(ok(file({ peopleFunnel: { connection: 'analytics', steps: [{ event: 'X' }, { event: 'Y', label: 'Why' }] } })).views![0]!.peopleFunnel!.connection).toBe('analytics')
    ok(file({ peopleFunnel: { connection: 'analytics', savedReport: '1001', windowDays: 90 } }))
    ok(file({ funnel: funnel('a', 'b'), peopleFunnel: { connection: 'analytics' } }))
    ok(file({ funnel: funnel('a', 'b') }))
  })

  it('accepts 8 steps and refuses 1 or 9', () => {
    const steps = (n: number) => Array.from({ length: n }, (_, i) => ({ event: `Step ${i}` }))
    ok(file({ peopleFunnel: { connection: 'analytics', steps: steps(8) } }))
    expect(errors(file({ peopleFunnel: { connection: 'analytics', steps: steps(9) } }))).not.toEqual([])
    expect(errors(file({ peopleFunnel: { connection: 'analytics', steps: steps(1) } }))).not.toEqual([])
  })

  it('refuses a block with neither steps nor a report when the funnel does not supply two events, naming the view', () => {
    expect(errors(file({ peopleFunnel: { connection: 'analytics' } })).join(' ')).toContain('view "v"')
    // one app event of that connection is not enough; neither are events of another connection or a backend count
    expect(errors(file({ funnel: funnel('a', 'n'), peopleFunnel: { connection: 'analytics' } }, [...base, count])).join(' ')).toContain('view "v"')
    expect(errors(file({ funnel: funnel('a', 'b'), peopleFunnel: { connection: 'other' } })).join(' ')).toContain('view "v"')
  })

  it('refuses a bad window, a bad report id, an empty event and unknown keys', () => {
    for (const block of [{ windowDays: 0 }, { windowDays: 91 }, { windowDays: 1.5 }, { savedReport: 'abc' }, { savedReport: '' }, { steps: [{ event: '' }, { event: 'Y' }] }, { extra: 1 }, { steps: [{ event: 'X', other: 1 }, { event: 'Y' }] }]) {
      expect(errors(file({ peopleFunnel: { connection: 'analytics', steps: [{ event: 'X' }, { event: 'Y' }], ...block } })), JSON.stringify(block)).not.toEqual([])
    }
  })

  it('keeps the format version 1 and files without the block valid', () => {
    expect(ok(file({})).version).toBe(1)
  })
})

describe('resolvePeopleFunnel', () => {
  it('uses the block steps when there are some, with the default window', () => {
    expect(plan({ peopleFunnel: { connection: 'analytics', steps: [{ event: 'X', label: 'First' }, { event: 'Y' }], savedReport: '7' } })).toEqual({
      connection: 'analytics',
      explicit: true,
      steps: [{ event: 'X', label: 'First' }, { event: 'Y' }],
      windowDays: PEOPLE_FUNNEL_WINDOW_DAYS,
      savedReports: [{ id: '7' }],
      skipped: []
    })
    expect(PEOPLE_FUNNEL_WINDOW_DAYS).toBe(7)
  })

  it('takes the steps of the view funnel in order when the block has none, labelled by the funnel step else the metric, and lists what it left out', () => {
    const p = plan({ funnel: { steps: [{ metric: 'a' }, { metric: 'n', label: 'Saved in the backend' }, { metric: 'b', label: 'Second' }] }, peopleFunnel: { connection: 'analytics', windowDays: 3 } }, [...base, count])
    expect(p).toMatchObject({ explicit: true, windowDays: 3, steps: [{ event: 'Event A', label: 'Metric A' }, { event: 'Event B', label: 'Second' }], skipped: ['Saved in the backend'] })
  })

  it('is a saved report only when the block has no steps and the funnel gives none', () => {
    const p = plan({ peopleFunnel: { connection: 'analytics', savedReport: '1001' } })
    expect(p).toMatchObject({ explicit: true, savedReports: [{ id: '1001' }], skipped: [] })
    expect(p!.steps).toBeUndefined()
  })

  it('lists several saved reports in the file order, each with its label, and none for a view without a block', () => {
    const p = plan({ peopleFunnel: { connection: 'analytics', savedReports: [{ id: '20', label: 'Registration' }, { id: '10' }] } })
    expect(p!.savedReports).toEqual([{ id: '20', label: 'Registration' }, { id: '10' }])
    expect(plan({ funnel: { steps: [{ metric: 'a' }, { metric: 'b' }] } })!.savedReports).toEqual([])
  })

  it('accepts a list of saved reports instead of one, and refuses both, a repeat, an empty list and more than twelve', () => {
    const view = (peopleFunnel: object) => parseMetricsDocument({ format: 'workhub.metrics', version: 1, metrics: base, views: [{ id: 'v', label: 'V', metrics: ['a'], peopleFunnel: { connection: 'analytics', ...peopleFunnel } }] })
    expect(view({ savedReports: [{ id: '1', label: 'One' }, { id: '2' }] }).ok).toBe(true)
    const both = view({ savedReport: '1', savedReports: [{ id: '2' }] })
    expect(both.ok).toBe(false)
    expect(!both.ok && both.errors.join(' ')).toContain('keep one of them')
    const twice = view({ savedReports: [{ id: '1' }, { id: '1' }] })
    expect(!twice.ok && twice.errors.join(' ')).toContain('listed twice')
    expect(view({ savedReports: [] }).ok).toBe(false)
    expect(view({ savedReports: [{ id: 'abc' }] }).ok).toBe(false)
    expect(view({ savedReports: Array.from({ length: 13 }, (_, i) => ({ id: String(i + 1) })) }).ok).toBe(false)
    expect(view({ savedReports: Array.from({ length: 12 }, (_, i) => ({ id: String(i + 1) })) }).ok).toBe(true)
  })

  it('without a block, needs two app events of one connection in the funnel and says it is not explicit', () => {
    expect(plan({ funnel: funnel('a', 'b', 'n') }, [...base, count])).toMatchObject({ connection: 'analytics', explicit: false, steps: [{ event: 'Event A' }, { event: 'Event B' }], skipped: ['Backend count'] })
    expect(plan({ funnel: funnel('a', 'd') })).toBeUndefined()
    expect(plan({ funnel: funnel('a', 'n') }, [...base, count])).toBeUndefined()
    expect(plan({})).toBeUndefined()
  })

  it('picks the connection with the most steps, and on a tie the one whose step comes first', () => {
    expect(plan({ funnel: funnel('a', 'd', 'e', 'f') })).toMatchObject({ connection: 'other', steps: [{ event: 'Event D' }, { event: 'Event E' }, { event: 'Event F' }], skipped: ['Metric A'] })
    expect(plan({ funnel: funnel('d', 'a', 'b', 'e') })).toMatchObject({ connection: 'other', skipped: ['Metric A', 'b'] })
    expect(plan({ funnel: funnel('d', 'a', 'e', 'b') })).toMatchObject({ connection: 'other' })
  })
})

describe('peopleFunnelSteps', () => {
  it('gives shares as percentages with one decimal, and what was lost', () => {
    const steps = peopleFunnelSteps({ steps: [{ name: 'A', count: 248 }, { name: 'B', count: 32 }, { name: 'C', count: 24 }] }, ['One', undefined, 'Three'], ['ea', 'eb', 'ec'])
    expect(steps).toEqual([
      { label: 'One', event: 'ea', count: 248 },
      { label: 'B', event: 'eb', count: 32, ofPrevious: 12.9, ofFirst: 12.9, lost: 216 },
      { label: 'Three', event: 'ec', count: 24, ofPrevious: 75, ofFirst: 9.7, lost: 8 }
    ])
  })

  it('has no shares over a first step of 0 or a previous step of 0, and never a negative loss', () => {
    const zero = peopleFunnelSteps({ steps: [{ name: 'A', count: 0 }, { name: 'B', count: 0 }] })
    expect(zero[1]).toEqual({ label: 'B', count: 0, lost: 0 })
    const up = peopleFunnelSteps({ steps: [{ name: 'A', count: 10 }, { name: 'B', count: 15 }, { name: 'C', count: 0 }, { name: 'D', count: 3 }] })
    expect(up[1]).toMatchObject({ ofPrevious: 150, ofFirst: 150, lost: 0 })
    expect(up[3]).toEqual({ label: 'D', count: 3, ofFirst: 30, lost: 0 })
  })
})
