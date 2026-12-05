// The summary card's words: a view's sentence template filled from the numbers, the rows a view
// without one falls back to, and how labels are cleaned for a sentence. Synthetic names only.
import { describe, expect, it } from 'vitest'
import { addDays } from '@workhub/core'
import type { MetricRow, MetricViewFunnel } from '../src/shared/metrics-api'
import { plainSentence, summaryParts, type ReasonShare } from '../src/renderer/lib/metricsDashboard'
import { buildSummary, cleanLabel, renderSummaryTemplate, strippablePrefixes, summaryLines, summaryRows, templateUsable, type SummaryInput } from '../src/renderer/lib/metricsSummary'
import { translate } from '../src/renderer/i18n/translate'

const TODAY = '2026-03-20'
const series = (values: number[], end = addDays(TODAY, -1)) => values.map((value, i) => ({ day: addDays(end, i - values.length + 1), value }))
const row = (over: Partial<MetricRow> & { id: string }): MetricRow => ({ label: over.id, kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days: [], ...over })

const orders = row({ id: 'orders', label: 'Shop · Orders placed (backend)', type: 'elastic.count', days: series([50, 50, 50, 50, 50, 50, 50, 39]) })
const offers = row({ id: 'offers', label: 'Shop · Offer seen (app)', days: series([100, 100, 100, 100, 100, 100, 100, 129]) })
const share = row({ id: 'share', label: 'Shop · % with an offer', kind: 'rate', type: 'ratio', days: series([30, 30, 30, 30, 30, 30, 30, 24.4]), goal: { min: 25, max: 30 } })
const refunds = row({ id: 'refunds', label: 'Refunds', direction: 'upIsBad', days: series([10, 10, 10, 10, 10, 10, 10, 15]) })
const big = row({ id: 'big', label: 'Big', days: series([10000, 10000, 10000, 10000, 10000, 10000, 10000, 12345]) })
const empty = row({ id: 'empty', label: 'Empty' })
const promo = row({ id: 'promo', label: 'Promo sent', days: series([0, 0, 0, 0, 0, 0, 0, 9000]) })
const rows = [orders, offers, share, refunds, big, empty, promo]

const funnel: MetricViewFunnel = {
  steps: [
    { metric: 'offers', label: 'Shop · Saw the offer' },
    { metric: 'orders', label: 'Shop · Placed an order' }
  ],
  reasons: [{ step: 2, metric: 'orders', by: 'result', pass: 'ok', labels: { no_credit: 'no credit' } }]
}
const reason = (segment: string, value: number): ReasonShare => ({ segment, label: segment === 'no_credit' ? 'no credit' : segment, value, share: value })
const reasons = new Map([[2, [reason('ok', 50), reason('no_credit', 40), reason('timeout', 10)]]])

const base: SummaryInput = { locale: 'en', range: 'yesterday', today: TODAY, viewLabel: 'Shop', rows, markers: ['promo'], funnel, reasons }
const render = (template: string, over: Partial<SummaryInput> = {}) => renderSummaryTemplate(template, { ...base, ...over })
const plain = (template: string, over: Partial<SummaryInput> = {}) => plainSentence(render(template, over).text)

