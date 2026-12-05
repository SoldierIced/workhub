// Health on the phone, read only (decision 8: the phone only looks): the environments' state
// (`health:get`), the metric alerts (`metricAlerts:list`) and the metrics file's views and metrics
// (`metrics:view`), each cut by the desktop for a device (main/remote/health.ts). The answers are
// checked here before a screen sees them, kept for offline, and read again when the desktop says
// they changed (alerts, metrics) or every refresh interval (environments).
import { useEffect } from 'react'
import { localDay, type MetricAlert } from '@workhub/core'
import type { HealthEnvironmentView, HealthView } from '../shared/health-api'
import type { MetricAlertsView } from '../shared/metric-alerts-api'
import type { MetricRow, MetricsView, MetricViewInfo } from '../shared/metrics-api'
import { REMOTE_FEATURES } from '../shared/remote-api'
import type { Locale } from '../renderer/i18n/translate'
import { dashboardRows, summaryParts, type DashboardRange, type SummaryPart } from '../renderer/lib/metricsDashboard'
import { buildSummary, type SummaryContent } from '../renderer/lib/metricsSummary'
import { metricToday } from '../renderer/lib/metricsUi'
import { useClient, useClientStatus, useRemoteData } from './app-context'

/** A summary sentence carries marks for its key numbers and moves the wrong way: `summaryParts` splits it into runs to draw (strong, `tone: 'bad'`). Never show the raw text. */
export { summaryParts, type SummaryPart }
export type { HealthEnvironmentView, HealthView, MetricAlert, MetricAlertsView, MetricRow, MetricsView, MetricViewInfo, SummaryContent }

