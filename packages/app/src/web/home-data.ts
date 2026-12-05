// What Inicio puts in each block, its order and its limits: pure, so it is tested without a screen.
import { nextMeetings, type CalendarEvent, type MetricAlert } from '@workhub/core'
import type { PlanView } from '../shared/plan-api'
import type { MilestoneView } from '../shared/planner-api'
import { attentionOf, type Attention, type SessionSummary } from '../renderer/lib/home'
import { awaitingAnswer } from '../renderer/store'
import { milestonesAtRisk } from '../renderer/lib/planner'
import { highAlerts, openAlerts, type MetricAlertsView } from './health-data'

/** Rows each block lists before its link to the full screen. */
export const HOME_LIMITS = { needs: 3, alerts: 3, meetings: 3, milestones: 3 } as const

/** The blocks of Inicio, in the order they are drawn. */
export const HOME_BLOCKS = ['environments', 'needs', 'alerts', 'meetings', 'milestones'] as const
export type HomeBlock = (typeof HOME_BLOCKS)[number]

/** The capability each block needs (Inicio itself needs none): a block the phone may not open is left out. */
const BLOCK_NEEDS: Record<HomeBlock, string> = { environments: 'health', needs: 'sessions', alerts: 'health', meetings: 'plan', milestones: 'plan' }

export function visibleBlocks(capabilities: readonly string[]): HomeBlock[] {
  return HOME_BLOCKS.filter((b) => capabilities.includes(BLOCK_NEEDS[b]))
}

// ---- Te necesita

export type NeedKind = 'needsReply' | 'error' | 'ready'
export interface NeedRow<S> {
  session: S
  kind: NeedKind
}
/** Answers first, then failures, then turns to read, as the desktop's Home lists them. */
const NEED_ORDER: readonly NeedKind[] = ['needsReply', 'error', 'ready']

type NeedSession = SessionSummary & { awaiting?: boolean }

/**
 * The sessions that wait for the person (an open question or permission, a failure, a reply to
 * read), newest first inside each kind; `shown` is cut to the limit, `total` is all of them and
 * `working` counts the sessions busy on their own (they need nothing, they are only counted).
 */
export function needsRows<S extends NeedSession>(sessions: readonly S[], limit: number = HOME_LIMITS.needs): { shown: NeedRow<S>[]; total: number; working: number } {
  const by: Record<NeedKind, S[]> = { needsReply: [], error: [], ready: [] }
  let working = 0
  for (const s of sessions) {
    const attention: Attention | null = awaitingAnswer(s) ? 'needsReply' : attentionOf(s)
    if (attention === 'working') working++
    else if (attention) by[attention].push(s)
  }
  const rows = NEED_ORDER.flatMap((kind) => by[kind].sort((a, b) => b.view.startedAt - a.view.startedAt).map((session) => ({ session, kind })))
  return { shown: rows.slice(0, limit), total: rows.length, working }
}

// ---- Alertas

/** The high alerts Inicio lists (open, high, not snoozed), the worst first as the desktop orders them, and the counts its heading says. */
export function alertRows(view: MetricAlertsView | null, limit: number = HOME_LIMITS.alerts): { shown: MetricAlert[]; high: number; open: number } {
  const high = highAlerts(view)
  return { shown: high.slice(0, limit), high: high.length, open: openAlerts(view).length }
}

/**
 * How far an alert moved, as the desktop writes it: points for a rate («−11,6 pts»), a percentage
 * for the rest; null when there is no change (a new subject, missing data). `words.percent` puts
 * the number in the language's percent form.
 */
export function alertChange(alert: Pick<MetricAlert, 'changePct' | 'changePoints'>, format: (n: number, options: Intl.NumberFormatOptions) => string, words: { points: string; percent: (n: string) => string }): string | null {
  const signed = (n: number, digits: number) => format(n, { maximumFractionDigits: digits, signDisplay: 'exceptZero' }).replace('-', '−')
  if (alert.changePoints !== undefined) return `${signed(alert.changePoints, 1)} ${words.points}`
  if (alert.changePct !== undefined) return words.percent(signed(alert.changePct, 0))
  return null
}

// ---- Reuniones

/** A meeting counts as «starting now» (the one filled Unirse of the screen) when it is on, or starts within this time. */
export const JOIN_NOW_MS = 15 * 60_000
/** How long before it starts a meeting says «in N min». */
const SOON_MS = 60 * 60_000

/** Whether the plan was read and may hold meetings (`demo` is a synthetic one). */
export const planReadable = (view: Pick<PlanView, 'state'>): boolean => view.state === 'ready' || view.state === 'demo'

/** Today's meetings still to come or on (all-day ones are left out), soonest first: the first `limit`, and how many there are. */
export function meetingRows(view: Pick<PlanView, 'state' | 'events'> | null, now: number, limit: number = HOME_LIMITS.meetings): { shown: CalendarEvent[]; left: number } {
  if (!view || !planReadable(view)) return { shown: [], left: 0 }
  const all = nextMeetings(view.events, now, 500)
  return { shown: all.slice(0, limit), left: all.length }
}

/** «now» while it is on, «in N min» when it starts within the hour, else nothing. */
export function meetingMarker(event: Pick<CalendarEvent, 'start' | 'end'>, now: number): { kind: 'now' } | { kind: 'in'; minutes: number } | null {
  if (event.start <= now && event.end > now) return { kind: 'now' }
  const wait = event.start - now
  return wait > 0 && wait <= SOON_MS ? { kind: 'in', minutes: Math.max(1, Math.ceil(wait / 60_000)) } : null
}

/** Whether a meeting's Unirse is the filled button: only the first row, and only when the meeting is on or about to start. */
export function joinFilled(event: Pick<CalendarEvent, 'start' | 'end'>, index: number, now: number): boolean {
  return index === 0 && event.end > now && event.start - now <= JOIN_NOW_MS
}

// ---- Hitos en riesgo

/** The late and at-risk milestones, the planner's order (worst first), cut to the limit; `total` counts all of them. */
export function milestoneRows(milestones: readonly MilestoneView[] | undefined, limit: number = HOME_LIMITS.milestones): { shown: MilestoneView[]; total: number } {
  const risky = milestonesAtRisk(milestones ?? [])
  return { shown: risky.slice(0, limit), total: risky.length }
}
