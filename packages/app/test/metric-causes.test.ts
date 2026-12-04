import { describe, expect, it } from 'vitest'
import { addDays } from '@workhub/core'
import type { MetricDayDetail, MetricRow } from '../src/shared/metrics-api'
import { translate, type Locale, type MessageKey } from '../src/renderer/i18n/translate'
import { CAUSES_MAX, causeSentence, metricCauses, type MetricCause, DAY_SETTLED_MS } from '../src/renderer/lib/metricCauses'

// 2026-03-08 is a Sunday; the weekdays before it are 03-01, 02-22, 02-15 and 02-08.
const DAY = '2026-03-08'
const FIRST = addDays(DAY, -35)

/** A metric with a value every day up to the day before `DAY` (`base`), and `overrides` by date. */
function metric(id: string, over: Partial<MetricRow> & { base?: number; on?: number | null; overrides?: Record<string, number>; since?: string } = {}): MetricRow {
  const { base = 100, on, overrides = {}, since = FIRST, ...rest } = over
  const days: { day: string; value: number }[] = []
  for (let d = since; d < DAY; d = addDays(d, 1)) days.push({ day: d, value: overrides[d] ?? base })
  if (on !== null && on !== undefined) days.push({ day: DAY, value: on })
  return { id, label: id, kind: 'count', direction: 'downIsBad', type: 'mixpanel.event', days, ...rest }
}
/** Noon of the day after DAY: a read that happened once DAY had ended. */
const READ_AFTER = new Date(`${addDays(DAY, 1)}T12:00:00`).getTime()
/** A campaign as its source stores it: only the days it sent something, read after DAY ended unless told otherwise. */
const campaign = (id: string, over: Parameters<typeof metric>[1] = {}) => {
  const m = metric(id, { type: 'moengage.campaign', base: 0, fetchedAt: READ_AFTER, readFrom: FIRST, ...over })
  return { ...m, days: m.days.filter((d) => d.value > 0) }
}
/** A campaign that went out on the given weekdays before DAY (and so may have days at 0 in between). */
const sundays = (n: number) => Object.fromEntries([7, 14, 21, 28].slice(0, n).map((k) => [addDays(DAY, -k), 500]))
const kinds = (c: MetricCause[]) => c.map((x) => x.kind)

describe('upstream', () => {
  const view = { metrics: ['a', 'b'], funnel: { steps: [{ metric: 'a', label: 'A' }, { metric: 'b', label: 'B' }], reasons: [] } }
  const run = (a: MetricRow, b: MetricRow) => metricCauses({ row: b, day: DAY, rows: [a, b], view })

  it('names the step before when it moved the same way by at least 10 % (a count)', () => {
    const at = run(metric('a', { on: 90 }), metric('b', { on: 80 }))
    expect(kinds(at)).toEqual(['upstream'])
    expect(at[0]).toMatchObject({ id: 'a', source: 'app', tone: 'bad', value: 90, typical: 100, valueKind: 'count' })
    expect(at[0]!.change!.value).toBeCloseTo(-10)
    expect(kinds(run(metric('a', { on: 91 }), metric('b', { on: 80 })))).toEqual([])
  })

  it('uses 2 points for a rate', () => {
    const a = (on: number) => metric('a', { kind: 'rate', base: 50, on })
    expect(kinds(run(a(48), metric('b', { kind: 'rate', base: 50, on: 40 })))).toEqual(['upstream'])
    expect(kinds(run(a(48.1), metric('b', { kind: 'rate', base: 50, on: 40 })))).toEqual([])
  })

  it('is good when the metric moved the good way, and needs the same direction', () => {
    expect(run(metric('a', { on: 130 }), metric('b', { on: 120 }))[0]).toMatchObject({ kind: 'upstream', tone: 'good' })
    expect(kinds(run(metric('a', { on: 130 }), metric('b', { on: 80 })))).toEqual([])
    expect(run(metric('a', { on: 130 }), metric('b', { on: 120, direction: 'upIsBad' }))[0]!.tone).toBe('bad')
  })

  it('does not apply to the first step or to a view without a funnel', () => {
    const a = metric('a', { on: 50 })
    expect(kinds(metricCauses({ row: a, day: DAY, rows: [a, metric('b', { on: 95 })], view }))).toEqual([])
    const b = metric('b', { on: 80 })
    expect(kinds(metricCauses({ row: b, day: DAY, rows: [metric('a', { on: 50 }), b], view: { metrics: ['a', 'b'] } }))).toEqual(['related'])
  })
})

