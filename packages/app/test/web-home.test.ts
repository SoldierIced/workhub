import { describe, expect, it } from 'vitest'
import type { CalendarEvent, MetricAlert } from '@workhub/core'
import type { MilestoneView } from '../src/shared/planner-api'
import type { MetricAlertsView } from '../src/shared/metric-alerts-api'
import { alertChange, alertRows, HOME_LIMITS, joinFilled, meetingMarker, meetingRows, milestoneRows, needsRows, visibleBlocks } from '../src/web/home-data'
import { webHomeEn } from '../src/renderer/i18n/webHome.en'
import { webHomeEs } from '../src/renderer/i18n/webHome.es'

const MIN = 60_000
const NOW = Date.UTC(2026, 11, 4, 12, 0)

type S = Parameters<typeof needsRows>[0][number]
function session(id: string, over: { state?: string; startedAt?: number; ask?: boolean; last?: 'agent' | 'user' } = {}): S {
  const items: unknown[] = []
  if (over.last) items.push({ kind: over.last, id: `${id}-m`, text: 'x' })
  if (over.ask) items.push({ kind: 'permission', id: `${id}-p`, answer: undefined })
  return { view: { id, state: over.state ?? 'ready', cwd: `/work/${id}`, startedAt: over.startedAt ?? 1 }, items, monitor: {} } as unknown as S
}

function alert(key: string, over: Partial<MetricAlert> = {}): MetricAlert {
  return { key, kind: 'jump', severity: 'high', status: 'new', firstSeenDay: '2026-12-01', lastSeenDay: '2026-12-04', metric: 'errors', subject: 'checkout-api', source: 'health', lastValue: 130, baseline: 40, history: [], ...over }
}
const alertsView = (alerts: MetricAlert[]): MetricAlertsView => ({ enabled: true, demo: false, alerts })

function event(id: string, start: number, end: number, over: Partial<CalendarEvent> = {}): CalendarEvent {
  return { id, title: id, start, end, allDay: false, attendees: [], ...over } as CalendarEvent
}

function milestone(id: string, status: MilestoneView['status']): MilestoneView {
  return { milestone: { id, name: id }, status, progress: 40, elapsed: 60 } as unknown as MilestoneView
}

describe('which blocks Inicio draws', () => {
  it('draws them in order and leaves out those the phone may not open', () => {
    expect(visibleBlocks(['sessions', 'health', 'plan'])).toEqual(['environments', 'needs', 'alerts', 'meetings', 'milestones'])
    expect(visibleBlocks(['sessions'])).toEqual(['needs'])
    expect(visibleBlocks(['plan', 'health'])).toEqual(['environments', 'alerts', 'meetings', 'milestones'])
    expect(visibleBlocks([])).toEqual([])
  })
})

describe('«Te necesita»', () => {
  it('puts answers first, then failures, then replies to read, newest first inside each', () => {
    const rows = needsRows(
      [
        session('read-old', { last: 'agent', startedAt: 1 }),
        session('failed', { state: 'error', startedAt: 5 }),
        session('asks-old', { ask: true, startedAt: 2 }),
        session('asks-new', { ask: true, startedAt: 9 }),
        session('read-new', { last: 'agent', startedAt: 8 })
      ],
      10
    )
    expect(rows.shown.map((r) => [r.session.view.id, r.kind])).toEqual([
      ['asks-new', 'needsReply'],
      ['asks-old', 'needsReply'],
      ['failed', 'error'],
      ['read-new', 'ready'],
      ['read-old', 'ready']
    ])
  })

  it('cuts to the limit but counts all, and only counts the sessions that are working', () => {
    const many = [session('a', { ask: true }), session('b', { ask: true }), session('c', { ask: true }), session('d', { ask: true }), session('busy', { state: 'busy' }), session('idle')]
    const r = needsRows(many)
    expect(r.shown).toHaveLength(HOME_LIMITS.needs)
    expect(r.total).toBe(4)
    expect(r.working).toBe(1)
  })

  it('has nothing for a session that asked nothing', () => {
    expect(needsRows([session('idle'), session('stopped', { state: 'stopped' })]).total).toBe(0)
  })
})

describe('«Alertas»', () => {
  it('lists the open high alerts, skipping medium, resolved and snoozed ones, and counts the open ones', () => {
    const view = alertsView([alert('a'), alert('m', { severity: 'medium' }), alert('r', { status: 'resolved' }), alert('s', { status: 'snoozed' }), alert('b')])
    const r = alertRows(view)
    expect(r.shown.map((a) => a.key)).toEqual(['a', 'b'])
    expect(r.high).toBe(2)
    expect(r.open).toBe(4)
  })

  it('cuts to the limit', () => {
    const r = alertRows(alertsView(['a', 'b', 'c', 'd', 'e'].map((k) => alert(k))))
    expect(r.shown).toHaveLength(HOME_LIMITS.alerts)
    expect(r.high).toBe(5)
  })

  it('has no rows before the answer arrives', () => {
    expect(alertRows(null)).toEqual({ shown: [], high: 0, open: 0 })
  })
})

