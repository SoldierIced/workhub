/**
 * A span of minutes in words a person reads at a glance: 45 min, 1 h 30 min, 20 h, 1 d 2 h, 9 d.
 * Shared by the renderer and the main process (notifications); the unit words come from the
 * dictionaries (`duration.*`), so the caller passes its translate function.
 */

export type DurationKey = 'duration.minutes' | 'duration.hours' | 'duration.days'

export interface DurationPart {
  key: DurationKey
  count: number
}

const HOUR = 60
const DAY = 24 * HOUR

/**
 * The parts of a span of minutes, largest unit first: minutes under an hour; hours, with their
 * minutes only under 3 h; days, with their hours only under a week. Never more than two parts.
 */
export function durationParts(minutes: number): DurationPart[] {
  const m = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0))
  if (m < HOUR) return [{ key: 'duration.minutes', count: m }]
  if (m < DAY) {
    const h = Math.floor(m / HOUR)
    const rest = m % HOUR
    return h < 3 && rest > 0 ? [{ key: 'duration.hours', count: h }, { key: 'duration.minutes', count: rest }] : [{ key: 'duration.hours', count: h }]
  }
  const d = Math.floor(m / DAY)
  const h = Math.floor((m % DAY) / HOUR)
  return d < 7 && h > 0 ? [{ key: 'duration.days', count: d }, { key: 'duration.hours', count: h }] : [{ key: 'duration.days', count: d }]
}

/** `durationParts` in words: `t` is the caller's translate function (the renderer's or the tray's). */
export function formatMinutes(minutes: number, t: (key: DurationKey, params: { count: number }) => string): string {
  return durationParts(minutes)
    .map((p) => t(p.key, { count: p.count }))
    .join(' ')
}