describe('related', () => {
  const errors = (on: number, over: Parameters<typeof metric>[1] = {}) => metric('errors', { direction: 'upIsBad', type: 'elastic.count', on, ...over })
  const run = (others: MetricRow[], view?: { metrics: string[] }) => {
    const row = metric('orders', { on: 70 })
    return metricCauses({ row, day: DAY, rows: [row, ...others], ...(view ? { view } : {}) })
  }

  it('names a metric that moved the bad way by at least 20 % or 3 points', () => {
    const at = run([errors(120)])
    expect(at).toHaveLength(1)
    expect(at[0]).toMatchObject({ kind: 'related', id: 'errors', source: 'backend', tone: 'bad', value: 120, typical: 100 })
    expect(kinds(run([errors(119)]))).toEqual([])
    expect(kinds(run([errors(120, { kind: 'rate', base: 10, direction: 'upIsBad' })]))).toEqual(['related'])
    expect(kinds(run([metric('errors', { kind: 'rate', direction: 'upIsBad', base: 10, on: 12.9 })]))).toEqual([])
    expect(kinds(run([metric('errors', { kind: 'rate', direction: 'upIsBad', base: 10, on: 13 })]))).toEqual(['related'])
  })

  it('ignores a move the good way, a campaign metric and, with a view, metrics outside it', () => {
    expect(kinds(run([errors(60)]))).toEqual([])
    expect(kinds(run([errors(60, { direction: 'downIsBad' })]))).toEqual(['related'])
    expect(kinds(run([campaign('promo', { base: 10, on: 40, direction: 'upIsBad' })]))).toEqual(['campaign'])
    expect(kinds(run([errors(150)], { metrics: ['orders'] }))).toEqual([])
    expect(kinds(run([errors(150)], { metrics: ['orders', 'errors'] }))).toEqual(['related'])
  })

  it('lists the two largest', () => {
    const at = run([errors(130), metric('b', { direction: 'upIsBad', on: 200 }), metric('c', { direction: 'upIsBad', on: 150 })])
    expect(at.map((c) => c.id)).toEqual(['b', 'c'])
  })

  it('leaves out the upstream step, which is named as such', () => {
    const view = { metrics: ['a', 'b'], funnel: { steps: [{ metric: 'a', label: 'A' }, { metric: 'b', label: 'B' }], reasons: [] } }
    const a = metric('a', { on: 150, direction: 'upIsBad' })
    const b = metric('b', { on: 80 })
    expect(kinds(metricCauses({ row: b, day: DAY, rows: [a, b], view }))).toEqual([])
  })
})

