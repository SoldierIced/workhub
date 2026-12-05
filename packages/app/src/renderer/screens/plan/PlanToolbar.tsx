import { Search, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { filterInbox, INBOX_KINDS, type InboxItem, type InboxKind } from '@workhub/core'
import { IconButton, Input, Select } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import { INBOX_KIND_LABEL } from '../../lib/planner'

export type InboxFilters = { kind: InboxKind | 'all'; area: string; text: string }
export const NO_FILTERS: InboxFilters = { kind: 'all', area: 'all', text: '' }
export const hasFilters = (f: InboxFilters) => f.kind !== 'all' || f.area !== 'all' || f.text !== ''

/** The items that pass the filters (kind, area and words in the title or detail). */
export function applyFilters(items: readonly InboxItem[], f: InboxFilters): InboxItem[] {
  return filterInbox(items, { ...f, status: 'all' })
}

/**
 * The row at the top of every Plan tab, in the same place and build: the tab's heading, how many it
 * holds and what it is, then its filters and actions at the right (secondary first, the one filled
 * button last).
 */
export function PlanToolbar({ title, count, hint, children, testId }: { title: string; count?: number; hint: string; children?: ReactNode; testId?: string }) {
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-2" data-testid={testId ?? 'plan-toolbar'}>
      <h2 className="text-md font-semibold">{title}</h2>
      <p className="mr-auto min-w-0 text-sm text-subtle">
        {count !== undefined && (
          <>
            <span className="tabular-nums">{count}</span> ·{' '}
          </>
        )}
        {hint}
      </p>
      {children}
    </div>
  )
}

/** A search field with its magnifier, as wide as the toolbar's. */
export function SearchField({ value, onChange, label }: { value: string; onChange: (text: string) => void; label: string }) {
  return (
    <div className="relative w-48">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" aria-hidden />
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} className="pl-8" />
    </div>
  )
}

/** Search, kind and area: the filters of the Inbox and Tasks tabs, in one order and one look. */
export function PlanFilters({ filters, onChange, areas }: { filters: InboxFilters; onChange: (f: InboxFilters) => void; areas: string[] }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('planner.inbox.filters')}>
      {/* First, so that showing it moves nothing: the row is aligned to the right. */}
      {hasFilters(filters) && <IconButton label={t('planner.inbox.clearFilters')} icon={<X className="size-3.5" aria-hidden />} onClick={() => onChange(NO_FILTERS)} />}
      <SearchField value={filters.text} onChange={(text) => onChange({ ...filters, text })} label={t('planner.inbox.search')} />
      <div className="w-36 shrink-0">
        <Select value={filters.kind} aria-label={t('planner.inbox.kind')} onChange={(v) => onChange({ ...filters, kind: v as InboxFilters['kind'] })} options={[{ value: 'all', label: t('planner.inbox.allKinds') }, ...INBOX_KINDS.map((k) => ({ value: k, label: t(INBOX_KIND_LABEL[k]) }))]} />
      </div>
      <div className="w-36 shrink-0">
        <Select value={filters.area} aria-label={t('planner.inbox.area')} onChange={(v) => onChange({ ...filters, area: v })} options={[{ value: 'all', label: t('planner.inbox.allAreas') }, ...areas.map((a) => ({ value: a, label: a }))]} />
      </div>
    </div>
  )
}
