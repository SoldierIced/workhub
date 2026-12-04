/**
 * The chart colors, as theme tokens (styles.css sets a light and a dark value for each): eight
 * categorical slots in a fixed order, an ordinal ramp, the reserved status colors and the chart
 * chrome. Validated with the dataviz palette script against both surfaces.
 */

/** A series' fill: its palette slot (`--wh-series-N`, per theme), or the neutral gray of "Other" (slot 0). */
export function seriesColor(slot: number): string {
  return slot > 0 ? `var(--wh-series-${slot})` : 'var(--wh-series-other)'
}

/** A step (1-5) of the ordinal ramp, the first the most prominent. */
export const rampColor = (step: number): string => `var(--wh-ramp-${Math.min(5, Math.max(1, step))})`

/** The ramp step of step `i` of `n`: spread over the ramp so neighbors stay apart. */
export const rampStep = (i: number, n: number): number => (n <= 1 ? 1 : 1 + Math.round((i * 4) / (n - 1)))

/**
 * The text color on a categorical fill: near-black on the light yellow (slot 4) and white on the
 * rest with the app's own palette; a theme that colors the app says which reads on each of its series.
 */
export const inkOn = (slot: number): string => `var(--wh-series-ink-${slot}, ${slot === 4 ? '#0b0b0b' : '#ffffff'})`

/** What a color means when it means a state. Reserved: never a series. */
export type ChartTone = 'good' | 'warning' | 'danger' | 'info' | 'neutral'

/** The fill of a mark that carries a state. */
export const TONE_COLOR: Record<ChartTone, string> = {
  good: 'var(--wh-success)',
  warning: 'var(--wh-warning)',
  danger: 'var(--wh-danger)',
  info: 'var(--wh-info)',
  neutral: 'var(--wh-series-other)'
}

/** The chart chrome: the track a bar stands on, the de-emphasised marks, the grid and the axis. */
export const CHART_INK = {
  track: 'var(--wh-chart-track)',
  muted: 'var(--wh-series-other)',
  grid: 'var(--wh-border)',
  axis: 'var(--wh-border-strong)',
  label: 'var(--wh-text-subtle)',
  surface: 'var(--wh-surface)'
} as const
