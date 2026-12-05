import { useEffect, useRef, type RefObject } from 'react'
import { SideSheet, type SideSheetProps } from '../../components/molecules'
import { escapeCloses, SIDE_SHEET_ATTR } from '../../lib/closeOnEscape'
import { SHEET_DIRTY_FORM, sheetCanLeave, stepSelection, sheetStep } from '../../lib/planner'
import { DEFAULT_PREFS, setPrefs, SIZE_RANGES, usePrefs } from '../../lib/prefs'

/** The attribute a Plan list row carries with its id, so the sheet's ↑ and ↓ can bring it into view. */
export const PLAN_ROW_ATTR = 'data-plan-row'
/** Marks a row's own button (its title): where the focus goes back to when its sheet closes. */
export const ROW_TITLE_ATTR = 'data-row-title'
/** Marks the sheet's heading: where the focus goes when the sheet opens. */
export const SHEET_HEADING_ATTR = 'data-sheet-heading'
/** Props of the sheet's heading (an `h2`): focusable by the sheet, not in the Tab order. */
export const SHEET_HEADING = { tabIndex: -1, [SHEET_HEADING_ATTR]: '' }
/** The heading's classes: a ring only when the keyboard brought the focus there. */
export const SHEET_HEADING_FOCUS = 'rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40'

/** The row's button for `id` (its title), in the list under the sheet. */
const rowTitle = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[${PLAN_ROW_ATTR}="${CSS.escape(id)}"] [${ROW_TITLE_ATTR}], [${PLAN_ROW_ATTR}="${CSS.escape(id)}"][${ROW_TITLE_ATTR}]`)

/**
 * The side sheet of the Plan tabs (Tasks, Milestones, People): an item opens in it at the right,
 * over the full-width list, at the width the user last gave it (`planSheetWidth`). The focus moves
 * to its heading when it opens, so its buttons are a few Tabs away, and back to the row (`rowId`)
 * when it closes. Closing it while its edit form holds changes asks first (see `leaveSheet`).
 */
export function PlanSheet({ rowId, onClose, ...props }: Omit<SideSheetProps, 'width' | 'onWidth' | 'min' | 'max' | 'defaultWidth'> & { rowId: string }) {
  const prefs = usePrefs()
  const [min, max] = SIZE_RANGES.planSheetWidth
  useEffect(() => {
    document.querySelector<HTMLElement>(`[${SIDE_SHEET_ATTR}] [${SHEET_HEADING_ATTR}]`)?.focus({ preventScroll: true })
    return () => {
      // Only when the focus was in the sheet (now gone) or nowhere: a click on another row keeps it there.
      const at = document.activeElement
      if (at && at !== document.body && !at.closest(`[${SIDE_SHEET_ATTR}]`)) return
      rowTitle(rowId)?.focus({ preventScroll: true })
    }
  }, [rowId])
  return <SideSheet {...props} onClose={() => leaveSheet(onClose)} width={prefs.planSheetWidth} onWidth={(w) => setPrefs({ planSheetWidth: w })} min={min} max={max} defaultWidth={DEFAULT_PREFS.planSheetWidth} />
}

/** The move (another item, or closing) waiting for the answer of the sheet form's "Save your changes?". */
let leaving: (() => void) | null = null

/**
 * Shows another item in the sheet, or closes it, through `go`, unless the sheet's edit form holds
 * changes: the form then asks (save, discard or keep editing). "Discard" goes on with the move once
 * the form is gone; "Save" and "Keep editing" stay on the item.
 */
export function leaveSheet(go: () => void): void {
  if (sheetCanLeave(document)) {
    leaving = null
    return go()
  }
  leaving = go
  document.querySelector(SHEET_DIRTY_FORM)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}

/** For an edit form's "Save your changes?": only "Discard" lets a waiting move go on. */
export function sheetFormAnswered(choice: 'save' | 'discard' | 'cancel'): void {
  if (choice !== 'discard') leaving = null
}

/** For an edit form, when it goes away: a move that waited for it (after "Discard") goes on. */
export function useSheetFormGone(): void {
  useEffect(
    () => () => {
      const go = leaving
      leaving = null
      go?.()
    },
    []
  )
}

/**
 * While a sheet is open, ↑ and ↓ open the row above or below in `order` (the list as shown) and
 * scroll it into view, unless the focus is in a control that uses the arrows or the sheet holds an
 * edit form (see `sheetStep`). The key is left alone at the first and last row.
 */
export function useSheetSteps(order: readonly string[], current: string | null, open: (id: string) => void): void {
  const latest = useRef({ order, current, open })
  latest.current = { order, current, open }
  const on = current !== null
  useEffect(() => {
    if (!on) return
    const onKey = (e: KeyboardEvent) => {
      const step = sheetStep(e, document)
      if (step === null) return
      const { order, current, open } = latest.current
      const next = stepSelection(order, current, step)
      if (!next || next === current) return
      e.preventDefault()
      open(next)
      requestAnimationFrame(() => document.querySelector(`[${PLAN_ROW_ATTR}="${CSS.escape(next)}"]`)?.scrollIntoView?.({ block: 'nearest' }))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [on])
}

/** Closes the sheet when what it shows is gone (deleted, moved to another profile), once the list is known. */
export function useCloseWhenGone(open: boolean, found: boolean, loaded: boolean, close: () => void): void {
  useEffect(() => {
    if (open && loaded && !found) close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, found, loaded])
}

/**
 * While the sheet holds an edit form, Escape belongs to the form even when the focus is not in it
 * (a click on the sheet's text leaves it on the page): the key is handed to the form, which cancels
 * or asks to save, and the sheet stays open.
 */
export function useEscapeToForm(area: RefObject<HTMLElement | null>, editing: boolean): void {
  useEffect(() => {
    if (!editing) return
    const onKey = (e: KeyboardEvent) => {
      const el = area.current
      if (!el || (e.target instanceof Node && el.contains(e.target))) return
      if (!escapeCloses(e, document, { sheets: false })) return
      e.preventDefault()
      const form = el.querySelector('[data-testid="plan-item-editor"], [data-testid="milestone-editor"]') ?? el
      form.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    }
    // Capture: before the sheet's own Escape, which would close it.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [area, editing])
}