describe('campaigns', () => {
  const row = (on = 80) => metric('orders', { on })
  const run = (campaigns: MetricRow[], r = row(), view?: { metrics: string[]; markers?: string[] }) => metricCauses({ row: r, day: DAY, rows: [r, ...campaigns], ...(view ? { view } : {}) })

  it('names a campaign that went out that day, neutral, from the campaigns source', () => {
    const at = run([campaign('welcome', { on: 841 })])
    expect(at).toEqual([expect.objectContaining({ kind: 'campaign', id: 'welcome', source: 'campaigns', tone: 'neutral', value: 841 })])
    expect(kinds(run([campaign('welcome', { on: 0 })]))).toEqual([])
    expect(kinds(run([campaign('welcome', { on: null })]))).toEqual([])
  })

  it('applies without a typical day too', () => {
    const lone = { id: 'orders', label: 'orders', kind: 'count' as const, direction: 'downIsBad' as const, type: 'mixpanel.event', days: [{ day: DAY, value: 80 }] }
    expect(kinds(metricCauses({ row: lone, day: DAY, rows: [lone, campaign('welcome', { on: 5 })], alerts: 1 }))).toEqual(['campaign', 'alerts'])
  })

  it('names a campaign that usually goes out that weekday and did not: at least 3 of the 4 before', () => {
    const usual = (n: number) => campaign('promo', { overrides: sundays(n) })
    expect(run([usual(3)])[0]).toMatchObject({ kind: 'noCampaign', id: 'promo', source: 'campaigns', tone: 'bad' })
    expect(kinds(run([usual(2)]))).toEqual([])
    expect(kinds(run([campaign('promo', { overrides: sundays(4), on: 300 })]))).toEqual(['campaign'])
  })

  it('does not say "did not go out" of a day the campaign was never read past, or whose read failed', () => {
    const usual = (over: Partial<MetricRow>) => campaign('promo', { overrides: sundays(4), ...over })
    // Read after the day ended: the missing value means it did not send.
    expect(kinds(run([usual({})]))).toEqual(['noCampaign'])
    // Last read during the day before: the day is simply not read yet.
    expect(kinds(run([usual({ fetchedAt: new Date(`${addDays(DAY, -1)}T18:00:00`).getTime() })]))).toEqual([])
    expect(kinds(run([usual({ fetchedAt: new Date(`${DAY}T23:00:00`).getTime() })]))).toEqual([])
    expect(kinds(run([usual({ fetchedAt: undefined })]))).toEqual([])
    // A read that fails or waits for budget says nothing about the day.
    expect(kinds(run([usual({ error: { code: 'auth' } })]))).toEqual([])
    expect(kinds(run([usual({ stale: 'budget' })]))).toEqual([])
    // A later stored day proves nothing: the reads may have skipped the days between (the app was closed).
    const later = usual({ fetchedAt: undefined })
    expect(kinds(run([{ ...later, days: [...later.days, { day: addDays(DAY, 1), value: 40 }] }]))).toEqual([])
    // The day is before the unbroken run of reads: it was never read, whatever is stored around it.
    expect(kinds(run([usual({ readFrom: addDays(DAY, 3), fetchedAt: new Date(`${addDays(DAY, 9)}T12:00:00`).getTime() })]))).toEqual([])
    expect(kinds(run([usual({ readFrom: undefined })]))).toEqual([])
    // A source whose clock is behind this computer's is still counting the day just after midnight here.
    expect(kinds(run([usual({ fetchedAt: new Date(`${addDays(DAY, 1)}T00:10:00`).getTime() })]))).toEqual([])
    expect(kinds(run([usual({ fetchedAt: new Date(`${addDays(DAY, 1)}T00:00:00`).getTime() + DAY_SETTLED_MS - 1 })]))).toEqual([])
    expect(kinds(run([usual({ fetchedAt: new Date(`${addDays(DAY, 1)}T00:00:00`).getTime() + DAY_SETTLED_MS })]))).toEqual(['noCampaign'])
  })

  it('is neutral when the metric did not move down', () => {
    expect(run([campaign('promo', { overrides: sundays(4) })], row(120))[0]).toMatchObject({ kind: 'noCampaign', tone: 'neutral' })
  })

  it('without a view looks at every campaign of the file; with one, at the view\'s', () => {
    const promo = campaign('promo', { on: 10 })
    expect(kinds(run([promo]))).toEqual(['campaign'])
    expect(kinds(run([promo], row(), { metrics: ['orders'] }))).toEqual([])
    expect(kinds(run([promo], row(), { metrics: ['orders'], markers: ['promo'] }))).toEqual(['campaign'])
    expect(kinds(run([promo], row(), { metrics: ['orders', 'promo'] }))).toEqual(['campaign'])
  })

  it('does not name the metric itself when it is a campaign', () => {
    const self = campaign('promo', { on: 10, overrides: { [addDays(DAY, -1)]: 5 } })
    expect(kinds(metricCauses({ row: self, day: DAY, rows: [self] }))).toEqual([])
  })

  it('lists at most two campaigns of each kind, the largest first', () => {
    const at = run([campaign('a', { on: 1 }), campaign('b', { on: 30 }), campaign('c', { on: 20 })])
    expect(at.map((c) => c.id)).toEqual(['b', 'c'])
  })
})

