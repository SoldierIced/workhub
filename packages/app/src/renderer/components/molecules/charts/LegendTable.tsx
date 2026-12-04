import { cn } from '../../../lib/cn'

export interface LegendRow {
  key: string
  color: string
  label: string
  value: string
  pct?: string
}

/** A legend as a small table: a swatch, the name, the value and the share, numbers aligned. */
export function LegendTable({ rows, label, className, testId = 'chart-legend', onHover }: { rows: readonly LegendRow[]; label: string; className?: string; testId?: string; onHover?: (key: string | null) => void }) {
  return (
    <table className={cn('min-w-0 border-separate border-spacing-y-1 text-[12.5px]', className ?? 'w-full')} aria-label={label} data-testid={testId}>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} onMouseEnter={onHover && (() => onHover(r.key))} onMouseLeave={onHover && (() => onHover(null))}>
            <td className="w-4 pr-1 align-middle">
              <Swatch color={r.color} />
            </td>
            <td className="min-w-0 pr-3 text-text">
              <span className="line-clamp-2 break-words">{r.label}</span>
            </td>
            <td className="whitespace-nowrap pr-2 text-right font-semibold tabular-nums text-text">{r.value}</td>
            <td className="w-12 whitespace-nowrap text-right tabular-nums text-muted">{r.pct ?? ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** The key of a series: a rounded square for bars and areas, a short stroke for lines. */
export function Swatch({ color, shape = 'box', className }: { color: string; shape?: 'box' | 'line' | 'dot'; className?: string }) {
  if (shape === 'line') return <span className={cn('inline-block h-0.5 w-3.5 shrink-0 rounded-full', className)} style={{ background: color }} aria-hidden />
  return <span className={cn('inline-block size-2.5 shrink-0', shape === 'dot' ? 'rounded-full' : 'rounded-[3px]', className)} style={{ background: color }} aria-hidden />
}
