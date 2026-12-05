import { StateDot } from '../atoms'
import { HOME_INSET_ROW, HomeCard, HomeNote } from '../molecules'
import { HomeCardLink } from '../molecules/HomeCard'
import { useI18n } from '../../i18n/I18nProvider'
import { changeText, metricName, openAlerts, SEVERITY_TONE } from '../../lib/metricAlerts'
import { useMetricAlerts } from '../../metricAlertsStore'

/** High-severity alerts Home lists before "+N more". */
const TOP_ALERTS = 3

function useHomeAlerts(profileId: string | undefined) {
  const { view, loading } = useMetricAlerts(profileId)
  const open = openAlerts(view?.alerts ?? [])
  const high = open.filter((a) => a.severity === 'high' && a.status !== 'snoozed')
  return { view, loading, open, high }
}

/** The card's count: "2 high of 15" (or "15 open" when none is high). */
function useAlertsCount({ view, open, high }: ReturnType<typeof useHomeAlerts>): string | undefined {
  const { tn } = useI18n()
  if (!view || open.length === 0) return undefined
  return high.length > 0 ? tn('home.cards.alertsCount', high.length, { total: open.length }) : tn('metricAlerts.home.open', open.length)
}

/** The card's count, in the hidden cards' line. */
export function OpenAlertsDetail({ profileId }: { profileId: string | undefined }) {
  const count = useAlertsCount(useHomeAlerts(profileId))
  return count ? <>{count}</> : null
}

/** Home: the top high-severity open alerts, and how many are open; a click opens Health → Alerts. */
export function OpenAlertsCard({ profileId, onOpen }: { profileId: string | undefined; onOpen: () => void }) {
  const { t, tn } = useI18n()
  const alerts = useHomeAlerts(profileId)
  const { view, loading, open, high } = alerts
  const count = useAlertsCount(alerts)
  const top = high.slice(0, TOP_ALERTS)
  return (
    <HomeCard title={t('metricAlerts.home.title')} detail={count} trailing={<HomeCardLink label={t('home.cards.viewAll')} onClick={onOpen} />} data-testid="open-alerts-card">
      {top.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {top.map((a) => {
            const change = changeText(a, t('metricAlerts.points'))
            return (
              <li key={a.key}>
                <button type="button" onClick={onOpen} className={`${HOME_INSET_ROW} flex w-full items-center gap-2 text-left transition-colors hover:bg-surface-hover`}>
                  <StateDot tone={SEVERITY_TONE[a.severity]} />
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-semibold">{metricName(a, t)}</span> <span className="text-muted">· {a.segment ? `${a.subject} · ${a.segment}` : a.subject}</span>
                  </span>
                  {change && <span className="shrink-0 text-sm font-medium tabular-nums">{change}</span>}
                </button>
              </li>
            )
          })}
          {high.length > TOP_ALERTS && <li className="px-2 text-xs text-subtle">{tn('home.more', high.length - TOP_ALERTS)}</li>}
        </ul>
      ) : (
        <HomeNote text={!view ? (loading ? t('metricAlerts.loading') : t('metricAlerts.home.none')) : open.length > 0 ? t('metricAlerts.home.noHigh') : t('metricAlerts.home.none')} />
      )}
    </HomeCard>
  )
}
