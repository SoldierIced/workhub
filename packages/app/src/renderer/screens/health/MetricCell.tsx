import { AlertTriangle, ArrowDownRight, ArrowUpRight, GripVertical, Sparkles } from 'lucide-react'
import { useEffect, useRef, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { MetricAlert } from '@workhub/core'
import type { MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { cellDays, cellKeyAction, changeTone, chartToRemember, type ChangeTone, type DropSide } from '../../lib/metricCards'
import { formatGoal, lastCompleteDay, rangeValue, sourceKindOfType, type DashboardRange } from '../../lib/metricsDashboard'
import { formatMetricChange, formatMetricTypical, formatMetricValue, metricRowStatus } from '../../lib/metricsUi'
import { linkHost } from '../../lib/metricsViews'
import { metricChartKey, type MetricCardChart } from '../../lib/metricsPrefs'
import { rememberCardChart } from '../../lib/prefs'
import { MarkerPill, StatusPill } from './chartKit'
import { SourceBadge } from './DashboardParts'
import { MetricCellDetail } from './MetricCellDetail'
import { CELL_BUTTON, MetricCellMenu } from './MetricCellMenu'
import { MetricMiniChart } from './MetricChart'
import type { TrendSplit } from './TrendCard'

const CHANGE_CLASS: Record<ChangeTone, string> = { good: 'text-success', bad: 'text-danger', none: 'text-muted' }

/** What a cell needs to take part in the grid's drag and drop. */
export interface CellDrag {
  /** This cell is the one being dragged. */
  dragging: boolean
  /** The edge of this cell where the dragged one would land, while the pointer is over it. */
  side: DropSide | null
  onStart: (e: DragEvent<HTMLElement>) => void
  onEnd: () => void
  onOver: (e: DragEvent<HTMLElement>) => void
  onDrop: (e: DragEvent<HTMLElement>) => void
}

/** Where the cell is in the order, and how to move it. */
export interface CellOrder {
  /** 0-based. */
  index: number
  total: number
  onMove: (step: -1 | 1, keyboard?: boolean) => void
}

export interface MetricCellProps {
  row: MetricRow
  profileId: string
  /** The day the cells speak of as today. */
  today: string
  /** The cell follows the dashboard's switch: the last complete day, or the 7 days up to it. */
  range: DashboardRange
  /** The chart drawn now (the remembered choice or the default of the metric's kind). */
  chart: MetricCardChart
  open: boolean
  onToggle: () => void
  /** Collapse with Escape or the button, and put the focus back on the toggle. */
  restoreFocus?: boolean
  onFocusRestored?: () => void
  alerts?: readonly MetricAlert[]
  onOpenAlerts?: () => void
  /** Looks into a day of the metric (the day dialog). */
  onLook?: (row: MetricRow, day: string) => void
  /** Leaves a draft about the metric in a new chat. */
  onAsk?: (row: MetricRow) => void
  isMarker?: boolean
  drag?: CellDrag
  order?: CellOrder
  /** For the expanded cell. */
  rows: readonly MetricRow[]
  view?: Pick<MetricViewInfo, 'metrics' | 'funnel' | 'markers'>
  markers?: ReadonlyMap<string, readonly string[]>
  split?: TrendSplit
  now?: number
}

/**
 * One metric as a compact cell: its name and source, the last complete day (or the last 7 days) with
 * how it moves against what is usual, its small chart, its status and three quiet actions. A click
 * on the cell opens it in place. It has no border: the section around it is the card.
 */
export function MetricCell(props: MetricCellProps) {
  const { row, profileId, today, range, chart, open, onToggle, restoreFocus, onFocusRestored, alerts = [], onOpenAlerts, onLook, onAsk, isMarker = false, drag, order, rows, view, markers, split, now } = props
  const { t, tn, locale, formatDate } = useI18n()
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!restoreFocus || open) return
    toggle.current?.focus()
    onFocusRestored?.()
  }, [restoreFocus, open, onFocusRestored])

  const endDay = lastCompleteDay([row], today)
  const yesterday = lastCompleteDay([], today)
  const v = rangeValue(row, endDay, range)
  const tone = changeTone(v.change, row.direction)
  const shortDay = (d: string) => formatDate(new Date(`${d}T12:00:00`).getTime(), { weekday: 'short', day: 'numeric', month: 'short' })
  const lookText = formatDate(new Date(`${endDay}T12:00:00`).getTime(), { day: 'numeric', month: 'short' })
  const against =
    v.typical === undefined
      ? t('metrics.dash.noCompare')
      : range === 'yesterday'
        ? t('metrics.cell.typical', { value: formatMetricTypical(v.typical, row.kind, locale) })
        : t('metrics.cell.weekBefore', { value: formatMetricTypical(v.typical, row.kind, locale) })
  const lagged = endDay !== yesterday ? (range === 'yesterday' ? lookText : t('metrics.dash.weekEnding', { day: lookText })) : undefined
  // What a reader needs first comes first: the line is cut at the end when the cell is narrow.
  const context = [lagged, row.goal && !isMarker ? t('metrics.dash.goal', { goal: formatGoal(row.goal, row.kind, locale) }) : undefined, against].filter(Boolean).join(' · ')
  const contextTitle = [endDay !== yesterday ? shortDay(endDay) : undefined, context].filter(Boolean).join(' · ')
  const high = alerts.some((a) => a.severity === 'high')
  const alertText = tn('metrics.card.alerts', alerts.length)
  const title = row.description ? `${row.label} · ${row.description}` : row.label
  const askText = t('metrics.cell.ask', { name: row.label })
  // A read that fails keeps the stored number on screen: the cell says so without being opened.
  const read = metricRowStatus(row)
  const problem = read.error
    ? { kind: 'error' as const, text: read.error.detail ? `${t(read.error.key)}: ${read.error.detail}` : t(read.error.key) }
    : read.stale
      ? { kind: 'stale' as const, text: t(read.stale) }
      : read.warning
        ? { kind: 'warning' as const, text: t(read.warning) }
        : undefined
  const panelId = `metric-panel-${row.id}`
  const ask = onAsk ? () => onAsk(row) : undefined

  const menu = (
    <MetricCellMenu
      name={row.label}
      chart={chart}
      onChart={(c) => rememberCardChart(metricChartKey(profileId, row.id), chartToRemember(c, row.kind))}
      lookDay={lookText}
      {...(onLook ? { onLook: () => onLook(row, endDay) } : {})}
      {...(row.link ? { link: { host: linkHost(row.link), open: () => window.hub.openExternal(row.link!, profileId) } } : {})}
      {...(order ? { onMoveEarlier: () => order.onMove(-1), onMoveLater: () => order.onMove(1), canMoveEarlier: order.index > 0, canMoveLater: order.index < order.total - 1 } : {})}
    />
  )

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // Menus are portaled: React still bubbles their keys here, so only keys from inside this cell count.
    if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return
    const action = cellKeyAction(e.key, e.altKey, { open, canMoveEarlier: !!order && order.index > 0, canMoveLater: !!order && order.index < order.total - 1 })
    if (!action || e.target instanceof HTMLInputElement) return
    e.preventDefault()
    if (action === 'collapse') onToggle()
    else order?.onMove(action === 'earlier' ? -1 : 1, true)
  }

  // The cell stays in its row; its detail is the next item of the grid, across the whole row
  // (the grid packs densely, so the cells after it keep filling the row above).
  return (
    <>
    <article
      className={cn('group/cell relative flex min-w-0 flex-col gap-2 rounded-[10px] p-3 transition-colors duration-150', open ? 'bg-surface-raised' : 'hover:bg-surface-hover', drag?.dragging && 'opacity-50')}
      onKeyDown={onKeyDown}
      {...(drag ? { onDragOver: drag.onOver, onDrop: drag.onDrop } : {})}
      data-testid="metric-card"
      data-metric={row.id}
      data-open={open}
    >
      {drag?.side && <span className={cn('pointer-events-none absolute inset-y-1 z-10 w-0.5 rounded-full bg-accent', drag.side === 'before' ? 'left-0' : 'right-0')} data-testid="metric-cell-drop" data-side={drag.side} aria-hidden />}
          {drag && (
            <span
              draggable
              onDragStart={drag.onStart}
              onDragEnd={drag.onEnd}
              className="absolute -left-0.5 top-[9px] flex h-6 w-3 cursor-grab items-center justify-center text-subtle opacity-0 transition-opacity duration-150 hover:text-text focus-visible:opacity-100 group-focus-within/cell:opacity-100 group-hover/cell:opacity-100 active:cursor-grabbing"
              title={t('metrics.cell.drag', { name: row.label })}
              aria-hidden
              data-testid="metric-cell-handle"
            >
              <GripVertical className="size-3" aria-hidden />
            </span>
          )}
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            title={t('metrics.cell.expandHint', { name: row.label })}
            onClick={onToggle}
            className="flex min-w-0 flex-col gap-1.5 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            data-testid="metric-cell-toggle"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted" title={title} data-testid="metric-label">
                {row.label}
              </span>
              <SourceBadge kind={sourceKindOfType(row.type)} small />
            </span>
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="text-[26px] font-semibold leading-none tabular-nums text-text" data-testid="metric-card-yesterday">
                {formatMetricValue(v.value, row.kind, locale)}
              </span>
              <span className={cn('inline-flex items-center gap-0.5 whitespace-nowrap text-[12.5px] font-medium tabular-nums', CHANGE_CLASS[tone])} data-testid="metric-card-change" data-tone={tone}>
                {v.change && v.change.value !== 0 && (v.change.value > 0 ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />)}
                {v.change ? formatMetricChange(v.change, locale) : v.value !== undefined && '–'}
              </span>
            </span>
            <span className="block truncate text-[12px] text-subtle" title={contextTitle} data-testid="metric-cell-context">
              {context}
            </span>
            <MetricMiniChart days={cellDays(row, endDay)} kind={row.kind} chart={chart} name={row.label} />
          </button>
          <div className="flex min-w-0 items-center justify-between gap-x-2" data-testid="metric-cell-actions">
            <span className="flex min-w-0 flex-1 text-xs text-subtle [&>*]:min-w-0 [&>*]:shrink">{isMarker ? <MarkerPill text={t('metrics.dash.marker')} /> : row.status ? <StatusPill status={row.status} /> : t('metrics.status.unknown')}</span>
            {problem && (
              <span role="img" className={cn('inline-flex shrink-0 items-center', problem.kind === 'error' ? 'text-danger' : 'text-warning')} title={problem.text} aria-label={problem.text} data-testid="metric-cell-problem" data-kind={problem.kind}>
                <AlertTriangle className="size-3.5" aria-hidden />
              </span>
            )}
            <span className="ml-auto flex shrink-0 items-center gap-0.5" data-capture-hide>
              {alerts.length > 0 && (
                <button
                  type="button"
                  onClick={onOpenAlerts}
                  className={cn(
                    'mr-1 inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11.5px] font-medium tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                    high ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning',
                    onOpenAlerts ? 'hover:underline' : 'cursor-default'
                  )}
                  title={alertText}
                  aria-label={alertText}
                  data-testid="metric-card-alerts"
                >
                  <AlertTriangle className="size-3" aria-hidden />
                  {alerts.length}
                </button>
              )}
              {ask && (
                <button type="button" className={CELL_BUTTON} aria-label={askText} title={askText} onClick={ask} data-testid="metric-cell-ask">
                  <Sparkles className="size-3.5" aria-hidden />
                </button>
              )}
              {menu as ReactNode}
            </span>
          </div>
    </article>
      {open && (
        <div id={panelId} className="col-span-full min-w-0 rounded-[12px] bg-surface-raised p-4" onKeyDown={onKeyDown} data-testid="metric-cell-panel" data-metric={row.id}>
          <MetricCellDetail
            row={row}
            profileId={profileId}
            today={today}
            rows={rows}
            {...(view ? { view } : {})}
            alerts={alerts}
            {...(markers ? { markers } : {})}
            isMarker={isMarker}
            {...(split ? { split } : {})}
            {...(onLook ? { onLook: (d: string) => onLook(row, d) } : {})}
            {...(ask ? { onAsk: ask } : {})}
            onCollapse={onToggle}
            menu={menu}
            {...(now !== undefined ? { now } : {})}
          />
        </div>
      )}
    </>
  )
}
