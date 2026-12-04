import type { MetricRow, MetricsView, MetricViewInfo, PersonLookupSource } from '@shared/metrics-api'
import type { MessageKey } from '../i18n/translate'
import { METRIC_ERROR_KEY } from './metricsUi'

/** The view of the file chosen by id; none (all metrics) when the id is absent or the file no longer has it. */
export function pickMetricView(views: readonly MetricViewInfo[] | undefined, id: string | undefined): MetricViewInfo | undefined {
  return id === undefined ? undefined : views?.find((v) => v.id === id)
}

/** The metrics a view shows, in the view's order; every metric when no view is chosen. An id the file no longer has is skipped. */
export function metricsOfView(metrics: readonly MetricRow[], view: Pick<MetricViewInfo, 'metrics'> | undefined): MetricRow[] {
  if (!view) return [...metrics]
  const byId = new Map(metrics.map((m) => [m.id, m]))
  return view.metrics.flatMap((id) => byId.get(id) ?? [])
}

/** The host of a link, for "Open in <host>"; the link itself when it is not a URL. */
export function linkHost(link: string): string {
  try {
    return new URL(link).host || link
  } catch {
    return link
  }
}

/** A small tag a metric card or row carries for the kind of query it runs; none for the ordinary ones. */
export function metricTypeTag(row: Pick<MetricRow, 'type'>): MessageKey | null {
  return row.type === 'mixpanel.report' ? 'metrics.tag.report' : null
}

/** The note on a person lookup source whose id comes from Mixpanel: where the id was found, or why there was none. Never the id itself. */
export function personIdNote(source: Pick<PersonLookupSource, 'idFound' | 'noId'>): { key: MessageKey; params: Record<string, string> } | null {
  if (source.idFound) {
    const { property } = source.idFound
    return source.idFound.from === 'profile'
      ? { key: 'metrics.people.idFromProfile', params: { property } }
      : { key: 'metrics.people.idFromEvent', params: { property, event: source.idFound.event } }
  }
  if (source.noId) {
    const { property, reason } = source.noId
    const key = reason === 'missing' ? 'metrics.people.noId.missing' : reason === 'profileUnread' ? 'metrics.people.noId.profileUnread' : 'metrics.people.noId.unread'
    return { key, params: { property } }
  }
  return null
}

/** The part of a metrics view a screen needs to show its views. */
export const hasViews = (view: Pick<MetricsView, 'views'>): boolean => (view.views?.length ?? 0) > 0

/**
 * The per-source id notes of a lookup folded into one short line: which sources were asked by an id
 * taken from Mixpanel, or with the id as typed. Nothing when no source has a note, and nothing when
 * the lookup found events (the notes then only explain what worked).
 */
export function idNotesLine(sources: readonly Pick<PersonLookupSource, 'label' | 'idFound' | 'noId'>[], foundEvents: boolean): { key: MessageKey; params: Record<string, string> } | null {
  if (foundEvents) return null
  const fromMixpanel = sources.filter((s) => s.idFound).map((s) => s.label)
  const asTyped = sources.filter((s) => s.noId).map((s) => s.label)
  if (fromMixpanel.length === 0 && asTyped.length === 0) return null
  if (fromMixpanel.length > 0 && asTyped.length > 0) return { key: 'metrics.people.idLine.both', params: { found: fromMixpanel.join(', '), typed: asTyped.join(', ') } }
  if (fromMixpanel.length > 0) return { key: 'metrics.people.idLine.found', params: { sources: fromMixpanel.join(', ') } }
  return { key: 'metrics.people.idLine.typed', params: { sources: asTyped.join(', '), property: sources.find((s) => s.noId)!.noId!.property } }
}

/** An event's properties as the user reads them: each field by its label when the source gives one, in the source's order. */
export function labelledFields(properties: Readonly<Record<string, string>> | undefined, fieldLabels: Readonly<Record<string, string>> | undefined): { key: string; label: string; value: string }[] {
  return Object.entries(properties ?? {}).map(([key, value]) => ({ key, label: fieldLabels && Object.hasOwn(fieldLabels, key) ? fieldLabels[key]! : key, value }))
}

