import type { MetricViewInfo, PeopleFunnel, PeopleFunnelRangeDays, PeopleFunnelResult, PeopleFunnelSource } from '@shared/metrics-api'
import type { FunnelStep } from './metricsDashboard'
import type { FunnelTab } from './metricsPrefs'
import { formatMetricValue } from './metricsUi'

/**
 * A view's people funnel is one read of the source per range, inside the connection's small hourly
 * budget. This keeps each answer for a few minutes and joins asks for the same key that overlap, so
 * two parts of the screen showing the same funnel spend one read. Nothing is asked on its own.
 */

export type PeopleFunnelState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; funnel: PeopleFunnel }
  /** `reason` is the answer's (`noFunnel`, `unsupported`...), or `error` for a call that rejected (with its text). */
  | { status: 'failed'; reason: 'invalid' | 'noFile' | 'unknown' | 'noFunnel' | 'unsupported' | 'error'; message?: string }

export type PeopleFunnelFetch = (profileId: string, viewId: string, source: PeopleFunnelSource, days?: PeopleFunnelRangeDays, reportId?: string) => Promise<PeopleFunnelResult>

/** How long an answer is kept here; the main process keeps it 10 minutes too. */
export const PEOPLE_FUNNEL_KEEP_MS = 5 * 60_000

export interface PeopleFunnelLoader {
  /** The state kept for the key (idle when never asked or expired). */
  peek(profileId: string, viewId: string, source: PeopleFunnelSource, days?: PeopleFunnelRangeDays, reportId?: string): PeopleFunnelState
  /** Asks the source unless an answer is kept or the same ask is on its way. */
  load(profileId: string, viewId: string, source: PeopleFunnelSource, days?: PeopleFunnelRangeDays, reportId?: string): Promise<PeopleFunnelState>
  /** Forgets the answer, so the next `load` asks again (Retry). */
  forget(profileId: string, viewId: string, source: PeopleFunnelSource, days?: PeopleFunnelRangeDays, reportId?: string): void
}

// A saved report has its own period: the range is not part of its key, the report is (a view may name several).
const keyOf = (profileId: string, viewId: string, source: PeopleFunnelSource, days: number | undefined, reportId: string | undefined) =>
  JSON.stringify([profileId, viewId, source, source === 'steps' ? days : null, source === 'saved' ? (reportId ?? null) : null])

export function stateOfResult(result: PeopleFunnelResult): PeopleFunnelState {
  return result.ok ? { status: 'ready', funnel: result.funnel } : { status: 'failed', reason: result.reason }
}

export function createPeopleFunnelLoader(fetch: PeopleFunnelFetch, now: () => number = Date.now): PeopleFunnelLoader {
  const kept = new Map<string, { at: number; state: PeopleFunnelState }>()
  const flying = new Map<string, Promise<PeopleFunnelState>>()
  const fresh = (key: string) => {
    const hit = kept.get(key)
    if (hit && now() - hit.at < PEOPLE_FUNNEL_KEEP_MS) return hit.state
    if (hit) kept.delete(key)
    return undefined
  }
  return {
    peek(profileId, viewId, source, days, reportId) {
      const key = keyOf(profileId, viewId, source, days, reportId)
      return fresh(key) ?? (flying.has(key) ? { status: 'loading' } : { status: 'idle' })
    },
    load(profileId, viewId, source, days, reportId) {
      const key = keyOf(profileId, viewId, source, days, reportId)
      const hit = fresh(key)
      if (hit) return Promise.resolve(hit)
      const on = flying.get(key)
      if (on) return on
      // A call that throws synchronously is a failed read too.
      const ask = Promise.resolve()
        .then(() => fetch(profileId, viewId, source, days, reportId))
        .then(stateOfResult)
        .catch((e: unknown): PeopleFunnelState => ({ status: 'failed', reason: 'error', message: e instanceof Error ? e.message : String(e) }))
        .then((state) => {
          flying.delete(key)
          // A failed read or a spent budget is not kept: asking again may work.
          const keep = state.status === 'ready' ? !state.funnel.error && !state.funnel.stale : state.status === 'failed' && state.reason !== 'error'
          if (keep) kept.set(key, { at: now(), state })
          return state
        })
      flying.set(key, ask)
      return ask
    },
    forget(profileId, viewId, source, days, reportId) {
      kept.delete(keyOf(profileId, viewId, source, days, reportId))
    }
  }
}

