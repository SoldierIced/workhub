// A sheet that rises from the bottom of the screen over a dimmed page: the session's pills open
// one (q5), a metric's day, a list of choices. Closed by its X, a tap outside or Escape.
import { X } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { useI18n } from '../renderer/i18n/I18nProvider'
import { cn } from '../renderer/lib/cn'
import { useModalFocus } from './modal-focus'

export interface BottomSheetProps {
  open: boolean
  onClose: () => void
  /** Its heading; also the dialog's accessible name. */
  title: ReactNode
  /** A line under the heading. */
  subtitle?: ReactNode
  /** Controls at the right of the heading, before the X (44 px targets). */
  actions?: ReactNode
  children: ReactNode
  /** A row pinned under the content (a button bar); the content scrolls above it. */
  footer?: ReactNode
  /** `tall` reaches 92% of the screen; `auto` (default) as tall as its content, up to 85%. */
  size?: 'auto' | 'tall'
  testId?: string
  className?: string
}

export function BottomSheet({ open, onClose, title, subtitle, actions, children, footer, size = 'auto', testId, className }: BottomSheetProps) {
  const { t } = useI18n()
  const panel = useRef<HTMLDivElement>(null)
  useModalFocus(panel, open, onClose)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/50" onClick={onClose} data-testid={testId ? `${testId}-backdrop` : undefined}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={testId ? `${testId}-title` : undefined}
        tabIndex={-1}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        className={cn('safe-bottom flex flex-col rounded-t-2xl border-t border-border bg-surface-raised shadow-lg outline-none animate-slide-in', size === 'tall' ? 'h-[92%]' : 'max-h-[85%]', className)}
      >
        <div className="flex shrink-0 justify-center pt-2" aria-hidden>
          <span className="h-1 w-10 rounded-full bg-border-strong" />
        </div>
        <div className="flex shrink-0 items-center gap-2 pr-1 pl-4">
          <div className="min-w-0 flex-1 py-2">
            <h2 id={testId ? `${testId}-title` : undefined} className="line-clamp-2 text-md font-semibold break-words">
              {title}
            </h2>
            {subtitle && <div className="truncate text-xs text-muted">{subtitle}</div>}
          </div>
          {actions}
          <button type="button" aria-label={t('web.sheet.close')} onClick={onClose} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted active:bg-surface-hover">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="scroll-y min-h-0 flex-1">{children}</div>
        {footer && <div className="shrink-0 border-t border-border px-4 py-2">{footer}</div>}
      </div>
    </div>
  )
}
