import { ArrowLeft, ArrowRight, CalendarSearch, ExternalLink, MoreHorizontal } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { cn } from '../../lib/cn'
import { METRIC_CARD_CHARTS, type MetricCardChart } from '../../lib/metricsPrefs'

const CHART_KEY: Record<MetricCardChart, MessageKey> = { bars: 'metrics.cell.menu.bars', line: 'metrics.cell.menu.line', area: 'metrics.cell.menu.area' }

const ITEM =
  'flex h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 text-sm text-text outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-45 data-[highlighted]:bg-surface-hover'
const LABEL = 'px-2 pb-0.5 pt-1.5 text-[11px] font-medium text-subtle'

/** The small buttons of a cell: 24 px, quiet until hovered or focused. */
export const CELL_BUTTON =
  'inline-flex size-6 shrink-0 items-center justify-center rounded-md text-subtle transition-colors duration-150 hover:bg-surface-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-45'

export interface MetricCellMenuProps {
  /** The metric's name, for the button's label. */
  name: string
  /** The chart drawn now. */
  chart: MetricCardChart
  /** Chooses a chart (the caller stores `null` when it is the default of the metric's kind). */
  onChart: (chart: MetricCardChart) => void
  /** The day "Look into" opens, as written ("Mar 5"), and what it does. */
  lookDay: string
  onLook?: () => void
  /** The metric's link and its host, when it has one. */
  link?: { host: string; open: () => void }
  onMoveEarlier?: () => void
  onMoveLater?: () => void
  /** Moving is not offered (a table, one cell). */
  canMoveEarlier?: boolean
  canMoveLater?: boolean
  className?: string
}

/**
 * The "⋯" menu of a metric cell: the chart's type, look into the last complete day, open the
 * metric's link, and move the cell earlier or later. A Radix menu in a portal, like the app's
 * others: arrows move, Enter chooses, Escape and a click outside close it and give the focus
 * back to the button, and a scrolling ancestor never clips it.
 */
export function MetricCellMenu({ name, chart, onChart, lookDay, onLook, link, onMoveEarlier, onMoveLater, canMoveEarlier = true, canMoveLater = true, className }: MetricCellMenuProps) {
  const { t } = useI18n()
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" className={cn(CELL_BUTTON, 'data-[state=open]:bg-surface-hover data-[state=open]:text-text', className)} aria-label={t('metrics.cell.menu', { name })} title={t('metrics.cell.menu', { name })} data-testid="metric-cell-menu">
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} collisionPadding={8} className="z-50 min-w-[190px] animate-fade-in rounded-md border border-border bg-surface-raised p-1 shadow-lg" data-testid="metric-cell-menu-content">
          <DropdownMenu.Label className={LABEL}>{t('metrics.cell.menu.chart')}</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={chart} onValueChange={(v) => onChart(v as MetricCardChart)}>
            {METRIC_CARD_CHARTS.map((c) => (
              <DropdownMenu.RadioItem key={c} value={c} className={cn(ITEM, 'relative pl-7')} data-testid={`metric-cell-chart-${c}`}>
                <DropdownMenu.ItemIndicator className="absolute left-2 inline-flex size-3.5 items-center justify-center">
                  <span className="size-1.5 rounded-full bg-accent" aria-hidden />
                </DropdownMenu.ItemIndicator>
                {t(CHART_KEY[c])}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          {onLook && (
            <DropdownMenu.Item className={ITEM} onSelect={onLook} data-testid="metric-cell-look">
              <CalendarSearch className="size-3.5 text-muted" aria-hidden />
              {t('metrics.chart.lookInto', { day: lookDay })}
            </DropdownMenu.Item>
          )}
          {link && (
            <DropdownMenu.Item className={ITEM} onSelect={link.open} data-testid="metric-cell-open-link">
              <ExternalLink className="size-3.5 text-muted" aria-hidden />
              {t('metrics.views.openLink', { host: link.host })}
            </DropdownMenu.Item>
          )}
          {(onMoveEarlier || onMoveLater) && <DropdownMenu.Separator className="my-1 h-px bg-border" />}
          {onMoveEarlier && (
            <DropdownMenu.Item className={ITEM} disabled={!canMoveEarlier} onSelect={onMoveEarlier} data-testid="metric-cell-move-earlier">
              <ArrowLeft className="size-3.5 text-muted" aria-hidden />
              {t('metrics.cell.menu.earlier')}
            </DropdownMenu.Item>
          )}
          {onMoveLater && (
            <DropdownMenu.Item className={ITEM} disabled={!canMoveLater} onSelect={onMoveLater} data-testid="metric-cell-move-later">
              <ArrowRight className="size-3.5 text-muted" aria-hidden />
              {t('metrics.cell.menu.later')}
            </DropdownMenu.Item>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
