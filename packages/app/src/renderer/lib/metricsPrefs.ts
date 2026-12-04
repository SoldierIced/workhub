/**
 * What Health → Metrics remembers on this computer about how one person likes to look: the order of
 * a view's metric cells, how each metric's small chart is drawn and which funnel tab a view opens
 * on. Pure functions over the stored maps; `prefs.ts` keeps them in localStorage.
 */

/** How a metric's small chart is drawn. */
export type MetricCardChart = 'bars' | 'line' | 'area'
export const METRIC_CARD_CHARTS: readonly MetricCardChart[] = ['bars', 'line', 'area']

/** The chart a metric gets when none was chosen: a count is a quantity per day (bars), a rate a level (a line). */
export const defaultCardChart = (kind: 'count' | 'rate'): MetricCardChart => (kind === 'rate' ? 'line' : 'bars')

/** The tabs of a view's funnel card: the same people over a range, daily totals from each source, a saved report. */
export type FunnelTab = 'people' | 'totals' | 'saved'
export const FUNNEL_TABS: readonly FunnelTab[] = ['people', 'totals', 'saved']

/** The view id that stands for "All metrics" in a cell order key. */
export const ALL_METRICS_VIEW = '$all'

/** The key of a view's cell order and funnel tab: the profile and the view (`ALL_METRICS_VIEW` without one). */
export const metricsViewKey = (profileId: string, viewId: string | undefined): string => `${profileId}/${viewId ?? ALL_METRICS_VIEW}`
/** The key of a metric's chart choice. */
export const metricChartKey = (profileId: string, metricId: string): string => `${profileId}/${metricId}`

/** Views that keep a custom order, and metrics in one. Past the first, the least recently changed are forgotten. */
export const CARD_ORDER_KEYS_MAX = 200
export const CARD_ORDER_IDS_MAX = 200
/** Metrics that keep a chart choice. */
export const CARD_CHART_KEYS_MAX = 500
/** Views that keep a funnel tab. */
export const FUNNEL_TAB_KEYS_MAX = 200

const KEY_MAX = 420
const ID_MAX = 200

/** `out` with at most `max` keys: the oldest written go first (a changed key is written last). */
function capped<V>(out: Record<string, V>, max: number): Record<string, V> {
  const keys = Object.keys(out)
  return keys.length > max ? Object.fromEntries(keys.slice(-max).map((k) => [k, out[k]!])) : out
}

/** The remembered orders with this view's set; `null` (or an empty order) forgets it, so the file's order shows. */
export function cardOrderPref(all: Readonly<Record<string, string[]>>, key: string, ids: readonly string[] | null): Record<string, string[]> {
  const { [key]: _old, ...rest } = all
  const order = [...new Set(ids ?? [])].slice(0, CARD_ORDER_IDS_MAX)
  return order.length === 0 ? rest : capped({ ...rest, [key]: order }, CARD_ORDER_KEYS_MAX)
}

/** The remembered orders read back: lists of ids without repeats, short keys, within the limits. */
export function parseCardOrderPrefs(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string[]> = {}
  for (const [k, v] of Object.entries(raw).slice(-CARD_ORDER_KEYS_MAX)) {
    if (k.length > KEY_MAX || !Array.isArray(v)) continue
    const ids = [...new Set(v.filter((id): id is string => typeof id === 'string' && id !== '' && id.length <= ID_MAX))].slice(0, CARD_ORDER_IDS_MAX)
    if (ids.length > 0) out[k] = ids
  }
  return out
}

/**
 * The metrics in the order to show: the remembered ids first, in their order, then every metric
 * the order does not name, in the file's order (a metric added to the file later goes last).
 * Ids that are no longer in the file are skipped.
 */
export function orderedIds(fileOrder: readonly string[], saved: readonly string[] | undefined): string[] {
  if (!saved || saved.length === 0) return [...fileOrder]
  const known = new Set(fileOrder)
  const first = saved.filter((id) => known.has(id))
  const named = new Set(first)
  return [...first, ...fileOrder.filter((id) => !named.has(id))]
}

/** `ids` with `id` moved to where `beforeId` is (to the end for `null`); unchanged when either is unknown or they are the same. */
export function movedBefore(ids: readonly string[], id: string, beforeId: string | null): string[] {
  if (id === beforeId || !ids.includes(id) || (beforeId !== null && !ids.includes(beforeId))) return [...ids]
  const rest = ids.filter((x) => x !== id)
  const at = beforeId === null ? rest.length : rest.indexOf(beforeId)
  return [...rest.slice(0, at), id, ...rest.slice(at)]
}

