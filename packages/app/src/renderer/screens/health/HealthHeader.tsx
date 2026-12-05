import { Badge } from '../../components/atoms'
import { RefreshButton } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import type { HealthHeaderStatus } from '../../lib/healthHeader'
import { relativeTime } from '../../lib/pullRequests'

/**
 * The status half of Health's one header cluster: the demo badge, then the open tab's age in a slot
 * of fixed width (empty on People and while Metrics is first read). Every tab draws the same slots,
 * so the badge and Refresh never move when the tab changes. Below 1280 px the age is hidden.
 */
export function HealthStatus({ status, now = Date.now() }: { status: HealthHeaderStatus; now?: number }) {
  const { t, locale } = useI18n()
  const age = status.updated ? t(status.updated.kind === 'checked' ? 'metricAlerts.evaluated' : 'health.updated', { time: relativeTime(status.updated.at, now, locale) }) : ''
  return (
    <>
      {status.demo && <Badge tone="info">{t('health.demo')}</Badge>}
      {/* Fits the longest age, "Actualizado la semana pasada" (171 px); a longer one is cut, never wider. */}
      <span className="hidden w-44 truncate text-right whitespace-nowrap xl:inline-block" data-testid="health-updated">
        {age}
      </span>
    </>
  )
}

/**
 * The refresh half: one Refresh for the open tab's data. People has nothing stored to refresh, so
 * there the button keeps its room, invisible and out of the Tab order.
 */
export function HealthRefresh({ status, busy, onRefresh }: { status: HealthHeaderStatus; busy: boolean; onRefresh?: () => Promise<unknown> | unknown }) {
  const { t } = useI18n()
  const none = status.refresh === 'none'
  return (
    <RefreshButton
      variant="button"
      label={t('health.refresh')}
      loading={busy}
      onRefresh={onRefresh}
      disabled={none}
      {...(none ? { 'aria-hidden': true, tabIndex: -1, className: 'invisible' } : {})}
      data-testid="health-refresh"
    />
  )
}
