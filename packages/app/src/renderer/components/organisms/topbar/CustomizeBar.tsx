import { GripVertical } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import type { Platform } from '@shared/api'
import { useI18n } from '../../../i18n/I18nProvider'
import { cn } from '../../../lib/cn'
import { dropSide, droppedOrder, sameOrder, type DropSide } from '../../../lib/metricCards'
import type { Route } from '../../../lib/nav'
import { ROUTE_ICON } from '../../../lib/routes'
import { shortcutLabel } from '../../../lib/shortcuts'
import { barPositions, canResetBar, rowKeyAction, toggledOff } from '../../../lib/topNav'
import { Button } from '../../atoms/Button'
import { Switch } from '../../atoms/Switch'
import { Tooltip } from '../../atoms/Tooltip'
import { PALETTE_SHORTCUT } from './CommandField'

export interface CustomizeBarProps {
  /** The rows as the panel opens: the shown screens in the bar's order, then the switched-off ones. */
  initialRows: readonly Route[]
  initialOff: ReadonlySet<Route>
  /** The default arrangement (every screen of the profile, shown, in the default order), for Reset. */
  defaultRows: readonly Route[]
  labelOf: (route: Route) => string
  /** Called on every change, to remember it. */
  onChange: (rows: Route[], off: ReadonlySet<Route>) => void
  onReset: () => void
  platform: Platform
}

/** The keys that move a row, as the hint writes them. */
const moveKeys = (platform: Platform) => (platform === 'mac' ? '⌥↑ ↓' : 'Alt+↑ ↓')

/**
 * "Customize the bar": one row per screen the profile has, with a switch (shown at the top or not)
 * and a handle to drag it to another place. From the keyboard, ↑/↓ go from row to row and Alt+↑/↓
 * move the focused row; every move is announced. A row stays where it is when its switch is
 * clicked: the number before it says where it sits in the bar.
 */
