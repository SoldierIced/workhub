import { describe, expect, it } from 'vitest'
import { computeTabCounts, moreCount } from '../src/web/tab-counts'
import type { MetricAlertsView } from '../src/web/health-data'

function alerts(...rows: { severity: 'high' | 'medium' | 'low'; status?: string }[]): MetricAlertsView {
  return { enabled: true, alerts: rows.map((r, i) => ({ key: `k${i}`, severity: r.severity, status: r.status ?? 'open' })) } as unknown as MetricAlertsView
}

describe('the numbers over the tabs', () => {
  it('counts the sessions waiting for an answer over Sessions', () => {
    expect(computeTabCounts(['sessions'], 3, null)).toEqual({ sessions: 3 })
  })
  it('counts the high alerts that are open and not snoozed over Health', () => {
    const view = alerts({ severity: 'high' }, { severity: 'high' }, { severity: 'high', status: 'snoozed' }, { severity: 'medium' })
    expect(computeTabCounts(['health'], 0, view)).toEqual({ health: 2 })
  })
  it('leaves a screen out when it has nothing waiting, so the bar shows no number', () => {
    expect(computeTabCounts(['sessions', 'health'], 0, alerts({ severity: 'low' }))).toEqual({})
  })
  it('counts only for the screens the phone may open', () => {
    const view = alerts({ severity: 'high' })
    expect(computeTabCounts(['plan'], 4, view)).toEqual({})
    expect(computeTabCounts(['sessions'], 4, view)).toEqual({ sessions: 4 })
    expect(computeTabCounts(['health'], 4, view)).toEqual({ health: 1 })
  })
  it('keeps «Más» as the sum of the screens it lists', () => {
    expect(moreCount({ sessions: 2, health: 3 }, ['health', 'plan'])).toBe(3)
    expect(moreCount({ sessions: 2 }, ['plan'])).toBe(0)
  })
})