describe('how far an alert moved', () => {
  const format = (locale: string) => (n: number, o: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, o).format(n)
  it('says points for a rate, with the language decimal and a true minus', () => {
    expect(alertChange({ changePoints: -11.6 }, format('es'), { points: 'pts', percent: (n) => `${n} %` })).toBe('−11,6 pts')
    expect(alertChange({ changePoints: -11.6 }, format('en'), { points: 'pts', percent: (n) => `${n}%` })).toBe('−11.6 pts')
  })

  it('says a percentage for the rest, and prefers points when both are there', () => {
    expect(alertChange({ changePct: 224.4 }, format('es'), { points: 'pts', percent: (n) => `${n} %` })).toBe('+224 %')
    expect(alertChange({ changePct: 224.4, changePoints: 3 }, format('en'), { points: 'pts', percent: (n) => `${n}%` })).toBe('+3 pts')
  })

  it('says nothing when the alert has no change', () => {
    expect(alertChange({}, format('en'), { points: 'pts', percent: (n) => n })).toBeNull()
  })
})

describe('«Reuniones»', () => {
  const view = (events: CalendarEvent[], state: 'ready' | 'demo' | 'error' | 'noConnection' = 'ready') => ({ state, events }) as never
  it('lists what is on or still to come today, soonest first, and counts all of it', () => {
    const events = [
      event('later', NOW + 5 * 60 * MIN, NOW + 6 * 60 * MIN),
      event('done', NOW - 90 * MIN, NOW - 30 * MIN),
      event('on', NOW - 10 * MIN, NOW + 20 * MIN),
      event('soon', NOW + 30 * MIN, NOW + 60 * MIN),
      event('allday', NOW - 60 * MIN, NOW + 600 * MIN, { allDay: true })
    ]
    const r = meetingRows(view(events), NOW)
    expect(r.shown.map((e) => e.id)).toEqual(['on', 'soon', 'later'])
    expect(r.left).toBe(3)
  })

  it('cuts to the limit and has nothing when the plan could not be read', () => {
    const events = Array.from({ length: 6 }, (_, i) => event(`e${i}`, NOW + (i + 1) * MIN, NOW + (i + 2) * MIN))
    expect(meetingRows(view(events), NOW).shown).toHaveLength(HOME_LIMITS.meetings)
    expect(meetingRows(view(events), NOW).left).toBe(6)
    expect(meetingRows(view(events, 'error'), NOW)).toEqual({ shown: [], left: 0 })
    expect(meetingRows(null, NOW)).toEqual({ shown: [], left: 0 })
    expect(meetingRows(view(events, 'demo'), NOW).left).toBe(6)
  })

  it('marks the meeting that is on, or starts within the hour', () => {
    expect(meetingMarker({ start: NOW - MIN, end: NOW + MIN }, NOW)).toEqual({ kind: 'now' })
    expect(meetingMarker({ start: NOW + 11 * MIN - 1, end: NOW + 60 * MIN }, NOW)).toEqual({ kind: 'in', minutes: 11 })
    expect(meetingMarker({ start: NOW + 61 * MIN, end: NOW + 90 * MIN }, NOW)).toBeNull()
  })

  it('fills Unirse only on the first row and only when the meeting starts now', () => {
    const soon = { start: NOW + 10 * MIN, end: NOW + 40 * MIN }
    const far = { start: NOW + 45 * MIN, end: NOW + 75 * MIN }
    expect(joinFilled(soon, 0, NOW)).toBe(true)
    expect(joinFilled({ start: NOW - 5 * MIN, end: NOW + 25 * MIN }, 0, NOW)).toBe(true)
    expect(joinFilled(soon, 1, NOW)).toBe(false)
    expect(joinFilled(far, 0, NOW)).toBe(false)
    expect(joinFilled({ start: NOW - 40 * MIN, end: NOW - 10 * MIN }, 0, NOW)).toBe(false)
  })
})

describe('«Hitos en riesgo»', () => {
  it('keeps the late and at-risk ones in the planner order and cuts to the limit', () => {
    const r = milestoneRows([milestone('a', 'late'), milestone('ok', 'onTrack'), milestone('b', 'atRisk'), milestone('done', 'done'), milestone('c', 'atRisk'), milestone('d', 'atRisk')])
    expect(r.shown.map((m) => m.milestone.id)).toEqual(['a', 'b', 'c'])
    expect(r.total).toBe(4)
  })

  it('has none when nothing is at risk or the planner is not read yet', () => {
    expect(milestoneRows([milestone('ok', 'onTrack')])).toEqual({ shown: [], total: 0 })
    expect(milestoneRows(undefined)).toEqual({ shown: [], total: 0 })
  })
})

describe("Inicio's strings", () => {
  it('has every English key in Spanish with the same placeholders', () => {
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join()
    expect(Object.keys(webHomeEs).sort()).toEqual(Object.keys(webHomeEn).sort())
    for (const key of Object.keys(webHomeEn) as (keyof typeof webHomeEn)[]) expect(holes(webHomeEs[key]), key).toBe(holes(webHomeEn[key]))
  })
})
