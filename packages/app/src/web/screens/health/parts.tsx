// The pieces the phone's Health screens share: a section's head and its «Ver las … ›» row, an
// alert row, a metric row (Salud) and a metric card (a view, q4 A), the change in its tone, a table
// of facts, the summary sentence of a view and a quiet notice. Presentational: each takes what it
// shows, so tests render them without the app around them.
import { AlertTriangle, ArrowDownRight, ArrowUpRight, ChevronRight, Clock, Eye } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MetricAlert } from '@workhub/core'
import type { MetricRow } from '../../../shared/metrics-api'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import type { ChangeTone } from '../../../renderer/lib/metricCards'
import type { SummaryContent } from '../../../renderer/lib/metricsSummary'
import { cn } from '../../../renderer/lib/cn'
import { MiniBars, Sparkline } from '../../charts'
import { Chip } from '../../chip'
import { summaryParts } from '../../health-data'
import { SEVERITY_CHIP, STATUS_BAR, STATUS_CHIP, type AlertText, type MetricCard } from '../../health-format'

const CHANGE_CLASS: Record<ChangeTone, string> = { good: 'text-success', bad: 'text-danger', none: 'text-muted' }
const SEVERITY_TEXT: Record<MetricAlert['severity'], string> = { high: 'text-danger', medium: 'text-warning', low: 'text-info' }
const DOT_CLASS: Record<MetricCard['status'], string> = { good: 'bg-success', watch: 'bg-warning', bad: 'bg-danger', unknown: 'bg-subtle' }

/** A section's name, with a short count or day on the right; a tappable one opens its screen. */
export function SectionHead({ title, right, onClick, testId }: { title: ReactNode; right?: ReactNode; onClick?: () => void; testId?: string }) {
  const body = (
    <>
      <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
      {right && <span className="shrink-0 text-sm text-muted">{right}</span>}
      {onClick && <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />}
    </>
  )
  return onClick ? (
    <button type="button" onClick={onClick} data-testid={testId} className="flex min-h-11 w-full items-center gap-2 px-4 pt-5 pb-2 text-left active:bg-surface-hover">
      {body}
    </button>
  ) : (
    <div className="flex min-h-11 items-center gap-2 px-4 pt-5 pb-2" data-testid={testId}>
      {body}
    </div>
  )
}

/** «Ver las 14 alertas ›»: what ends a part of Salud. */
export function SeeAll({ children, onClick, testId }: { children: ReactNode; onClick: () => void; testId?: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId} className="flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-md font-medium text-accent active:bg-surface-hover">
      <span className="min-w-0 flex-1">{children}</span>
      <ChevronRight className="size-5 shrink-0" aria-hidden />
    </button>
  )
}

/** A line that says something about the whole part (off, empty, failed); `tone` warning for a problem. */
export function Notice({ children, tone = 'muted', icon, testId }: { children: ReactNode; tone?: 'muted' | 'warning' | 'danger'; icon?: ReactNode; testId?: string }) {
  return (
    <p className={cn('flex items-start gap-2 px-4 py-2 text-sm', tone === 'warning' ? 'text-warning' : tone === 'danger' ? 'text-danger' : 'text-muted')} data-testid={testId}>
      {icon && <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>}
      <span className="min-w-0">{children}</span>
    </p>
  )
}

/** The change of a metric with its arrow, in the colour of the way it went for the metric. */
export function Change({ text, tone, direction, className }: { text: string | null; tone: ChangeTone; direction: 'up' | 'down' | null; className?: string }) {
  if (!text) return null
  return (
    <span className={cn('inline-flex items-center gap-0.5 whitespace-nowrap text-sm font-medium tabular-nums', CHANGE_CLASS[tone], className)} data-tone={tone}>
      {direction === 'up' && <ArrowUpRight className="size-3.5" aria-hidden />}
      {direction === 'down' && <ArrowDownRight className="size-3.5" aria-hidden />}
      {text}
    </span>
  )
}

/** A metric's state in words on its tint («Vigilar»), the eye for one to watch, like the computer's. */
export function StatusChip({ card }: { card: Pick<MetricCard, 'status' | 'statusWord'> }) {
  return (
    <Chip tone={STATUS_CHIP[card.status]} icon={card.status === 'watch' ? <Eye aria-hidden /> : card.status === 'bad' ? <AlertTriangle aria-hidden /> : undefined} testId="metric-status">
      {card.statusWord}
    </Chip>
  )
}

