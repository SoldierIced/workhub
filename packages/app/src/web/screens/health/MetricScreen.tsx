// One metric (q4 A, its detail): the number of its last complete day against a typical day and its
// state, 7 / 30 / 90 days with the goal as a band and the typical day as a dashed line, why it is in
// its state, today so far, the typical day, the goal, and the last days.
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Spinner } from '../../../renderer/components/atoms'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import { formatGoal, SOURCE_KEY, sourceKindOfType } from '../../../renderer/lib/metricsDashboard'
import { dayLabel } from '../../../renderer/lib/metricsInsight'
import { formatMetricTypical, formatMetricValue, metricToday } from '../../../renderer/lib/metricsUi'
import { cn } from '../../../renderer/lib/cn'
import { addDays } from '@workhub/core'
import { useConfig, useProfileId } from '../../app-context'
import { metricRow, useMetricsView, viewsOf, type MetricRow } from '../../health-data'
import { DETAIL_RANGES, detailChart, dayShort, dayWithWeekday, lastDaysList, linkHost, metricCard, statusWhy, todaySoFar, type DetailRange, type Words } from '../../health-format'
import { openLink } from '../../plan-data'
import { ACTION_BUTTON, Body, Empty, Header, Screen, SectionTitle } from '../../ui'
import { LineChart } from './LineChart'
import { Change, Facts, Notice, StatusChip } from './parts'

export function MetricScreen({ id, viewId }: { id: string; viewId?: string }) {
  const w = useI18n()
  const { t } = w
  const { config } = useConfig()
  const [profileId] = useProfileId(config)
  const metrics = useMetricsView(profileId)
  const row = metricRow(metrics.data, id)
  const view = viewId ? viewsOf(metrics.data).find((v) => v.id === viewId) : undefined
  const subtitle = row ? [view?.label, t(SOURCE_KEY[sourceKindOfType(row.type)])].filter(Boolean).join(' · ') : undefined
  return (
    <Screen>
      <Header title={row?.label ?? t('web.health.metricTitle')} {...(subtitle ? { subtitle } : {})} back={viewId ? { screen: 'metricView', id: viewId } : { screen: 'health' }} />
      <Body className="pb-6">
        {!metrics.data && metrics.loading && <Spinner className="mx-auto mt-16 size-6" />}
        {metrics.error && <Notice tone="danger">{t('web.health.loadFailed', { message: metrics.error })}</Notice>}
        {metrics.data && !row && <Empty title={t('web.health.metric.gone')} />}
        {row && <MetricDetail row={row} w={w} now={Date.now()} />}
      </Body>
    </Screen>
  )
}

