// Swipe rows (q6 B): a list row without buttons. A swipe to the left shows the secondary actions
// behind it, a swipe to the right the main one; a tap on a revealed action does it. The actions are
// always in the page (behind the row), so a screen reader finds them and a keyboard reaches them:
// focusing one slides the row open. The same actions are on the item's own screen where it has one.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useI18n } from '../renderer/i18n/I18nProvider'
import { cn } from '../renderer/lib/cn'
import { dragOffset, hintKind, lockAxis, markSwipeUsed, restOffset, settle, sidesFor, swipeUsed, ACTION_WIDTH, type SwipeRest } from './lists-swipe'
import { createDeferredActions, type DeferredActions } from './lists-undo'

export interface SwipeAction {
  id: string
  label: string
  icon?: ReactNode
  tone?: 'neutral' | 'accent' | 'danger'
  disabled?: boolean
  onSelect: () => void
}

const TONE: Record<NonNullable<SwipeAction['tone']>, string> = {
  neutral: 'bg-surface-hover text-text',
  accent: 'bg-accent-soft text-accent',
  danger: 'bg-danger-soft text-danger'
}

// ---- Used once -----------------------------------------------------------------------------------

const usedListeners = new Set<() => void>()
const storage = (): Storage | null => (typeof localStorage === 'undefined' ? null : localStorage)

function noteSwipeUsed() {
  if (swipeUsed(storage())) return
  markSwipeUsed(storage())
  usedListeners.forEach((l) => l())
}

/** Whether the help line still shows: until a row has been swiped open once on this phone. */
export function useSwipeHintVisible(): boolean {
  const used = useSyncExternalStore(
    (l) => {
      usedListeners.add(l)
      return () => void usedListeners.delete(l)
    },
    () => swipeUsed(storage()),
    () => true
  )
  return !used
}

/** The line on top of a list that explains the swipe, until it was used once. `start` and `end` are the words of the actions behind each side. */
export function SwipeHint({ start, end }: { start: readonly string[]; end: readonly string[] }) {
  const { t } = useI18n()
  const visible = useSwipeHintVisible()
  const kind = hintKind(start.length, end.length)
  if (!visible || !kind) return null
  const text = t(`web.swipe.hint.${kind}`, { start: start.join(` ${t('web.swipe.or')} `), end: end.join(` ${t('web.swipe.or')} `) })
  return (
    <p className="px-4 pb-2 text-xs text-muted" data-testid="swipe-hint">
      {text}
    </p>
  )
}

// ---- One open row at a time ------------------------------------------------------------------------

let closeOpenRow: (() => void) | null = null

// ---- The row -------------------------------------------------------------------------------------

/**
 * `start` are the actions a swipe to the right reveals (the main one), `end` those a swipe to the
 * left reveals. `label` names the row for the group of its actions. Children are the row itself; they
 * keep their own tap (a tap on an open row closes it instead).
 */
