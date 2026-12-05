import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { Tooltip } from '../atoms/Tooltip'
import { cn } from '../../lib/cn'

export interface SegmentedControlOption<T extends string | number> {
  value: T
  label: string
  /** A `lucide-react` icon sized `size-3.5`, before the label. */
  icon?: ReactNode
  /**
   * A count after the label. `null` keeps its room while it loads, so the label does not move when
   * it arrives; leave it out for an option that never has one.
   */
  count?: number | string | null
  /** Shown on hover and focus. */
  tooltip?: string
  disabled?: boolean
  testId?: string
}

export interface SegmentedControlProps<T extends string | number> {
  /** Accessible name of the group ("Pull requests", "Layout"). */
  label: string
  value: T
  options: readonly SegmentedControlOption<T>[]
  onChange: (value: T) => void
  /** `sm`: 24 px high, `text-xs`. `md` (default): 28 px, `text-sm`. */
  size?: 'sm' | 'md'
  /** As wide as its container (the slots share it). Otherwise as wide as its widest option, times the count. */
  fill?: boolean
  /** A fixed width class for every slot (`w-24`), for a control whose labels change with the language and must not. */
  slotClassName?: string
  className?: string
  testId?: string
}

const SIZE = {
  sm: { slot: 'h-6 px-1.5 text-xs gap-1', count: 'text-2xs' },
  md: { slot: 'h-7 px-2 text-sm gap-1.5', count: 'text-xs' }
} as const

/**
 * The index an arrow key, Home or End moves to from `current` in a radio group, skipping disabled
 * options and wrapping at the ends. Null for any other key, or when nothing can take the focus.
 */
export function segmentedKeyTarget(key: string, current: number, disabled: readonly boolean[]): number | null {
  const n = disabled.length
  const enabled = disabled.map((d, i) => (d ? -1 : i)).filter((i) => i >= 0)
  if (enabled.length === 0) return null
  if (key === 'Home') return enabled[0] ?? null
  if (key === 'End') return enabled[enabled.length - 1] ?? null
  const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 0
  if (step === 0) return null
  for (let k = 1; k <= n; k++) {
    const i = (((current + step * k) % n) + n) % n
    if (!disabled[i]) return i
  }
  return null
}

/**
 * One segmented control for the app: a track of equal slots and a raised pill on the chosen one.
 * The slots are as wide as the widest option (bold included), so nothing moves when the choice or
 * a count changes. A radio group: one tab stop, arrows (Home, End) move and choose.
 */
export function SegmentedControl<T extends string | number>({ label, value, options, onChange, size = 'md', fill = false, slotClassName, className, testId }: SegmentedControlProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const s = SIZE[size]
  const selected = options.findIndex((o) => o.value === value)
  // The one tab stop: the chosen option, else the first that can be chosen.
  const stop = selected >= 0 && !options[selected]?.disabled ? selected : options.findIndex((o) => !o.disabled)
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = segmentedKeyTarget(e.key, index, options.map((o) => o.disabled === true))
    if (next === null) return
    e.preventDefault()
    const option = options[next]
    if (!option) return
    refs.current[next]?.focus()
    if (option.value !== value) onChange(option.value)
  }
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-testid={testId}
      data-size={size}
      className={cn(
        'auto-cols-fr grid-flow-col gap-0.5 rounded-md bg-surface-hover p-0.5',
        fill ? 'grid w-full min-w-0' : 'inline-grid shrink-0',
        className
      )}
    >
      {options.map((o, i) => {
        const on = i === selected
        const button = (
          <button
            key={String(o.value)}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === stop ? 0 : -1}
            disabled={o.disabled}
            data-testid={o.testId}
            data-selected={on ? '' : undefined}
            onClick={() => !on && onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              'flex min-w-0 items-center justify-center whitespace-nowrap rounded-sm transition-colors duration-150 outline-none',
              'focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-45',
              s.slot,
              on ? 'bg-surface-raised font-semibold text-text shadow-sm' : 'text-muted hover:text-text',
              slotClassName
            )}
          >
            {o.icon}
            {/* The label in both weights in one cell: the slot keeps the bold width when it is not chosen. */}
            <span className="inline-grid min-w-0">
              <span className="col-start-1 row-start-1 truncate">{o.label}</span>
              <span aria-hidden className="invisible col-start-1 row-start-1 h-0 truncate font-semibold">
                {o.label}
              </span>
            </span>
            {o.count !== undefined && <span className={cn('min-w-[2ch] shrink-0 text-left font-normal tabular-nums text-subtle', s.count)}>{o.count ?? ''}</span>}
          </button>
        )
        return o.tooltip ? (
          <Tooltip key={String(o.value)} content={o.tooltip}>
            {button}
          </Tooltip>
        ) : (
          button
        )
      })}
    </div>
  )
}