/** One alert as a card in a list: severity, name, where, the change in the severity's colour and its 14 days; a snoozed one says until when. */
export function AlertRow({ alert, text, onClick }: { alert: MetricAlert; text: AlertText; onClick: () => void }) {
  const { t } = useI18n()
  const snoozed = alert.status === 'snoozed'
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        data-testid="health-alert-row"
        data-key={alert.key}
        data-status={alert.status}
        className={cn('flex min-h-11 w-full items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 text-left active:bg-surface-hover', snoozed && 'opacity-80')}
      >
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <Chip tone={SEVERITY_CHIP[alert.severity] ?? 'neutral'} icon={<AlertTriangle aria-hidden />} testId="alert-severity">
              {text.severity}
            </Chip>
            <span className="min-w-0 truncate text-md font-semibold">{text.name}</span>
          </div>
          <div className="mt-0.5 truncate text-sm text-muted">{text.where}</div>
          {snoozed && (
            <div className="mt-0.5 flex items-center gap-1 text-sm text-muted" data-testid="alert-snoozed">
              <Clock className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{text.status}</span>
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={cn('text-md font-semibold whitespace-nowrap tabular-nums', SEVERITY_TEXT[alert.severity])} data-testid="alert-change">
            {text.change ?? ''}
          </span>
          {alert.history.length > 1 && <Sparkline values={alert.history.map((h) => h.value)} label={t('web.health.chart', { name: `${text.name} · ${text.where}`, count: alert.history.length })} width={64} height={20} className={SEVERITY_TEXT[alert.severity]} />}
        </div>
      </button>
    </li>
  )
}

/** One metric as a row of Salud (q3 B): name, state and what it is read against, 14 days of bars, the number, the change and the state's dot. */
export function MetricLine({ row, card, onClick }: { row: MetricRow; card: MetricCard; onClick: () => void }) {
  const { t } = useI18n()
  const stateText = card.status === 'watch' || card.status === 'bad'
  return (
    <li>
      <button type="button" onClick={onClick} data-testid="health-metric-row" data-metric={row.id} className="flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left active:bg-surface-hover">
        <div className="min-w-0 flex-1">
          <div className="truncate text-md font-medium">{row.label}</div>
          <div className="truncate text-sm text-muted">
            {stateText && <span className={cn('font-semibold', card.status === 'bad' ? 'text-danger' : 'text-warning')}>{card.statusWord} · </span>}
            {card.unread ? t('health.blind.notReadYet') : (card.problem ?? card.context)}
          </div>
        </div>
        <MiniBars values={card.bars} label={t('web.health.chart', { name: row.label, count: card.bars.length })} width={56} height={26} tone={STATUS_BAR[card.status]} band={card.band} />
        <div className="flex w-[4.5rem] shrink-0 flex-col items-end">
          <span className="text-md font-semibold tabular-nums">{card.value}</span>
          <Change text={card.change} tone={card.tone} direction={card.direction} />
        </div>
        <span className={cn('size-2 shrink-0 rounded-full', DOT_CLASS[card.status])} aria-hidden />
        <span className="sr-only">{card.statusWord}</span>
      </button>
    </li>
  )
}

/** One metric as a card of two (q4 A): name, number, change, 14 days of bars and its state. */
export function MetricTile({ row, card, onClick }: { row: MetricRow; card: MetricCard; onClick: () => void }) {
  const { t } = useI18n()
  return (
    <li className="min-w-0">
      <button type="button" onClick={onClick} data-testid="metric-tile" data-metric={row.id} data-status={card.status} className="flex h-full min-h-11 w-full flex-col gap-1.5 rounded-xl border border-border bg-surface p-3 text-left active:bg-surface-hover">
        <span className="w-full truncate text-sm text-muted">{row.label}</span>
        <span className="text-2xl leading-none font-semibold tabular-nums">{card.value}</span>
        <Change text={card.change} tone={card.tone} direction={card.direction} />
        {card.unread ? (
          <span className="text-sm text-muted">{t('health.blind.notReadYet')}</span>
        ) : (
          <MiniBars values={card.bars} label={t('web.health.chart', { name: row.label, count: card.bars.length })} width={132} height={34} tone={STATUS_BAR[card.status]} band={card.band} className="mt-1" />
        )}
        <span className="mt-auto flex min-w-0 items-center gap-1 pt-1">
          <StatusChip card={card} />
          {card.problem && (
            <span className="inline-flex text-warning" role="img" aria-label={card.problem} title={card.problem}>
              <AlertTriangle className="size-3.5" aria-hidden />
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

/** Label and value per line, in a bordered box (the alert's facts, the metric's numbers). */
export function Facts({ rows, testId }: { rows: readonly { label: ReactNode; value: ReactNode }[]; testId?: string }) {
  return (
    <dl className="mx-4 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface" data-testid={testId}>
      {rows.map((r, i) => (
        <div key={i} className="flex min-h-11 items-center justify-between gap-3 px-3 py-2">
          <dt className="shrink-0 text-sm text-muted">{r.label}</dt>
          <dd className="min-w-0 text-right text-md break-words tabular-nums">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A summary's sentence (or its rows) with its key numbers in bold and a bad move in the danger colour; never the raw marks. */
export function SummaryText({ content }: { content: SummaryContent }) {
  const draw = (text: string) =>
    summaryParts(text).map((p, i) => (
      <span key={i} className={cn(p.strong && 'font-semibold text-text', p.tone === 'bad' && 'text-danger')}>
        {p.text}
      </span>
    ))
  if (content.kind === 'sentence') return <p className="px-4 pt-3 text-md leading-relaxed text-muted" data-testid="view-summary">{draw(content.text)}</p>
  if (content.kind === 'empty') return <p className="px-4 pt-3 text-sm text-muted" data-testid="view-summary">{content.text}</p>
  return (
    <ul className="flex flex-col gap-1.5 px-4 pt-3 text-md leading-snug text-muted" data-testid="view-summary">
      {content.rows.map((r) => (
        <li key={r.key} className="flex gap-2">
          <span aria-hidden className={cn('mt-2 size-1.5 shrink-0 rounded-full', r.tone === 'bad' ? 'bg-danger' : r.tone === 'good' ? 'bg-success' : r.tone === 'watch' ? 'bg-warning' : 'bg-subtle')} />
          <span className="min-w-0">{draw(r.text)}</span>
        </li>
      ))}
    </ul>
  )
}
