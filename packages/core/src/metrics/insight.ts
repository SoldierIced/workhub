/**
 * Looking into a metric: what one of its days was made of (split by a property, a funnel's steps,
 * a campaign's platforms, the log groups and people of that day) and what one person did, across
 * the sources of the profile's metrics file. Nothing here is stored: it is asked for when the user
 * looks, and it may name people.
 */
import { addDays } from '../alerts/days'

/** Days before the day looked into that make its typical value. */
export const INSIGHT_TYPICAL_DAYS = 7
/** Segments of one split shown for a day. */
export const INSIGHT_SEGMENTS_MAX = 12
/** People listed for a day of a log source. */
export const INSIGHT_PEOPLE_MAX = 20
/** Events of one person kept per source. */
export const USER_EVENTS_MAX = 300
/** The ranges a person can be looked up over, in days. */
export const USER_LOOKUP_DAYS = [1, 7, 30] as const
export type UserLookupDays = (typeof USER_LOOKUP_DAYS)[number]

/** Breakdown names that are not a property: a funnel's steps, a campaign's platforms and its failure reasons. */
export const BREAKDOWN_STEPS = '$steps'
export const BREAKDOWN_PLATFORMS = '$platforms'
export const BREAKDOWN_FAILURES = '$failures'

/** One segment's value per day. */
export interface SegmentDays {
  segment: string
  days: { day: string; value: number }[]
}

/** A metric split one way over a range of days. */
export interface MetricBreakdown {
  /** The property or field, or one of the `BREAKDOWN_*` names. */
  by: string
  /** `rate`: each segment is a percentage (a funnel step's conversion); `count` otherwise. */
  kind: 'count' | 'rate'
  segments: SegmentDays[]
  /** The source returned only its top segments. */
  truncated: boolean
}

/** What a log source holds for a range of days: the total per day, its groups and the people of the last day. */
export interface LogDays {
  total: { day: string; value: number }[]
  /** Empty without a `groupField`. */
  groups: SegmentDays[]
  /** The people of `peopleOn` with how many documents each, most first; empty without a `userField`. */
  people: { id: string; count: number }[]
  truncated: boolean
}

/** Something that happened to one person. */
export interface PersonEvent {
  /** Epoch ms. */
  at: number
  title: string
  detail?: string
  level?: 'error' | 'warning' | 'info'
  properties?: Record<string, string>
}

/** What one source holds about one person over a range. */
export interface PersonActivity {
  events: PersonEvent[]
  /** Profile attributes (a user's plan, platform, last seen). */
  profile?: Record<string, string>
  /** More events than `USER_EVENTS_MAX` matched: the newest are kept. */
  truncated: boolean
  /** The source knows nobody with that id. */
  notFound?: boolean
  /** The ids asked for with `keep`; present whenever they were asked for. Kept in memory only. */
  keep?: KeptIds
}

/** Where an id another source knows the person by was found. */
export type KeptIdOrigin = { from: 'profile' } | { from: 'event'; event: string }

/**
 * The values of the properties asked for with `keep` (`$distinct_id` included): from the person's
 * profile when it has them, otherwise from their newest event of the range that carries them.
 */
export interface KeptIds {
  ids: Record<string, { value: string } & KeptIdOrigin>
  /** False when the profile could not be read (the ids then come from events only). */
  profileRead: boolean
}

/** A segment on the day looked into against its typical day. */
export interface SegmentOnDay {
  segment: string
  /** How the segment is shown, when the file labels its value (`valueLabels`). */
  label?: string
  value: number
  /** Mean of the `INSIGHT_TYPICAL_DAYS` days before; absent when none of them is known. */
  typical?: number
}

/**
 * The segments of a split on `day` against their typical day, the ones that moved most first.
 * For a count a day without a value is 0 (the segment did not happen); for a rate it is unknown.
 */
/**
 * The typical value before `day`: the mean of the `INSIGHT_TYPICAL_DAYS` days before it. With
 * `absentIsZero` (a count) a day without a value is 0; otherwise it is left out, and with none
 * known there is no typical value.
 */
export function typicalBefore(byDay: ReadonlyMap<string, number>, day: string, absentIsZero: boolean): number | undefined {
  const known: number[] = []
  for (let i = 1; i <= INSIGHT_TYPICAL_DAYS; i++) {
    const v = byDay.get(addDays(day, -i)) ?? (absentIsZero ? 0 : undefined)
    if (v !== undefined) known.push(v)
  }
  return known.length > 0 ? known.reduce((a, b) => a + b, 0) / known.length : undefined
}

export function segmentsOnDay(segments: readonly SegmentDays[], day: string, kind: 'count' | 'rate', limit = INSIGHT_SEGMENTS_MAX): SegmentOnDay[] {
  const out: SegmentOnDay[] = []
  for (const s of segments) {
    const byDay = new Map(s.days.map((d) => [d.day, d.value]))
    const value = byDay.get(day) ?? (kind === 'count' ? 0 : undefined)
    const typical = typicalBefore(byDay, day, kind === 'count')
    if (value === undefined) continue
    if (kind === 'count' && value === 0 && (typical ?? 0) === 0) continue
    out.push({ segment: s.segment, value, ...(typical !== undefined ? { typical } : {}) })
  }
  const moved = (s: SegmentOnDay) => Math.abs(s.value - (s.typical ?? s.value)) + (s.typical === undefined ? s.value / 1e6 : 0)
  // A funnel's steps keep their order: the step that dropped is read in place.
  return kind === 'rate' ? out.slice(0, limit) : out.sort((a, b) => moved(b) - moved(a) || b.value - a.value).slice(0, limit)
}

/** The days a look into `day` asks for: the typical days before it, and the day. */
export const insightRange = (day: string): { fromDay: string; toDay: string } => ({ fromDay: addDays(day, -INSIGHT_TYPICAL_DAYS), toDay: day })

/** A person id as the user typed it, or null when it cannot be one: empty, too long, or with control characters. */
export function personId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const id = raw.trim()
  if (!id || id.length > 200 || /[\u0000-\u001f\u007f]/.test(id)) return null
  return id
}

/** Newest first, at most `max`; true when some were left out. */
export function newestEvents(events: readonly PersonEvent[], max = USER_EVENTS_MAX): { events: PersonEvent[]; truncated: boolean } {
  const sorted = [...events].sort((a, b) => b.at - a.at)
  return { events: sorted.slice(0, max), truncated: sorted.length > max }
}
