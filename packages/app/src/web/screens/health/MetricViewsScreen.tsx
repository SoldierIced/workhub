// The metric views of the profile («Ver las 7 vistas de métricas»), under their groups as the
// computer lists them. Opening one shows its cards, and Salud shows that view from then on.
import { ChevronRight } from 'lucide-react'
import { Spinner } from '../../../renderer/components/atoms'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import { navigate, useConfig, useProfileId } from '../../app-context'
import { Chip } from '../../chip'
import { useMetricsView, viewsOf, type MetricViewInfo } from '../../health-data'
import { pinnedView, readPinnedView, viewGroups } from '../../health-format'
import { Body, Empty, Header, Row, Screen, SectionTitle } from '../../ui'
import { Notice } from './parts'

export function MetricViewsScreen() {
  const { t, tn } = useI18n()
  const { config } = useConfig()
  const [profileId] = useProfileId(config)
  const metrics = useMetricsView(profileId)
  const views = viewsOf(metrics.data)
  const shown = profileId ? pinnedView(views, readPinnedView(profileId)) : undefined
  const groups = viewGroups(views, t('metrics.views.ungrouped'))
  const row = (v: MetricViewInfo) => (
    <li key={v.id}>
      <Row onClick={() => navigate({ screen: 'metricView', id: v.id })} right={<ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />}>
        <span className="flex min-w-0 items-center gap-2" data-testid="metric-view-row" data-view={v.id}>
          <span className="min-w-0 truncate text-md font-medium">{v.label}</span>
          {v.id === shown?.id && <Chip tone="accent">{t('web.health.views.shown')}</Chip>}
        </span>
        {v.description && <span className="line-clamp-2 text-sm text-muted">{v.description}</span>}
        <span className="block text-sm text-subtle">{tn('web.health.views.metrics', v.metrics.length)}</span>
      </Row>
    </li>
  )
  return (
    <Screen>
      <Header title={t('web.health.viewsTitle')} back={{ screen: 'health' }} />
      <Body className="pb-6">
        {metrics.unsupported && <Notice tone="warning">{t('web.health.unsupported')}</Notice>}
        {!metrics.data && metrics.loading && <Spinner className="mx-auto mt-16 size-6" />}
        {metrics.error && <Notice tone="danger">{t('web.health.loadFailed', { message: metrics.error })}</Notice>}
        {metrics.data && !metrics.data.enabled && <Empty title={t('web.health.off')} hint={t('web.health.offHint')} />}
        {metrics.data?.enabled && !metrics.data.hasDocument && <Empty title={t('web.health.noFile')} hint={t('web.health.noFileHint')} />}
        {metrics.data?.enabled && metrics.data.hasDocument && views.length === 0 && <Empty title={t('web.health.views.empty')} />}
        {views.length > 0 && <Notice>{t('web.health.views.hint')}</Notice>}
        {groups.map((g) => (
          <section key={g.label ?? ''}>
            {g.label !== null && <SectionTitle>{g.label}</SectionTitle>}
            <ul className="divide-y divide-border border-y border-border">{g.views.map(row)}</ul>
          </section>
        ))}
      </Body>
    </Screen>
  )
}
