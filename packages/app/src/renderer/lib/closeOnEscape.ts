import { useEffect, useRef } from 'react'
import { isEditable } from './composer-focus'

/** Marks a side sheet's root (`SideSheet`), so a window's Escape leaves it to the sheet. */
export const SIDE_SHEET_ATTR = 'data-side-sheet'

/** What is open on top of the page and answers Escape itself: a dialog, a menu, an open select's list. */
const OVERLAYS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

/** The parts of a key event the decision reads. */
export interface EscapeKey {
  key: string
  defaultPrevented: boolean
  /** An input method is composing (Escape cancels the composition). */
  isComposing?: boolean
}

/** The parts of the document the decision reads. */
export interface EscapeDocument {
  activeElement: Element | null
  querySelector: (selectors: string) => Element | null
}

/**
 * Whether an Escape press should close the surface listening for it: not when something on top
 * (a dialog, a menu, a select's list, and for a window also a side sheet) takes it first, and not
 * while a field is being edited. `sheets: false` is for the sheet itself, which is that layer.
 */
export function escapeCloses(event: EscapeKey, doc: EscapeDocument, { sheets = true }: { sheets?: boolean } = {}): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return false
  if (isEditable(doc.activeElement)) return false
  return !doc.querySelector(sheets ? `${OVERLAYS}, [${SIDE_SHEET_ATTR}]` : OVERLAYS)
}

/**
 * Escape closes the window (or whatever `onClose` closes) unless a dialog, a menu, a side sheet or
 * an open list takes it, or a field is being edited. Listens on the window while mounted.
 */
export function useCloseOnEscape(onClose: () => void, { enabled = true, sheets = true }: { enabled?: boolean; sheets?: boolean } = {}): void {
  // The latest callback, so a caller's inline arrow does not re-register the listener on every render.
  const latest = useRef(onClose)
  latest.current = onClose
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (!escapeCloses(e, document, { sheets })) return
      e.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled, sheets])
}
