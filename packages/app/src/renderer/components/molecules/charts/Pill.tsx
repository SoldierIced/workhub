import { AlertTriangle, CheckCircle2, CircleDashed, Info, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../../lib/cn'
import type { ChartTone } from './colors'

const LOOK: Record<ChartTone, { icon: LucideIcon; className: string }> = {
  good: { icon: CheckCircle2, className: 'bg-success-soft text-success' },
  warning: { icon: AlertTriangle, className: 'bg-warning-soft text-warning' },
  danger: { icon: AlertTriangle, className: 'bg-danger-soft text-danger' },
  info: { icon: Info, className: 'bg-info-soft text-info' },
  neutral: { icon: CircleDashed, className: 'bg-surface-hover text-muted' }
}

export interface PillProps {
  tone: ChartTone
  children: ReactNode
  /** A drawn icon in place of the tone's own; `null` for none. */
  icon?: LucideIcon | null
  title?: string
  className?: string
  testId?: string
  /** Extra data attributes (a status, a state) for tests and styles. */
  data?: Record<`data-${string}`, string | undefined>
}

/** A state as a pill: a drawn icon and its words in the state's color on its soft fill, never the color alone. */
export function Pill({ tone, children, icon, title, className, testId, data }: PillProps) {
  const look = LOOK[tone]
  const Icon = icon === undefined ? look.icon : icon
  return (
    <span className={cn('inline-flex min-h-[22px] max-w-full shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold leading-tight', look.className, className)} title={title} data-testid={testId} {...data}>
      {Icon && <Icon className="size-3 shrink-0" strokeWidth={2.25} aria-hidden />}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  )
}
