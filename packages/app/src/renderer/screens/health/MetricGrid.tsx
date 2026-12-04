import { useCallback, useLayoutEffect, useRef, useState, type DragEvent } from 'react'
import type { MetricAlert } from '@workhub/core'
import type { MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { useI18n } from '../../i18n/I18nProvider'
import { askDraftFor } from '../../lib/metricAsk'
import { droppedOrder, dropSide, movedOneStep, sameOrder, shownChart, toggledOpen, type DropSide } from '../../lib/metricCards'
import { breakdownTitle } from '../../lib/metricsInsight'
import { stackableSplits, type DashboardRange } from '../../lib/metricsDashboard'
import { metricChartKey, metricsViewKey, orderedIds } from '../../lib/metricsPrefs'
import { rememberCardOrder, rememberOpenMetric, usePrefs } from '../../lib/prefs'
import { MetricCell, type CellDrag } from './MetricCell'
import type { TrendSplit } from './TrendCard'

export interface MetricGridProps {
  /** The metrics to show, in the file's order. */
  rows: readonly MetricRow[]
  /** Every metric of the file, for "What else moved" and the causes. */
  allRows: readonly MetricRow[]
  profileId: string
  /** The view shown; none for "All metrics". */
  view?: MetricViewInfo
  /** The day the cells speak of as today. */
  today: string
  range: DashboardRange
  alertsOf?: (id: string) => readonly MetricAlert[]
  onOpenAlerts?: () => void
  onLook?: (row: MetricRow, day: string) => void
  /** Opens a chat with this draft in its composer; without it the cells offer no "Ask Claude". */
  onInvestigate?: (draft: string) => void
  /** Days with a marker of the view, and the ids of its marker metrics. */
  markers?: ReadonlyMap<string, readonly string[]>
  markerIds?: ReadonlySet<string>
  /** A split per day to draw under a metric's trend, when it is not the metric's own first one. */
  splitFor?: (row: MetricRow) => TrendSplit | undefined
  /** A picture of the section is being taken: an open cell collapses. */
  capturing?: boolean
  now?: number
}

/**
 * The metric cells of a view, in the order the person chose (the file's order until then). One cell
 * is open at a time and spans the row. A cell moves by dragging its handle, with Alt + the arrow
 * keys, or from its menu; each move is announced and remembered.
 */
export function MetricGrid({ rows, allRows, profileId, view, today, range, alertsOf, onOpenAlerts, onLook, onInvestigate, markers, markerIds, splitFor, capturing = false, now }: MetricGridProps) {
  const { t, locale } = useI18n()
  const prefs = usePrefs()
  const key = metricsViewKey(profileId, view?.id)
  const byId = new Map(rows.map((r) => [r.id, r]))
  const ids = orderedIds(
    rows.map((r) => r.id),
    prefs.metricsCardOrder[key]
  )
  // The open cell is remembered per view: coming back to the view shows it as it was left. The
  // picture of the view shows every cell closed; what was open comes back after it.
  const opened = Object.hasOwn(prefs.metricsOpen, key) ? prefs.metricsOpen[key]! : null
  const setOpened = (id: string | null): void => rememberOpenMetric(key, id)
  const open = !capturing && opened !== null && byId.has(opened) ? opened : null
  const [restore, setRestore] = useState<string | null>(null)
  const [announce, setAnnounce] = useState('')
  const [dragId, setDragId] = useState<string | null>(null)
  const [over, setOver] = useState<{ id: string; side: DropSide } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const refocus = useRef<string | null>(null)

  // A cell that moved with the keyboard keeps the focus: the browser drops it when the node is moved.
  useLayoutEffect(() => {
    const id = refocus.current
    if (id === null) return
    refocus.current = null
    const cell = [...(root.current?.querySelectorAll<HTMLElement>('[data-testid="metric-card"]') ?? [])].find((c) => c.dataset.metric === id)
    cell?.querySelector<HTMLElement>('[data-testid="metric-cell-toggle"]')?.focus()
  })

  const move = (id: string, step: -1 | 1, keyboard: boolean) => {
    const result = movedOneStep(ids, id, step)
    if (result.position === undefined) return
    if (keyboard) refocus.current = id
    rememberCardOrder(key, result.ids)
    setAnnounce(t('metrics.cell.moved', { name: byId.get(id)?.label ?? id, position: result.position, total: ids.length }))
  }
  const clearDrag = useCallback(() => {
    setDragId(null)
    setOver(null)
  }, [])
  const dragOf = (id: string): CellDrag => ({
    dragging: dragId === id,
    side: over?.id === id ? over.side : null,
    onStart: (e: DragEvent<HTMLElement>) => {
      const cell = e.currentTarget.closest<HTMLElement>('[data-testid="metric-card"]')
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('text/plain', id)
      if (cell) e.dataTransfer.setDragImage(cell, 16, 16)
      // Changing the page inside dragstart can cancel the drag in some browsers.
      setTimeout(() => setDragId(id), 0)
    },
    onEnd: clearDrag,
    onOver: (e) => {
      if (dragId === null) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      if (id === dragId) return over === null || setOver(null)
      const box = e.currentTarget.getBoundingClientRect()
      const side = dropSide(e.clientX - box.left, box.width)
      if (over?.id !== id || over.side !== side) setOver({ id, side })
    },
    onDrop: (e) => {
      if (dragId === null) return
      e.preventDefault()
      const box = e.currentTarget.getBoundingClientRect()
      const next = droppedOrder(ids, dragId, id, dropSide(e.clientX - box.left, box.width))
      if (!sameOrder(next, ids)) {
        rememberCardOrder(key, next)
        setAnnounce(t('metrics.cell.moved', { name: byId.get(dragId)?.label ?? dragId, position: next.indexOf(dragId) + 1, total: next.length }))
      }
      clearDrag()
    }
  })
  const toggle = (id: string) => {
    const next = toggledOpen(open, id)
    setOpened(next)
    if (next === null) setRestore(id)
  }
  const viewPick = view ? { metrics: view.metrics, funnel: view.funnel, markers: view.markers } : undefined
  const split = (row: MetricRow): TrendSplit | undefined => {
    const own = splitFor?.(row)
    if (own) return own
    const by = stackableSplits(row)[0]
    if (!by) return undefined
    const title = breakdownTitle(by)
    return { metric: row.id, metricLabel: row.label, by, split: t(title.key, title.params) }
  }
  return (
    <div className="min-w-0">
      <div
        ref={root}
        role="group"
        aria-label={t('metrics.cell.section')}
        className="grid min-w-0 gap-x-4 gap-y-2 [grid-auto-flow:row_dense] [grid-template-columns:repeat(auto-fill,minmax(220px,1fr))]"
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}
        data-testid="metrics-cards"
      >
        {ids.map((id, index) => {
          const row = byId.get(id)!
          const alerts = alertsOf?.(id) ?? []
          return (
            <MetricCell
              key={id}
              row={row}
              profileId={profileId}
              today={today}
              range={range}
              chart={shownChart(prefs.metricsCardChart[metricChartKey(profileId, id)], row.kind)}
              open={open === id}
              onToggle={() => toggle(id)}
              restoreFocus={restore === id}
              onFocusRestored={() => setRestore(null)}
              alerts={alerts}
              {...(onOpenAlerts ? { onOpenAlerts } : {})}
              {...(onLook ? { onLook } : {})}
              {...(onInvestigate ? { onAsk: (r: MetricRow) => onInvestigate(askDraftFor({ locale, row: r, rows: allRows, ...(viewPick ? { view: viewPick } : {}), alerts: alerts.length, today })) } : {})}
              isMarker={markerIds?.has(id) ?? false}
              drag={dragOf(id)}
              order={{ index, total: ids.length, onMove: (step, keyboard = false) => move(id, step, keyboard) }}
              rows={allRows}
              {...(viewPick ? { view: viewPick } : {})}
              {...(markers && markers.size > 0 ? { markers } : {})}
              {...(open === id ? { split: split(row) } : {})}
              {...(now !== undefined ? { now } : {})}
            />
          )
        })}
      </div>
      <p className="sr-only" role="status" aria-live="polite" data-testid="metrics-announce">
        {announce}
      </p>
    </div>
  )
}
