import { ChevronDown, House } from 'lucide-react'
import { Popover } from 'radix-ui'
import { forwardRef, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { useSlack } from '../../chatStore'
import { useHealth } from '../../healthStore'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { HEALTH_LABEL, HEALTH_TONE } from '../../lib/health'
import type { NavItem, Route } from '../../lib/nav'
import { usePlatform } from '../../lib/platform'
import { ROUTE_ICON } from '../../lib/routes'
import { BAR_DRAG_GAP, barRoom, fitCount, moreAlerts, moreMenu, panelRows, slackUnreadCount, topNavLabel, worstHealthState, type BarLayout } from '../../lib/topNav'
import { useCachedPullRequestLists } from '../../pullRequestsStore'
import { usePlanner } from '../../plannerStore'
import { Kbd } from '../atoms/Kbd'
import { StateDot } from '../atoms/StateDot'
import { Tooltip } from '../atoms/Tooltip'
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '../molecules/Menu'
import { BarButton, BarCount, BarItemBody, barItemClass, SteadyLabel } from './topbar/BarItem'
import { CommandField } from './topbar/CommandField'
import { CustomizeBar } from './topbar/CustomizeBar'

export interface TopNavProps {
  /** Home, the screens the bar shows (in the profile's order) and the switched-off ones, each with its key. */
  home: NavItem
  items: NavItem[]
  hidden: NavItem[]
  /** The profile's arrangement and its default, for "Customize the bar". */
  bar: BarLayout
  defaultOrder: readonly Route[]
  route: Route
  onNavigate: (route: Route) => void
  profileId: string | null
  /** Sessions that need the user: ready to review, waiting for an answer, failed. */
  sessionsNeedYou: number
  onOpenPalette: () => void
  /** "Customize the bar" is open (a right click on the bar, "More", ⌘K). */
  customizing: boolean
  onCustomizingChange: (open: boolean) => void
  onArrange: (rows: Route[], off: ReadonlySet<Route>) => void
  onResetBar: () => void
}

/** Runs `fn` once the menu or dialog that was just closed has given the focus back, so it does not steal it from what `fn` opens. */
export function afterFocusReturns(fn: () => void): void {
  setTimeout(() => setTimeout(fn, 0), 0)
}

/** Where the focus goes when "Customize the bar" closes: what opened it, while it is still on view, or Home. */
function focusBackTo(opener: HTMLElement | null, home: HTMLElement | null): HTMLElement | null {
  return opener && opener.isConnected && opener !== document.body && opener.getClientRects().length > 0 ? opener : home
}

/**
 * The window's navigation: Home (an icon, always first), the screens the owner switched on in his
 * order, each with one label and its signal (sessions that need him, pull requests to review,
 * Plan's inbox, unread Slack threads, Health's state), and the "Search or go to…" field. When the
 * screens do not fit, the field shrinks first, then the last screens move behind "More" (with the
 * switched-off ones and "Customize the bar…"). Labels never fold to bare icons.
 */
export function TopNav(props: TopNavProps) {
  const { home, items, hidden, bar, defaultOrder, route, onNavigate, profileId, sessionsNeedYou, onOpenPalette, customizing, onCustomizingChange, onArrange, onResetBar } = props
  const { t, tn } = useI18n()
  const platform = usePlatform()
  const slack = useSlack()
  const routes = [...items, ...hidden].map((i) => i.route)
  const healthOn = routes.includes('health')
  const { view: health } = useHealth(profileId, healthOn)
  const lists = useCachedPullRequestLists(profileId)
  const planOn = routes.includes('plan')
  const { view: planner } = usePlanner(profileId, planOn)

  const wrap = useRef<HTMLDivElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const fixed = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLButtonElement>(null)
  const homeButton = useRef<HTMLButtonElement>(null)
  // What opened "Customize the bar" (the right-clicked item, "More", or what had the focus before ⌘K), to give the focus back on close.
  const opener = useRef<HTMLElement | null>(null)
  const closedFromOutside = useRef(false)
  const [fit, setFit] = useState(items.length)
  const [, setResized] = useState(0)

  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => setResized((n) => n + 1))
    for (const el of [wrap.current, ghost.current]) if (el) ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // How many screens fit: measured on an invisible copy of the bar, before the paint.
  useLayoutEffect(() => {
    const w = wrap.current
    const g = ghost.current
    if (!w || !g || !fixed.current || !field.current) return
    const gap = parseFloat(getComputedStyle(g).columnGap) || 0
    const widths = [...g.querySelectorAll<HTMLElement>('[data-ghost-item]')].map((el) => el.offsetWidth + gap)
    const more = (g.querySelector<HTMLElement>('[data-ghost-more]')?.offsetWidth ?? 0) + gap
    const style = getComputedStyle(field.current)
    const fieldRoom = (parseFloat(style.minWidth) || 0) + (parseFloat(style.marginLeft) || 0)
    const next = fitCount(widths, barRoom(w.clientWidth, fixed.current.offsetWidth, gap, fieldRoom), more)
    if (next !== fit) setFit(next)
  })

  const unread = slack && slack.health !== 'off' ? slackUnreadCount(slack.threads, slack.me) : 0
  const toReview = lists?.toReview.length ?? 0
  const healthState = healthOn ? worstHealthState(health) : null
  // Inbox items and agents' milestone proposals both wait for the user's approval.
  const pendingInbox = planOn ? (planner?.inbox.filter((i) => i.status === 'pending').length ?? 0) + (planner?.proposals?.length ?? 0) : 0

  const counts: Partial<Record<Route, number>> = {
    sessions: sessionsNeedYou,
    slack: unread,
    pullRequests: toReview,
    plan: pendingInbox
  }
  const signal = (r: Route): { badge?: ReactNode; note?: string } => {
    const count = (value: number, note: string) => ({
      badge: <BarCount value={value} label={note} />,
      note
    })
    if (r === 'sessions' && sessionsNeedYou > 0) return count(sessionsNeedYou, tn('shell.sessionsNeedYou', sessionsNeedYou))
    if (r === 'slack' && unread > 0) return count(unread, tn('topNav.slackUnread', unread))
    if (r === 'pullRequests' && toReview > 0) return count(toReview, tn('topNav.prsToReview', toReview))
    if (r === 'plan' && pendingInbox > 0) return count(pendingInbox, tn('topNav.inboxPending', pendingInbox))
    if (r === 'health' && healthState)
      return {
        badge: <StateDot tone={HEALTH_TONE[healthState]} pulse={healthState === 'degraded'} />,
        note: t('topNav.health', { state: t(HEALTH_LABEL[healthState]) })
      }
    return {}
  }
  const tip = (item: NavItem, note?: string) => (
    <span className="flex flex-col gap-0.5">
      <span className="flex items-center gap-2">
        {t(topNavLabel(item.route))}
        {item.shortcut && <Kbd shortcut={item.shortcut} />}
      </span>
      {note && <span className="text-muted">{note}</span>}
    </span>
  )

  const more = moreMenu(items, hidden, fit, route)
  const overflow = more.overflow
  // A count or an alert on a screen behind "More" shows on "More" itself, so it is never out of sight.
  const alerts = moreAlerts(
    overflow.map((i) => i.route),
    counts,
    healthState
  )
  const anySignal = items.some((i) => signal(i.route).badge)
  const openCustomize = (from: HTMLElement | null) => {
    opener.current = from
    onCustomizingChange(true)
  }
  const menuItem = (item: NavItem) => {
    const Icon = ROUTE_ICON[item.route]
    const { badge } = signal(item.route)
    return (
      <MenuItem key={item.route} icon={<Icon />} shortcut={item.shortcut ? <Kbd shortcut={item.shortcut} /> : undefined} onSelect={() => onNavigate(item.route)} testId={`top-nav-more-${item.route}`}>
        <span className="flex items-center gap-1.5">
          <span className="truncate">{t(topNavLabel(item.route))}</span>
          {badge}
        </span>
      </MenuItem>
    )
  }

  return (
    <div ref={wrap} className="relative flex min-w-0 flex-1 items-center">
      <Popover.Root open={customizing} onOpenChange={onCustomizingChange}>
        <Popover.Anchor asChild>
          <nav
            aria-label={t('topNav.label')}
            data-testid="top-nav"
            onContextMenu={(e) => {
              e.preventDefault()
              openCustomize((e.target as Element).closest<HTMLElement>('button'))
            }}
            className="flex shrink-0 items-center gap-0.5"
          >
            <div ref={fixed} className="flex shrink-0 items-center">
              <Tooltip content={tip(home)}>
                <button
                  ref={homeButton}
                  type="button"
                  onClick={() => onNavigate('home')}
                  aria-label={t('nav.home')}
                  aria-current={route === 'home' ? 'page' : undefined}
                  data-route="home"
                  className={barItemClass(route === 'home', 'w-8 justify-center px-0')}
                >
                  <House className={cn('size-4 shrink-0', route === 'home' ? 'text-accent' : 'text-subtle')} aria-hidden />
                </button>
              </Tooltip>
              <span aria-hidden className="mx-1.5 h-4 w-px shrink-0 bg-border-strong" />
            </div>
            {items.map((item, i) => {
              const { badge, note } = signal(item.route)
              const button = <BarButton key={item.route} route={item.route} label={t(topNavLabel(item.route))} active={route === item.route} badge={badge} onClick={() => onNavigate(item.route)} />
              // A screen that does not fit stays in the page, out of sight and out of the tab order: "More" lists it.
              return i < fit ? (
                <Tooltip key={item.route} content={tip(item, note)}>
                  {button}
                </Tooltip>
              ) : (
                <span key={item.route} hidden>
                  {button}
                </span>
              )
            })}
            {more.drawn && (
              <Menu
                align="start"
                contentClassName="min-w-60"
                testId="top-nav-more-menu"
                trigger={
                  <MoreButton active={more.active} label={alerts.count > 0 ? tn('shell.moreAlerts', alerts.count) : t('shell.moreLabel')} alert={alerts.tone ? <StateDot tone={alerts.tone} /> : null} data-testid="top-nav-more">
                    {t('shell.more')}
                  </MoreButton>
                }
              >
                {overflow.length > 0 && (
                  <>
                    <MenuLabel>{t('shell.more.overflow')}</MenuLabel>
                    {overflow.map(menuItem)}
                    <MenuSeparator />
                  </>
                )}
                {hidden.length > 0 && (
                  <>
                    <MenuLabel>{t('shell.more.off')}</MenuLabel>
                    {hidden.map(menuItem)}
                    <MenuSeparator />
                  </>
                )}
                <MenuItem onSelect={() => afterFocusReturns(() => openCustomize(document.activeElement instanceof HTMLElement ? document.activeElement : null))} testId="top-nav-customize">
                  {t('shell.customize')}
                </MenuItem>
              </Menu>
            )}
          </nav>
        </Popover.Anchor>
        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            collisionPadding={8}
            aria-label={t('shell.customize.title')}
            className="z-50 w-80 max-w-[calc(100vw-16px)] animate-fade-in rounded-md border border-border bg-surface-raised p-1 shadow-lg focus-visible:outline-none"
            data-testid="customize-bar-panel"
            onOpenAutoFocus={() => {
              closedFromOutside.current = false
              // Opened from ⌘K: what had the focus before the palette.
              if (!opener.current && document.activeElement instanceof HTMLElement) opener.current = document.activeElement
            }}
            onInteractOutside={() => {
              closedFromOutside.current = true
            }}
            onCloseAutoFocus={(e) => {
              // No trigger to return to: give the focus back to what opened the panel, unless a click elsewhere took it.
              e.preventDefault()
              const back = focusBackTo(opener.current, homeButton.current)
              opener.current = null
              if (!closedFromOutside.current) back?.focus()
            }}
          >
            <CustomizeBar initialRows={panelRows(bar)} initialOff={bar.off} defaultRows={defaultOrder} labelOf={(r) => t(topNavLabel(r))} onChange={onArrange} onReset={onResetBar} platform={platform} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {/* Empty bar that always stays: the window's title bar, so a double-click here zooms it (macOS) and a drag moves it. */}
      <div aria-hidden className="h-12 flex-1" style={{ minWidth: BAR_DRAG_GAP }} data-testid="top-nav-drag-gap" />
      <CommandField ref={field} onOpen={onOpenPalette} className="ml-2" />
      {/* The bar as it would be with every screen in it, out of sight: how wide each item and "More" are. */}
      <div aria-hidden inert className="pointer-events-none invisible absolute top-0 left-0 h-0 w-0 overflow-hidden">
        <div ref={ghost} className="flex w-max items-center gap-0.5">
          {items.map((item) => (
            <span key={item.route} data-ghost-item className={barItemClass(route === item.route)}>
              <BarItemBody route={item.route} label={t(topNavLabel(item.route))} active={route === item.route} badge={signal(item.route).badge} />
            </span>
          ))}
          <span data-ghost-more className={barItemClass(false, 'gap-1')}>
            <SteadyLabel>{t('shell.more')}</SteadyLabel>
            {anySignal && <StateDot tone="accent" />}
            <ChevronDown className="size-3.5 shrink-0" />
          </span>
        </div>
      </div>
    </div>
  )
}

/** "More": as tall and as spaced as the screens; lit while the screen on view is one of its items; a dot while one of them has a signal. */
const MoreButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    active: boolean
    label: string
    alert?: ReactNode
  }
>(function MoreButton({ active, label, alert, children, className, ...rest }, ref) {
  return (
    <button ref={ref} type="button" aria-label={label} className={barItemClass(active, cn('gap-1 data-[state=open]:bg-surface-hover data-[state=open]:text-text', className))} {...rest}>
      <SteadyLabel>{children}</SteadyLabel>
      {alert}
      <ChevronDown className={cn('size-3.5 shrink-0', active ? 'text-accent' : 'text-subtle')} aria-hidden />
    </button>
  )
})
