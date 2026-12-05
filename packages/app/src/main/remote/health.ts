// What a paired device gets of Health: the environments' state, the metric alerts and the metric
// views of a profile, read only (the phone only looks). Each answer is cut to fit well under the
// relay's frame, and keeps none of what stays on the desktop: Kibana links, connection names and
// errors that can name hosts, Kubernetes events, people and log sources, flow maps.
import type { BlindSpot, HealthSnapshot, MetricAlert } from '@workhub/core'
import type { HealthEnvironmentView, HealthView } from '../../shared/health-api'
import type { MetricAlertsView } from '../../shared/metric-alerts-api'
import type { MetricRow, MetricsView, MetricViewInfo } from '../../shared/metrics-api'
import { PAGE_BYTES } from './paging'

/** Each answer stays under this many bytes of JSON (the same budget as a page of a list). */
export const HEALTH_MAX_BYTES = PAGE_BYTES
/** Environments a device gets, and rows of each list of an environment. */
export const HEALTH_ENVIRONMENTS_MAX = 20
export const HEALTH_LIST_MAX = 30
export const HEALTH_SLOW_MAX = 10
/** Alerts a device gets (open ones first, as the desktop sorts them); each keeps its 14 days. */
export const ALERTS_MAX = 200
/** Metrics and views a device gets, and the days of a metric (what the desktop keeps: 90). */
export const METRICS_MAX = 200
export const VIEWS_MAX = 50
export const METRIC_DAYS_MAX = 90
/** Days a metric keeps when the whole view does not fit: enough for a 30-day chart. */
export const METRIC_DAYS_FALLBACK = 30

const NAME_MAX = 200
const TEXT_MAX = 600

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value) ?? '')
const cut = (text: unknown, max = NAME_MAX): string => {
  const s = typeof text === 'string' ? text : String(text ?? '')
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}
const list = <T>(value: unknown, max: number): T[] => (Array.isArray(value) ? (value as T[]).slice(0, max) : [])

function slimBlindSpot(spot: BlindSpot): BlindSpot {
  return { code: spot.code, ...(spot.signal ? { signal: spot.signal } : {}), ...(typeof spot.detail === 'string' ? { detail: cut(spot.detail) } : {}) }
}

/** An environment's verdict and what it is made of, without events, stderr or the error that can name a host. */
function slimSnapshot(s: HealthSnapshot): HealthSnapshot {
  return {
    environmentId: cut(s.environmentId),
    state: s.state,
    podVisibility: s.podVisibility,
    reasons: list(s.reasons, HEALTH_LIST_MAX),
    blindSpots: list<BlindSpot>(s.blindSpots, HEALTH_LIST_MAX).map(slimBlindSpot),
    errorServices: list<HealthSnapshot['errorServices'][number]>(s.errorServices, HEALTH_LIST_MAX).map((e) => ({ ...e, service: cut(e.service) })),
    pods: list<HealthSnapshot['pods'][number]>(s.pods, HEALTH_LIST_MAX).map((p) => ({ ...p, pod: cut(p.pod) })),
    events: [],
    silentServices: list<HealthSnapshot['silentServices'][number]>(s.silentServices, HEALTH_LIST_MAX).map((r) => ({ ...r, service: cut(r.service) })),
    reportingServiceCount: typeof s.reportingServiceCount === 'number' ? s.reportingServiceCount : 0,
    slow: list<HealthSnapshot['slow'][number]>(s.slow, HEALTH_SLOW_MAX).map((t) => ({ ...t, service: cut(t.service), name: cut(t.name) })),
    containerStderr: [],
    ...(typeof s.fetchedAt === 'number' ? { fetchedAt: s.fetchedAt } : {}),
    ...(typeof s.trendFetchedAt === 'number' ? { trendFetchedAt: s.trendFetchedAt } : {}),
    ...(typeof s.slowFetchedAt === 'number' ? { slowFetchedAt: s.slowFetchedAt } : {}),
    stale: s.stale === true
  }
}

function slimEnvironment(e: HealthEnvironmentView): HealthEnvironmentView {
  return {
    id: cut(e.id),
    name: cut(e.name),
    snapshot: slimSnapshot(e.snapshot),
    kibanaUrl: null,
    serviceUrls: {},
    errorUrls: {},
    podUrls: {},
    slowFlowHours: e.slowFlowHours,
    errorWindowHours: e.errorWindowHours,
    thresholds: e.thresholds,
    hasKubeState: e.hasKubeState === true,
    k8sIndexSuffix: ''
  }
}

/**
 * `health:get` as a device sees it: the state of each environment and what made it (the reasons,
 * blind spots, services with errors, pods, silent services, slow flows), the lists cut short. No
 * Kibana links, connection name, Kubernetes events, stderr or connection error.
 */