describe('a summary template', () => {
  it('fills every placeholder, in English', () => {
    expect(plain('{day}: {orders} orders, {orders:delta} than usual (typical {orders:typical}).')).toBe('Yesterday: 39 orders, 22 % less than usual (typical 50).')
    expect(plain('{share}, {share:per100} {share:goal}; {share:delta}')).toBe('24.4 %, 24 out of 100 below the goal; 5.6 pts less')
    expect(plain('Top reason: {reason}, {reason:share}.')).toBe('Top reason: no credit, 80 %.')
  })

  it('says the same in Spanish, with the day, the deltas and the goal in words', () => {
    const es = { locale: 'es' as const }
    expect(plain('{day}: {orders:delta} que un día típico.', es)).toBe('Ayer: 22 % menos que un día típico.')
    expect(plain('{refunds:delta}', es)).toBe('50 % más')
    expect(plain('{share:per100}, {share:goal}', es)).toBe('24 de cada 100, debajo de la meta')
    expect(plain('{big:delta} {share:delta}', es)).toBe('23 % más 5,6 pts menos')
  })

  it('formats counts with thousands separators and rates with a percent sign', () => {
    expect(plain('{big}')).toBe('12,345')
    expect(plain('{share}')).toBe('24.4 %')
  })

  it('says "the same" for no move, "above" and "within" the goal, and nothing when there is no goal', () => {
    const flat = row({ id: 'flat', days: series([5, 5, 5, 5, 5, 5, 5, 5]) })
    expect(plain('{flat:delta}', { rows: [flat] })).toBe('the same')
    expect(plain('{share:goal}', { rows: [{ ...share, goal: { max: 20 } }] })).toBe('above the goal')
    expect(plain('{share:goal}', { rows: [{ ...share, goal: { min: 20 } }] })).toBe('within the goal')
    expect(render('[{orders:goal}]')).toMatchObject({ text: '[]', total: 0, missing: 0 })
  })

  it('names the weekday and date when the last complete day is not yesterday, and the week for the range', () => {
    const late = { ...orders, lagDays: 3 }
    expect(plain('{day}', { rows: [late], funnel: undefined, formatDay: (d) => `day ${d}` })).toBe('On day 2026-03-17')
    expect(plain('{day}', { range: 'week' })).toBe('In the last 7 days')
    expect(plain('{day}', { range: 'week', locale: 'es' })).toBe('En los últimos 7 días')
  })

  it('says the numbers of the day it names, when one metric of the view is complete later than the others', () => {
    // Orders are complete up to yesterday; offers only up to three days ago. The sentence names that day,
    // so the orders it gives are that day's (50), not yesterday's (39).
    const lateOffers = { ...offers, lagDays: 3 }
    const input = { rows: [orders, lateOffers], funnel: undefined, formatDay: (d: string) => `day ${d}` }
    expect(plain('{day}: {orders} orders, {orders:delta}; {offers} offers seen.', input)).toBe('On day 2026-03-17: 50 orders, the same; 100 offers seen.')
  })

  it('emphasizes the numbers, and shows only a move the wrong way for its metric in the danger color', () => {
    const parts = summaryParts(render('{orders} {orders:delta} {refunds:delta} {big:delta}').text)
    expect(parts.filter((p) => p.strong).map((p) => [p.text, p.tone])).toEqual([
      ['39', undefined],
      ['22 % less', 'bad'],
      ['50 % more', 'bad'],
      ['23 % more', undefined]
    ])
    // Up is good: more is not shown as bad; down is bad: less is.
    expect(summaryParts(render('{offers:delta}').text).some((p) => p.tone === 'bad')).toBe(false)
  })

  it('shows a dash for a missing number and counts it', () => {
    const r = render('{empty} and {orders:delta} and {share:per100} and {orders:per100} and {nope}')
    expect(plainSentence(r.text)).toBe('— and 22 % less and 24 out of 100 and — and —')
    expect([r.total, r.missing]).toEqual([5, 3])
    expect(templateUsable(r)).toBe(false)
    expect(templateUsable(render('{empty} {orders} {share}'))).toBe(true)
  })

  it('waits for the reasons while they are read, and misses them after', () => {
    const none = { reasons: undefined }
    expect(render('{reason}', { ...none, reasonsLoading: true })).toMatchObject({ text: '…', missing: 0 })
    expect(render('{reason}', none)).toMatchObject({ text: '—', missing: 1 })
  })
})

describe('the summary content', () => {
  it('uses the template when it renders well, else falls back to rows', () => {
    expect(buildSummary('{orders} orders', base)).toMatchObject({ kind: 'sentence' })
    expect(buildSummary('{empty} {nope} {orders}', base).kind).toBe('rows')
    expect(buildSummary(undefined, base).kind).toBe('rows')
    expect(buildSummary(undefined, { ...base, rows: [promo], funnel: undefined })).toEqual({ kind: 'empty', text: translate('en', 'metrics.summary.empty') })
  })

  it('copies the same plain text, one line per row', () => {
    const content = buildSummary(undefined, base)
    expect(summaryLines(content).every((l) => !/[-]/.test(plainSentence(l)))).toBe(true)
    expect(summaryLines(buildSummary('{orders} orders', base))).toEqual([expect.stringContaining('39')])
  })
})

