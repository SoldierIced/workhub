import { BarChart3, BellRing, UserSearch, type LucideIcon } from 'lucide-react'
import { Tabs as RTabs } from 'radix-ui'
import { Badge } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { HEALTH_TABS, type HealthTab } from '../../lib/metricsPrefs'

const LABEL: Record<HealthTab, MessageKey> = {
  environments: 'health.tab.environments',
  alerts: 'health.tab.alerts',
  metrics: 'health.tab.metrics',
  people: 'health.tab.people'
}
// Environments, the first and the default, goes without an icon, as it always has.
const ICON: Record<HealthTab, LucideIcon | undefined> = { environments: undefined, alerts: BellRing, metrics: BarChart3, people: UserSearch }

/**
 * Health's four tabs, which are the page's title (the header's `titleSlot`): a little larger than
 * other tabs, the chosen one bold and underlined over the header's rule. Radix tabs, so the arrow
 * keys move between them and each panel is tied to its tab. Render inside a `Tabs.Root`.
 */
export function HealthTabs({ openAlerts }: { openAlerts: number }) {
  const { t } = useI18n()
  return (
    <RTabs.List aria-label={t('health.sections')} className="no-scrollbar flex min-w-0 gap-0 overflow-x-auto xl:gap-1 overflow-y-hidden" data-testid="health-tabs">
      {HEALTH_TABS.map((id) => {
        const Icon = ICON[id]
        const label = t(LABEL[id])
        return (
          <RTabs.Trigger
            key={id}
            value={id}
            className="group/tab relative inline-flex h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-3 text-md text-muted xl:px-3.5 xl:text-lg transition-colors duration-150 first:pl-0.5 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-inset data-[state=active]:border-accent data-[state=active]:text-text"
            data-testid={`health-tab-${id}`}
          >
            {Icon && <Icon className="size-4" aria-hidden />}
            {/* Both weights in one cell: the tab keeps the bold width, so choosing one moves nothing. */}
            <span className="inline-grid">
              <span className="col-start-1 row-start-1 group-data-[state=active]/tab:font-semibold">{label}</span>
              <span aria-hidden className="invisible col-start-1 row-start-1 h-0 font-semibold">
                {label}
              </span>
            </span>
            {id === 'alerts' && openAlerts > 0 && <Badge tone="danger">{openAlerts}</Badge>}
          </RTabs.Trigger>
        )
      })}
    </RTabs.List>
  )
}
