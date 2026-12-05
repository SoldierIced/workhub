import { useSyncExternalStore } from 'react'

/**
 * Which chats show their live board beside the chat: in memory only, per session, closed at start.
 * The chat's bar toggles it and the session pane draws it, so both read this one place.
 */
const open = new Set<string>()
const listeners = new Set<() => void>()

export const boardPanelOpen = (sessionId: string): boolean => open.has(sessionId)

export function toggleBoardPanel(sessionId: string): void {
  if (!open.delete(sessionId)) open.add(sessionId)
  for (const l of listeners) l()
}

/** Folds a chat's board away, e.g. when the chat no longer has one to show. */
export function closeBoardPanel(sessionId: string): void {
  if (open.delete(sessionId)) for (const l of listeners) l()
}

export function subscribeBoardPanel(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useBoardPanelOpen(sessionId: string): boolean {
  const read = () => open.has(sessionId)
  return useSyncExternalStore(subscribeBoardPanel, read, read)
}

/**
 * The panel's width and drag limit in a chat `room` px wide (null until measured): never more than the
 * chat, so a drag starts from what is drawn. The saved width stays as it is, for a wider window later.
 */
export function panelFit(saved: number, room: number | null, min: number, max: number): { width: number; max: number } {
  const limit = room === null ? max : Math.max(1, Math.min(max, Math.round(room)))
  return { width: Math.min(saved, limit), max: limit }
}

/**
 * How far above the bottom of the chat column the board stops: where the conversation (`area`)
 * ends, so the prompt box and the questions above it stay in reach. 0 when the chat is not shown
 * (the terminal or the shell is), or not found.
 */
export function boardBottomInset(column: { bottom: number }, area: { bottom: number; width: number; height: number } | null): number {
  if (!area || (area.width === 0 && area.height === 0)) return 0
  return Math.max(0, Math.round(column.bottom - area.bottom))
}
