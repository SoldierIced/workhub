import { Search } from 'lucide-react'
import { forwardRef } from 'react'
import { useI18n } from '../../../i18n/I18nProvider'
import { cn } from '../../../lib/cn'
import { shortcutLabel, type Shortcut } from '../../../lib/shortcuts'
import { usePlatform } from '../../../lib/platform'

/** ⌘K, the command palette's key (the View menu's accelerator). */
export const PALETTE_SHORTCUT: Shortcut = { key: 'k' }

/**
 * "Search or go to…" in the top bar: a button drawn as a field that opens the command palette, with
 * its key. It gives way before the screens do, down to its minimum width, and never goes.
 */
export const CommandField = forwardRef<HTMLButtonElement, { onOpen: () => void; className?: string }>(function CommandField({ onOpen, className }, ref) {
  const { t } = useI18n()
  const platform = usePlatform()
  return (
    <button
      ref={ref}
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-keyshortcuts="Meta+K Control+K"
      data-testid="command-field"
      className={cn('flex h-7 w-88 min-w-36 shrink items-center gap-2 rounded-md border border-border bg-surface pr-1.5 pl-2.5 text-sm text-subtle transition-colors duration-150 hover:border-border-strong hover:text-muted', className)}
    >
      <Search className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-left">{t('shell.search')}</span>
      <kbd className="shrink-0 rounded-sm border border-border px-1 font-sans text-2xs leading-4 text-subtle">{shortcutLabel(PALETTE_SHORTCUT, platform)}</kbd>
    </button>
  )
})
