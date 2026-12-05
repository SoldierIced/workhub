import type { MetricRow } from '@shared/metrics-api'
import { defaultCardChart, movedBefore, movedBy, type MetricCardChart } from './metricsPrefs'
import { rangeDays } from './metricsDashboard'

/**
 * What the metric cells of Health → Metrics compute from numbers already on screen: the days of a
 * cell's small chart, how a change reads (good or bad for the metric), the stats of the days an
 * expanded cell shows, and where a dragged cell lands. Pure: nothing is read or stored here.
 */

/** Days a cell's small chart draws, ending on the last complete day. */
export const CELL_CHART_DAYS = 14

/** One day of a cell's chart: its value when one is stored (a day without one stays a gap). */
export interface CellDay {
  day: string
  value?: number
}

/** The `CELL_CHART_DAYS` days that end on `endDay`, oldest first. */
export function cellDays(row: Pick<MetricRow, 'days'>, endDay: string, count = CELL_CHART_DAYS): CellDay[] {
  const byDay = new Map(row.days.map((d) => [d.day, d.value]))
  return rangeDays(endDay, count).map((day) => (byDay.has(day) ? { day, value: byDay.get(day)! } : { day }))
}

/** How a change reads for the metric: `good` when it moves the way the file wants, `bad` the other way, `none` with nothing to compare (or no move). */
export type ChangeTone = 'good' | 'bad' | 'none'

export function changeTone(change: { value: number } | undefined, direction: MetricRow['direction']): ChangeTone {
  if (!change || change.value === 0) return 'none'
  const up = change.value > 0
  return up === (direction === 'upIsBad') ? 'bad' : 'good'
}

/** The chart a cell draws: the remembered choice, else the default of its kind. */
export const shownChart = (saved: MetricCardChart | undefined, kind: MetricRow['kind']): MetricCardChart => saved ?? defaultCardChart(kind)

/** What to remember when `chart` is chosen: nothing (`null`) for the kind's default, so the default can change later. */
export const chartToRemember = (chart: MetricCardChart, kind: MetricRow['kind']): MetricCardChart | null => (chart === defaultCardChart(kind) ? null : chart)

/** A bar's height (0 to 1) for each day, from 0 up to the largest; `null` for a day without a value. A day with a value is never fully flat. */
export function barHeights(values: readonly (number | undefined)[], floor = 0.06): (number | null)[] {
  const max = Math.max(0, ...values.map((v) => v ?? 0))
  return values.map((v) => (v === undefined ? null : max > 0 ? Math.max(floor, Math.max(0, v) / max) : floor))
}

/** A point of a line over the days: x and y as fractions of the box (y from the top). */
export interface LinePoint {
  x: number
  y: number
  day: number
}

/**
 * The points of a line chart over the days that have a value: the lowest value near the bottom
 * and the highest near the top, with `pad` kept free so the stroke and the dot are never cut.
 * A flat line sits in the middle.
 */
export function linePoints(values: readonly (number | undefined)[], pad = 0.12): LinePoint[] {
  const have = values.flatMap((v) => (v === undefined ? [] : [v]))
  if (have.length === 0) return []
  const min = Math.min(...have)
  const max = Math.max(...have)
  const last = Math.max(1, values.length - 1)
  return values.flatMap((v, i) => (v === undefined ? [] : [{ x: i / last, y: max === min ? 0.5 : pad + (1 - pad * 2) * (1 - (v - min) / (max - min)), day: i }]))
}

/** The points of a line as runs of days in a row: a day without a value breaks the line, it is not drawn across. */
export function lineRuns(points: readonly LinePoint[]): LinePoint[][] {
  const runs: LinePoint[][] = []
  for (const p of points) {
    const run = runs.at(-1)
    if (run && run.at(-1)!.day === p.day - 1) run.push(p)
    else runs.push([p])
  }
  return runs
}

/** The numbers of the days an expanded cell shows. */
export interface WindowStats {
  /** Days with a value among the days shown. */
  count: number
  lowest?: { value: number; day: string }
  highest?: { value: number; day: string }
  average?: number
}

/** The lowest, highest and average of the stored values of `days`; days without a value are left out. */
export function windowStats(row: Pick<MetricRow, 'days'>, days: readonly string[]): WindowStats {
  const byDay = new Map(row.days.map((d) => [d.day, d.value]))
  let count = 0
  let sum = 0
  let lowest: WindowStats['lowest']
  let highest: WindowStats['highest']
  for (const day of days) {
    const value = byDay.get(day)
    if (value === undefined) continue
    count++
    sum += value
    if (!lowest || value < lowest.value) lowest = { value, day }
    if (!highest || value > highest.value) highest = { value, day }
  }
  return { count, ...(lowest ? { lowest } : {}), ...(highest ? { highest } : {}), ...(count > 0 ? { average: sum / count } : {}) }
}

/* ---------------------------------------------------------------- order */

/** Which half of a cell the pointer is over: the insertion bar shows on that edge. */
export type DropSide = 'before' | 'after'
export const dropSide = (offsetX: number, width: number): DropSide => (width > 0 && offsetX >= width / 2 ? 'after' : 'before')

/** `ids` with `id` dropped on the `side` half of `overId`; unchanged when it lands where it already is. */
export function droppedOrder(ids: readonly string[], id: string, overId: string, side: DropSide): string[] {
  if (id === overId) return [...ids]
  const at = ids.indexOf(overId)
  if (at < 0 || !ids.includes(id)) return [...ids]
  const rest = ids.filter((x) => x !== id)
  const target = rest.indexOf(overId)
  return movedBefore(ids, id, side === 'before' ? overId : (rest[target + 1] ?? null))
}

/** `ids` with `id` one place earlier (-1) or later (1), and its 1-based place afterwards (`undefined` when it did not move). */
export function movedOneStep(ids: readonly string[], id: string, step: -1 | 1): { ids: string[]; position?: number } {
  const next = movedBy(ids, id, step)
  const position = next.indexOf(id)
  return next.every((x, i) => x === ids[i]) ? { ids: next } : { ids: next, position: position + 1 }
}

/** Whether `a` and `b` list the same ids in the same order. */
export const sameOrder = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

/** The metric open in the sheet after a click on the cell `id`: that one (swapping another), or none when it was the open one. One at a time. */
export const toggledOpen = (open: string | null, id: string): string | null => (open === id ? null : id)

/** The metric the sheet shows: the open one while it is still among the cells, and none while a picture of the section is taken. */
export const sheetShown = (opened: string | null, has: (id: string) => boolean, capturing: boolean): string | null => (!capturing && opened !== null && has(opened) ? opened : null)

/** What a key does on a cell: close its sheet (Escape, when open), or move it one place with Alt + the arrows (when it can move that way). */
export type CellKeyAction = 'collapse' | 'earlier' | 'later'
export function cellKeyAction(key: string, altKey: boolean, state: { open: boolean; canMoveEarlier: boolean; canMoveLater: boolean }): CellKeyAction | null {
  if (key === 'Escape') return state.open ? 'collapse' : null
  if (!altKey) return null
  if (key === 'ArrowLeft') return state.canMoveEarlier ? 'earlier' : null
  if (key === 'ArrowRight') return state.canMoveLater ? 'later' : null
  return null
}
