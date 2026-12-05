import { Sparkles } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'
import type { MetricAlert } from '@workhub/core'
import type { MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { Button, Tooltip } from '../../components/atoms'
import { SideSheet, SideSheetPanel, type SideSheetProps } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { chartToRemember } from '../../lib/metricCards'
import { lastCompleteDay, sourceKindOfType } from '../../lib/metricsDashboard'
import { metricChartKey, type MetricCardChart } from '../../lib/metricsPrefs'
import { linkHost } from '../../lib/metricsViews'
import { DEFAULT_PREFS, rememberCardChart, SIZE_RANGES } from '../../lib/prefs'
import { MarkerPill, StatusPill } from './chartKit'
import { SourceBadge } from './DashboardParts'
import { MetricLabel } from './MetricCard'
import { MetricCellDetail } from './MetricCellDetail'
import { MetricCellMenu } from './MetricCellMenu'
import type { TrendSplit } from './TrendCard'

export interface MetricSheetProps {
  row: MetricRow
  profileId: string
  /** The day the cells speak of as today. */
  today: string
  /** Every metric of the file, for "What else moved" and the causes. */
  rows: readonly MetricRow[]
  view?: Pick<MetricViewInfo, 'metrics' | 'funnel' | 'markers'>
  alerts?: readonly MetricAlert[]
  markers?: ReadonlyMap<string, readonly string[]>
  isMarker?: boolean
  split?: TrendSplit
  /** The chart the metric's card draws (the menu offers the others). */
  chart: MetricCardChart
  /** Looks into a day of the metric (the day dialog, over the sheet). */
  onLook?: (day: string) => void
  /** Leaves a draft about the metric in a new chat. */
  onAsk?: () => void
  /** The id of the detail, which the card's button controls. */
  panelId: string
  /** The sheet's width (`prefs.metricSheetWidth`) and how to keep a new one. */
  width: number
  onWidth: (width: number) => void
  onClose: () => void
  /** The sheet was opened with the keyboard: move the focus to its heading (then `onFocused`). */
  focusOnOpen?: boolean
  onFocused?: () => void
  now?: number
}

const [MIN, MAX] = SIZE_RANGES.metricSheetWidth

/**
 * The parts of the sheet: the metric's name (with its pencil and link), status and source as the
 * title; "Ask Claude" and the "⋯" menu as its actions; the metric's detail as the body.
 */
function useSheetParts({ row, profileId, today, rows, view, alerts = [], markers, isMarker = false, split, chart, onLook, onAsk, panelId, width, onWidth, onClose, now }: MetricSheetProps, heading?: RefObject<HTMLHeadingElement | null>): SideSheetProps {
  const { t, formatDate } = useI18n()
  const endDay = lastCompleteDay([row], today)
  const lookDay = formatDate(new Date(`${endDay}T12:00:00`).getTime(), { day: 'numeric', month: 'short' })
  return {
    label: t('metrics.sheet.label', { name: row.label }),
    title: (
      <>
        {/* The name wins the room: it keeps its width (cut only past the whole title), and the pills
            that do not fit after it wrap onto a hidden second line, so they drop out whole. */}
        <MetricLabel row={row} profileId={profileId} as="h2" className="max-w-full shrink-0 text-lg" labelClassName="font-semibold" {...(heading ? { nameRef: heading } : {})} />
        <span className="flex h-6 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 gap-y-3 overflow-hidden" data-testid="metric-sheet-pills">
          {isMarker ? <MarkerPill text={t('metrics.dash.marker')} /> : row.status ? <StatusPill status={row.status} /> : null}
          <SourceBadge kind={sourceKindOfType(row.type)} />
        </span>
      </>
    ),
    actions: (
      <>
        {onAsk && (
          <Tooltip content={t('metrics.cell.askHint')} className="max-w-xs">
            <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" aria-hidden />} onClick={onAsk} data-testid="metric-sheet-ask">
              {t('metrics.cell.askClaude')}
            </Button>
          </Tooltip>
        )}
        <MetricCellMenu
          name={row.label}
          chart={chart}
          onChart={(c) => rememberCardChart(metricChartKey(profileId, row.id), chartToRemember(c, row.kind))}
          lookDay={lookDay}
          {...(onLook ? { onLook: () => onLook(endDay) } : {})}
          {...(row.link ? { link: { host: linkHost(row.link), open: () => window.hub.openExternal(row.link!, profileId) } } : {})}
        />
      </>
    ),
    children: (
      <MetricCellDetail
        id={panelId}
        row={row}
        profileId={profileId}
        today={today}
        rows={rows}
        {...(view ? { view } : {})}
        alerts={alerts}
        {...(markers ? { markers } : {})}
        isMarker={isMarker}
        {...(split ? { split } : {})}
        {...(onLook ? { onLook } : {})}
        {...(now !== undefined ? { now } : {})}
      />
    ),
    width,
    onWidth,
    min: MIN,
    max: MAX,
    defaultWidth: DEFAULT_PREFS.metricSheetWidth,
    onClose,
    testId: 'metric-sheet'
  }
}

/**
 * One metric in the side sheet at the right (q07 B): what an open card showed under it, in one
 * column, over the page so nothing moves. Another card swaps its content; Escape, the close
 * button or a second click on the card closes it; its edge and the widen button change its width.
 */
export function MetricSheet(props: MetricSheetProps) {
  const { focusOnOpen = false, onFocused, row } = props
  const heading = useRef<HTMLHeadingElement>(null)
  const done = useRef(onFocused)
  done.current = onFocused
  useEffect(() => {
    if (!focusOnOpen) return
    heading.current?.focus()
    done.current?.()
  }, [focusOnOpen, row.id])
  return <SideSheet {...useSheetParts(props, heading)} />
}

/** The sheet rendered in place at `top`, without the portal: for tests. */
export function MetricSheetPanel(props: MetricSheetProps & { top: number }) {
  return <SideSheetPanel {...useSheetParts(props)} top={props.top} />
}