describe('weekday', () => {
  const sundayValues = (vals: number[]) => Object.fromEntries(vals.map((v, i) => [addDays(DAY, -7 * (i + 1)), v]))
  const run = (on: number, vals: number[], over: Parameters<typeof metric>[1] = {}) => {
    const r = metric('orders', { on, overrides: sundayValues(vals), ...over })
    return metricCauses({ row: r, day: DAY, rows: [r] })
  }

  it('says the move may be the calendar when the value is inside what that weekday had', () => {
    // The 7 days before hold three of the Sundays-free days at 100 and one Sunday: the typical day is near 100.
    const at = run(80, [75, 85, 80, 70])
    expect(at).toHaveLength(1)
    expect(at[0]).toMatchObject({ kind: 'weekday', tone: 'neutral', value: 80, typical: 77.5 })
  })

  it('needs the value inside the range, inclusive, and a notable move', () => {
    expect(kinds(run(80, [80, 90, 85, 90]))).toEqual(['weekday'])
    expect(kinds(run(80, [81, 90, 85, 90]))).toEqual([])
    expect(kinds(run(80, [60, 80, 85, 80]))).toEqual(['weekday'])
    expect(kinds(run(80, [60, 79, 70, 75]))).toEqual([])
    expect(kinds(run(96, [96, 97, 98, 96]))).toEqual([])
  })

  it('needs at least 3 of the 4 weekdays stored', () => {
    expect(kinds(run(80, [80, 85, 90, 80], { since: addDays(DAY, -14) }))).toEqual([])
    expect(kinds(run(80, [80, 85, 90, 80], { since: addDays(DAY, -21) }))).toEqual(['weekday'])
  })

  it('is at 2 points for a rate', () => {
    expect(kinds(run(48, [48, 49, 47, 48], { kind: 'rate', base: 52 }))).toEqual(['weekday'])
    expect(kinds(run(50, [50, 50, 50, 50], { kind: 'rate', base: 52 }))).toEqual([])
  })
})

describe('alerts and logs', () => {
  const row = metric('orders', { on: 100 })
  it('names the open alerts', () => {
    expect(metricCauses({ row, day: DAY, rows: [row], alerts: 2 })).toEqual([expect.objectContaining({ kind: 'alerts', tone: 'bad', count: 2, source: 'app', id: 'orders' })])
    expect(metricCauses({ row, day: DAY, rows: [row], alerts: 0 })).toEqual([])
  })

  const detail = (total: number | undefined, typical: number | undefined, over: Partial<MetricDayDetail['logs'][number]> = {}): MetricDayDetail => ({
    metricId: 'orders',
    day: DAY,
    breakdowns: [],
    readAt: 0,
    logs: [
      {
        id: 'errors',
        label: 'Backend errors',
        ...(total !== undefined ? { total: { segment: 'all', value: total, ...(typical !== undefined ? { typical } : {}) } } : {}),
        groups: [{ segment: 'x', value: 5 }, { segment: 'declined', label: 'Card declined', value: 300 }, { segment: 'y', value: 9 }],
        people: [],
        hasPeople: false,
        ...over
      }
    ]
  })
  const dropped = metric('orders', { on: 70 })
  const run = (d?: MetricDayDetail) => metricCauses({ row: dropped, day: DAY, rows: [dropped], ...(d ? { detail: d } : {}) })

  it('names a log source at least 20 % above its typical day, with its largest group', () => {
    expect(run(detail(120, 100))).toEqual([expect.objectContaining({ kind: 'logs', source: 'backend', tone: 'bad', id: 'errors', label: 'Backend errors', value: 120, typical: 100, detail: 'Card declined' })])
    expect(kinds(run(detail(119, 100)))).toEqual([])
  })

  it('names the two log sources furthest above their typical day, however many are', () => {
    const d = detail(120, 100)!
    const more = { ...d, logs: [200, 500, 130].map((value, i) => ({ ...d.logs[0]!, id: `l${i}`, label: `Logs ${i}`, total: { segment: 't', value, typical: 100 } })) }
    expect(run(more).map((c) => c.id)).toEqual(['l1', 'l0'])
  })

  it('only with the day\'s read, and not for a source that failed or has no typical day', () => {
    expect(kinds(run())).toEqual([])
    expect(kinds(run(detail(500, undefined)))).toEqual([])
    expect(kinds(run(detail(undefined, undefined)))).toEqual([])
    expect(kinds(run(detail(500, 100, { error: { code: 'failed' } })))).toEqual([])
  })

  it('needs a typical day of the metric itself', () => {
    const lone = { ...row, days: [{ day: DAY, value: 70 }] }
    expect(kinds(metricCauses({ row: lone, day: DAY, rows: [lone], detail: detail(500, 100) }))).toEqual([])
  })
})

