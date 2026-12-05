// One alert (decision 8 A, look only): its severity and state, the change against what is typical,
// its days as a curve over the typical line, its facts, the source as a button, and a line that
// says resolving, pinning or snoozing is done on the computer.
import { AlertTriangle, ExternalLink, ShieldCheck } from 'lucide-react'
import { Spinner } from '../../../renderer/components/atoms'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import { KIND_LABEL } from '../../../renderer/lib/metricAlerts'
import { cn } from '../../../renderer/lib/cn'
import { useConfig, useProfileId } from '../../app-context'
import { Chip } from '../../chip'
import { useMetricAlerts, type MetricAlert } from '../../health-data'
import { alertText, alertValue, dayShort, linkHost, SEVERITY_CHIP, type Words } from '../../health-format'
import { openLink } from '../../plan-data'
import { Body, Empty, Header, Screen, ACTION_BUTTON } from '../../ui'
import { LineChart } from './LineChart'
import { Facts, Notice } from './parts'

const SEVERITY_TEXT: Record<MetricAlert['severity'], string> = { high: 'text-danger', medium: 'text-warning', low: 'text-info' }
const SEVERITY_LINE: Record<MetricAlert['severity'], 'danger' | 'warning' | 'info'> = { high: 'danger', medium: 'warning', low: 'info' }

export function AlertScreen({ alertKey }: { alertKey: string }) {
  const w = useI18n()
  const { t } = w
  const { config } = useConfig()
  const [profileId] = useProfileId(config)
  const alerts = useMetricAlerts(profileId)
  const alert = alerts.data?.alerts.find((a) => a.key === alertKey)
  const now = Date.now()
  const text = alert ? alertText(alert, now, w) : null
  return (
    <Screen>
      <Header title={text?.name ?? t('web.health.alertTitle')} {...(alert && text ? { subtitle: `${text.where} · ${t(KIND_LABEL[alert.kind])}` } : {})} back={{ screen: 'alerts' }} />
      <Body className="pb-6">
        {!alerts.data && alerts.loading && <Spinner className="mx-auto mt-16 size-6" />}
        {alerts.error && <Notice tone="danger">{t('web.health.loadFailed', { message: alerts.error })}</Notice>}
        {alerts.data && !alert && <Empty title={t('web.health.alert.gone')} />}
        {alert && <AlertDetail alert={alert} w={w} now={now} />}
      </Body>
    </Screen>
  )
}

/** What the phone shows of an alert: no action but its source link. */
export function AlertDetail({ alert, w, now }: { alert: MetricAlert; w: Words; now: number }) {
  const { t } = w
  const text = alertText(alert, now, w)
  const host = linkHost(alert.link)
  const values = alert.history.map((h) => h.value)
  const all = [...values, alert.baseline]
  const top = Math.max(...all)
  const bottom = Math.min(...all)
  const pad = (top - bottom) * 0.12 || Math.max(1, top * 0.1)
  const first = alert.history[0]?.day
  const mid = alert.history[Math.floor((alert.history.length - 1) / 2)]?.day
  const last = alert.history.at(-1)?.day
  return (
    <div data-testid="alert-detail">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm text-muted">
        <Chip tone={SEVERITY_CHIP[alert.severity] ?? 'neutral'} icon={<AlertTriangle aria-hidden />}>
          {text.severity}
        </Chip>
        <span>{text.status}</span>
      </div>
      <div className="px-4 pt-3">
        <div className={cn('text-[32px] leading-none font-semibold tabular-nums', SEVERITY_TEXT[alert.severity])} data-testid="alert-detail-change">
          {text.change ?? alertValue(alert.lastValue, alert, w.locale)}
        </div>
        <p className="mt-1.5 text-sm text-muted" data-testid="alert-detail-values">
          {text.values}
        </p>
      </div>
      {alert.history.length > 1 && first && mid && last && (
        <div className="px-4 pt-4">
          <LineChart
            values={values}
            min={Math.max(0, bottom - pad)}
            max={top + pad}
            typical={alert.baseline}
            ticks={[dayShort(first, now, w), dayShort(mid, now, w), dayShort(last, now, w)]}
            label={t('web.health.chart', { name: `${text.name} · ${text.where}`, count: alert.history.length })}
            tone={SEVERITY_LINE[alert.severity]}
            height={140}
            testId="alert-chart"
          />
          <p className="mt-1 text-xs text-subtle">
            <span aria-hidden>--- </span>
            {t('web.health.alert.typical')}
          </p>
        </div>
      )}
      <div className="pt-4">
        <Facts
          testId="alert-facts"
          rows={[
            { label: t('web.health.alert.metric'), value: text.name },
            { label: t('web.health.alert.subject'), value: alert.subject },
            ...(alert.segment ? [{ label: t('web.health.alert.segment'), value: alert.segment }] : []),
            { label: t('web.health.alert.rule'), value: t(KIND_LABEL[alert.kind]) },
            { label: t('web.health.alert.firstSeen'), value: dayShort(alert.firstSeenDay, now, w) },
            ...(alert.lastSeenDay !== alert.firstSeenDay ? [{ label: t('web.health.alert.lastSeen'), value: dayShort(alert.lastSeenDay, now, w) }] : [])
          ]}
        />
      </div>
      {host && alert.link && (
        <div className="px-4 pt-4">
          <button type="button" onClick={() => openLink(alert.link!)} className={cn(ACTION_BUTTON, 'w-full rounded-xl py-2.5 text-md')} data-testid="alert-open-source">
            <ExternalLink className="size-4" aria-hidden />
            {t('web.health.openIn', { host })}
          </button>
        </div>
      )}
      <div className="pt-3">
        <Notice icon={<ShieldCheck aria-hidden />} testId="alert-read-only">
          {t('web.health.alert.readOnly')}
        </Notice>
      </div>
    </div>
  )
}
