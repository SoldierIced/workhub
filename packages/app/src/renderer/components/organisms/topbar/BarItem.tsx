import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from '../../../lib/cn'
import type { Route } from '../../../lib/nav'
import { ROUTE_ICON } from '../../../lib/routes'

/**
 * A count beside a screen's name (pull requests to review, sessions that need you). Assistive tech
 * reads only `label`, the sentence that already holds the number, so the number is not read twice.
 */
export function BarCount({ value, label }: { value: number; label: string }) {
  return (
    <span className="rounded-full bg-accent-soft px-1.5 text-2xs leading-4 font-semibold tabular-nums text-accent">
      <span aria-hidden>{value > 99 ? '99+' : value}</span>
      <span className="sr-only"> {label}</span>
    </span>
  )
}

/** The look of a top-bar item; the active one is tinted. Its width never depends on being active. */
export function barItemClass(active: boolean, extra?: string): string {
  return cn(
    'relative inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-1.5 text-sm whitespace-nowrap transition-colors duration-150',
    active ? 'bg-accent-soft font-medium text-text' : 'text-muted hover:bg-surface-hover hover:text-text',
    extra
  )
}

/**
 * A label that keeps the width of its medium weight while regular, so lighting an item (or the one
 * before it) never moves the items after it.
 */
export function SteadyLabel({ children }: { children: ReactNode }) {
  return (
    <span className="grid">
      <span className="col-start-1 row-start-1">{children}</span>
      <span aria-hidden className="invisible col-start-1 row-start-1 font-medium">
        {children}
      </span>
    </span>
  )
}

/** What a screen's item shows: its icon, its one label and its signal (a count, Health's dot). */
export function BarItemBody({ route, label, active, badge }: { route: Route; label: string; active: boolean; badge?: ReactNode }) {
  const Icon = ROUTE_ICON[route]
  return (
    <>
      <Icon className={cn('size-4 shrink-0', active ? 'text-accent' : 'text-subtle')} aria-hidden />
      <SteadyLabel>{label}</SteadyLabel>
      {badge && <span className="inline-flex items-center">{badge}</span>}
    </>
  )
}

export interface BarButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  route: Route
  label: string
  active: boolean
  badge?: ReactNode
}

/** A screen of the top bar. */
export const BarButton = forwardRef<HTMLButtonElement, BarButtonProps>(function BarButton({ route, label, active, badge, className, ...rest }, ref) {
  return (
    <button ref={ref} type="button" aria-current={active ? 'page' : undefined} data-route={route} className={barItemClass(active, className)} {...rest}>
      <BarItemBody route={route} label={label} active={active} badge={badge} />
    </button>
  )
})
