import type { FlowTiming } from '@workhub/core'
import { useI18n } from '../../i18n/I18nProvider'
import { PartChart } from './FlowSplitParts'

/**
 * A part's window hour by hour in the drawer: its p95 as a line and its calls as columns, drawn as
 * two plots over one time axis (each with its own scale, never two scales on one plot), with the
 * slowest hour marked and every hour's numbers on hover. The same chart as the Parts table's.
 */
export function HourlyChart({ timing, hours }: { timing: FlowTiming; hours: number }) {
  const { t } = useI18n()
  if (timing.hourly.length === 0) return null
  return (
    <section className="flex min-w-0 flex-col gap-1" aria-label={t('flowMaps.chart.title', { hours })} data-testid="flow-hourly-chart">
      <p className="text-xs font-medium text-muted">{t('flowMaps.chart.title', { hours })}</p>
      <PartChart timing={timing} tone="ok" hours={hours} />
    </section>
  )
}
