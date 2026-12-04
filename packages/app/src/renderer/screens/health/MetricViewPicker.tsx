import { Check, ChevronDown, Layers, Search, Star } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useRef, useState, type KeyboardEvent } from 'react'
import type { MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { Pill } from '../../components/molecules/charts'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { groupMetricViews, splitViewFavorites, viewStatusCounts } from '../../lib/metricsViews'

/** From this many views the menu has a search box. */
export const VIEW_SEARCH_FROM = 7
/** How many favorite views sit beside the picker as quick chips; the rest fold into "+N". */
export const VIEW_CHIPS_MAX = 4

const HEADING = 'px-2 pb-0.5 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted'

export interface MetricViewPickerProps {
  views: readonly MetricViewInfo[]
  /** Every metric of the file: each row's lights come from their stored days. */
  rows: readonly MetricRow[]
  /** The starred views (ids). */
  favorites: readonly string[]
  onFavorite?: (id: string) => void
  /** The opened view's id; null for All metrics. */
  opened: string | null
  /** `null` is All metrics. */
  onOpen: (id: string | null) => void
  metricCount: number
}

/** The favorites to show as chips: at most `max`, in the order they were starred, the open one always among them. */
export function quickChips<T extends { id: string }>(favorites: readonly T[], opened: string | null, max = VIEW_CHIPS_MAX): { shown: T[]; hidden: number } {
  let shown = favorites.slice(0, max)
  const active = favorites.find((v) => v.id === opened)
  if (active && !shown.includes(active)) shown = [...shown.slice(0, Math.max(0, max - 1)), active]
  return { shown, hidden: favorites.length - shown.length }
}

/**
 * The view choice above the dashboard: one button with the current view that opens a menu (search with
 * many views, All metrics, Favorites, then the groups, the ungrouped last as Other; a star and the
 * lights of each view), and the starred views as quick chips beside it, "+N" for the ones that do not fit.
 */
export function MetricViewPicker({ views, rows, favorites, onFavorite, opened, onOpen, metricCount }: MetricViewPickerProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const panel = useRef<HTMLDivElement>(null)
  const current = views.find((v) => v.id === opened)
  const favoriteViews = favorites.flatMap((id) => views.find((v) => v.id === id) ?? [])
  const { shown, hidden } = quickChips(favoriteViews, opened)
  const choose = (id: string | null) => {
    onOpen(id)
    setOpen(false)
  }
  const change = (next: boolean) => {
    setOpen(next)
    if (!next) setQuery('')
  }
  // Arrows move the focus through the search box and the rows (the stars stay on Tab); Enter and Space press the focused one.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? [])]
    if (items.length === 0) return
    e.preventDefault()
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? Math.min(items.length - 1, at + 1) : Math.max(0, at - 1)
    items[next]?.focus()
  }
  const chip = 'inline-flex h-7 max-w-[180px] items-center gap-1 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40'
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="metric-view-picker">
      <Popover.Root open={open} onOpenChange={change}>
        <Popover.Trigger
          aria-label={t('metrics.views.pick')}
          className="inline-flex h-8 max-w-full items-center gap-2 rounded-md border border-border bg-surface px-2.5 text-sm shadow-sm transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 data-[state=open]:bg-surface-hover"
          data-testid="metric-view-trigger"
        >
          <Layers className="size-3.5 shrink-0 text-muted" aria-hidden />
          <span className="truncate font-medium">{current ? current.label : t('metrics.views.all')}</span>
          {current?.group && <span className="truncate text-xs text-muted">{current.group}</span>}
          <ChevronDown className="size-3.5 shrink-0 text-muted" aria-hidden />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            ref={panel}
            align="start"
            sideOffset={6}
            collisionPadding={8}
            aria-label={t('metrics.views.list')}
            onKeyDown={onKeyDown}
            style={{ width: 'min(380px, calc(100vw - 16px))' }}
            className="z-50 flex max-h-[min(480px,var(--radix-popover-content-available-height))] animate-fade-in flex-col overflow-y-auto rounded-lg border border-border-strong bg-surface-raised p-1.5 text-base shadow-lg focus-visible:outline-none"
            data-testid="metric-view-menu"
          >
            <MetricViewMenu views={views} rows={rows} favorites={favorites} onFavorite={onFavorite} opened={opened} metricCount={metricCount} query={query} onQuery={setQuery} onChoose={choose} />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {shown.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label={t('metrics.views.favorites')} data-testid="metric-view-chips">
          {shown.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={opened === v.id}
              title={v.label}
              onClick={() => onOpen(v.id)}
              className={cn(chip, opened === v.id ? 'border-accent bg-accent-soft text-text' : 'border-border-strong text-muted hover:text-text')}
              data-testid="metric-view-chip"
              data-view={v.id}
            >
              <Star className="size-3 shrink-0 fill-current text-warning" aria-hidden />
              <span className="truncate">{v.label}</span>
            </button>
          ))}
          {hidden > 0 && (
            <button type="button" onClick={() => setOpen(true)} aria-label={t('metrics.views.moreLabel', { count: hidden })} title={t('metrics.views.moreLabel', { count: hidden })} className={cn(chip, 'border-border-strong text-muted hover:text-text')} data-testid="metric-view-more">
              +{hidden}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export interface MetricViewMenuProps extends Omit<MetricViewPickerProps, 'onOpen'> {
  query: string
  onQuery: (query: string) => void
  /** `null` is All metrics. */
  onChoose: (id: string | null) => void
}

/** What the picker's menu holds: the search box (with many views), All metrics, Favorites and the groups. */
export function MetricViewMenu({ views, rows, favorites, onFavorite, opened, metricCount, query, onQuery, onChoose }: MetricViewMenuProps) {
  const { t, tn } = useI18n()
  const searchable = views.length >= VIEW_SEARCH_FROM
  const matching = groupMetricViews(views, searchable ? query : '').flatMap((g) => g.views)
  const { starred, rest } = splitViewFavorites(matching, favorites)
  const groups = groupMetricViews(rest)
  const row = (v: MetricViewInfo) => {
    const counts = viewStatusCounts(v, rows)
    const isFavorite = favorites.includes(v.id)
    const starLabel = t(isFavorite ? 'metrics.views.unstar' : 'metrics.views.star', { name: v.label })
    const lights = [
      ['good', 'good', 'metrics.views.card.good'],
      ['watch', 'warning', 'metrics.views.card.watch'],
      ['bad', 'danger', 'metrics.views.card.bad'],
      ['unknown', 'neutral', 'metrics.views.card.unknown']
    ] as const
    return (
      <li key={v.id} className="flex items-center gap-1" data-testid="metric-view-row" data-view={v.id}>
        {onFavorite && (
          <button
            type="button"
            aria-pressed={isFavorite}
            aria-label={starLabel}
            title={starLabel}
            onClick={() => onFavorite(v.id)}
            className={cn('inline-flex size-6 shrink-0 items-center justify-center rounded-sm hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40', isFavorite ? 'text-warning' : 'text-subtle')}
            data-testid="metric-view-star"
          >
            <Star className={cn('size-3.5', isFavorite && 'fill-current')} aria-hidden />
          </button>
        )}
        <button
          type="button"
          data-nav
          aria-current={opened === v.id ? 'true' : undefined}
          onClick={() => onChoose(v.id)}
          className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none', opened === v.id && 'bg-accent-soft')}
        >
          <span className="min-w-0 flex-1 truncate">{v.label}</span>
          <span className="flex shrink-0 items-center gap-1">
            {lights.map(([key, tone, msg]) => counts[key] > 0 && (
              <Pill key={key} tone={tone} title={t(msg, { count: counts[key] })} className="min-h-0 px-1.5 py-0 text-[11px]" testId={`metric-view-count-${key}`}>
                {counts[key]}
              </Pill>
            ))}
          </span>
          {opened === v.id && <Check className="size-3.5 shrink-0 text-accent" aria-hidden />}
        </button>
      </li>
    )
  }
  return (
    <>
    {searchable && (
      <div className="relative mb-1">
        <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
        <input
          data-nav
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={t('metrics.views.search')}
          aria-label={t('metrics.views.search')}
          className="h-8 w-full rounded-md border border-border bg-surface pl-7 pr-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          data-testid="metric-view-search"
        />
      </div>
    )}
    <ul data-testid="metric-view-all">
      <li className="flex items-center gap-1">
        <span className="size-6 shrink-0" aria-hidden />
        <button
          type="button"
          data-nav
          aria-current={opened === null ? 'true' : undefined}
          onClick={() => onChoose(null)}
          className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none', opened === null && 'bg-accent-soft')}
        >
          <span className="min-w-0 flex-1 truncate font-medium">{t('metrics.views.all')}</span>
          <span className="shrink-0 text-xs tabular-nums text-muted">{tn('metrics.panel.count', metricCount)}</span>
          {opened === null && <Check className="size-3.5 shrink-0 text-accent" aria-hidden />}
        </button>
      </li>
    </ul>
    {matching.length === 0 && (
      <p className="px-2 py-2 text-xs text-muted" role="status" data-testid="metric-view-no-match">
        {t('metrics.views.noMatch')}
      </p>
    )}
    {starred.length > 0 && (
      <section data-testid="metric-view-favorites">
        <h3 className={HEADING}>{t('metrics.views.favorites')}</h3>
        <ul>{starred.map(row)}</ul>
      </section>
    )}
    {groups.map((g) => (
      <section key={g.name ?? ''} data-testid="metric-view-group-section">
        <h3 className={HEADING}>{g.name ?? t('metrics.views.ungrouped')}</h3>
        <ul>{g.views.map(row)}</ul>
      </section>
    ))}
    </>
  )
}
