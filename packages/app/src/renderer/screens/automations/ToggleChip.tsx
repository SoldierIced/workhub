import { Check } from 'lucide-react'
import { forwardRef, type ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

export interface ToggleChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  on: boolean
  onChange: (on: boolean) => void
  /** A value that no longer holds (a channel the watcher stopped reading): drawn in the warning tone. */
  warn?: boolean
}

/**
 * An on/off chip of the editor (a pull request event, a channel, a weekday): the PR filter's chip
 * look, a check and the accent tint when on. Forwards its ref and props, so a `Tooltip` can wrap it.
 * Carries `data-arrow-item` for the arrow keys of its group.
 *
 * It duplicates `FilterOption` (components/molecules/FiltersPopover.tsx), which does not forward its
 * ref or props and has no warning tone; once that molecule does, this one should be replaced by it.
 */
export const ToggleChip = forwardRef<HTMLButtonElement, ToggleChipProps>(function ToggleChip({ on, onChange, warn, className, children, onClick, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={on}
      data-arrow-item
      className={cn(
        'inline-flex h-6 max-w-full items-center gap-1 rounded-full border px-2.5 text-xs whitespace-nowrap transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        warn ? 'border-warning/60 text-warning hover:bg-surface-hover' : on ? 'border-accent bg-accent-soft text-text' : 'border-border-strong text-text hover:bg-surface-hover',
        className
      )}
      {...rest}
      // A wrapping Tooltip hands its own onClick down: run it too, never instead of the toggle.
      onClick={(e) => {
        onClick?.(e)
        onChange(!on)
      }}
    >
      {/* Always takes its room, so turning a chip on never widens it and moves its neighbours. */}
      <Check className={cn('size-3 shrink-0', !on && 'invisible')} aria-hidden data-check={on ? 'on' : 'off'} />
      <span className="truncate">{children}</span>
    </button>
  )
})
