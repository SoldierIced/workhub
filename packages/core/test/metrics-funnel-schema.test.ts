// The parts of the metrics file that make it readable for people who did not set it up: a metric's
// description and goal, a view's funnel, reasons and markers, and a log source's story. Synthetic names only.
import { describe, expect, it } from 'vitest'
import { parseMetricsDocument, type MetricsDocument } from '../src'

const app = { id: 'cart.opened', label: 'Cart opened', connection: 'analytics', query: { type: 'mixpanel.event', event: 'Cart Opened' }, breakdowns: ['$os'] }
const checks = { id: 'credit.checked', label: 'Credit checks', connection: 'elastic', query: { type: 'elastic.count', index: 'logs-shop-*', query: 'event.action:credit_check' }, breakdowns: ['check.reason'] }
const push = { id: 'promo.sent', label: 'Promo push sent', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'cmp-1', stat: 'sent' } }
const paid = { id: 'order.paid', label: 'Orders paid', connection: 'analytics', query: { type: 'mixpanel.event', event: 'Order Paid' } }
const log = { id: 'shop-api', label: 'Shop API', connection: 'elastic', index: 'logs-shop-*', userField: 'user.id' }

const file = (over: Record<string, unknown> = {}): unknown => ({ format: 'workhub.metrics', version: 1, metrics: [app, checks, push, paid], logs: [log], ...over })
const view = (extra: Record<string, unknown>) => ({ views: [{ id: 'checkout', label: 'Checkout', metrics: ['cart.opened', 'order.paid'], ...extra }] })
const errors = (input: unknown): string => {
  const r = parseMetricsDocument(input)
  return r.ok ? '' : r.errors.join('\n')
}
const ok = (input: unknown): MetricsDocument => {
  const r = parseMetricsDocument(input)
  if (!r.ok) throw new Error(r.errors.join('; '))
  return r.document
}

describe('a metric: description and goal', () => {
  it('takes a plain-language description and a goal with one end or both', () => {
    const d = ok(file({ metrics: [{ ...app, description: 'People who opened the cart.', goal: { min: 100 } }, { ...paid, goal: { min: 10, max: 50 } }, checks, push] }))
    expect(d.metrics[0]).toMatchObject({ description: 'People who opened the cart.', goal: { min: 100 } })
    expect(d.metrics[1]!.goal).toEqual({ min: 10, max: 50 })
  })

  it('refuses an empty goal, a min above its max, a negative end, an unknown key and a long description', () => {
    expect(errors(file({ metrics: [{ ...app, goal: {} }] }))).toContain('a goal has a "min", a "max" or both')
    expect(errors(file({ metrics: [{ ...app, goal: { min: 5, max: 4 } }] }))).toContain('is not above its "max"')
    expect(errors(file({ metrics: [{ ...app, goal: { min: -1 } }] }))).toContain('metrics.0.goal.min')
    expect(errors(file({ metrics: [{ ...app, goal: { mni: 1 } }] }))).not.toBe('')
    expect(errors(file({ metrics: [{ ...app, description: 'x'.repeat(201) }] }))).toContain('metrics.0.description')
  })
})