describe('the fallback rows', () => {
  const rowsOf = (over: Partial<SummaryInput> = {}) => summaryRows({ ...base, ...over })

  it('are at most four, one line each, with an icon and a tone', () => {
    const list = rowsOf()
    expect(list.length).toBeGreaterThanOrEqual(3)
    expect(list.length).toBeLessThanOrEqual(4)
    expect(list.map((r) => r.icon)).toEqual(['down', 'target', 'up', 'help'])
    expect(list.map((r) => r.tone)).toEqual(['bad', 'bad', 'bad', 'watch'])
    for (const r of list) expect(plainSentence(r.text)).not.toContain('\n')
  })

  it('write clean labels: no view prefix, no source suffix, lowercase mid-sentence', () => {
    const text = rowsOf().map((r) => plainSentence(r.text))
    expect(text[0]).toBe('Yesterday, placed an order: 39, 22 % less than a typical day.')
    expect(text[1]).toBe('% with an offer was 24.4 %, below its goal (25–30 %).')
    expect(text[2]).toBe('Biggest change: refunds, 50 % more than a typical day (15).')
    expect(text[3]).toBe('Biggest drop before placed an order: 70 % lost. Main reason: no credit (80 % of the loss).')
  })

  it('strip the shared prefix and the suffix of the mover, and tone a move the right way as good', () => {
    const list = rowsOf({ rows: [orders, offers], funnel: undefined })
    expect(list.map((r) => plainSentence(r.text))).toEqual(['Yesterday, orders placed: 39, 22 % less than a typical day.', 'Biggest change: offer seen, 29 % more than a typical day (129).'])
    expect(list.map((r) => [r.icon, r.tone])).toEqual([['down', 'bad'], ['up', 'good']])
  })

  it('speak Spanish', () => {
    const text = rowsOf({ locale: 'es' }).map((r) => plainSentence(r.text))
    expect(text[0]).toBe('Ayer, placed an order: 39, 22 % menos que un día típico.')
    expect(text[3]).toBe('Mayor caída antes de placed an order: se pierde el 70 %. Motivo principal: no credit (80 % de lo perdido).')
  })

  it('compare a week with the 7 days before and name goals per day', () => {
    const week = rowsOf({ range: 'week', rows: [{ ...orders, days: series([...Array(7).fill(10), ...Array(7).fill(20)]), goal: { min: 200 } }], funnel: undefined })
    expect(week.map((r) => plainSentence(r.text))).toEqual(['In the last 7 days, orders placed: 140, 100 % more than the 7 days before.', 'Orders placed averaged 20 a day, below its goal (at least 200).'])
  })

  it('say when there is nothing to compare, and when a metric has no value', () => {
    expect(rowsOf({ rows: [row({ id: 'n', label: 'New', days: series([12]) })], funnel: undefined }).map((r) => plainSentence(r.text))).toEqual(['Yesterday, new: 12.'])
    expect(rowsOf({ rows: [empty], funnel: undefined })[0]!.text).toBe('Yesterday, empty: no value yet.')
  })
})

describe('cleaning a label for a sentence', () => {
  const prefixes = strippablePrefixes('QR installments', ['QR · offer seen', 'QR · % with offer', 'Other · thing', 'Plain'])

  it('drops a prefix that is the view label or that two labels share, and only those', () => {
    expect([...prefixes].sort()).toEqual(['qr', 'qr installments'])
    expect(cleanLabel('QR installments · Paid', prefixes, false)).toBe('Paid')
    expect(cleanLabel('QR · offer seen', prefixes, false)).toBe('Offer seen')
    expect(cleanLabel('Other · thing', prefixes, true)).toBe('other · thing')
  })

  it('drops the source suffix', () => {
    for (const suffix of ['(app)', '(backend)', '(campaigns)', '(calculated)', '(App)']) expect(cleanLabel(`Offer seen ${suffix}`, prefixes, true)).toBe('offer seen')
    expect(cleanLabel('Offer (first)', prefixes, true)).toBe('offer (first)')
  })

  it('lowercases the first letter mid-sentence unless the first word is an acronym or has a digit', () => {
    expect(cleanLabel('Paid in installments', prefixes, true)).toBe('paid in installments')
    expect(cleanLabel('QR paid', prefixes, true)).toBe('QR paid')
    expect(cleanLabel('PayPal checkout', prefixes, true)).toBe('PayPal checkout')
    expect(cleanLabel('3DS passed', prefixes, true)).toBe('3DS passed')
    expect(cleanLabel('paid', prefixes, false)).toBe('Paid')
  })

  it('keeps a label that would be left empty', () => {
    expect(cleanLabel('QR · ', prefixes, true)).toBe('QR ·')
  })
})
