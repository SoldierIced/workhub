import { Check, ChevronDown, Search } from 'lucide-react'
import { Select as RSelect } from 'radix-ui'
import { PULL_REQUEST_FILTERS, type PullRequestFilter } from '@workhub/core'
import { Input } from '../../components/atoms'
import { SegmentedControl } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'

/** What the list shows: the open pull requests (in one of core's four scopes) or the merged ones with their statistics. */
export type PrListMode = 'open' | 'merged'

export interface ModeSwitchProps {
  mode: PrListMode
  onChange: (mode: PrListMode) => void
  /** Every open pull request (mine and the ones waiting for me); null while the lists load. */
  openCount: number | null
  /** The merged ones of the period; null until Merged was read once. */
  mergedCount: number | null
}

/** "Open N | Merged N": two slots that share the column, so a count arriving never moves either. */
export function ModeSwitch({ mode, onChange, openCount, mergedCount }: ModeSwitchProps) {
  const { t } = useI18n()
  return (
    <SegmentedControl<PrListMode>
      label={t('pr.modeLabel')}
      value={mode}
      onChange={onChange}
      fill
      testId="pr-mode"
      options={[
        { value: 'open', label: t('pr.mode.open'), count: openCount, testId: 'pr-mode-open' },
        { value: 'merged', label: t('pr.filter.merged'), count: mergedCount, testId: 'pr-mode-merged' }
      ]}
    />
  )
}

export interface ScopeSelectProps {
  value: PullRequestFilter
  onChange: (value: PullRequestFilter) => void
  /** How many pull requests each scope holds; absent while the lists load. */
  counts?: Partial<Record<PullRequestFilter, number>>
}

const COUNT = 'shrink-0 text-xs tabular-nums text-subtle'

/**
 * Which open pull requests the list shows (To review, Mine, Stale, All), with the count of each,
 * in the closed select too. Fixed width: the language or a count never moves the search beside it.
 * The `Select` atom has no count, hence this one on the same Radix select and the atom's look.
 */
export function ScopeSelect({ value, onChange, counts }: ScopeSelectProps) {
  const { t } = useI18n()
  return (
    <RSelect.Root value={value} onValueChange={(v) => onChange(v as PullRequestFilter)}>
      <RSelect.Trigger
        aria-label={t('pr.scopeLabel')}
        data-testid="pr-scope"
        className={cn(
          'inline-flex h-8 w-37 shrink-0 items-center justify-between gap-2 rounded-md border border-border bg-surface px-2.5 text-left text-base text-text shadow-sm',
          'transition-colors duration-150 hover:border-border-strong data-[state=open]:border-accent',
          'focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/25'
        )}
      >
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate">
            <RSelect.Value>{t(`pr.filter.${value}`)}</RSelect.Value>
          </span>
          {counts?.[value] !== undefined && <span className={COUNT}>{counts[value]}</span>}
        </span>
        <RSelect.Icon>
          <ChevronDown className="size-3.5 text-muted" aria-hidden />
        </RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content
          position="popper"
          align="start"
          sideOffset={4}
          className="z-50 max-h-[var(--radix-select-content-available-height)] min-w-52 animate-fade-in overflow-hidden rounded-md border border-border bg-surface-raised p-1 shadow-lg"
        >
          <RSelect.Viewport>
            {PULL_REQUEST_FILTERS.map((f) => (
              <RSelect.Item
                key={f}
                value={f}
                data-testid={`pr-scope-${f}`}
                className="relative flex h-7 cursor-default select-none items-center gap-2 rounded-sm pr-2 pl-7 text-base text-text outline-none data-[highlighted]:bg-accent-soft"
              >
                <RSelect.ItemIndicator className="absolute left-2 inline-flex">
                  <Check className="size-3.5 text-accent" aria-hidden />
                </RSelect.ItemIndicator>
                <RSelect.ItemText>{t(`pr.filter.${f}`)}</RSelect.ItemText>
                {counts?.[f] !== undefined && <span className={cn(COUNT, 'ml-auto pl-6')}>{counts[f]}</span>}
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  )
}

export interface SearchRowProps extends ScopeSelectProps {
  mode: PrListMode
  query: string
  onQuery: (query: string) => void
}

/**
 * The row under the modes: the scope select and the search for the open ones; in Merged the search
 * alone takes the row. Same height in both, so nothing under it moves when the mode changes.
 */
export function SearchRow({ mode, query, onQuery, ...scope }: SearchRowProps) {
  const { t } = useI18n()
  // The placeholder stays short to fit beside the select at 1024 px; the field's name says what it searches.
  const label = mode === 'merged' ? t('pr.merged.search') : t('pr.search')
  return (
    <div className="flex items-center gap-2" data-testid="pr-search-row">
      {mode === 'open' && <ScopeSelect {...scope} />}
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-subtle" aria-hidden />
        <Input type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder={t('pr.searchShort')} aria-label={label} className="pl-8" />
      </div>
    </div>
  )
}