/** What every Health hook gives: the last answer (or the cached one), and `unsupported` when the desktop is too old to answer. */
export interface HealthData<T> {
  data: T | null
  error: string | null
  loading: boolean
  reload: () => void
  /** The desktop predates these channels (it did not name `healthData` at `ready`): say so instead of an error. */
  unsupported: boolean
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const arrayOf = <T = never>(v: unknown, ok: (x: unknown) => boolean): T[] => (Array.isArray(v) ? (v.filter(ok) as T[]) : [])
const HEALTH_STATES = new Set(['ready', 'demo', 'moduleOff', 'noConnection', 'incomplete', 'noEnvironments', 'unsupported'])
const ENV_STATES = new Set(['healthy', 'degraded', 'blind', 'unreachable'])

// ---- Parsing what the desktop sent (or what the cache kept): a screen never meets a malformed answer

function isEnvironment(v: unknown): boolean {
  return isObject(v) && typeof v['id'] === 'string' && typeof v['name'] === 'string' && isObject(v['snapshot']) && ENV_STATES.has(String(v['snapshot']['state']))
}

/** A `health:get` answer, or null when it is not one. Environments without a known state are left out; their lists are always arrays. */
export function parseHealthView(value: unknown): HealthView | null {
  if (!isObject(value) || !HEALTH_STATES.has(String(value['state']))) return null
  const environments = arrayOf<HealthEnvironmentView>(value['environments'], isEnvironment).map((e) => ({
    ...e,
    snapshot: {
      ...e.snapshot,
      reasons: arrayOf<HealthEnvironmentView['snapshot']['reasons'][number]>(e.snapshot.reasons, isObject),
      blindSpots: arrayOf<HealthEnvironmentView['snapshot']['blindSpots'][number]>(e.snapshot.blindSpots, isObject),
      errorServices: arrayOf<HealthEnvironmentView['snapshot']['errorServices'][number]>(e.snapshot.errorServices, isObject),
      pods: arrayOf<HealthEnvironmentView['snapshot']['pods'][number]>(e.snapshot.pods, isObject),
      events: arrayOf<HealthEnvironmentView['snapshot']['events'][number]>(e.snapshot.events, isObject),
      silentServices: arrayOf<HealthEnvironmentView['snapshot']['silentServices'][number]>(e.snapshot.silentServices, isObject),
      slow: arrayOf<HealthEnvironmentView['snapshot']['slow'][number]>(e.snapshot.slow, isObject),
      containerStderr: arrayOf<HealthEnvironmentView['snapshot']['containerStderr'][number]>(e.snapshot.containerStderr, isObject),
      reportingServiceCount: typeof e.snapshot.reportingServiceCount === 'number' ? e.snapshot.reportingServiceCount : 0,
      stale: e.snapshot.stale === true
    }
  }))
  return {
    state: value['state'] as HealthView['state'],
    refreshMinutes: typeof value['refreshMinutes'] === 'number' && value['refreshMinutes'] > 0 ? value['refreshMinutes'] : 15,
    environments,
    ...(typeof value['updatedAt'] === 'number' ? { updatedAt: value['updatedAt'] } : {})
  }
}

function isAlert(v: unknown): boolean {
  return isObject(v) && typeof v['key'] === 'string' && typeof v['severity'] === 'string' && typeof v['status'] === 'string' && typeof v['lastValue'] === 'number' && typeof v['baseline'] === 'number'
}

/** A `metricAlerts:list` answer, or null; alerts missing their key, severity, status or numbers are left out, and each has its history as an array. */
export function parseMetricAlerts(value: unknown): MetricAlertsView | null {
  if (!isObject(value) || !Array.isArray(value['alerts'])) return null
  const alerts = arrayOf<MetricAlert>(value['alerts'], isAlert).map((a) => ({ ...a, history: arrayOf<MetricAlert['history'][number]>(a.history, (d) => isObject(d) && typeof d['day'] === 'string' && typeof d['value'] === 'number') }))
  return { enabled: value['enabled'] === true, demo: value['demo'] === true, alerts, ...(typeof value['updatedAt'] === 'number' ? { updatedAt: value['updatedAt'] } : {}) }
}

function isRow(v: unknown): boolean {
  return isObject(v) && typeof v['id'] === 'string' && typeof v['label'] === 'string' && (v['kind'] === 'count' || v['kind'] === 'rate')
}

function isView(v: unknown): boolean {
  return isObject(v) && typeof v['id'] === 'string' && typeof v['label'] === 'string' && Array.isArray(v['metrics'])
}

/** A `metrics:view` answer, or null; rows keep only well-formed days, oldest first, and views only the ids of metrics they list. */
export function parseMetricsView(value: unknown): MetricsView | null {
  if (!isObject(value) || !Array.isArray(value['metrics'])) return null
  const metrics = arrayOf<MetricRow>(value['metrics'], isRow).map((r) => ({ ...r, days: arrayOf<MetricRow['days'][number]>(r.days, (d) => isObject(d) && typeof d['day'] === 'string' && typeof d['value'] === 'number') }))
  const views = arrayOf<MetricViewInfo>(value['views'], isView).map((v) => ({ ...v, metrics: v.metrics.filter((m): m is string => typeof m === 'string'), logs: [] }))
  return {
    enabled: value['enabled'] === true,
    demo: value['demo'] === true,
    hasDocument: value['hasDocument'] === true,
    metrics,
    ...(views.length > 0 ? { views } : {}),
    ...(typeof value['updatedAt'] === 'number' ? { updatedAt: value['updatedAt'] } : {})
  }
}

// ---- What several screens pick out of the answers

/** Alerts still open (not resolved), in the desktop's order (highest severity first). */
export function openAlerts(view: MetricAlertsView | null): MetricAlert[] {
  return view?.alerts.filter((a) => a.status !== 'resolved') ?? []
}

/** Open high alerts that are not snoozed: what Inicio lists and the number over Health counts. */
export function highAlerts(view: MetricAlertsView | null): MetricAlert[] {
  return openAlerts(view).filter((a) => a.severity === 'high' && a.status !== 'snoozed')
}

/** The views of the metrics file, in its order. */
export function viewsOf(view: MetricsView | null): MetricViewInfo[] {
  return view?.views ?? []
}

/** One view's metrics, in the view's order (ids the file no longer has are skipped). */
export function viewRows(view: MetricsView | null, viewId: string): MetricRow[] {
  const info = viewsOf(view).find((v) => v.id === viewId)
  return info && view ? dashboardRows(info, view.metrics) : []
}

/** One metric of the file. */
export function metricRow(view: MetricsView | null, id: string): MetricRow | undefined {
  return view?.metrics.find((r) => r.id === id)
}

/** The last `n` stored days of a metric (today so far included when it has one), oldest first. */
export function lastDays(row: Pick<MetricRow, 'days'>, n: number): MetricRow['days'] {
  return n > 0 ? row.days.slice(-n) : []
}

/**
 * A view's summary sentence, written by the desktop's own code (`buildSummary`, the summary card
 * of Health → Metrics): the view's template when it reads well, else a few rows. `{reason}` stays
 * missing: the reasons of a funnel are split reads the phone does not make.
 */
export function viewSummary(view: MetricViewInfo, rows: readonly MetricRow[], opts: { locale: Locale; now: number; formatDay: (day: string) => string; range?: DashboardRange }): SummaryContent {
  const inView = dashboardRows(view, rows)
  const funnelRows = view.funnel ? dashboardRows({ metrics: view.funnel.steps.map((s) => s.metric) }, rows) : []
  const today = [...inView, ...funnelRows].reduce((max, r) => (metricToday(r, opts.now) > max ? metricToday(r, opts.now) : max), localDay(opts.now))
  return buildSummary(view.summary, {
    locale: opts.locale,
    range: opts.range ?? 'yesterday',
    today,
    viewLabel: view.label,
    rows: inView,
    allRows: rows,
    ...(view.markers ? { markers: view.markers } : {}),
    ...(view.funnel ? { funnel: view.funnel } : {}),
    formatDay: opts.formatDay
  })
}

// ---- Hooks, one per answer

/** The environments' state of a profile, read again every refresh interval while a screen shows it. */
export function useHealthView(profileId: string | null): HealthData<HealthView> {
  const client = useClient()
  const status = useClientStatus()
  const supported = client.supports(REMOTE_FEATURES.healthData)
  const result = useRemoteData<HealthView | null>(
    null,
    [],
    () => (profileId && supported ? window.hub.health.get(profileId).then(parseHealthView) : Promise.resolve(null)),
    [profileId, supported],
    () => (profileId ? parseHealthView(client.cached('health:get', [profileId])) : null)
  )
  const minutes = Math.max(1, result.data?.refreshMinutes ?? 15)
  useEffect(() => {
    if (status.state !== 'online' || !supported || !profileId) return
    const timer = setInterval(result.reload, minutes * 60_000)
    return () => clearInterval(timer)
  }, [status.state, supported, profileId, minutes, result.reload])
  return { ...result, unsupported: !supported && status.desktop !== null }
}

/** The metric alerts of a profile, read again when the desktop says they changed. Every desktop that has the Health capability answers it. */
export function useMetricAlerts(profileId: string | null): HealthData<MetricAlertsView> {
  const client = useClient()
  const result = useRemoteData<MetricAlertsView | null>(
    null,
    [],
    () => (profileId ? window.hub.metricAlerts.list(profileId).then(parseMetricAlerts) : Promise.resolve(null)),
    [profileId],
    () => (profileId ? parseMetricAlerts(client.cached('metricAlerts:list', [profileId])) : null)
  )
  useEffect(() => client.transport.subscribe<[string]>('metricAlerts:changed', (id) => id === profileId && result.reload()), [client, profileId, result.reload])
  return { ...result, unsupported: false }
}

/** The metrics file of a profile (views, metrics and their days), read again when the desktop says the metrics changed. */
export function useMetricsView(profileId: string | null): HealthData<MetricsView> {
  const client = useClient()
  const status = useClientStatus()
  const supported = client.supports(REMOTE_FEATURES.healthData)
  const result = useRemoteData<MetricsView | null>(
    null,
    [],
    () => (profileId && supported ? window.hub.metrics.view(profileId).then(parseMetricsView) : Promise.resolve(null)),
    [profileId, supported],
    () => (profileId ? parseMetricsView(client.cached('metrics:view', [profileId])) : null)
  )
  useEffect(() => client.transport.subscribe<[string]>('metrics:changed', (id) => id === profileId && result.reload()), [client, profileId, result.reload])
  return { ...result, unsupported: !supported && status.desktop !== null }
}
