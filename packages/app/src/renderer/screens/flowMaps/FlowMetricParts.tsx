import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { flowParts, type FlowMap, type FlowMapReading, type FlowMetricError, type FlowMetricReading, type FlowPartRef } from '@workhub/core'
import { Badge, Button } from '../../components/atoms'
import { Sparkline } from '../../components/molecules/Sparkline'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { FLOW_METRIC_ERROR_KEY, FLOW_METRIC_HINT_KEY, flowMetricShown, flowMetricValues, formatMetricValue, type FlowMetricShown } from '../../lib/metricsUi'
import { pressable } from '../../lib/pressable'
import { relativeTime } from '../../lib/pullRequests'

/** The short reason a metric part has no numbers, in the words of the diagram and the table. */
export function MetricErrorText({ code }: { code: FlowMetricError }) {
  const { t } = useI18n()
  return <span title={t(FLOW_METRIC_HINT_KEY[code])}>{t(FLOW_METRIC_ERROR_KEY[code])}</span>
}

/** Today so far and yesterday of a reading, side by side. */
function MetricNumbers({ reading }: { reading: FlowMetricReading }) {
  const { t, locale } = useI18n()
  const v = flowMetricValues(reading, locale)
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs" data-testid="flow-metric-numbers">
      <div className="min-w-0">
        <dt className="text-muted">{t('flowMaps.metric.today')}</dt>
        <dd className="truncate text-base font-semibold tabular-nums" data-testid="flow-metric-today">{v.today}</dd>
      </div>
      <div className="min-w-0">
        <dt className="text-muted">{t('flowMaps.metric.yesterday')}</dt>
        <dd className="truncate text-base font-semibold tabular-nums" data-testid="flow-metric-yesterday">{v.yesterday}</dd>
      </div>
    </dl>
  )
}

/**
 * What the detail of a part that carries a metric says: marked as a metric and as day values (the window does not apply), the metric's
 * label, today so far and yesterday, its last 14 days, or the reason it has no numbers.
 */
