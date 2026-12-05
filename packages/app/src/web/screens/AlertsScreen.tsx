// Every open metric alert of the profile, behind «Ver las 14 alertas» on Salud: the ones that
// wait, highest severity first, then the snoozed ones, which say until when (decided F05). Names
// and severity in the screen's language (F03/F19), rate alerts in points (F04), short dates (F18).
// Tapping one opens it (decision 8 A: the phone only looks).
import { ShieldCheck } from 'lucide-react'
import { Spinner } from '../../renderer/components/atoms'
import { useI18n } from '../../renderer/i18n/I18nProvider'
import { navigate, useConfig, useProfileId } from '../app-context'
import { useMetricAlerts } from '../health-data'
import { alertText, orderAlerts } from '../health-format'
import { Body, Empty, Header, Screen, SectionTitle } from '../ui'
import { AlertRow, Notice } from './health/parts'

export function AlertsScreen() {
  const w = useI18n()
  const { t, tn } = w
  const { config } = useConfig()
  const [profileId] = useProfileId(config)
  const alerts = useMetricAlerts(profileId)
  const data = alerts.data
  const { active, snoozed } = orderAlerts(data?.alerts ?? [])
  const count = active.length + snoozed.length
  const now = Date.now()
  return (
    <Screen>
      <Header title={t('web.health.alertsTitle')} {...(data?.enabled && active.length > 0 ? { subtitle: tn('web.health.alerts.count', active.length) } : {})} back={{ screen: 'health' }} />
      <Body className="pb-6">
        {!data && alerts.loading && <Spinner className="mx-auto mt-16 size-6" />}
        {alerts.error && <Notice tone="danger">{t('web.health.loadFailed', { message: alerts.error })}</Notice>}
        {data && !data.enabled && <Empty title={t('web.health.alerts.off')} hint={t('web.health.offHint')} />}
        {data?.enabled && count === 0 && <Empty title={t('web.health.alerts.empty')} hint={t('web.health.alerts.emptyHint')} />}
        {active.length > 0 && (
          <ul className="flex flex-col gap-2 px-4 pt-4" data-testid="alerts-active">
            {active.map((a) => (
              <AlertRow key={a.key} alert={a} text={alertText(a, now, w)} onClick={() => navigate({ screen: 'alert', key: a.key })} />
            ))}
          </ul>
        )}
        {snoozed.length > 0 && (
          <>
            <SectionTitle right={snoozed.length}>{t('web.health.alerts.snoozed')}</SectionTitle>
            <ul className="flex flex-col gap-2 px-4" data-testid="alerts-snoozed">
              {snoozed.map((a) => (
                <AlertRow key={a.key} alert={a} text={alertText(a, now, w)} onClick={() => navigate({ screen: 'alert', key: a.key })} />
              ))}
            </ul>
          </>
        )}
        {count > 0 && (
          <div className="pt-3">
            <Notice icon={<ShieldCheck aria-hidden />}>{t('web.health.alert.readOnly')}</Notice>
          </div>
        )}
      </Body>
    </Screen>
  )
}
