// One metric view (decision 4 A, cards of two): the view's summary sentence, its metrics as cards
// (number, change, 14 days of bars, state) and its funnel. The title switches to another view
// («Métricas · Onboarding ▾»); the view opened is the one Salud shows from then on.
import { ExternalLink } from 'lucide-react'
import { useEffect } from 'react'
import { Spinner } from '../../../renderer/components/atoms'
import { HBar, seriesColor } from '../../../renderer/components/molecules/charts'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import { funnelSteps, lastCompleteDay } from '../../../renderer/lib/metricsDashboard'
import { dayLabel } from '../../../renderer/lib/metricsInsight'
import { formatMetricValue, metricToday } from '../../../renderer/lib/metricsUi'
import { cn } from '../../../renderer/lib/cn'
import { navigate, useConfig, useProfileId } from '../../app-context'
import { useMetricsView, viewRows, viewsOf, type MetricRow, type MetricViewInfo } from '../../health-data'
import { cardsDay, dayHeading, linkHost, metricCard, phoneSummary, writePinnedView, type Words } from '../../health-format'
import { openLink } from '../../plan-data'
import { ACTION_BUTTON, Body, Empty, Header, Screen } from '../../ui'
import { MetricTile, Notice, SectionHead, SummaryText } from './parts'

export function MetricViewScreen({ id }: { id: string }) {
  const w = useI18n()
  const { t } = w
  const { config } = useConfig()
  const [profileId] = useProfileId(config)
  const metrics = useMetricsView(profileId)
  const views = viewsOf(metrics.data)
  const view = views.find((v) => v.id === id)
  useEffect(() => {
    if (profileId && view) writePinnedView(profileId, view.id)
  }, [profileId, view])
  const parts = views.map((v) => ({ id: v.id, label: v.label, ...(v.group ? { detail: v.group } : {}) }))
  return (
    <Screen>
      <Header
        title={views.length > 1 ? t('web.health.viewTitle') : (view?.label ?? t('web.health.viewTitle'))}
        back={{ screen: 'health' }}
        {...(views.length > 1 ? { parts, part: id, onPart: (next: string) => navigate({ screen: 'metricView', id: next }, true) } : {})}
      />
      <Body className="pb-6">
        {metrics.unsupported && <Notice tone="warning">{t('web.health.unsupported')}</Notice>}
        {!metrics.data && metrics.loading && <Spinner className="mx-auto mt-16 size-6" />}
        {metrics.error && <Notice tone="danger">{t('web.health.loadFailed', { message: metrics.error })}</Notice>}
        {metrics.data && !view && <Empty title={t('web.health.view.gone')} />}
        {metrics.data && view && <ViewBody view={view} all={metrics.data.metrics} rows={viewRows(metrics.data, view.id)} w={w} now={Date.now()} />}
      </Body>
    </Screen>
  )
}

/** The view's summary, its cards and its funnel. */
export function ViewBody({ view, all, rows, w, now }: { view: MetricViewInfo; all: readonly MetricRow[]; rows: readonly MetricRow[]; w: Words; now: number }) {
  const { t, locale, formatDate } = w
  const empty = rows.length > 0 && rows.every((r) => r.days.length === 0)
  const summary = empty ? null : phoneSummary(view, all, { locale, now, formatDay: (d) => dayLabel(d, formatDate) })
  const host = linkHost(view.link)
  const day = cardsDay(rows, now, w)
  return (
    <div data-testid="metric-view" data-view={view.id}>
      {summary && <SummaryText content={summary} />}
      {empty && <Empty title={t('web.health.view.empty')} hint={t('web.health.view.emptyHint')} />}
      {rows.length > 0 && !empty && (
        <>
          <SectionHead title={t('web.health.view.metrics')} right={day ?? undefined} />
          <ul className="grid grid-cols-2 gap-3 px-4" data-testid="metric-tiles">
            {rows.map((r) => (
              <MetricTile key={r.id} row={r} card={metricCard(r, now, w)} onClick={() => navigate({ screen: 'metric', id: r.id, viewId: view.id })} />
            ))}
          </ul>
        </>
      )}
      {view.funnel && !empty && <Funnel view={view} all={all} w={w} now={now} />}
      {host && view.link && (
        <div className="px-4 pt-5">
          <button type="button" onClick={() => openLink(view.link!)} className={cn(ACTION_BUTTON, 'w-full rounded-xl py-2.5 text-md')}>
            <ExternalLink className="size-4" aria-hidden />
            {t('web.health.openIn', { host })}
          </button>
        </div>
      )}
      {rows.length === 0 && <Empty title={t('metrics.views.empty')} />}
    </div>
  )
}

/** The view's funnel over its last complete day: each step's total and its share of the first. */
function Funnel({ view, all, w, now }: { view: MetricViewInfo; all: readonly MetricRow[]; w: Words; now: number }) {
  const { t, locale } = w
  const funnel = view.funnel!
  const stepRows = funnel.steps.flatMap((s) => all.find((r) => r.id === s.metric) ?? [])
  const today = stepRows.reduce((max, r) => (metricToday(r, now) > max ? metricToday(r, now) : max), '')
  if (!today) return null
  const end = lastCompleteDay(stepRows, today)
  const steps = funnelSteps(funnel, all, end, 'yesterday')
  return (
    <section data-testid="view-funnel">
      <SectionHead title={t('web.health.funnel')} right={`${dayHeading(end, now, w)} · ${t('web.health.funnel.steps', { count: steps.length })}`} />
      <ul className="flex flex-col gap-3 px-4">
        {steps.map((s, i) => (
          <li key={s.metric}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{s.label}</span>
              <span className="shrink-0 tabular-nums">
                <span className="font-semibold">{formatMetricValue(s.value, s.kind, locale)}</span>
                {s.ofFirst !== undefined && i > 0 && <span className="ml-1.5 text-muted">{t('web.health.funnel.ofFirst', { pct: formatMetricValue(Math.round(s.ofFirst), 'rate', locale) })}</span>}
              </span>
            </div>
            <HBar fraction={i === 0 ? (s.value !== undefined ? 1 : 0) : (s.ofFirst ?? 0) / 100} color={seriesColor(1)} className="mt-1" />
          </li>
        ))}
      </ul>
    </section>
  )
}