export function MetricPartDetail({ shown, part, onInvestigate, compact = false }: { shown: FlowMetricShown; part: FlowPartRef; onInvestigate?: (part: FlowPartRef) => void; compact?: boolean }) {
  const { t, locale } = useI18n()
  const reading = shown.state === 'reading' ? shown.reading : undefined
  return (
    <div className="flex flex-col gap-3" data-testid="flow-metric-detail">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone="info">{t('flowMaps.metric.badge')}</Badge>
        {reading && <Badge>{t(`flowMaps.metric.kind.${reading.kind}`)}</Badge>}
        <span className="min-w-0 break-words text-sm font-semibold" data-testid="flow-metric-label">{reading?.label ?? shown.id}</span>
        {reading && <span className="font-mono text-xs text-subtle">{shown.id}</span>}
      </div>
      {shown.state === 'error' && (
        <p className="text-xs text-danger" data-testid="flow-metric-error">
          {t(FLOW_METRIC_ERROR_KEY[shown.code])}. {t(FLOW_METRIC_HINT_KEY[shown.code])}
        </p>
      )}
      {shown.state === 'pending' && <p className="text-xs text-muted" data-testid="flow-metric-pending">{t('flowMaps.metric.noReading')}</p>}
      {reading && (
        <>
          <MetricNumbers reading={reading} />
          <div className="flex flex-col gap-1" data-testid="flow-metric-days">
            <p className="text-xs font-medium text-muted">{t('flowMaps.metric.days')}</p>
            {reading.days.length > 0 ? (
              <>
                <Sparkline values={reading.days.map((d) => d.value)} label={t('flowMaps.metric.sparkline', { name: reading.label })} width={compact ? 240 : 320} height={36} fill />
                <ul className={cn('grid gap-x-4 text-[11px] tabular-nums text-muted', compact ? 'grid-cols-2' : 'grid-cols-3 sm:grid-cols-4')}>
                  {reading.days.map((d) => (
                    <li key={d.day} className="flex justify-between gap-2">
                      <span>{d.day.slice(5)}</span>
                      <span className="text-text">{formatMetricValue(d.value, reading.kind, locale)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-xs text-subtle">{t('flowMaps.metric.noValue')}</p>
            )}
          </div>
          <p className="text-[11px] text-subtle">
            {t('flowMaps.metric.daysNote')} · {reading.fetchedAt !== undefined ? t('flowMaps.metric.read', { time: relativeTime(reading.fetchedAt, Date.now(), locale) }) : t('flowMaps.metric.neverRead')}
          </p>
        </>
      )}
      {onInvestigate && (
        <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" aria-hidden />} onClick={() => onInvestigate(part)} className="self-start">
          {t('flowMaps.drawer.investigate')}
        </Button>
      )}
    </div>
  )
}

/**
 * The parts that show a metric, apart from the latency table: the part, the metric, today so far, yesterday and 14 days. A row picks its
 * part; with `detail` a pressed row opens under itself. `opened` and `onOpen` work as in the parts table: left out, the picked row is the
 * open one.
 */
export function MetricPartsTable({ map, reading, picked, onPick, detail, opened, onOpen }: { map: FlowMap; reading?: FlowMapReading; picked: FlowPartRef | null; onPick: (p: FlowPartRef | null) => void; detail?: (part: FlowPartRef) => ReactNode; opened?: string | null; onOpen?: (key: string | null) => void }) {
  const { t, locale } = useI18n()
  const parts = flowParts(map).filter((p) => p.metric !== undefined)
  if (parts.length === 0) return null
  return (
    <section className="flex min-w-0 flex-col gap-1.5" aria-label={t('flowMaps.metric.partsTitle')} data-testid="flow-metric-parts">
      <div>
        <h3 className="text-xs font-semibold text-text">{t('flowMaps.metric.partsTitle')}</h3>
        <p className="text-xs text-subtle">{t('flowMaps.metric.partsHint')}</p>
      </div>
      <div className="min-w-0 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1.5 pr-2 font-medium">{t('flowMaps.metric.col.part')}</th>
              <th className="py-1.5 pr-2 font-medium">{t('flowMaps.metric.col.metric')}</th>
              <th className="py-1.5 pl-2 text-right font-medium">{t('flowMaps.metric.today')}</th>
              <th className="py-1.5 pl-2 text-right font-medium">{t('flowMaps.metric.yesterday')}</th>
              <th className="py-1.5 pl-3 text-left font-medium">{t('flowMaps.metric.col.days')}</th>
              {detail && <th className="w-6" />}
            </tr>
          </thead>
          <tbody>
            {parts.map((p) => {
              const ref: FlowPartRef = { of: p.of, key: p.key }
              const shown = flowMetricShown(map, reading, ref)!
              const active = picked?.of === p.of && picked.key === p.key
              const key = `${p.of}:${p.key}`
              const isOpen = Boolean(detail) && active && (opened === undefined || opened === key)
              const release = active && (!detail || isOpen)
              const r = shown.state === 'reading' ? shown.reading : undefined
              const v = r ? flowMetricValues(r, locale) : undefined
              return (
                <Fragment key={key}>
                  <tr
                    className={cn('cursor-pointer border-t border-border hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none', active && 'bg-accent-soft')}
                    aria-expanded={detail ? isOpen : undefined}
                    data-testid="flow-metric-row"
                    {...pressable(() => {
                      onPick(release ? null : ref)
                      onOpen?.(release ? null : key)
                    }, { pressed: active })}
                  >
                    <td className="py-1.5 pr-2">{p.label}</td>
                    <td className="py-1.5 pr-2 text-muted">{r?.label ?? shown.id}</td>
                    {shown.state === 'reading' ? (
                      <>
                        <td className="whitespace-nowrap py-1.5 pl-2 text-right tabular-nums">{v!.today}</td>
                        <td className="whitespace-nowrap py-1.5 pl-2 text-right tabular-nums text-muted">{v!.yesterday}</td>
                        <td className="py-1.5 pl-3">{shown.reading.days.length > 0 ? <Sparkline values={shown.reading.days.map((d) => d.value)} label={t('flowMaps.metric.sparkline', { name: shown.reading.label })} width={80} height={20} /> : <span className="text-subtle">–</span>}</td>
                      </>
                    ) : (
                      <td colSpan={3} className={cn('py-1.5 text-right', shown.state === 'error' ? 'text-warning' : 'text-subtle')}>
                        {shown.state === 'error' ? <MetricErrorText code={shown.code} /> : t('flowMaps.tile.noNumbers')}
                      </td>
                    )}
                    {detail && <td className="py-1.5 pl-1 text-subtle">{isOpen ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}</td>}
                  </tr>
                  {isOpen && detail && (
                    <tr data-testid="flow-part-open">
                      <td colSpan={6} className="border-b border-border-strong p-0">
                        <div className="bg-surface-raised py-3 pl-6 pr-4">{detail(ref)}</div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