describe('the list', () => {
  it('orders by kind and caps at CAUSES_MAX', () => {
    const view = { metrics: ['a', 'b', 'errors'], funnel: { steps: [{ metric: 'a', label: 'A' }, { metric: 'b', label: 'B' }], reasons: [] } }
    const a = metric('a', { on: 50 })
    const b = metric('b', { on: 80, overrides: { [addDays(DAY, -7)]: 80, [addDays(DAY, -14)]: 80, [addDays(DAY, -21)]: 90 } })
    const errors = metric('errors', { direction: 'upIsBad', type: 'elastic.count', on: 200 })
    const promo = campaign('promo', { overrides: sundays(4) })
    const welcome = campaign('welcome', { on: 10 })
    const detail: MetricDayDetail = { metricId: 'b', day: DAY, breakdowns: [], readAt: 0, logs: [{ id: 'l', label: 'Logs', total: { segment: 't', value: 200, typical: 100 }, groups: [], people: [], hasPeople: false }] }
    const all = metricCauses({ row: b, day: DAY, rows: [a, b, errors, promo, welcome], view: { ...view, markers: ['promo', 'welcome'] }, alerts: 3, detail })
    expect(CAUSES_MAX).toBe(5)
    expect(all).toHaveLength(5)
    // Open alerts are always said: on a day with more than five causes they take the last place.
    expect(kinds(all)).toEqual(['upstream', 'logs', 'related', 'noCampaign', 'alerts'])
    const without = metricCauses({ row: b, day: DAY, rows: [a, b, errors, promo, welcome], view: { ...view, metrics: ['a', 'b'], markers: ['promo'] }, alerts: 3 })
    expect(kinds(without)).toEqual(['upstream', 'noCampaign', 'weekday', 'alerts'])
  })

  it('without a typical day only campaigns and alerts apply', () => {
    const lone = { id: 'orders', label: 'orders', kind: 'count' as const, direction: 'downIsBad' as const, type: 'mixpanel.event', days: [{ day: DAY, value: 80 }] }
    const errors = metric('errors', { direction: 'upIsBad', on: 500 })
    expect(kinds(metricCauses({ row: lone, day: DAY, rows: [lone, errors, campaign('p', { on: 3 })], alerts: 1 }))).toEqual(['campaign', 'alerts'])
  })
})

