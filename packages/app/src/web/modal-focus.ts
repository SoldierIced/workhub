import { useEffect, type RefObject } from 'react'

/**
 * While `open`: focus moves into `container` (to the element marked `data-autofocus`, else the
 * first button), Tab and Shift+Tab stay inside it, Escape calls `onClose`, and on close the focus
 * goes back to where it was. What the bottom sheet and the menu share.
 */
export function useModalFocus(container: RefObject<HTMLElement | null>, open: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const root = container.current
    const focusable = () => Array.from(root?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, select, textarea, [tabindex="0"]') ?? [])
    ;(root?.querySelector<HTMLElement>('[data-autofocus]') ?? focusable()[0] ?? root)?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const all = focusable()
      const first = all[0]
      const last = all[all.length - 1]
      if (!first || !last) return e.preventDefault()
      const at = document.activeElement
      if (!root?.contains(at)) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && at === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && at === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (before?.isConnected) before.focus()
    }
    // onClose may be a new function each render; the listener only needs the latest at Escape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
}
