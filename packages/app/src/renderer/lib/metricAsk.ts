import { INSIGHT_TYPICAL_DAYS } from '@workhub/core'
import type { MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { translate, type Locale, type MessageKey } from '../i18n/translate'
import { causeSentence, metricCauses, type MetricCause } from './metricCauses'
import { formatGoal, lastCompleteDay } from './metricsDashboard'
import { metricDayStats, whatElseMoved, type DayMover, type DayStats, type MetricChange } from './metricsInsight'
import { formatMetricChange, formatMetricTypical, formatMetricValue, metricSource } from './metricsUi'

/**
 * The draft "Ask Claude" leaves in a new chat for one metric: what it is, where its last complete
 * day stands against a typical day, what else moved, what may explain it, and what to check. Built
 * like the day draft; nothing is sent and no source is read.
 */
export interface AskDraftInput {
  locale: Locale
  row: MetricRow
  /** The last complete day (`YYYY-MM-DD`). */
  day: string
  /** The source as the cell names it ("Acme analytics · Mixpanel"), or nothing for a ratio. */
  source?: string
  stats: DayStats
  moved: readonly DayMover[]
  causes: readonly MetricCause[]
}

type Params = Record<string, string | number>

/** "- name: 120 against 100 (+20 %)" with the words the day draft uses. */
function line(locale: Locale, t: (key: MessageKey, params?: Params) => string, name: string, value: number | undefined, typical: number | undefined, kind: MetricRow['kind'], change: MetricChange | undefined): string {
  if (value === undefined) return t('metricsPrompt.rowNoValue', { name })
  const shown = formatMetricValue(value, kind, locale)
  if (typical === undefined) return t('metricsPrompt.row', { name, value: shown })
  const against = formatMetricTypical(typical, kind, locale)
  return change ? t('metricsPrompt.rowTypical', { name, value: shown, typical: against, change: formatMetricChange(change, locale) }) : t('metricsPrompt.rowTypicalFlat', { name, value: shown, typical: against })
}

export function askDraft(input: AskDraftInput): string {
  const { locale, row, day, stats, moved, causes } = input
  const t = (key: MessageKey, params?: Params) => translate(locale, key, params)
  const out: string[] = [t('metricsAsk.intro', { label: row.label, id: row.id, source: input.source ?? t('metrics.panel.ratio') }), '']
  out.push(t('metricsAsk.lastDay', { day }))
  out.push(line(locale, t, row.label, stats.value, stats.typical, row.kind, stats.change))
  if (stats.typical !== undefined) out.push(t('metricsPrompt.typicalNote', { days: INSIGHT_TYPICAL_DAYS }))
  if (row.goal) out.push(t('metricsAsk.goal', { goal: formatGoal(row.goal, row.kind, locale) }))
  if (row.status) {
    const why = row.status.reasons.map((r) => t(`metrics.status.reason.${r}`)).join('; ')
    out.push(t('metricsAsk.status', { status: t(`metrics.status.${row.status.status}`), reasons: why }))
  }
  if (moved.length > 0) {
    out.push('', t('metricsPrompt.moved'))
    for (const m of moved) out.push(line(locale, t, `${m.label} (${m.id})`, m.value, m.typical, m.kind, m.change))
  }
  out.push('')
  const sentences = causes.map((c) => causeSentence(c, t, locale)).filter((s) => s !== '')
  if (sentences.length > 0) {
    out.push(t('metricsAsk.causes'))
    for (const s of sentences) out.push(`- ${s}`)
  } else {
    out.push(t('metricsAsk.noCauses'))
  }
  out.push('', t('metricsAsk.ask'))
  return out.join('\n')
}

export interface AskDraftForInput {
  locale: Locale
  row: MetricRow
  /** Every metric of the file. */
  rows: readonly MetricRow[]
  view?: Pick<MetricViewInfo, 'metrics' | 'funnel' | 'markers'>
  /** Open alerts of the metric. */
  alerts?: number
  /** The day the cells speak of as today. */
  today: string
}

/** The "Ask Claude" draft of a metric as the screens leave it: its last complete day, what else moved that day and the possible causes. */
export function askDraftFor({ locale, row, rows, view, alerts, today }: AskDraftForInput): string {
  const day = lastCompleteDay([row], today)
  const source = metricSource(row)
  return askDraft({
    locale,
    row,
    day,
    ...(source ? { source: source.provider ? `${source.name} · ${source.provider}` : source.name } : {}),
    stats: metricDayStats(row, day),
    moved: whatElseMoved(rows, row.id, day),
    causes: metricCauses({ row, day, rows, ...(view ? { view } : {}), ...(alerts !== undefined ? { alerts } : {}) })
  })
}