/** `ids` with `id` moved one place earlier (-1) or later (1); unchanged at either end. */
export function movedBy(ids: readonly string[], id: string, step: -1 | 1): string[] {
  const at = ids.indexOf(id)
  const to = at + step
  if (at < 0 || to < 0 || to >= ids.length) return [...ids]
  const out = [...ids]
  ;[out[at], out[to]] = [out[to]!, out[at]!]
  return out
}

/** The remembered chart choices with this metric's set; `null` forgets it (the default for its kind shows). */
export function cardChartPref(all: Readonly<Record<string, MetricCardChart>>, key: string, chart: MetricCardChart | null): Record<string, MetricCardChart> {
  const { [key]: _old, ...rest } = all
  return chart === null ? rest : capped({ ...rest, [key]: chart }, CARD_CHART_KEYS_MAX)
}

/** The remembered chart choices read back: known charts only, short keys, within the limit. */
export function parseCardChartPrefs(raw: unknown): Record<string, MetricCardChart> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, MetricCardChart> = {}
  for (const [k, v] of Object.entries(raw).slice(-CARD_CHART_KEYS_MAX)) if (k.length <= KEY_MAX && METRIC_CARD_CHARTS.includes(v as MetricCardChart)) out[k] = v as MetricCardChart
  return out
}

/** The remembered funnel tabs with this view's set: Daily totals (the default, which reads nothing) is not stored. */
export function funnelTabPref(all: Readonly<Record<string, FunnelTab>>, key: string, tab: FunnelTab): Record<string, FunnelTab> {
  const { [key]: _old, ...rest } = all
  return tab === 'totals' ? rest : capped({ ...rest, [key]: tab }, FUNNEL_TAB_KEYS_MAX)
}

/** The remembered funnel tabs read back. */
export function parseFunnelTabPrefs(raw: unknown): Record<string, FunnelTab> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, FunnelTab> = {}
  for (const [k, v] of Object.entries(raw).slice(-FUNNEL_TAB_KEYS_MAX)) if (k.length <= KEY_MAX && (v === 'people' || v === 'saved')) out[k] = v
  return out
}

/** The tab to show: the remembered one when the view still offers it, else Daily totals, else the first offered. */
export function funnelTabShown(saved: FunnelTab | undefined, offered: readonly FunnelTab[]): FunnelTab | undefined {
  if (saved && offered.includes(saved)) return saved
  return offered.includes('totals') ? 'totals' : offered[0]
}

/** The tabs of Health. Environments is where it opens when nothing is remembered. */
export type HealthTab = 'environments' | 'alerts' | 'metrics' | 'people'
export const HEALTH_TABS: readonly HealthTab[] = ['environments', 'alerts', 'metrics', 'people']
/** Profiles that keep a Health tab. */
export const HEALTH_TAB_KEYS_MAX = 50
/** Views that keep an open metric. */
export const OPEN_METRIC_KEYS_MAX = 200

/** The remembered Health tabs with this profile's set: Environments (the default) is not stored. */
export function healthTabPref(all: Readonly<Record<string, HealthTab>>, profileId: string, tab: HealthTab): Record<string, HealthTab> {
  const { [profileId]: _old, ...rest } = all
  return tab === 'environments' ? rest : capped({ ...rest, [profileId]: tab }, HEALTH_TAB_KEYS_MAX)
}

/** The tab Health shows: the profile's remembered one, and Environments when none is or the module is off (it then has no tabs). */
export function healthTabShown(all: Readonly<Record<string, HealthTab>>, profileId: string | undefined, enabled: boolean): HealthTab {
  return enabled && profileId !== undefined && Object.hasOwn(all, profileId) ? all[profileId]! : 'environments'
}

/** The remembered Health tabs read back: known tabs only, short keys, within the limit. */
export function parseHealthTabPrefs(raw: unknown): Record<string, HealthTab> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, HealthTab> = {}
  for (const [k, v] of Object.entries(raw).slice(-HEALTH_TAB_KEYS_MAX)) if (k.length <= KEY_MAX && (v === 'alerts' || v === 'metrics' || v === 'people')) out[k] = v
  return out
}

/** The remembered open metrics with this view's set (`metricsViewKey`); `null` forgets it: every cell closed. */
export function openMetricPref(all: Readonly<Record<string, string>>, key: string, metricId: string | null): Record<string, string> {
  const { [key]: _old, ...rest } = all
  return metricId === null || metricId === '' || metricId.length > ID_MAX ? rest : capped({ ...rest, [key]: metricId }, OPEN_METRIC_KEYS_MAX)
}

/** The remembered open metrics read back: one short id per view, within the limit. */
export function parseOpenMetricPrefs(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw).slice(-OPEN_METRIC_KEYS_MAX)) if (k.length <= KEY_MAX && typeof v === 'string' && v !== '' && v.length <= ID_MAX) out[k] = v
  return out
}
