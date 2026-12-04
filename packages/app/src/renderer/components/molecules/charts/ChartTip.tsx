import { useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface TipRow {
  value: string
  label?: string
  /** The mark's color, shown as a short line key. */
  color?: string
}

export interface TipContent {
  title: string
  rows: TipRow[]
  /** A quieter line under the rows (a hint, a full path). */
  note?: string
}

export interface TipBindOptions {
  /** Makes the mark a tab stop (default). Off for a mark that is already focusable, or one of a roving set. */
  focusable?: boolean
  /** Names the mark with the tip's text (default). Off when the element has its own name. */
  label?: boolean
}

interface TipState {
  content: TipContent
  x: number
  y: number
}

export interface ChartTipApi {
  /** The tooltip, to render once inside the chart (it portals to the body). */
  tip: ReactNode
  /** Hover and focus handlers for a mark: value first, then its name. */
  bind: (content: TipContent, opts?: TipBindOptions) => Record<string, unknown>
  /** Shows the tip at a point of the window (a crosshair that snaps to the nearest day). */
  show: (content: TipContent, x: number, y: number) => void
  hide: () => void
}

/** The accessible name of a tip: its title and rows in reading order. */
export function tipLabel(content: TipContent): string {
  return [...(content.title ? [content.title] : []), ...content.rows.map((r) => (r.label ? `${r.value} ${r.label}` : r.value)), ...(content.note ? [content.note] : [])].join(', ')
}

/**
 * One dark tooltip for a chart: `bind(content)` gives a mark its hover and focus handlers. It follows
 * the pointer, sits over a mark that has the keyboard focus, and stays inside the window.
 */
export function useChartTip(): ChartTipApi {
  const [state, setState] = useState<TipState | null>(null)
  const bind = (content: TipContent, opts: TipBindOptions = {}) => ({
    ...(opts.focusable === false ? {} : { tabIndex: 0 }),
    ...(opts.label === false ? {} : { 'aria-label': tipLabel(content) }),
    onPointerMove: (e: PointerEvent) => setState({ content, x: e.clientX, y: e.clientY }),
    onPointerLeave: () => setState(null),
    onFocus: (e: FocusEvent<Element>) => {
      const box = e.currentTarget.getBoundingClientRect()
      setState({ content, x: box.left + box.width / 2, y: box.top })
    },
    onBlur: () => setState(null)
  })
  const tip = state && typeof document !== 'undefined' ? createPortal(<ChartTip {...state} />, document.body) : null
  return { tip, bind, show: (content, x, y) => setState({ content, x, y }), hide: () => setState(null) }
}

/** The tooltip's card: the title muted, each value strong with its line key and name, the note last. */
export function ChartTipCard({ content }: { content: TipContent }) {
  return (
    <>
      {content.title && (
        <p className="mb-0.5 font-medium" style={{ color: 'var(--wh-chart-tip-muted)' }}>
          {content.title}
        </p>
      )}
      {content.rows.map((r, i) => (
        <p key={i} className="flex items-center gap-1.5 whitespace-nowrap tabular-nums">
          {r.color && <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden />}
          <span className="font-semibold">{r.value}</span>
          {r.label && <span className="min-w-0 truncate" style={{ color: 'var(--wh-chart-tip-muted)' }}>{r.label}</span>}
        </p>
      ))}
      {content.note && (
        <p className="mt-0.5 break-words" style={{ color: 'var(--wh-chart-tip-muted)' }}>
          {content.note}
        </p>
      )}
    </>
  )
}

function ChartTip({ content, x, y }: TipState) {
  // Kept inside the window: flipped to the left of the pointer near the right edge, below it near the top.
  const right = typeof window !== 'undefined' && x > window.innerWidth - 240
  const below = y < 90
  return (
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[60] max-w-[300px] rounded-[9px] px-2.5 py-2 text-[12px] leading-snug shadow-lg"
      style={{ left: right ? undefined : x + 14, right: right ? (typeof window !== 'undefined' ? window.innerWidth - x + 14 : undefined) : undefined, top: below ? y + 18 : y - 12, transform: below ? undefined : 'translateY(-100%)', background: 'var(--wh-chart-tip)', color: 'var(--wh-chart-tip-text)' }}
      data-testid="chart-tip"
    >
      <ChartTipCard content={content} />
    </div>
  )
}
