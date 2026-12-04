/**
 * A traffic light for one metric: how its last complete day compares with its goal and with a
 * typical day (the mean of the days before it, as when a day is looked into). Deterministic and
 * pure, so a screen and a written summary say the same thing and can say why.
 */
import type { MetricGoal } from './document'
import { typicalBefore } from './insight'

export type MetricStatus = 'good' | 'watch' | 'bad' | 'unknown'

/**
 * Why: at most one about the goal (`belowGoal`, `aboveGoal`, `nearGoal`, `meetsGoal`) and one about
 * the typical day (`worseThanTypical`, `slightlyWorse`, `asTypical`, `betterThanTypical`, or
 * `lowVolume` when a count is too small to compare, `noBaseline` without days before), or `noData`.
 */
export type MetricStatusReason = 'noData' | 'belowGoal' | 'aboveGoal' | 'nearGoal' | 'meetsGoal' | 'worseThanTypical' | 'slightlyWorse' | 'asTypical' | 'betterThanTypical' | 'lowVolume' | 'noBaseline'

/** A count moved this much (%) the bad way is `bad`; half of it is `watch`. */
export const STATUS_COUNT_BAD_PCT = 30
export const STATUS_COUNT_WATCH_PCT = 15
/** A rate moved this many points the bad way is `bad`; less, down to the second, `watch`. */
export const STATUS_RATE_BAD_POINTS = 5
export const STATUS_RATE_WATCH_POINTS = 2
/** A count whose day and typical day are both below this is not compared (a few events swing by half). */
export const STATUS_MIN_VOLUME = 20
/** Inside the goal but this close to an end is `watch`: 10 % of that end for a count, 2 points for a rate. */
export const STATUS_GOAL_MARGIN_PCT = 10
export const STATUS_GOAL_MARGIN_POINTS = 2

export interface MetricStatusInput {
  /** The metric's days with a value (any order). */
  days: readonly { day: string; value: number }[]
  kind: 'count' | 'rate'
  direction: 'upIsBad' | 'downIsBad'
  goal?: MetricGoal
  /** The day judged: the metric's last complete day. */
  day: string
  /** A day without a value is 0 (a count read from a source, over days that were read). */
  absentIsZero?: boolean
}

export interface MetricStatusResult {
  status: MetricStatus
  day: string
  value?: number
  /** Mean of the 7 days before `day`. */
  typical?: number
  /** `value` against `typical`: percent for a count, points for a rate; positive is up, whichever way is bad. */
  change?: number
  changeUnit?: 'percent' | 'points'
  goal?: MetricGoal
  reasons: MetricStatusReason[]
}

const round1 = (n: number): number => Math.round(n * 10) / 10

export function metricStatus(input: MetricStatusInput): MetricStatusResult {
  const { kind, direction, goal, day } = input
  const absentIsZero = input.absentIsZero === true && kind === 'count'
  const byDay = new Map(input.days.map((d) => [d.day, d.value]))
  const head = { day, ...(goal ? { goal } : {}) }
  const value = byDay.get(day) ?? (absentIsZero ? 0 : undefined)
  if (value === undefined) return { status: 'unknown', ...head, reasons: ['noData'] }
  const typicalRaw = typicalBefore(byDay, day, absentIsZero)
  const typical = typicalRaw === undefined ? undefined : round1(typicalRaw)

  // Against a typical day.
  let change: number | undefined
  let trend: { status: MetricStatus; reason: MetricStatusReason } | undefined
  if (typicalRaw === undefined) trend = { status: 'unknown', reason: 'noBaseline' }
  else if (kind === 'count' && value < STATUS_MIN_VOLUME && typicalRaw < STATUS_MIN_VOLUME) trend = { status: 'unknown', reason: 'lowVolume' }
  else {
    change = kind === 'rate' ? round1(value - typicalRaw) : typicalRaw > 0 ? round1(((value - typicalRaw) / typicalRaw) * 100) : undefined
    // From nothing to something: up by an unknown share, judged as a large move.
    const moved = change ?? (value > 0 ? Infinity : 0)
    const worse = direction === 'downIsBad' ? -moved : moved
    const [bad, watch] = kind === 'rate' ? [STATUS_RATE_BAD_POINTS, STATUS_RATE_WATCH_POINTS] : [STATUS_COUNT_BAD_PCT, STATUS_COUNT_WATCH_PCT]
    trend =
      worse >= bad
        ? { status: 'bad', reason: 'worseThanTypical' }
        : worse >= watch
          ? { status: 'watch', reason: 'slightlyWorse' }
          : worse <= -watch
            ? { status: 'good', reason: 'betterThanTypical' }
            : { status: 'good', reason: 'asTypical' }
  }

  // Against the goal: outside is bad whatever the trend; inside, a bad trend is only worth watching.
  let status: MetricStatus
  const reasons: MetricStatusReason[] = []
  if (goal) {
    const margin = (end: number) => (kind === 'rate' ? STATUS_GOAL_MARGIN_POINTS : (Math.abs(end) * STATUS_GOAL_MARGIN_PCT) / 100)
    if (goal.min !== undefined && value < goal.min) {
      status = 'bad'
      reasons.push('belowGoal')
    } else if (goal.max !== undefined && value > goal.max) {
      status = 'bad'
      reasons.push('aboveGoal')
    } else if ((goal.min !== undefined && value - goal.min < margin(goal.min)) || (goal.max !== undefined && goal.max - value < margin(goal.max))) {
      status = 'watch'
      reasons.push('nearGoal')
    } else {
      status = trend.status === 'bad' || trend.status === 'watch' ? 'watch' : 'good'
      reasons.push('meetsGoal')
    }
  } else status = trend.status
  reasons.push(trend.reason)
  return { status, ...head, value, ...(typical !== undefined ? { typical } : {}), ...(change !== undefined ? { change, changeUnit: kind === 'rate' ? ('points' as const) : ('percent' as const) } : {}), reasons }
}
