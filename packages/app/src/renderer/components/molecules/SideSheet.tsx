import { Maximize2, Minimize2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from '../atoms/IconButton'
import { PaneResizeHandle } from './PaneResizeHandle'
import { useI18n } from '../../i18n/I18nProvider'
import { escapeCloses, SIDE_SHEET_ATTR } from '../../lib/closeOnEscape'
import { cn } from '../../lib/cn'
import { scrollAreaOf } from '../../lib/rowAnchor'

export interface SideSheetProps {
  /** Accessible name of the region ("Details of DEMO-123"). */
  label: string
  /** The header's left part: a heading (`h2`, `text-lg font-semibold`, truncating) and a badge or two. */
  title: ReactNode
  /** Header buttons before widen and close (one action, a link out); ghost or icon buttons. */
  actions?: ReactNode
  children: ReactNode
  /** A row pinned under the body (the sheet's one primary action, a status line). */
  footer?: ReactNode
  /** The width in px, from the caller's preference. */
  width: number
  /** Saves a new width: called once when a drag, a key press, a reset or the widen button ends. */
  onWidth: (width: number) => void
  min: number
  max: number
  /** The width double-click and "back to the usual width" return to. */
  defaultWidth: number
  onClose: () => void
  /** Extra classes for the scrolling body (its padding and gap by default: `px-5 py-4 gap-5`). */
  bodyClassName?: string
  testId?: string
}

/**
 * A sheet at the right, under the app's top bar and over the page, so nothing on the page moves
 * and another row can be picked while it is open. Its left edge drags to resize (double click
 * resets), a button widens it, Escape closes it unless a dialog, a menu or an open list takes the
 * key, or a field is being edited. Rendered in a portal; the panel itself is `SideSheetPanel`.
 */
export function SideSheet(props: SideSheetProps) {
  const { onClose } = props
  const anchor = useRef<HTMLSpanElement>(null)
  // The sheet starts where the screen's own scrolling area starts, under the app's bar.
  const [top, setTop] = useState(0)
  useLayoutEffect(() => {
    const measure = () => {
      const area = anchor.current ? scrollAreaOf(anchor.current, (el) => getComputedStyle(el).overflowY) : null
      setTop(area ? Math.max(0, area.getBoundingClientRect().top) : 0)
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  const latest = useRef(onClose)
  latest.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The sheet is the layer that answers: only what opened over it (a dialog, a menu) goes first.
      if (!escapeCloses(e, document, { sheets: false })) return
      // Handled: a window's own Escape (`useCloseOnEscape`) must not close the window as well.
      e.preventDefault()
      latest.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <>
      <span ref={anchor} className="hidden" />
      {typeof document === 'undefined' ? null : createPortal(<SideSheetPanel {...props} top={top} />, document.body)}
    </>
  )
}

/** The sheet itself, `top` pixels down the window: see `SideSheet`. Rendered in place, for tests. */
export function SideSheetPanel({ label, title, actions, children, footer, width: saved, onWidth, min, max, defaultWidth, onClose, bodyClassName, testId, top }: SideSheetProps & { top: number }) {
  const { t } = useI18n()
  // While the edge is dragged the sheet follows the pointer; the width is saved when it is let go.
  const [dragging, setDragging] = useState<number | null>(null)
  const width = dragging ?? saved
  const wide = width >= max - 1
  return (
    <aside
      aria-label={label}
      {...{ [SIDE_SHEET_ATTR]: '' }}
      className="fixed right-0 bottom-0 z-40 flex max-w-[calc(100vw-20rem)] animate-fade-in flex-col border-l border-border-strong bg-bg shadow-[-24px_0_60px_rgba(0,0,0,0.45)]"
      style={{ top, width }}
      data-testid={testId}
    >
      <PaneResizeHandle
        edge="left"
        width={width}
        min={min}
        max={max}
        label={t('ui.sheet.resize')}
        title={t('pane.resizeHint')}
        onWidth={(w, done) => {
          if (!done) return setDragging(w)
          setDragging(null)
          onWidth(w)
        }}
        onReset={() => {
          setDragging(null)
          onWidth(defaultWidth)
        }}
      />
      <header className="flex min-h-12 shrink-0 items-center gap-2 border-b border-border px-5 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">{title}</div>
        {actions}
        <IconButton
          size="sm"
          label={t(wide ? 'ui.sheet.shrink' : 'ui.sheet.widen')}
          icon={wide ? <Minimize2 className="size-3.5" aria-hidden /> : <Maximize2 className="size-3.5" aria-hidden />}
          onClick={() => onWidth(wide ? defaultWidth : max)}
          data-testid="side-sheet-widen"
        />
        <IconButton size="sm" label={t('ui.close')} icon={<X className="size-4" aria-hidden />} onClick={onClose} data-testid="side-sheet-close" />
      </header>
      <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto', bodyClassName ?? 'gap-5 px-5 py-4')}>{children}</div>
      {footer && <footer className="flex shrink-0 items-center gap-2 border-t border-border px-5 py-3">{footer}</footer>}
    </aside>
  )
}
