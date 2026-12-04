// A view's `summary` template: its placeholders, and what the metrics file refuses. Synthetic names only.
import { describe, expect, it } from 'vitest'
import { parseMetricsDocument, parseSummaryTemplate, summaryTemplateErrors, VIEW_SUMMARY_MAX } from '../src'

const ids = new Set(['order.paid', 'cart.opened'])

describe('reading a summary template', () => {
  it('splits text and placeholders, with the metric id, the modifier and the name of the special ones', () => {
    expect(parseSummaryTemplate('{day}: {order.paid} paid, {order.paid:delta}; top: {reason} ({reason:share}).')).toEqual([
      { kind: 'placeholder', raw: '{day}', name: 'day' },
      { kind: 'text', text: ': ' },
      { kind: 'placeholder', raw: '{order.paid}', name: 'order.paid' },
      { kind: 'text', text: ' paid, ' },
      { kind: 'placeholder', raw: '{order.paid:delta}', name: 'order.paid', modifier: 'delta' },
      { kind: 'text', text: '; top: ' },
      { kind: 'placeholder', raw: '{reason}', name: 'reason' },
      { kind: 'text', text: ' (' },
      { kind: 'placeholder', raw: '{reason:share}', name: 'reason', modifier: 'share' },
      { kind: 'text', text: ').' }
    ])
  })

  it('keeps a brace pair that is no placeholder, so it can be refused', () => {
    expect(parseSummaryTemplate('a { b } c')[1]).toEqual({ kind: 'placeholder', raw: '{ b }', name: '' })
  })
})

describe('checking a summary template', () => {
  it('accepts every modifier of a metric, reason and its share, and day', () => {
    const t = '{day} {order.paid} {order.paid:delta} {order.paid:typical} {order.paid:per100} {order.paid:goal} {reason} {reason:share}'
    expect(summaryTemplateErrors(t, ids, true)).toEqual([])
  })

  it('lists every unknown metric and modifier at once, and a malformed pair', () => {
    const errs = summaryTemplateErrors('{nope} {gone:delta} {order.paid:bogus} {day:short} {reason:total} { x }', ids, true)
    expect(errs).toEqual([
      'not a placeholder: { x }',
      'unknown metric in {nope}, {gone:delta}',
      expect.stringContaining('unknown modifier in {order.paid:bogus}, {day:short}, {reason:total}')
    ])
  })

  it('needs a funnel with reasons for {reason}', () => {
    expect(summaryTemplateErrors('{reason}', ids, false)).toEqual(['{reason} needs a funnel with "reasons" in the view'])
  })
})

describe('the metrics file with a view summary', () => {
  const metric = (id: string) => ({ id, label: id, connection: 'analytics', query: { type: 'mixpanel.event', event: id } })
  const file = (summary: string) => ({ format: 'workhub.metrics', version: 1, metrics: [metric('cart'), metric('paid')], views: [{ id: 'checkout', label: 'Checkout', metrics: ['cart', 'paid'], summary }] })

  it('keeps the template', () => {
    const r = parseMetricsDocument(file('{day}, {paid} orders, {paid:delta} than a typical day.'))
    expect(r.ok && r.document.views?.[0]?.summary).toBe('{day}, {paid} orders, {paid:delta} than a typical day.')
  })

  it('names the view and the problems, and refuses an empty or too long template', () => {
    const bad = parseMetricsDocument(file('{missing} and {paid:zzz}'))
    expect(!bad.ok && bad.errors).toEqual(['view "checkout": summary: unknown metric in {missing}', expect.stringContaining('view "checkout": summary: unknown modifier in {paid:zzz}')])
    expect(parseMetricsDocument(file('x'.repeat(VIEW_SUMMARY_MAX + 1))).ok).toBe(false)
    expect(parseMetricsDocument(file('  ')).ok).toBe(false)
  })
})
