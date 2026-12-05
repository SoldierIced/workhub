import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** How wide a screen's column may grow. */
export type PageWidth = 'page' | 'wide' | 'full'

const WIDTH: Record<PageWidth, string> = {
  // Plan and Health's column: 1152 px, centred.
  page: 'mx-auto max-w-6xl',
  // Flow maps: centred, up to 1600 px.
  wide: 'mx-auto max-w-[1600px]',
  // Split screens: the whole width.
  full: ''
}

export interface PageFrameProps {
  /** `page` (default): centred, up to 1152 px. `wide`: centred, up to 1600 px. `full`: no limit. */
  width?: PageWidth
  children: ReactNode
  /** Extra classes (`h-full` for a split screen). `cn` only joins, so do not repeat a padding or a gap here. */
  className?: string
  testId?: string
}

/** The padded column a screen's content sits in: the page header first, then the content, 16 px apart. */
export function PageFrame({ width = 'page', children, className, testId }: PageFrameProps) {
  return (
    <div className={cn('flex w-full min-w-0 flex-col gap-4 px-8 py-7', WIDTH[width], className)} data-page-frame={width} data-testid={testId}>
      {children}
    </div>
  )
}

export interface PageHeaderProps {
  /** The screen's name, and nothing else ("Plan", not "Acme · Plan"). The page's `h1`. */
  title: string
  /** One muted line under the title. */
  subtitle?: ReactNode
  /** First in the right cluster: small muted text or badges ("Demo data", "Updated 2 minutes ago"). */
  status?: ReactNode
  /** Second: the refresh button (`RefreshButton variant="button"`). */
  refresh?: ReactNode
  /** Third: secondary actions (`Button variant="secondary"` or `"ghost"`, `IconButton`). */
  actions?: ReactNode
  /** Last: the screen's one primary action (`Button variant="primary"`). */
  primary?: ReactNode
  /** Under the title row: the screen's tabs or a segmented control. */
  tabs?: ReactNode
  /**
   * Replaces the visible `h1` when the screen's tabs are its title (Health only). The tabs sit in
   * the title row with the right cluster, over one rule; the title stays as a hidden `h1`.
   */
  titleSlot?: ReactNode
  className?: string
  testId?: string
}

/**
 * One page header for every screen: the name as the title, a subtitle, and at the right, always in
 * this order, status, refresh, secondary actions and the one primary action. The cluster belongs
 * to the title row, so it never moves when the tabs under it change.
 */
export function PageHeader({ title, subtitle, status, refresh, actions, primary, tabs, titleSlot, className, testId }: PageHeaderProps) {
  const cluster =
    status || refresh || actions || primary ? (
      <div className="flex h-8 shrink-0 items-center gap-2" data-page-actions>
        {status && <div className="flex items-center gap-2 text-sm text-muted">{status}</div>}
        {refresh}
        {actions}
        {primary}
      </div>
    ) : null
  return (
    <header className={cn('flex flex-col gap-4', className)} data-page-header data-testid={testId}>
      {titleSlot ? (
        <div className="flex min-w-0 items-center gap-3 border-b border-border">
          <h1 className="sr-only">{title}</h1>
          <div className="flex min-w-0 flex-1 items-end self-stretch">{titleSlot}</div>
          {cluster}
        </div>
      ) : (
        <div className="flex min-w-0 items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
            {subtitle && <p className="mt-0.5 truncate text-base text-muted">{subtitle}</p>}
          </div>
          {cluster}
        </div>
      )}
      {tabs}
    </header>
  )
}