let shared: PeopleFunnelLoader | null = null
/** The app's loader, over `window.hub.metrics.peopleFunnel`. */
export function peopleFunnelLoader(): PeopleFunnelLoader {
  shared ??= createPeopleFunnelLoader((profileId, viewId, source, days, reportId) => window.hub.metrics.peopleFunnel(profileId, viewId, source, days, reportId))
  return shared
}

/* ------------------------------------------------------------------ what the card shows */

/** The tabs a view's funnel card offers, in their order: People, Daily totals, Saved report. */
export function funnelTabsOffered(people: MetricViewInfo['peopleFunnel'], hasTotals: boolean): FunnelTab[] {
  const out: FunnelTab[] = []
  if (people && (people.steps || people.needsSignIn)) out.push('people')
  if (hasTotals) out.push('totals')
  if (people?.saved) out.push('saved')
  return out
}

/** How many of the people who entered finished, and their share (0 to 100); `share` is undefined when nobody entered. */
export function peopleHeadline(funnel: Pick<PeopleFunnel, 'steps'>): { entered: number; finished: number; share?: number } {
  const entered = funnel.steps[0]?.count ?? 0
  const finished = funnel.steps.at(-1)?.count ?? 0
  return { entered, finished, ...(entered > 0 ? { share: (finished / entered) * 100 } : {}) }
}

/** Nobody reached the first step: there is nothing to draw. */
export const nobodyEntered = (funnel: Pick<PeopleFunnel, 'steps'>): boolean => funnel.steps.length > 0 && funnel.steps.every((s) => s.count === 0)

/** A share as the screen writes it: "9.7 %", no decimals from 10 up. */
export function formatShare(value: number, locale: string): string {
  return formatMetricValue(Math.abs(value) >= 10 ? Math.round(value) : Math.round(value * 10) / 10, 'rate', locale)
}

/**
 * The people steps as the funnel's column chart takes them: counts of one source, each with its
 * share of the first step and what was lost against the step before (`ofPrevious` is of that step).
 */
export function peopleColumnSteps(funnel: Pick<PeopleFunnel, 'steps'>): FunnelStep[] {
  const labels = readableStepLabels(funnel.steps.map((s) => s.label))
  return funnel.steps.map((s, i) => ({
    metric: `people-${i}`,
    label: labels[i]!,
    kind: 'count',
    source: 'app',
    value: s.count,
    ...(i > 0 && s.ofFirst !== undefined ? { ofFirst: s.ofFirst } : {}),
    // Nobody lost on the way: no drop to show (not a "−0 %").
    ...(i > 0 && s.lost !== undefined && s.lost > 0 && s.ofPrevious !== undefined ? { drop: { lost: s.lost, pct: 100 - s.ofPrevious } } : {})
  }))
}

/** Words that name the kind of event, not the step: a screen, a button. */
const EVENT_KIND_WORDS = new Set(['page', 'pantalla', 'boton', 'button', 'screen', 'view'])

/**
 * Step names a person can read when they are raw event names (`flow_1p_page_offer_confirm`): the
 * words every step starts with go (they name the flow, which the funnel already says), then a
 * leading word that names the kind of event (`page`), and the rest reads with spaces and a capital
 * (`Offer confirm`). Names that are not all event identifiers (a label the file gives) stay as they are.
 */
export function readableStepLabels(labels: readonly string[]): string[] {
  const words = labels.map((l) => l.split('_'))
  if (labels.length < 2 || !labels.every((l) => /^[a-z0-9]+(?:_[a-z0-9]+)+$/i.test(l))) return [...labels]
  let common = 0
  while (words.every((w) => w.length > common + 1 && w[common]!.toLowerCase() === words[0]![common]!.toLowerCase())) common++
  return words.map((w) => {
    let rest = w.slice(common)
    if (rest.length > 1 && EVENT_KIND_WORDS.has(rest[0]!.toLowerCase())) rest = rest.slice(1)
    const text = rest.join(' ')
    return text.charAt(0).toUpperCase() + text.slice(1)
  })
}

/** The saved report a view's Saved report tab shows: the one picked when the view still names it, else its first. `undefined` for a view with one report (it needs no choice). */
export function savedReportShown(people: MetricViewInfo['peopleFunnel'], picked: string | undefined): string | undefined {
  const reports = people?.savedReports ?? []
  if (reports.length === 0) return undefined
  return reports.some((r) => r.id === picked) ? picked : reports[0]!.id
}
