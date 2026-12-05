// A short list of choices that drops from its trigger over a dimmed page: the header's parts
// («Plan · Hoy ▾», q7) and its «⋯» (Close session, q5). Closed by a choice, a tap outside or Escape.
import { Check, MoreHorizontal } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../renderer/i18n/I18nProvider'
import { cn } from '../renderer/lib/cn'
import { useModalFocus } from './modal-focus'

export interface MenuItem {
  id: string
  label: string
  /** A second line: how many it holds («5 reuniones»), or what it does. */
  detail?: string
  icon?: ReactNode
  /** The part on screen: drawn in the accent with a check. */
  checked?: boolean
  /** A destructive choice (Close session): drawn in the danger colour. */
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

export interface MenuProps {
  open: boolean
  onClose: () => void
  items: readonly MenuItem[]
  /** The menu's accessible name. */
  label: string
  /** Which edge of the trigger it lines up with: `start` under a title, `end` under a «⋯». */
  align?: 'start' | 'end'
  testId?: string
}

/** The open menu. Render it inside a `relative` box that also holds its trigger. */
export function Menu({ open, onClose, items, label, align = 'start', testId }: MenuProps) {
  const list = useRef<HTMLDivElement>(null)
  useModalFocus(list, open, onClose)
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/40" onClick={onClose} aria-hidden data-testid={testId ? `${testId}-backdrop` : undefined} />
      <div
        ref={list}
        role="menu"
        aria-label={label}
        tabIndex={-1}
        data-testid={testId}
        className={cn('absolute top-full z-50 mt-1 w-max max-w-[min(20rem,calc(100vw-1.5rem))] min-w-56 overflow-hidden rounded-xl border border-border bg-surface-raised py-1 shadow-lg outline-none', align === 'end' ? 'right-0' : 'left-0')}
      >
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked === undefined ? undefined : item.checked}
            disabled={item.disabled}
            data-autofocus={item.checked ? '' : undefined}
            onClick={() => {
              onClose()
              item.onSelect()
            }}
            className={cn('flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left active:bg-surface-hover disabled:opacity-45', item.danger ? 'text-danger' : item.checked ? 'text-accent' : 'text-text')}
          >
            {item.icon && <span className="flex size-5 shrink-0 items-center justify-center [&_svg]:size-5">{item.icon}</span>}
            <span className="min-w-0 flex-1">
              <span className="block text-md font-medium break-words">{item.label}</span>
              {item.detail && <span className="block text-xs text-muted">{item.detail}</span>}
            </span>
            {item.checked && <Check className="size-5 shrink-0" aria-hidden />}
          </button>
        ))}
      </div>
    </>
  )
}

/** A «⋯» button (44 x 44) with its menu under it, lined up with its right edge. */
export function MoreMenuButton({ items, label, testId }: { items: readonly MenuItem[]; label?: string; testId?: string }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const name = label ?? t('web.header.more')
  if (items.length === 0) return null
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label={name}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={testId}
        onClick={() => setOpen(true)}
        className="flex size-11 items-center justify-center rounded-lg text-muted active:bg-surface-hover"
      >
        <MoreHorizontal className="size-6" aria-hidden />
      </button>
      <Menu open={open} onClose={() => setOpen(false)} items={items} label={name} align="end" testId={testId ? `${testId}-menu` : undefined} />
    </div>
  )
}
