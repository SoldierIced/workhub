import type { MetricRow, MetricsView, PersonSourceInfo } from '@shared/metrics-api'

/** The metric sources of Health: each has a page in Settings. */
export type MetricSourceId = 'elastic' | 'mixpanel' | 'moengage'

/** The provider (`ConnectionProvider.id`) of each source's connections. */
export const SOURCE_PROVIDER: Readonly<Record<MetricSourceId, string>> = { elastic: 'elastic-apm', mixpanel: 'mixpanel', moengage: 'moengage' }

/** The source a query type of the metrics file reads from (`mixpanel.event` -> mixpanel); null for a ratio, which reads none. */
export function metricSourceOfType(type: string): MetricSourceId | null {
  if (type.startsWith('mixpanel.')) return 'mixpanel'
  if (type.startsWith('moengage.')) return 'moengage'
  if (type.startsWith('elastic.')) return 'elastic'
  return null
}

/** What a page of Health's settings shows from the profile's metrics file: its metrics, and the log sources or person sources of that source. */
export interface SourceContent {
  metrics: MetricRow[]
  /** Elastic only: the file's log sources. */
  logs: { id: string; label: string }[]
  /** Mixpanel and MoEngage: the file's `users` entries. */
  users: PersonSourceInfo[]
}

/** Splits the file as the view reports it by source. Ratios are returned apart: they belong to the metrics file's page. */
export function groupBySource(view: Pick<MetricsView, 'metrics' | 'personSources' | 'logSources'> | null): { sources: Record<MetricSourceId, SourceContent>; ratios: MetricRow[] } {
  const empty = (): SourceContent => ({ metrics: [], logs: [], users: [] })
  const sources: Record<MetricSourceId, SourceContent> = { elastic: empty(), mixpanel: empty(), moengage: empty() }
  const ratios: MetricRow[] = []
  for (const m of view?.metrics ?? []) {
    const source = metricSourceOfType(m.type)
    if (source) sources[source].metrics.push(m)
    else ratios.push(m)
  }
  sources.elastic.logs = [...(view?.logSources ?? [])]
  for (const p of view?.personSources ?? []) {
    if (p.kind === 'events') sources.mixpanel.users.push(p)
    else if (p.kind === 'profile') sources.moengage.users.push(p)
  }
  return { sources, ratios }
}
