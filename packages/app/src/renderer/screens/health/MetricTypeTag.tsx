import type { MetricRow } from '@shared/metrics-api'
import { Badge } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import { metricTypeTag } from '../../lib/metricsViews'

/** The small tag of a metric that runs a special kind of query (a Mixpanel report); nothing for the ordinary ones. */
export function TypeTag({ row }: { row: Pick<MetricRow, 'type'> }) {
  const { t } = useI18n()
  const key = metricTypeTag(row)
  return key ? <Badge tone="neutral" data-testid="metric-type-tag">{t(key)}</Badge> : null
}
