/**
 * A view's people funnel: the same people going through app events in order, as the product
 * analytics tool counts them. This module resolves which events a view runs and turns the counts
 * of each step into shares; reading the source is the provider's job.
 */
import type { MetricsDocument, MetricViewSpec } from './document'

/** Days a person has to finish the steps when the file does not say. */
export const PEOPLE_FUNNEL_WINDOW_DAYS = 7

/** One step to run: an app event and how it is shown. */
export interface PeopleFunnelStepQuery {
  event: string
  label?: string
}

/** What a source answers for a people funnel: the people at each step, and the report's name and link when it has them. */
export interface PeopleFunnelRead {
  steps: { name: string; count: number }[]
  name?: string
  url?: string
}

/** What a view's people funnel runs. */
export interface PeopleFunnelPlan {
  connection: string
  /** The file has a `peopleFunnel` block (otherwise the funnel's own steps are used). */
  explicit: boolean
  /** The events to run; absent for a saved report only. */
  steps?: PeopleFunnelStepQuery[]
  windowDays: number
  /** The saved funnel reports the view names, in the file's order (`savedReport` is a list of one); empty without any. */
  savedReports: { id: string; label?: string }[]
  /** Labels of the view's funnel steps left out because they are not app events of `connection`. */
  skipped: string[]
}

/** One step of the answer, shaped as the app's `PeopleFunnelStep`. */
export interface PeopleFunnelStepResult {
  label: string
  event?: string
  count: number
  ofPrevious?: number
  ofFirst?: number
  lost?: number
}

interface FunnelEventStep {
  event: string
  label: string
  connection: string
}

/** The view's funnel steps that are app events, with the connection and the label each carries. `undefined` for a step that is not one. */
function funnelEvents(document: MetricsDocument, view: MetricViewSpec): { step: string; event?: FunnelEventStep }[] {
  return (view.funnel?.steps ?? []).map((s) => {
    const m = document.metrics.find((x) => x.id === s.metric)
    const label = s.label ?? m?.label ?? s.metric
    if (!m || m.query.type !== 'mixpanel.event' || !m.connection) return { step: label }
    return { step: label, event: { event: m.query.event, label, connection: m.connection } }
  })
}

/**
 * What the view's people funnel runs, or nothing when it has none. With a `peopleFunnel` block:
 * its steps, else the funnel's app events of its connection, else a saved report only. Without
 * one: the connection holding the most of the funnel's app events (the first one wins a tie), when
 * that is at least 2.
 */
export function resolvePeopleFunnel(document: MetricsDocument, view: MetricViewSpec): PeopleFunnelPlan | undefined {
  const all = funnelEvents(document, view)
  const block = view.peopleFunnel
  if (block) {
    const windowDays = block.windowDays ?? PEOPLE_FUNNEL_WINDOW_DAYS
    const savedReports = block.savedReports ? block.savedReports.map((r) => (r.label ? { id: r.id, label: r.label } : { id: r.id })) : block.savedReport !== undefined ? [{ id: block.savedReport }] : []
    if (block.steps) {
      return { connection: block.connection, explicit: true, steps: block.steps.map((s) => (s.label ? { event: s.event, label: s.label } : { event: s.event })), windowDays, savedReports, skipped: [] }
    }
    const own = all.filter((s) => s.event?.connection === block.connection)
    const steps = own.length >= 2 ? own.map((s) => ({ event: s.event!.event, label: s.event!.label })) : undefined
    const skipped = steps ? all.filter((s) => s.event?.connection !== block.connection).map((s) => s.step) : []
    return { connection: block.connection, explicit: true, steps, windowDays, savedReports, skipped }
  }
  const counts = new Map<string, number>()
  for (const s of all) if (s.event) counts.set(s.event.connection, (counts.get(s.event.connection) ?? 0) + 1)
  let best: string | undefined
  for (const s of all) {
    const c = s.event?.connection
    if (c && counts.get(c)! >= 2 && (best === undefined || counts.get(c)! > counts.get(best)!)) best = c
  }
  if (best === undefined) return undefined
  const steps = all.filter((s) => s.event?.connection === best).map((s) => ({ event: s.event!.event, label: s.event!.label }))
  const skipped = all.filter((s) => s.event?.connection !== best).map((s) => s.step)
  return { connection: best, explicit: false, steps, windowDays: PEOPLE_FUNNEL_WINDOW_DAYS, savedReports: [], skipped }
}

const share = (part: number, base: number): number | undefined => (base > 0 ? Math.round((part / base) * 1000) / 10 : undefined)

/**
 * The steps of an answer with their shares. `labels` (by position) replace the source's step names;
 * a saved report passes none and keeps its own names. A share is a percentage rounded to one
 * decimal, absent on the first step and over a base of 0; `lost` never goes below 0.
 */
export function peopleFunnelSteps(read: PeopleFunnelRead, labels?: readonly (string | undefined)[], events?: readonly (string | undefined)[]): PeopleFunnelStepResult[] {
  return read.steps.map((s, i) => {
    const step: PeopleFunnelStepResult = { label: labels?.[i] ?? s.name, count: s.count }
    const event = events?.[i]
    if (event !== undefined) step.event = event
    if (i > 0) {
      const prev = read.steps[i - 1]!.count
      const ofPrevious = share(s.count, prev)
      const ofFirst = share(s.count, read.steps[0]!.count)
      if (ofPrevious !== undefined) step.ofPrevious = ofPrevious
      if (ofFirst !== undefined) step.ofFirst = ofFirst
      step.lost = Math.max(0, prev - s.count)
    }
    return step
  })
}