describe('a view: funnel, reasons and markers', () => {
  const funnel = {
    steps: [{ metric: 'cart.opened', label: 'Opened the cart' }, { metric: 'credit.checked' }, { metric: 'order.paid', label: 'Paid' }],
    reasons: [{ step: 2, metric: 'credit.checked', by: 'check.reason', labels: { LOW_SCORE: 'Score too low' } }]
  }

  it('takes steps from any source, reasons on a split the metric has, and markers', () => {
    const d = ok(file(view({ funnel, markers: ['promo.sent'] })))
    expect(d.views![0]!.funnel).toEqual(funnel)
    expect(d.views![0]!.markers).toEqual(['promo.sent'])
  })

  it('takes the raw value of a reason that is not a loss (the people who went on), never an empty one', () => {
    const withPass = { ...funnel, reasons: [{ ...funnel.reasons[0]!, pass: 'APPROVED' }] }
    expect(ok(file(view({ funnel: withPass }))).views![0]!.funnel!.reasons![0]!.pass).toBe('APPROVED')
    expect(errors(file(view({ funnel: { ...funnel, reasons: [{ ...funnel.reasons[0]!, pass: '' }] } })))).toContain('views.0.funnel.reasons.0.pass')
  })

  it('refuses unknown or repeated steps, too few or too many steps', () => {
    expect(errors(file(view({ funnel: { steps: [{ metric: 'cart.opened' }, { metric: 'nope' }] } })))).toContain('funnel step 2: unknown metric "nope"')
    expect(errors(file(view({ funnel: { steps: [{ metric: 'cart.opened' }, { metric: 'cart.opened' }] } })))).toContain('is already a step')
    expect(errors(file(view({ funnel: { steps: [{ metric: 'cart.opened' }] } })))).toContain('views.0.funnel.steps')
    expect(errors(file(view({ funnel: { steps: Array.from({ length: 9 }, () => ({ metric: 'cart.opened' })) } })))).toContain('views.0.funnel.steps')
  })

  it('refuses a reason on the first step or past the last, on a metric that cannot be split, or by a split it does not have', () => {
    const steps = funnel.steps
    expect(errors(file(view({ funnel: { steps, reasons: [{ step: 1, metric: 'credit.checked', by: 'check.reason' }] } })))).toContain('views.0.funnel.reasons.0.step')
    expect(errors(file(view({ funnel: { steps, reasons: [{ step: 4, metric: 'credit.checked', by: 'check.reason' }] } })))).toContain('step 4 is past the last step (3)')
    expect(errors(file(view({ funnel: { steps, reasons: [{ step: 2, metric: 'promo.sent', by: 'x' }] } })))).toContain('a reason is an elastic.count or a mixpanel.event metric')
    expect(errors(file(view({ funnel: { steps, reasons: [{ step: 2, metric: 'credit.checked', by: 'service.name' }] } })))).toContain('"service.name" is not in the "breakdowns" of "credit.checked"')
    expect(errors(file(view({ funnel: { steps, reasons: [{ step: 2, metric: 'gone', by: 'x' }] } })))).toContain('unknown metric "gone"')
    const many = Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`v${i}`, `Label ${i}`]))
    expect(errors(file(view({ funnel: { steps, reasons: [{ step: 2, metric: 'credit.checked', by: 'check.reason', labels: many }] } })))).toContain('at most 30 labels')
  })

  it('refuses unknown, repeated or too many markers', () => {
    expect(errors(file(view({ markers: ['nope'] })))).toContain('marker: unknown metric "nope"')
    expect(errors(file(view({ markers: ['promo.sent', 'promo.sent'] })))).toContain('marker "promo.sent" is listed twice')
    expect(errors(file(view({ markers: Array.from({ length: 6 }, () => 'promo.sent') })))).toContain('views.0.markers')
  })
})

describe('a log source: message fields, story and labels', () => {
  it('keeps a single message field valid and takes a list of them', () => {
    expect(ok(file()).logs![0]!.messageField).toBe('message')
    expect(ok(file({ logs: [{ ...log, messageField: 'event.original' }] })).logs![0]!.messageField).toBe('event.original')
    expect(ok(file({ logs: [{ ...log, messageField: ['error.message', 'message'] }] })).logs![0]!.messageField).toEqual(['error.message', 'message'])
    expect(errors(file({ logs: [{ ...log, messageField: [] }] }))).toContain('logs.0.messageField')
  })

  it('takes a story, value labels and field labels', () => {
    const l = ok(
      file({
        logs: [{ ...log, story: 'Asked {request.amount} → {result.reason}', valueLabels: { 'result.reason': { LOW_SCORE: 'Score too low' } }, fieldLabels: { 'trace.id': 'Trace' } }]
      })
    ).logs![0]!
    expect(l).toMatchObject({ story: 'Asked {request.amount} → {result.reason}', valueLabels: { 'result.reason': { LOW_SCORE: 'Score too low' } }, fieldLabels: { 'trace.id': 'Trace' } })
  })

  it('refuses a story without placeholders or with a bad field, and too many labeled fields', () => {
    expect(errors(file({ logs: [{ ...log, story: 'Nothing to fill' }] }))).toContain('"story" has no {field} placeholder')
    expect(errors(file({ logs: [{ ...log, story: 'Bad {a"b}' }] }))).toContain('"{a"b}" is not a field name')
    expect(errors(file({ logs: [{ ...log, story: 'x'.repeat(201) }] }))).toContain('logs.0.story')
    const fields = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`f${i}`, { a: 'A' }]))
    expect(errors(file({ logs: [{ ...log, valueLabels: fields }] }))).toContain('at most 10 fields')
  })
})