export function CustomizeBar({ initialRows, initialOff, defaultRows, labelOf, onChange, onReset, platform }: CustomizeBarProps) {
  const { t } = useI18n()
  const [rows, setRows] = useState<Route[]>(() => [...initialRows])
  const [off, setOff] = useState<ReadonlySet<Route>>(() => new Set(initialOff))
  const [announce, setAnnounce] = useState('')
  const [dragId, setDragId] = useState<Route | null>(null)
  const [over, setOver] = useState<{ id: Route; side: DropSide } | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const refocus = useRef<Route | null>(null)
  const positions = barPositions(rows, off)
  const canReset = canResetBar(rows, off, defaultRows)

  // A row moved with the keyboard keeps the focus: the browser drops it when the node moves.
  useLayoutEffect(() => {
    const id = refocus.current
    if (id === null) return
    refocus.current = null
    focusRow(id)
  })
  const focusRow = (id: Route | undefined) => {
    if (!id) return
    list.current?.querySelector<HTMLElement>(`[data-bar-row="${id}"] [role="switch"]`)?.focus()
  }

  const commit = (nextRows: Route[], nextOff: ReadonlySet<Route>) => {
    setRows(nextRows)
    setOff(nextOff)
    onChange(nextRows, nextOff)
  }
  const moved = (id: Route, nextRows: Route[]) => {
    commit(nextRows, off)
    setAnnounce(
      t('shell.customize.moved', {
        name: labelOf(id),
        position: nextRows.indexOf(id) + 1,
        total: nextRows.length
      })
    )
  }
  const toggle = (id: Route, show: boolean) => {
    commit(rows, toggledOff(off, id, show))
    setAnnounce(
      t(show ? 'shell.customize.shown' : 'shell.customize.hidden', {
        name: labelOf(id)
      })
    )
  }
  const reset = () => {
    // Reset is disabled once there is nothing to undo: the focus goes to the first row instead of dropping to the page.
    refocus.current = defaultRows[0] ?? null
    setRows([...defaultRows])
    setOff(new Set())
    onReset()
    setAnnounce(t('shell.customize.resetDone'))
  }

  const onRowKey = (id: Route, e: KeyboardEvent<HTMLLIElement>) => {
    const action = rowKeyAction(rows, id, e)
    // Alt+↑ at the top (or ↑ on the first row) does nothing, but is still the panel's key.
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) e.preventDefault()
    if (!action) return
    e.preventDefault()
    if (action.kind === 'focus') return focusRow(action.target)
    refocus.current = id
    moved(id, action.rows)
  }

  const clearDrag = () => {
    setDragId(null)
    setOver(null)
  }
  const onDragStart = (id: Route, e: DragEvent<HTMLElement>) => {
    const row = e.currentTarget.closest<HTMLElement>('[data-bar-row]')
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
    if (row) e.dataTransfer.setDragImage(row, 12, 16)
    // Changing the page inside dragstart can cancel the drag in some browsers.
    setTimeout(() => setDragId(id), 0)
  }
  const onDragOver = (id: Route, e: DragEvent<HTMLElement>) => {
    if (dragId === null) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (id === dragId) return over === null || setOver(null)
    const box = e.currentTarget.getBoundingClientRect()
    const side = dropSide(e.clientY - box.top, box.height)
    if (over?.id !== id || over.side !== side) setOver({ id, side })
  }
  const onDrop = (id: Route, e: DragEvent<HTMLElement>) => {
    if (dragId === null) return
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    const next = droppedOrder(rows, dragId, id, dropSide(e.clientY - box.top, box.height)) as Route[]
    if (!sameOrder(next, rows)) moved(dragId, next)
    clearDrag()
  }

  return (
    <div className="flex flex-col" data-testid="customize-bar">
      <div className="flex h-8 items-center gap-3 px-2">
        <h2 className="shrink-0 text-base font-semibold whitespace-nowrap text-text">{t('shell.customize.title')}</h2>
        <span className="ml-auto min-w-0 truncate text-xs text-subtle">{t('shell.customize.hint', { keys: moveKeys(platform) })}</span>
      </div>
      <p className="px-2 pt-1 pb-1 text-xs font-medium text-subtle">{t('shell.customize.heading')}</p>
      <ul ref={list} className="flex flex-col" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}>
        {rows.map((id) => {
          const Icon = ROUTE_ICON[id]
          const shown = !off.has(id)
          const name = labelOf(id)
          return (
            <li
              key={id}
              data-bar-row={id}
              data-shown={shown}
              onKeyDown={(e) => onRowKey(id, e)}
              onDragOver={(e) => onDragOver(id, e)}
              onDrop={(e) => onDrop(id, e)}
              className={cn('relative flex h-8 items-center gap-2 rounded-sm px-2 text-base transition-colors duration-150 hover:bg-surface-hover', dragId === id && 'opacity-50')}
            >
              {over?.id === id && <span className={cn('pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-accent', over.side === 'before' ? 'top-0' : 'bottom-0')} aria-hidden data-testid="customize-bar-drop" />}
              <Tooltip content={t('shell.customize.drag', { name })} side="left">
                <span
                  draggable
                  onDragStart={(e) => onDragStart(id, e)}
                  onDragEnd={clearDrag}
                  aria-hidden
                  className="flex h-6 w-3.5 shrink-0 cursor-grab items-center justify-center text-subtle hover:text-text active:cursor-grabbing"
                  data-testid="customize-bar-handle"
                >
                  <GripVertical className="size-3.5" aria-hidden />
                </span>
              </Tooltip>
              <span aria-hidden className="w-3 shrink-0 text-center text-2xs tabular-nums text-subtle">
                {positions.get(id) ?? ''}
              </span>
              <Icon className={cn('size-4 shrink-0', shown ? 'text-muted' : 'text-subtle')} aria-hidden />
              <span className={cn('min-w-0 flex-1 truncate', shown ? 'text-text' : 'text-muted')}>{name}</span>
              <Switch checked={shown} onChange={(on) => toggle(id, on)} aria-label={t('shell.customize.show', { name })} />
            </li>
          )
        })}
      </ul>
      <div className="my-1 h-px bg-border" />
      <div className="flex items-start gap-2 px-2 pt-0.5 pb-1">
        <p className="min-w-0 flex-1 text-2xs leading-relaxed text-subtle">
          {t('shell.customize.note', {
            palette: shortcutLabel(PALETTE_SHORTCUT, platform)
          })}
        </p>
        {/* Always there (disabled when there is nothing to undo), so the note beside it never reflows. */}
        <Button size="sm" variant="ghost" onClick={reset} disabled={!canReset} data-testid="customize-bar-reset">
          {t('shell.customize.reset')}
        </Button>
      </div>
      <p className="sr-only" role="status" aria-live="polite" data-testid="customize-bar-announce">
        {announce}
      </p>
    </div>
  )
}
