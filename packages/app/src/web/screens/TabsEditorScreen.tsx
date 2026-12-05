// «Tus pestañas» (decision 1, img/q1-b.png): which screens the bottom bar holds (up to four) and
// in what order. A row is dragged by its handle (or moved with the arrow keys on it); the pin moves
// it between the bar and «Más». Every change is saved at once on this phone; «Listo» goes back.
import { GripVertical, Pin } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useI18n } from '../../renderer/i18n/I18nProvider'
import { cn } from '../../renderer/lib/cn'
import { goBack } from '../app-context'
import { dragTarget, MAX_PINS, moveScreen, NAV_NEEDS, pinScreen, unpinScreen, useNavLayout, DEFAULT_LAYOUT, type NavLayout, type NavScreen } from '../nav-tabs'
import { NAV_META } from '../tab-bar'
import { Body, Header, Screen } from '../ui'

interface Drag {
  section: keyof NavLayout
  from: number
  startY: number
  dy: number
  rowHeight: number
}

function Section({ section, layout, setLayout, capabilities, drag, setDrag, onFull }: { section: keyof NavLayout; layout: NavLayout; setLayout: (l: NavLayout) => void; capabilities: readonly string[]; drag: Drag | null; setDrag: (d: Drag | null) => void; onFull: () => void }) {
  const { t } = useI18n()
  const items = layout[section]
  const list = useRef<HTMLUListElement>(null)
  const mine = drag?.section === section ? drag : null
  const target = mine ? dragTarget(mine.from, mine.dy, mine.rowHeight, items.length) : -1

  const start = (e: PointerEvent<HTMLButtonElement>, from: number) => {
    const row = e.currentTarget.closest('li')
    // The handle keeps the pointer while it moves over other rows (a pointer the browser no longer tracks cannot be captured).
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* the drag still follows the events this handle gets */
    }
    setDrag({ section, from, startY: e.clientY, dy: 0, rowHeight: row?.getBoundingClientRect().height ?? 56 })
  }
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    if (mine) setDrag({ ...mine, dy: e.clientY - mine.startY })
  }
  const end = () => {
    if (!mine) return
    setLayout(moveScreen(layout, section, mine.from, target))
    setDrag(null)
  }
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const to = i + (e.key === 'ArrowUp' ? -1 : 1)
    setLayout(moveScreen(layout, section, i, to))
    // Keep the focus on the handle of the row that moved.
    requestAnimationFrame(() => list.current?.querySelectorAll<HTMLButtonElement>('[data-drag-handle]')[Math.max(0, Math.min(items.length - 1, to))]?.focus())
  }

  return (
    <ul ref={list} className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface" data-testid={`tabs-${section}`}>
      {items.map((s: NavScreen, i) => {
        const meta = NAV_META[s]
        const name = t(meta.full)
        const need = NAV_NEEDS[s]
        const allowed = need === null || capabilities.includes(need)
        const pinned = section === 'bar'
        let shift = 0
        if (mine && i !== mine.from) {
          if (mine.from < i && i <= target) shift = -mine.rowHeight
          else if (target <= i && i < mine.from) shift = mine.rowHeight
        }
        const dragging = mine?.from === i
        return (
          <li
            key={s}
            data-testid={`tabs-row-${s}`}
            style={{ transform: dragging ? `translateY(${mine.dy}px)` : shift ? `translateY(${shift}px)` : undefined }}
            className={cn('relative flex min-h-14 items-center gap-1 bg-surface pr-1', dragging ? 'z-10 shadow-lg' : 'transition-transform duration-150')}
          >
            <button
              type="button"
              data-drag-handle
              aria-label={t('web.tabs.drag', { name })}
              onPointerDown={(e) => start(e, i)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(e) => onKey(e, i)}
              className="flex size-11 shrink-0 touch-none items-center justify-center text-subtle active:text-text"
            >
              <GripVertical className="size-5" aria-hidden />
            </button>
            <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', pinned ? 'bg-accent-soft text-accent' : 'bg-surface-hover text-muted')}>{meta.icon('size-5')}</span>
            <span className="min-w-0 flex-1 px-2">
              <span className="block text-md">{name}</span>
              {!allowed && <span className="block text-xs text-muted">{t('web.tabs.notAllowed')}</span>}
            </span>
            <button
              type="button"
              aria-pressed={pinned}
              aria-label={pinned ? t('web.tabs.unpin', { name }) : t('web.tabs.pin', { name })}
              data-testid={`tabs-pin-${s}`}
              onClick={() => {
                if (pinned) return setLayout(unpinScreen(layout, s))
                if (layout.bar.length >= MAX_PINS) return onFull()
                setLayout(pinScreen(layout, s))
              }}
              className={cn('flex size-11 shrink-0 items-center justify-center rounded-lg active:bg-surface-hover', pinned ? 'text-accent' : 'text-muted')}
            >
              <Pin className="size-5" fill={pinned ? 'currentColor' : 'none'} aria-hidden />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function TabsEditorScreen({ capabilities }: { capabilities: readonly string[] }) {
  const { t } = useI18n()
  const [layout, setLayout] = useNavLayout()
  const [drag, setDrag] = useState<Drag | null>(null)
  const [full, setFull] = useState(false)
  const set = (next: NavLayout) => {
    setFull(false)
    setLayout(next)
  }
  const max = String(MAX_PINS)
  const isDefault = JSON.stringify(layout) === JSON.stringify(DEFAULT_LAYOUT)
  return (
    <Screen>
      <Header
        title={t('web.tabs.title')}
        subtitle={t('web.tabs.subtitle', { max })}
        back={() => goBack({ screen: 'more' })}
        right={
          <button type="button" onClick={() => goBack({ screen: 'more' })} data-testid="tabs-done" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg px-3 text-md font-semibold text-accent active:bg-surface-hover">
            {t('web.tabs.done')}
          </button>
        }
      />
      <Body className="px-4 pb-6">
        <div className="flex items-baseline justify-between pt-4 pb-2">
          <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">{t('web.tabs.bar')}</h2>
          <span className="text-xs text-muted tabular-nums" data-testid="tabs-bar-count">
            {t('web.tabs.barCount', { count: String(layout.bar.length), max })}
          </span>
        </div>
        <Section section="bar" layout={layout} setLayout={set} capabilities={capabilities} drag={drag} setDrag={setDrag} onFull={() => setFull(true)} />
        <h2 className="pt-6 pb-2 text-xs font-semibold tracking-wide text-muted uppercase">{t('web.tabs.more')}</h2>
        <Section section="more" layout={layout} setLayout={set} capabilities={capabilities} drag={drag} setDrag={setDrag} onFull={() => setFull(true)} />
        <p role="status" className={cn('pt-3 text-sm', full ? 'text-warning' : 'sr-only')}>
          {full ? t('web.tabs.full', { max }) : ''}
        </p>
        <p className="pt-3 text-xs text-muted">{t('web.tabs.note')}</p>
        {!isDefault && (
          <button type="button" onClick={() => set(DEFAULT_LAYOUT)} data-testid="tabs-reset" className="mt-3 flex min-h-11 items-center rounded-lg px-1 text-sm font-medium text-accent active:bg-surface-hover">
            {t('web.tabs.reset')}
          </button>
        )}
      </Body>
    </Screen>
  )
}
