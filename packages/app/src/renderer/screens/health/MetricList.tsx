import { AlertTriangle, CalendarSearch, Sparkles } from 'lucide-react'
import { addDays } from '@workhub/core'
import type { MetricRow } from '@shared/metrics-api'
import { IconButton } from '../../components/atoms'
import { Sparkline } from '../../components/molecules/Sparkline'
import { useI18n } from '../../i18n/I18nProvider'
import { formatMetricValue, metricRowStatus, metricSource, metricSparkValues, metricToday } from '../../lib/metricsUi'
import { relativeTime } from '../../lib/pullRequests'
import { MetricLabel } from './MetricCard'
import { TypeTag } from './MetricTypeTag'

export interface MetricListProps {
  rows: readonly MetricRow[]
  profileId: string
  /** Looks into a day of a metric: the row's button opens yesterday. */
  onLook?: (row: MetricRow, day: string) => void
  /** Leaves an "Ask Claude" draft about the metric in a new chat. */
  onAsk?: (row: MetricRow) => void
}

/** The metrics as one table, for the List layout. It has no border of its own: the section around it is the card. */
export function MetricList({ rows, profileId, onLook, onAsk }: MetricListProps) {
  const { t } = useI18n()
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="metrics-table">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">{t('metrics.panel.col.metric')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('metrics.panel.col.source')}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{t('metrics.panel.col.today')}</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">{t('metrics.panel.col.yesterday')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('metrics.panel.col.days')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('metrics.panel.col.read')}</th>
            <th scope="col" className="px-3 py-2 font-medium">{t('metrics.panel.col.status')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <MetricTableRow key={row.id} row={row} profileId={profileId} {...(onLook ? { onLook } : {})} {...(onAsk ? { onAsk } : {})} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function MetricTableRow({ row, profileId, onLook, onAsk }: { row: MetricRow; profileId: string; onLook?: (row: MetricRow, day: string) => void; onAsk?: (row: MetricRow) => void }) {
  const { t, locale } = useI18n()
  const source = metricSource(row)
  const status = metricRowStatus(row)
  const spark = metricSparkValues(row)
  return (
    <tr className="border-t border-border align-top" data-testid="metrics-row" data-metric={row.id}>
      <th scope="row" className="px-3 py-2 text-left font-normal">
        <span className="flex min-w-0 items-center gap-1">
          <MetricLabel row={row} profileId={profileId} />
          {onLook && (
            <IconButton
              size="sm"
              label={t('metrics.table.lookInto', { name: row.label })}
              icon={<CalendarSearch className="size-3.5" aria-hidden />}
              onClick={() => onLook(row, addDays(metricToday(row, Date.now()), -1))}
              data-testid="metrics-look"
            />
          )}
          {onAsk && <IconButton size="sm" label={t('metrics.cell.ask', { name: row.label })} icon={<Sparkles className="size-3.5" aria-hidden />} onClick={() => onAsk(row)} data-testid="metrics-ask" />}
        </span>
        <span className="flex items-center gap-1.5 font-mono text-xs text-subtle">
          {row.id}
          <TypeTag row={row} />
        </span>
      </th>
      <td className="px-3 py-2 text-muted">
        {source ? (
          <>
            <span className="block text-text">{source.name}</span>
            {source.provider && <span className="block text-xs">{source.provider}</span>}
          </>
        ) : (
          <span className="text-xs">{t('metrics.panel.ratio')}</span>
        )}
      </td>
      <td className="px-3 py-2 text-right tabular-nums" data-testid="metrics-today">
        {formatMetricValue(row.today, row.kind, locale)}
      </td>
      <td className="px-3 py-2 text-right tabular-nums text-muted" data-testid="metrics-yesterday">
        {formatMetricValue(row.yesterday, row.kind, locale)}
      </td>
      <td className="px-3 py-2">{spark.length > 0 ? <Sparkline values={spark} label={t('metrics.panel.sparkline', { name: row.label })} /> : <span className="text-subtle">–</span>}</td>
      <td className="whitespace-nowrap px-3 py-2 text-xs text-muted" title={row.fetchedAt !== undefined ? new Date(row.fetchedAt).toLocaleString(locale) : undefined}>
        {row.fetchedAt !== undefined ? t('metrics.panel.readAt', { time: relativeTime(row.fetchedAt, Date.now(), locale) }) : t('metrics.panel.neverRead')}
      </td>
      <td className="px-3 py-2 text-xs" data-testid="metrics-status">
        {status.error && (
          <span className="flex items-start gap-1 text-danger" title={status.error.detail} data-testid="metrics-error">
            <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
            {t(status.error.key)}
          </span>
        )}
        {status.stale && (
          <span className="block text-warning" data-testid="metrics-stale">
            {t(status.stale)}
          </span>
        )}
        {status.warning && (
          <span className="block text-warning" data-testid="metrics-warning">
            {t(status.warning)}
          </span>
        )}
        {!status.error && !status.stale && !status.warning && row.fetchedAt !== undefined && <span className="text-muted">{t('metrics.panel.statusOk')}</span>}
      </td>
    </tr>
  )
}
