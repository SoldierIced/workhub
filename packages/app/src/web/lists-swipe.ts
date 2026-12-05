// The logic behind swipe rows (q6 B), with no DOM: which way a drag is going, where a row rests
// when the finger lets go, which actions go behind which side, and the "used it once" flag that
// retires the help line. `swipe-row.tsx` draws it.
import type { InboxAction } from '@workhub/core'

/** Width of one revealed action: a 44 px target with room for its word. */
export const ACTION_WIDTH = 88
/** How far a finger moves before we know whether it scrolls the list or swipes the row. */
export const AXIS_LOCK_PX = 8
/** A row stays open when it was dragged past this share of what is behind it. */
export const OPEN_AT = 0.4
/** A flick faster than this (px per ms) opens or closes whatever the distance. */
export const FLING_PX_PER_MS = 0.5
/** How far a flick carries the row (ms of travel at its speed). */
const FLING_PROJECT_MS = 120
/** A row dragged past its last action gives this share of the extra distance, up to `RUBBER_MAX`. */
const RUBBER = 0.2
const RUBBER_MAX = 24

/** The widths behind a row: `start` is revealed by a swipe to the right (on the left), `end` by a swipe to the left. */
export interface SwipeSides {
  start: number
  end: number
}

export type SwipeRest = 'closed' | 'start' | 'end'

/** The widths of the panels for this many actions on each side. */
export function sidesFor(startCount: number, endCount: number): SwipeSides {
  return { start: startCount * ACTION_WIDTH, end: endCount * ACTION_WIDTH }
}

/** `null` until the finger moved far enough; then `x` (a swipe) or `y` (the list scrolls, leave it alone). */
export function lockAxis(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_LOCK_PX) return null
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
}

/** Where the row is while the finger is down: it starts from where it rested, follows the finger and gives way (a little) past the last action. */
export function dragOffset(base: number, dx: number, sides: SwipeSides): number {
  const raw = base + dx
  if (raw > sides.start) return sides.start + Math.min(RUBBER_MAX, (raw - sides.start) * RUBBER)
  if (raw < -sides.end) return -sides.end - Math.min(RUBBER_MAX, (-sides.end - raw) * RUBBER)
  return raw
}

/** Where it rests when the finger lifts: `velocity` is px per ms, positive to the right. */
export function settle(offset: number, velocity: number, sides: SwipeSides): SwipeRest {
  const fling = Math.abs(velocity) >= FLING_PX_PER_MS ? velocity * FLING_PROJECT_MS : 0
  const projected = offset + fling
  if (sides.start > 0 && projected >= sides.start * OPEN_AT) return 'start'
  if (sides.end > 0 && projected <= -sides.end * OPEN_AT) return 'end'
  return 'closed'
}

/** The offset (px) of a resting row. */
export function restOffset(rest: SwipeRest, sides: SwipeSides): number {
  return rest === 'start' ? sides.start : rest === 'end' ? -sides.end : 0
}

/**
 * Which actions of an inbox item go behind which side. The main one (create the ticket, record the
 * decision, mark it done, reopen it) is behind a swipe to the right; the others (keep as a local
 * task, discard) behind a swipe to the left, as in the mock. `actions` comes in the order of
 * `itemActions`.
 */
export function splitActions(actions: readonly InboxAction[]): { start: InboxAction[]; end: InboxAction[] } {
  const main = (a: InboxAction) => a === 'approve' || a === 'done' || a === 'reopen'
  return { start: actions.filter(main), end: actions.filter((a) => !main(a)) }
}

/** Which sides a row has, for the help line: `null` when it has none (nothing to explain). */
export function hintKind(startCount: number, endCount: number): 'both' | 'start' | 'end' | null {
  if (startCount > 0 && endCount > 0) return 'both'
  if (startCount > 0) return 'start'
  if (endCount > 0) return 'end'
  return null
}

/** Where the phone remembers that swiping was used once (`localStorage`, like the tab layout). */
export const SWIPE_USED_KEY = 'workhub-remote-swipe-used'

interface Store {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Whether the person already used a swipe; a storage that fails counts as "not yet". */
export function swipeUsed(store: Store | null): boolean {
  try {
    return store?.getItem(SWIPE_USED_KEY) === '1'
  } catch {
    return false
  }
}

export function markSwipeUsed(store: Store | null): void {
  try {
    store?.setItem(SWIPE_USED_KEY, '1')
  } catch {
    // Private mode: the line shows again next time, which is harmless.
  }
}