describe('causeSentence', () => {
  const sentence = (c: MetricCause, locale: Locale) => causeSentence(c, (key: MessageKey, params) => translate(locale, key, params), locale)
  const base = { source: 'app' as const, tone: 'bad' as const }

  it('writes each kind in English', () => {
    expect(sentence({ ...base, kind: 'upstream', label: 'Signed up', value: 2100, typical: 2659, change: { value: -21, unit: 'pct' }, valueKind: 'count' }, 'en')).toBe('The step before, Signed up, also fell: 2,100 against a typical 2,659 (−21 %).')
    expect(sentence({ ...base, kind: 'upstream', label: 'Signed up', value: 3000, typical: 2659, change: { value: 12.8, unit: 'pct' }, valueKind: 'count' }, 'en')).toBe('The step before, Signed up, also rose: 3,000 against a typical 2,659 (+13 %).')
    expect(sentence({ ...base, kind: 'related', source: 'backend', label: 'Backend errors', value: 412, typical: 300, change: { value: 37.3, unit: 'pct' }, valueKind: 'count' }, 'en')).toBe('Backend errors rose to 412 against a typical 300 (+37 %).')
    expect(sentence({ ...base, kind: 'related', label: 'Conversion', value: 40, typical: 45, change: { value: -5, unit: 'pts' }, valueKind: 'rate' }, 'en')).toBe('Conversion fell to 40 % against a typical 45 % (−5 pts).')
    expect(sentence({ ...base, kind: 'campaign', source: 'campaigns', tone: 'neutral', label: 'Welcome push', value: 841, valueKind: 'count' }, 'en')).toBe('Welcome push went out that day (841).')
    expect(sentence({ ...base, kind: 'noCampaign', source: 'campaigns', label: 'Promo push', day: '2026-03-07' }, 'en')).toBe('Promo push usually goes out on a Saturday and did not.')
    expect(sentence({ ...base, kind: 'weekday', tone: 'neutral', label: 'Orders', typical: 1720, valueKind: 'count', day: DAY }, 'en')).toBe('This is usual for a Sunday (typically 1,720).')
    // The mean of a few weekdays is not a whole number: it is rounded like a typical day.
    expect(sentence({ ...base, kind: 'weekday', tone: 'neutral', label: 'Orders', typical: 3352.25, valueKind: 'count', day: DAY }, 'en')).toBe('This is usual for a Sunday (typically 3,352).')
    expect(sentence({ ...base, kind: 'alerts', count: 2 }, 'en')).toBe('It has 2 open alerts.')
    expect(sentence({ ...base, kind: 'alerts', count: 1 }, 'en')).toBe('It has 1 open alert.')
    expect(sentence({ ...base, kind: 'logs', source: 'backend', label: 'Backend errors', value: 412, typical: 300, change: { value: 37.3, unit: 'pct' }, detail: 'Card declined' }, 'en')).toBe('Backend errors logged 412 against a typical 300 (+37 %), mostly “Card declined”.')
    expect(sentence({ ...base, kind: 'logs', source: 'backend', label: 'Backend errors', value: 412, typical: 300, change: { value: 37.3, unit: 'pct' } }, 'en')).toBe('Backend errors logged 412 against a typical 300 (+37 %).')
  })

  it('writes them in Spanish, with the numbers as that language writes them', () => {
    expect(sentence({ ...base, kind: 'upstream', label: 'Registro', value: 2100, typical: 2659, change: { value: -21, unit: 'pct' }, valueKind: 'count' }, 'es')).toBe('El paso anterior, Registro, también bajó: 2100 frente a un típico de 2659 (−21 %).')
    expect(sentence({ ...base, kind: 'noCampaign', source: 'campaigns', label: 'Push de promo', day: '2026-03-07' }, 'es')).toBe('Push de promo suele salir un sábado y no salió.')
    expect(sentence({ ...base, kind: 'weekday', tone: 'neutral', typical: 1720, valueKind: 'count', day: DAY }, 'es')).toBe('Es lo habitual para un domingo (normalmente 1720).')
    expect(sentence({ ...base, kind: 'alerts', count: 1 }, 'es')).toBe('Tiene 1 alerta abierta.')
    expect(sentence({ ...base, kind: 'alerts', count: 3 }, 'es')).toBe('Tiene 3 alertas abiertas.')
    expect(sentence({ ...base, kind: 'logs', source: 'backend', label: 'Errores', value: 412, typical: 300, change: { value: 37.3, unit: 'pct' }, detail: 'Tarjeta rechazada' }, 'es')).toBe('Errores registró 412 frente a un típico de 300 (+37 %), sobre todo “Tarjeta rechazada”.')
  })
})
