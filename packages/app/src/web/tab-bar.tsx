// The bottom bar: the screens the person pinned (up to four, in their order) and «Más». Tabs the
// desktop did not grant are left out; a number over a tab says how many things wait there.
import { Activity, CalendarCheck, GitPullRequest, History, Home, MessageSquare, MoreHorizontal, Settings as SettingsIcon, Zap } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n, type I18n } from '../renderer/i18n/I18nProvider'
import type { MessageKey } from '../renderer/i18n/translate'
import { cn } from '../renderer/lib/cn'
import { navigate, useRoute } from './app-context'
import { CountBadge } from './chip'
import { barSlotOf, screenRoute, type NavScreen, type VisibleTabs } from './nav-tabs'
import { moreCount, type TabCounts } from './tab-counts'

/** How each screen is drawn in the bar (`short`), and in «Más» and the editor (`full`). */
export const NAV_META: Record<NavScreen | 'more' | 'settings', { icon: (className: string) => ReactNode; short: MessageKey; full: MessageKey }> = {
  home: { icon: (c) => <Home className={c} aria-hidden />, short: 'web.nav.home', full: 'web.nav.home' },
  sessions: { icon: (c) => <MessageSquare className={c} aria-hidden />, short: 'web.nav.sessions', full: 'web.nav.sessions' },
  health: { icon: (c) => <Activity className={c} aria-hidden />, short: 'web.nav.health', full: 'web.nav.health' },
  plan: { icon: (c) => <CalendarCheck className={c} aria-hidden />, short: 'web.nav.plan', full: 'web.nav.plan' },
  pullRequests: { icon: (c) => <GitPullRequest className={c} aria-hidden />, short: 'web.nav.pullRequests', full: 'web.nav.full.pullRequests' },
  automations: { icon: (c) => <Zap className={c} aria-hidden />, short: 'web.nav.automations', full: 'web.nav.automations' },
  history: { icon: (c) => <History className={c} aria-hidden />, short: 'web.nav.history', full: 'web.nav.history' },
  more: { icon: (c) => <MoreHorizontal className={c} aria-hidden />, short: 'web.nav.more', full: 'web.nav.more' },
  settings: { icon: (c) => <SettingsIcon className={c} aria-hidden />, short: 'web.nav.settings', full: 'web.nav.settings' }
}

/** A tab's accessible name: its label, and how many wait there when some do. */
export function tabName(t: I18n['t'], label: string, count: number | undefined): string {
  return count && count > 0 ? t('web.nav.withCount', { label, count: String(count) }) : label
}

export function TabBar({ tabs, counts }: { tabs: VisibleTabs; counts: TabCounts }) {
  const { t } = useI18n()
  const route = useRoute()
  const here = barSlotOf(route, tabs.bar)
  const slots: { key: NavScreen | 'more'; count: number | undefined }[] = [...tabs.bar.map((s) => ({ key: s, count: counts[s] })), { key: 'more' as const, count: moreCount(counts, tabs.more) }]
  return (
    <nav className="safe-bottom shrink-0 border-t border-border bg-sidebar" aria-label={t('web.nav.label')}>
      <div className="flex min-h-14 items-stretch">
        {slots.map(({ key, count }) => {
          const meta = NAV_META[key]
          const label = t(meta.short)
          return (
            <button
              key={key}
              type="button"
              data-testid={`tab-${key}`}
              onClick={() => navigate(key === 'more' ? { screen: 'more' } : screenRoute(key))}
              aria-current={here === key ? 'page' : undefined}
              aria-label={tabName(t, label, count)}
              className={cn('flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 font-medium', here === key ? 'text-accent' : 'text-muted')}
            >
              <span className="relative inline-flex">
                {meta.icon('size-5 shrink-0')}
                <CountBadge count={count} className="absolute -top-1.5 left-3" />
              </span>
              <span className="tab-label">{label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
