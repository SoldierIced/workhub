// «Más» (decision 1): the screens not pinned to the bottom bar, in the person's order, each with
// its number; «Editar pestañas» to arrange the bar; Settings always last.
import { ChevronRight, SlidersHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '../../renderer/i18n/I18nProvider'
import { navigate } from '../app-context'
import { CountBadge } from '../chip'
import { MAX_PINS, screenRoute, type VisibleTabs } from '../nav-tabs'
import { NAV_META, tabName } from '../tab-bar'
import type { TabCounts } from '../tab-counts'
import { Body, Header, Screen, SectionTitle } from '../ui'

const TILE = 'flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-hover text-muted'

function MoreRow({ label, icon, count, onClick, hint, testId }: { label: string; icon: ReactNode; count?: number; onClick: () => void; hint?: string; testId?: string }) {
  const { t } = useI18n()
  return (
    <li>
      <button type="button" onClick={onClick} data-testid={testId} aria-label={hint ? undefined : tabName(t, label, count)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:bg-surface-hover">
        <span className={TILE}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-md font-medium">{label}</span>
          {hint && <span className="block text-xs text-muted">{hint}</span>}
        </span>
        <CountBadge count={count} />
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
      </button>
    </li>
  )
}

export function MoreScreen({ tabs, counts }: { tabs: VisibleTabs; counts: TabCounts }) {
  const { t } = useI18n()
  return (
    <Screen>
      <Header title={t('web.more.title')} />
      <Body>
        {tabs.more.length > 0 && (
          <ul className="mt-2 divide-y divide-border border-y border-border bg-surface" data-testid="more-screens">
            {tabs.more.map((s) => (
              <MoreRow key={s} label={t(NAV_META[s].full)} icon={NAV_META[s].icon('size-5')} count={counts[s]} onClick={() => navigate(screenRoute(s))} testId={`more-${s}`} />
            ))}
          </ul>
        )}
        <SectionTitle>{t('web.tabs.title')}</SectionTitle>
        <ul className="divide-y divide-border border-y border-border bg-surface">
          <MoreRow label={t('web.more.editTabs')} hint={t('web.more.editTabsHint', { max: String(MAX_PINS) })} icon={<SlidersHorizontal className="size-5" aria-hidden />} onClick={() => navigate({ screen: 'tabs' })} testId="more-edit-tabs" />
        </ul>
        <ul className="mt-6 mb-4 divide-y divide-border border-y border-border bg-surface">
          <MoreRow label={t(NAV_META.settings.full)} icon={NAV_META.settings.icon('size-5')} onClick={() => navigate({ screen: 'settings' })} testId="more-settings" />
        </ul>
      </Body>
    </Screen>
  )
}
