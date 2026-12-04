import type { BreakdownRangeDays, MetricBreakdownDays, MetricBreakdownDaysResult } from '@shared/metrics-api'

/**
 * Splits per day are asked for only when a screen needs one (a "Reasons per day" opened, a view's
 * funnel shown): every ask is one read of the vendor, inside the connection's small hourly budget.
 * This keeps each answer for a few minutes and joins asks for the same split that overlap, so two
 * parts of the screen showing the same split spend one read. Nothing is asked on its own.
 */

export type BreakdownDaysState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; detail: MetricBreakdownDays }
  /** `noSplit`, `tooLong` (with the source's limit), or a thrown error's text. */
  | { status: 'failed'; reason: 'invalid' | 'noFile' | 'unknown' | 'noSplit' | 'tooLong' | 'error'; maxDays?: number; message?: string }

export type BreakdownFetch = (profileId: string, metricId: string, by: string, days: BreakdownRangeDays) => Promise<MetricBreakdownDaysResult>

/** How long an answer is kept here; the main process keeps it 10 minutes too. */
export const BREAKDOWN_KEEP_MS = 5 * 60_000

export interface BreakdownLoader {
  /** The state kept for the split (idle when never asked or expired). */
  peek(profileId: string, metricId: string, by: string, days: BreakdownRangeDays): BreakdownDaysState
  /** Asks the source unless an answer is kept or the same ask is on its way. */
  load(profileId: string, metricId: string, by: string, days: BreakdownRangeDays): Promise<BreakdownDaysState>
  /** Forgets the split, so the next `load` asks again. */
  forget(profileId: string, metricId: string, by: string, days: BreakdownRangeDays): void
}

const keyOf = (profileId: string, metricId: string, by: string, days: number) => JSON.stringify([profileId, metricId, by, days])

export function stateOf(result: MetricBreakdownDaysResult): BreakdownDaysState {
  if (result.ok) return { status: 'ready', detail: result.detail }
  return result.reason === 'tooLong' ? { status: 'failed', reason: 'tooLong', maxDays: result.maxDays } : { status: 'failed', reason: result.reason }
}

export function createBreakdownLoader(fetch: BreakdownFetch, now: () => number = Date.now): BreakdownLoader {
  const kept = new Map<string, { at: number; state: BreakdownDaysState }>()
  const flying = new Map<string, Promise<BreakdownDaysState>>()
  const fresh = (key: string) => {
    const hit = kept.get(key)
    if (hit && now() - hit.at < BREAKDOWN_KEEP_MS) return hit.state
    if (hit) kept.delete(key)
    return undefined
  }
  return {
    peek(profileId, metricId, by, days) {
      const key = keyOf(profileId, metricId, by, days)
      return fresh(key) ?? (flying.has(key) ? { status: 'loading' } : { status: 'idle' })
    },
    load(profileId, metricId, by, days) {
      const key = keyOf(profileId, metricId, by, days)
      const hit = fresh(key)
      if (hit) return Promise.resolve(hit)
      const on = flying.get(key)
      if (on) return on
      const ask = fetch(profileId, metricId, by, days)
        .then(stateOf)
        .catch((e: unknown): BreakdownDaysState => ({ status: 'failed', reason: 'error', message: e instanceof Error ? e.message : String(e) }))
        .then((state) => {
          flying.delete(key)
          // A failed read or a spent budget is not kept: asking again may work.
          const keep = state.status === 'ready' ? !state.detail.error && !state.detail.stale : state.status === 'failed' && state.reason !== 'error'
          if (keep) kept.set(key, { at: now(), state })
          return state
        })
      flying.set(key, ask)
      return ask
    },
    forget(profileId, metricId, by, days) {
      kept.delete(keyOf(profileId, metricId, by, days))
    }
  }
}

let shared: BreakdownLoader | null = null
/** The app's loader, over `window.hub.metrics.breakdownDays`. */
export function breakdownLoader(): BreakdownLoader {
  shared ??= createBreakdownLoader((profileId, metricId, by, days) => window.hub.metrics.breakdownDays(profileId, metricId, by, days))
  return shared
}