export function remoteHealthView(view: HealthView): HealthView {
  if (!view || typeof view !== 'object') return { state: 'noConnection', refreshMinutes: 15, environments: [] }
  const out: HealthView = {
    state: view.state,
    refreshMinutes: typeof view.refreshMinutes === 'number' ? view.refreshMinutes : 15,
    environments: list<HealthEnvironmentView>(view.environments, HEALTH_ENVIRONMENTS_MAX).filter((e) => e && typeof e === 'object' && e.snapshot).map(slimEnvironment),
    ...(typeof view.updatedAt === 'number' ? { updatedAt: view.updatedAt } : {})
  }
  // Still too large (very long names everywhere): environments go from the end.
  while (out.environments.length > 0 && bytesOf(out) > HEALTH_MAX_BYTES) out.environments.pop()
  return out
}

function slimAlert(a: MetricAlert): MetricAlert {
  return {
    ...a,
    metric: cut(a.metric),
    subject: cut(a.subject),
    source: cut(a.source),
    ...(typeof a.segment === 'string' ? { segment: cut(a.segment) } : {}),
    ...(typeof a.label === 'string' ? { label: cut(a.label) } : {}),
    ...(typeof a.link === 'string' ? { link: cut(a.link, 2000) } : {}),
    history: list<MetricAlert['history'][number]>(a.history, 14)
  }
}

/** `metricAlerts:list` as a device sees it: at most `ALERTS_MAX` alerts, open before resolved, texts cut, within the size budget. */
export function remoteMetricAlerts(view: MetricAlertsView): MetricAlertsView {
  if (!view || typeof view !== 'object') return { enabled: false, demo: false, alerts: [] }
  const all = Array.isArray(view.alerts) ? view.alerts : []
  const ordered = [...all.filter((a) => a?.status !== 'resolved'), ...all.filter((a) => a?.status === 'resolved')]
  const out: MetricAlertsView = { enabled: view.enabled === true, demo: view.demo === true, alerts: ordered.slice(0, ALERTS_MAX).map(slimAlert), ...(typeof view.updatedAt === 'number' ? { updatedAt: view.updatedAt } : {}) }
  while (out.alerts.length > 0 && bytesOf(out) > HEALTH_MAX_BYTES) out.alerts.pop()
  return out
}

function slimRow(r: MetricRow, days: number): MetricRow {
  const { connectionId: _connection, connectionName: _name, breakdowns: _breakdowns, ...rest } = r
  return {
    ...rest,
    id: cut(r.id),
    label: cut(r.label),
    type: cut(r.type, 60),
    ...(typeof r.provider === 'string' ? { provider: cut(r.provider, 60) } : {}),
    ...(typeof r.description === 'string' ? { description: cut(r.description, TEXT_MAX) } : {}),
    ...(typeof r.link === 'string' ? { link: cut(r.link, 2000) } : {}),
    ...(r.error ? { error: { code: r.error.code, ...(typeof r.error.detail === 'string' ? { detail: cut(r.error.detail) } : {}) } } : {}),
    days: Array.isArray(r.days) ? r.days.slice(-days) : []
  }
}

function slimView(v: MetricViewInfo): MetricViewInfo {
  return {
    id: cut(v.id),
    label: cut(v.label),
    ...(typeof v.description === 'string' ? { description: cut(v.description, TEXT_MAX) } : {}),
    ...(typeof v.group === 'string' ? { group: cut(v.group) } : {}),
    ...(typeof v.link === 'string' ? { link: cut(v.link, 2000) } : {}),
    metrics: list<string>(v.metrics, METRICS_MAX),
    // Log sources explain a metric with documents about people: they stay on the desktop.
    logs: [],
    ...(v.funnel ? { funnel: v.funnel } : {}),
    ...(typeof v.summary === 'string' ? { summary: v.summary } : {}),
    ...(Array.isArray(v.markers) ? { markers: v.markers.slice(0, METRICS_MAX) } : {})
  }
}

/**
 * `metrics:view` as a device sees it: the metrics with their last 90 days (30 when that does not
 * fit), goal, typical day and status, and the views with their summary template, funnel and
 * markers. Never the people sources, log sources, people funnels, flow maps, connection ids or
 * names, or the file's errors.
 */
export function remoteMetricsView(view: MetricsView): MetricsView {
  if (!view || typeof view !== 'object') return { enabled: false, demo: false, hasDocument: false, metrics: [] }
  const rows = list<MetricRow>(view.metrics, METRICS_MAX).filter((r) => r && typeof r === 'object' && typeof r.id === 'string')
  const views = list<MetricViewInfo>(view.views, VIEWS_MAX).filter((v) => v && typeof v === 'object' && typeof v.id === 'string').map(slimView)
  const build = (days: number): MetricsView => ({
    enabled: view.enabled === true,
    demo: view.demo === true,
    hasDocument: view.hasDocument === true,
    metrics: rows.map((r) => slimRow(r, days)),
    ...(typeof view.updatedAt === 'number' ? { updatedAt: view.updatedAt } : {}),
    ...(views.length > 0 ? { views } : {})
  })
  let out = build(METRIC_DAYS_MAX)
  if (bytesOf(out) > HEALTH_MAX_BYTES) out = build(METRIC_DAYS_FALLBACK)
  while (out.metrics.length > 0 && bytesOf(out) > HEALTH_MAX_BYTES) out.metrics.pop()
  return out
}