export function MetricDetail({ row, w, now, initialRange = 30 }: { row: MetricRow; w: Words; now: number; initialRange?: DetailRange }) {
  const { t, locale, formatDate } = w
  const [range, setRange] = useState<DetailRange>(initialRange)
  const card = metricCard(row, now, w)
  const chart = detailChart(row, now, range)
  const why = statusWhy(row, w)
  const today = metricToday(row, now)
  const partial = todaySoFar(row, now)
  const typical = chart.typical ?? row.status?.typical
  const days = lastDaysList(row, now, w)
  const label = dayLabel(card.day, formatDate)
  const dateText = label.charAt(0).toUpperCase() + label.slice(1)
  const first = chart.days[0]!
  const mid = chart.days[Math.floor((chart.days.length - 1) / 2)]!
  const last = chart.days.at(-1)!
  const host = linkHost(row.link)
  return (
    <div data-testid="metric-detail" data-metric={row.id}>
      <div className="px-4 pt-4">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-[32px] leading-none font-semibold tabular-nums" data-testid="metric-detail-value">
            {card.value}
          </span>
          <Change text={card.change} tone={card.tone} direction={card.direction} className="text-md" />
          {card.change && <span className="text-sm text-muted">{t('web.health.metric.vsTypical')}</span>}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-muted">
          <span>{card.day === addDays(today, -1) ? t('web.health.metric.yesterday', { date: label }) : dateText}</span>
          <StatusChip card={card} />
        </div>
        {card.problem && <p className="mt-1 text-sm text-warning">{card.problem}</p>}
      </div>

      <div role="radiogroup" aria-label={t('web.health.metric.range')} className="mx-4 mt-4 grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1" data-testid="metric-range">
        {DETAIL_RANGES.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={range === r}
            onClick={() => setRange(r)}
            className={cn('min-h-11 rounded-lg text-sm font-medium', range === r ? 'bg-surface-hover text-text ring-1 ring-border-strong' : 'text-muted active:bg-surface-hover')}
          >
            {t('web.health.metric.days', { count: r })}
          </button>
        ))}
      </div>

      <div className="px-4 pt-4">
        {chart.values.some((v) => v !== null) ? (
          <LineChart
            values={chart.values}
            min={chart.min}
            max={chart.max}
            band={chart.band}
            typical={chart.typical}
            ticks={[dayShort(first, now, w), dayShort(mid, now, w), dayShort(last, now, w)]}
            label={t('web.health.chart', { name: row.label, count: range })}
            testId="metric-chart"
          />
        ) : (
          <p className="py-6 text-center text-sm text-muted">{card.unread ? t('health.blind.notReadYet') : t('web.health.metric.noDays')}</p>
        )}
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle" aria-hidden>
          {chart.band && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-4 rounded-sm bg-success/25" />
              {t('web.health.metric.goal')}
            </span>
          )}
          {chart.typical !== null && <span>--- {t('web.health.metric.typicalDay')}</span>}
        </div>
      </div>

      {why && (
        <p className={cn('mx-4 mt-4 rounded-xl px-3 py-2.5 text-sm', card.status === 'bad' ? 'bg-danger-soft' : card.status === 'watch' ? 'bg-warning-soft' : 'bg-surface')} data-testid="metric-why">
          <span className={cn('font-semibold', card.status === 'bad' ? 'text-danger' : card.status === 'watch' ? 'text-warning' : 'text-text')}>{card.statusWord}:</span> <span className="text-text">{why}</span>
        </p>
      )}

      <div className="pt-4">
        <Facts
          testId="metric-facts"
          rows={[
            ...(partial !== undefined
              ? [
                  {
                    label: t('web.health.metric.today'),
                    value: (
                      <>
                        {formatMetricValue(partial, row.kind, locale)} <span className="text-xs text-muted">{t('web.health.metric.partial')}</span>
                      </>
                    )
                  }
                ]
              : []),
            ...(typical !== undefined ? [{ label: t('web.health.metric.typicalRow'), value: formatMetricTypical(typical, row.kind, locale) }] : []),
            ...(row.goal ? [{ label: t('web.health.metric.goalRow'), value: formatGoal(row.goal, row.kind, locale) }] : [])
          ]}
        />
      </div>

      {days.length > 0 && (
        <>
          <SectionTitle>{t('web.health.metric.lastDays')}</SectionTitle>
          <ul className="divide-y divide-border border-y border-border" data-testid="metric-last-days">
            {days.map((d) => (
              <li key={d.day} className="flex min-h-11 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1 text-md">{dayWithWeekday(d.day, w)}</span>
                <span className="text-md font-semibold tabular-nums">{d.value}</span>
                <span className="w-20 text-right">
                  <Change text={d.change} tone={d.tone} direction={null} />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {row.description && <p className="px-4 pt-4 text-sm text-muted">{row.description}</p>}
      {host && row.link && (
        <div className="px-4 pt-4">
          <button type="button" onClick={() => openLink(row.link!)} className={cn(ACTION_BUTTON, 'w-full rounded-xl py-2.5 text-md')}>
            <ExternalLink className="size-4" aria-hidden />
            {t('web.health.openIn', { host })}
          </button>
        </div>
      )}
    </div>
  )
}