/**
 * What a source chip says besides its count: the source's problem in words (the translated error
 * with the source's own message, the spent budget) or, for Mixpanel signed in, that a person's
 * events come as counts per hour. Null when there is nothing to say.
 */
export function sourceNote(source: Pick<PersonLookupSource, 'error' | 'stale' | 'signIn' | 'kind' | 'provider'>): { key: MessageKey; detail?: string; tone: 'danger' | 'warning' | 'info' } | null {
  if (source.error) return { key: METRIC_ERROR_KEY[source.error.code] ?? METRIC_ERROR_KEY.failed, ...(source.error.detail ? { detail: source.error.detail } : {}), tone: 'danger' }
  if (source.stale === 'budget') return { key: 'metrics.day.budget', tone: 'warning' }
  if (source.signIn && source.provider === 'mixpanel' && source.kind === 'events') return { key: 'metrics.people.signInHourly', tone: 'info' }
  return null
}

/** A view's group heading, or null for a view without one. */
const groupOf = (v: Pick<MetricViewInfo, 'group'>): string | null => v.group?.trim() || null

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

export interface MetricViewGroup {
  /** The views' `group`, or null for the views without one (listed last). */
  name: string | null
  views: MetricViewInfo[]
}

/**
 * The views under their headings, headings and views by label (ungrouped last); `query` keeps the
 * views whose label, group, description or id contains every word of it (accents and case ignored).
 */
export function groupMetricViews(views: readonly MetricViewInfo[], query = ''): MetricViewGroup[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const byGroup = new Map<string | null, MetricViewInfo[]>()
  for (const v of views) {
    const text = fold([v.label, v.group ?? '', v.description ?? '', v.id].join(' '))
    if (!words.every((w) => text.includes(w))) continue
    byGroup.set(groupOf(v), [...(byGroup.get(groupOf(v)) ?? []), v])
  }
  const named = [...byGroup.keys()].filter((k): k is string => k !== null).sort((a, b) => a.localeCompare(b))
  const order: (string | null)[] = byGroup.has(null) ? [...named, null] : named
  return order.map((name) => ({ name, views: [...byGroup.get(name)!].sort((a, b) => a.label.localeCompare(b.label)) }))
}

/** The starred views (by label) apart from the rest; an id that names no listed view is ignored. */
export function splitViewFavorites<T extends Pick<MetricViewInfo, 'id' | 'label'>>(views: readonly T[], favorites: readonly string[]): { starred: T[]; rest: T[] } {
  const ids = new Set(favorites)
  return { starred: views.filter((v) => ids.has(v.id)).sort((a, b) => a.label.localeCompare(b.label)), rest: views.filter((v) => !ids.has(v.id)) }
}

/** Stars or unstars a view: a starred id is removed, a new one goes last. */
export function toggleViewFavorite(favorites: readonly string[], id: string): string[] {
  return favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id]
}

/** The stored favorites with this profile's list set (the profile's entry is dropped when the list is empty). */
export function viewFavoritesPref(all: Readonly<Record<string, readonly string[]>>, profileId: string, ids: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const [id, list] of Object.entries(all)) if (id !== profileId) out[id] = [...list]
  if (ids.length > 0) out[profileId] = [...ids]
  return out
}

/** How many of a view's metrics sit at each traffic light (markers are not scored; a metric not in the file is skipped). */
export function viewStatusCounts(view: Pick<MetricViewInfo, 'metrics' | 'markers'>, rows: readonly MetricRow[]): Record<'good' | 'watch' | 'bad' | 'unknown', number> {
  const counts = { good: 0, watch: 0, bad: 0, unknown: 0 }
  const markers = new Set(view.markers ?? [])
  for (const row of metricsOfView(rows, view)) if (!markers.has(row.id)) counts[row.status?.status ?? 'unknown']++
  return counts
}

/** The stored days a view's card draws: its first funnel step, else its first metric; empty when nothing is stored. Reads no source. */
export function viewSparkValues(view: Pick<MetricViewInfo, 'metrics' | 'funnel'>, rows: readonly MetricRow[]): number[] {
  const id = view.funnel?.steps[0]?.metric ?? view.metrics[0]
  const row = rows.find((r) => r.id === id)
  return row ? row.days.slice(-14).map((d) => d.value) : []
}
