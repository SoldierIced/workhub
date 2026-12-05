import { useSyncExternalStore } from 'react'
import { readPrefs, setPrefs, usePrefs } from './prefs'

/**
 * The session's side panel (the monitor, or the AI review) folds by itself when the chat beside it
 * would be narrower than this, and comes back when the window has room again.
 */
export const MIN_CHAT_WIDTH = 560

/** The AI review's panel (`AiReviewAside`, `w-72`). */
export const AI_REVIEW_PANEL_WIDTH = 288

/**
 * The width the monitor takes in a row `row` px wide: its saved width within its own limits (at
 * least `min`, at most 45% of the row, as its classes say; the minimum wins, as in CSS).
 */
export function monitorPanelWidth(saved: number, row: number, min: number): number {
  return Math.max(min, Math.min(saved, row * 0.45))
}

/** Whether a row `row` px wide leaves the chat less than `MIN_CHAT_WIDTH` beside a panel `panel` px wide. */
export function chatTooNarrow(row: number, panel: number): boolean {
  return row - panel < MIN_CHAT_WIDTH
}

/** How far the monitor may be dragged in a row `row` px wide: never so wide that the chat drops under its minimum. */
export function monitorDragMax(row: number | null, min: number, max: number): number {
  if (row === null) return max
  return Math.max(min, Math.min(max, Math.floor(row - MIN_CHAT_WIDTH)))
}

export interface MonitorFold {
  /** The owner folded it (the header's toggle, ⇧⌘M), kept on this computer. */
  hidden: boolean
  /** The chat would be too narrow with it: folded by itself. */
  narrow: boolean
  /** The owner opened it by hand while the window was narrow; forgotten once there is room. */
  forced: boolean
}

export function monitorShown(s: MonitorFold): boolean {
  return !s.hidden && (!s.narrow || s.forced)
}

/**
 * What the toggle does: a shown panel folds (kept as the owner's choice only when it was not folded
 * by itself anyway: on a narrow window it goes back to folding by itself); a folded one opens, and on
 * a narrow window stays open by hand until there is room.
 */
export function monitorToggled(s: MonitorFold): { hidden: boolean; forced: boolean } {
  if (monitorShown(s)) return s.narrow ? { hidden: s.hidden, forced: false } : { hidden: true, forced: false }
  return { hidden: false, forced: s.narrow }
}

/**
 * The window's fold state. `narrow` is reported by the session pane on screen (each window has its
 * own: the main one and every session window); `forced` lives only in memory.
 */
let state = { narrow: false, forced: false }
const listeners = new Set<() => void>()

function set(next: { narrow: boolean; forced: boolean }): void {
  if (next.narrow === state.narrow && next.forced === state.forced) return
  state = next
  for (const l of listeners) l()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const read = () => state

/** The window's state now (narrow, opened by hand), outside React. */
export const monitorFoldState = (): { narrow: boolean; forced: boolean } => state

/** The pane on screen measured its row: folds or brings back the panel; room again forgets an opening by hand. */
export function reportMonitorRoom(narrow: boolean): void {
  set({ narrow, forced: narrow ? state.forced : false })
}

/** The header's toggle and ⇧⌘M: fold or open the panel, whichever it is now. */
export function toggleMonitorPanel(): void {
  const next = monitorToggled({ hidden: readPrefs().monitorHidden, ...state })
  if (next.hidden !== readPrefs().monitorHidden) setPrefs({ monitorHidden: next.hidden })
  set({ narrow: state.narrow, forced: next.forced })
}

/** Opens the panel (to reach one of its sections), even on a narrow window. */
export function showMonitorPanel(): void {
  if (readPrefs().monitorHidden) setPrefs({ monitorHidden: false })
  set({ narrow: state.narrow, forced: state.narrow })
}

/** The fold state and whether the panel shows, for the pane and its header. */
export function useMonitorFold(): MonitorFold & { shown: boolean } {
  const hidden = usePrefs().monitorHidden
  const s = useSyncExternalStore(subscribe, read, read)
  const fold = { hidden, narrow: s.narrow, forced: s.forced }
  return { ...fold, shown: monitorShown(fold) }
}