export function SwipeRow({ start = [], end = [], label, children, className, testId }: { start?: readonly SwipeAction[]; end?: readonly SwipeAction[]; label: string; children: ReactNode; className?: string; testId?: string }) {
  const sides = useMemo(() => sidesFor(start.length, end.length), [start.length, end.length])
  const [rest, setRest] = useState<SwipeRest>('closed')
  const [offset, setOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; base: number; axis: 'x' | 'y' | null; lastX: number; lastT: number; v: number } | null>(null)
  const swallow = useRef(false)
  const restRef = useRef<SwipeRest>('closed')
  restRef.current = rest

  const close = useCallback(() => {
    setRest('closed')
    setOffset(0)
    if (closeOpenRow === close) closeOpenRow = null
  }, [])
  const rest_ = useCallback(
    (to: SwipeRest) => {
      if (to === 'closed') return close()
      if (closeOpenRow && closeOpenRow !== close) closeOpenRow()
      closeOpenRow = close
      setRest(to)
      setOffset(restOffset(to, sides))
      noteSwipeUsed()
    },
    [close, sides]
  )
  // A row whose actions changed (an item moved on) starts closed; one that goes away leaves nothing open.
  useEffect(() => () => void (closeOpenRow === close && (closeOpenRow = null)), [close])
  useEffect(() => close(), [sides.start, sides.end, close])
  // A tap anywhere else closes an open row.
  useEffect(() => {
    if (rest === 'closed') return
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [rest, close])

  const hasActions = start.length + end.length > 0
  if (!hasActions) return <div className={className}>{children}</div>

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, base: restOffset(restRef.current, sides), axis: null, lastX: e.clientX, lastT: e.timeStamp, v: 0 }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dx = e.clientX - d.x
    if (d.axis === null) {
      d.axis = lockAxis(dx, e.clientY - d.y)
      if (d.axis === 'y') return void (drag.current = null)
      if (d.axis === 'x') {
        e.currentTarget.setPointerCapture?.(e.pointerId)
        setDragging(true)
      }
    }
    if (d.axis !== 'x') return
    const dt = e.timeStamp - d.lastT
    if (dt > 0) d.v = 0.6 * d.v + 0.4 * ((e.clientX - d.lastX) / dt)
    d.lastX = e.clientX
    d.lastT = e.timeStamp
    setOffset(dragOffset(d.base, dx, sides))
  }
  const finish = (e: React.PointerEvent, cancelled: boolean) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (d.axis !== 'x') return
    setDragging(false)
    // The click that ends a drag is not a tap on the row.
    swallow.current = true
    setTimeout(() => (swallow.current = false), 0)
    rest_(settle(dragOffset(d.base, e.clientX - d.x, sides), cancelled ? 0 : d.v, sides))
  }

  const panel = (actions: readonly SwipeAction[], side: 'start' | 'end') => (
    <div role="group" aria-label={label} className={cn('absolute inset-y-0 flex', side === 'start' ? 'left-0' : 'right-0')} style={{ width: actions.length * ACTION_WIDTH }} data-testid={`swipe-${side}`}>
      {actions.map((a) => (
        <button
          key={a.id}
          type="button"
          disabled={a.disabled}
          data-testid={`swipe-action-${a.id}`}
          // Keyboard and screen reader: reaching an action slides its side open.
          onFocus={() => rest_(side)}
          onClick={() => {
            close()
            a.onSelect()
          }}
          className={cn('flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-1 px-1 text-center text-xs font-semibold disabled:opacity-45 [&_svg]:size-5', TONE[a.tone ?? 'neutral'])}
        >
          {a.icon}
          <span className="[overflow-wrap:anywhere]">{a.label}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div
      ref={root}
      className={cn('relative overflow-hidden', className)}
      data-testid={testId}
      data-swipe={rest}
      onBlur={(e) => {
        if (restRef.current !== 'closed' && !root.current?.contains(e.relatedTarget as Node | null) && !drag.current) close()
      }}
    >
      {start.length > 0 && panel(start, 'start')}
      {end.length > 0 && panel(end, 'end')}
      <div
        className={cn('relative bg-bg [touch-action:pan-y]', !dragging && 'transition-transform duration-150 ease-out motion-reduce:transition-none')}
        style={{ transform: offset === 0 ? undefined : `translateX(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
        onClickCapture={(e) => {
          if (swallow.current) {
            e.preventDefault()
            e.stopPropagation()
          } else if (restRef.current !== 'closed') {
            e.preventDefault()
            e.stopPropagation()
            close()
          }
        }}
      >
        {children}
      </div>
    </div>
  )
}

// ---- Undo ----------------------------------------------------------------------------------------

/**
 * Actions that wait a few seconds so they can be taken back (the hook for `lists-undo.ts`). `hidden`
 * is the id of the item that waits: the list leaves it out. A screen that closes sends what waits.
 */
export function useDeferredActions(): { hidden: string | null; label: string | null; defer: (id: string, label: string, run: () => void) => void; undo: () => void } {
  const queue = useRef<DeferredActions | null>(null)
  if (!queue.current) queue.current = createDeferredActions()
  const q = queue.current
  const current = useSyncExternalStore(
    (l) => q.subscribe(l),
    () => q.current()?.id ?? null
  )
  const label = useSyncExternalStore(
    (l) => q.subscribe(l),
    () => q.current()?.label ?? null
  )
  useEffect(() => () => q.flush(), [q])
  return { hidden: current, label, defer: (id, text, run) => q.push({ id, label: text, run }), undo: () => void q.undo() }
}

/** The bar that says what was done and offers to take it back; at the foot of the screen, above the tab bar. */
export function UndoBar({ label, onUndo }: { label: string | null; onUndo: () => void }) {
  const { t } = useI18n()
  return (
    <div aria-live="polite" className="shrink-0">
      {label && (
        <div className="flex min-h-12 items-center gap-2 border-t border-border bg-surface-raised px-4 animate-slide-in" data-testid="undo-bar">
          <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
          <button type="button" onClick={onUndo} data-testid="undo" className="min-h-11 min-w-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-accent active:bg-surface-hover">
            {t('web.swipe.undo')}
          </button>
        </div>
      )}
    </div>
  )
}
