// Small labelled states and counts: a severity («Alta»), a metric's status («Vigilar»), an
// environment («Production · Saludable»), a session's pills (q5), and the number over a tab.
import type { ReactNode } from 'react'
import { cn } from '../renderer/lib/cn'

export type ChipTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info'

/** Text on its own soft tint: each pair reaches 4.5:1 in both themes (the phone's light theme darkens the tones; web.css). */
const TONE: Record<ChipTone, string> = {
  neutral: 'bg-surface-hover text-muted',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info'
}

/** The dot of a state, in its tone (never the only sign: a word goes with it). */
const DOT: Record<ChipTone, string> = {
  neutral: 'bg-subtle',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info'
}

export interface ChipProps {
  tone?: ChipTone
  /** An icon before the words (12-16 px); `dot` draws the tone's dot instead. */
  icon?: ReactNode
  dot?: boolean
  children: ReactNode
  /** A tap target (44 px tall) instead of a label: the environments on Inicio, the pills of a session. */
  onClick?: () => void
  /** A tappable chip that is the one picked (a filter): drawn with a stronger border. */
  selected?: boolean
  /** `outline` draws a bordered chip on the surface (an environment pill, q2); `soft` the tone's tint (default). */
  variant?: 'soft' | 'outline'
  className?: string
  testId?: string
  'aria-label'?: string
}

/**
 * A state in words on its tint, or a bordered pill that taps. A static chip is as tall as its line;
 * a tappable one is a 44 px target whose visible pill sits in the middle.
 */
export function Chip({ tone = 'neutral', icon, dot, children, onClick, selected, variant = 'soft', className, testId, 'aria-label': ariaLabel }: ChipProps) {
  const look =
    variant === 'outline'
      ? cn('border bg-surface text-text', selected ? 'border-accent' : 'border-border-strong')
      : cn(TONE[tone], selected && 'ring-1 ring-current')
  const inner = (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-full font-semibold leading-tight', onClick ? 'min-h-8 px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs', look, !onClick && className)} data-testid={onClick ? undefined : testId}>
      {dot ? <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[tone])} /> : icon && <span className="flex shrink-0 items-center [&_svg]:size-3.5">{icon}</span>}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  )
  if (!onClick) return inner
  return (
    <button type="button" onClick={onClick} aria-label={ariaLabel} aria-pressed={selected} data-testid={testId} className={cn('inline-flex min-h-11 max-w-full shrink-0 items-center active:opacity-80', className)}>
      {inner}
    </button>
  )
}

/**
 * The number over a tab or a row (open questions, high alerts): white on the danger colour, at
 * least 18 px round; nothing for 0. «99+» past 99.
 */
export function CountBadge({ count, label, className, testId }: { count: number | null | undefined; label?: string; className?: string; testId?: string }) {
  if (!count || count <= 0) return null
  return (
    <span aria-label={label} data-testid={testId} className={cn('inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[11px] leading-none font-bold text-white tabular-nums', className)}>
      {count > 99 ? '99+' : count}
    </span>
  )
}
