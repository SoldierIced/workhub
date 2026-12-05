import { describe, expect, it } from 'vitest'
import { DEFAULT_HEALTH_THRESHOLDS, type HealthSnapshot, type MetricAlert } from '@workhub/core'
import { fitsFrame } from '@workhub/protocol'
import type { IpcRegistrar } from '../src/main/ipc-guard'
import { recordIpc, RemoteHub, type RemoteDevice } from '../src/main/remote'
import { REMOTE_EVENTS, REMOTE_INVOKES } from '../src/main/remote/allowlist'
import { ALERTS_MAX, HEALTH_MAX_BYTES, METRIC_DAYS_FALLBACK, METRIC_DAYS_MAX, remoteHealthView, remoteMetricAlerts, remoteMetricsView } from '../src/main/remote/health'
import type { HealthEnvironmentView, HealthView } from '../src/shared/health-api'
import type { MetricRow, MetricsView } from '../src/shared/metrics-api'
import type { RemoteCapability } from '../src/shared/remote-api'

const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v))

function snapshot(over: Partial<HealthSnapshot> = {}): HealthSnapshot {
  return {
    environmentId: 'prod',
    state: 'degraded',
    podVisibility: 'visible',
    reasons: [{ code: 'errorsNew', count: 2 }],
    blindSpots: [{ code: 'unread', signal: 'slow', detail: 'getaddrinfo ENOTFOUND search.internal.example.com '.repeat(20) }],
    errorServices: Array.from({ length: 80 }, (_, i) => ({ service: `svc-${i}`, stats: { recent: i, typicalDay: 1, streakDays: 1, streakTruncated: false, daysWithData: 14, state: 'new' as const, daily: Array(14).fill(1) } })),
    pods: [{ pod: 'api-1', notReady: true, restarts: 3, recentRestarts: 3, backOff: true, kind: 'crashLoop' }],
    events: [{ reason: 'BackOff', message: 'secret message about the node', stats: { recent: 1, typicalDay: 0, streakDays: 1, streakTruncated: false, daysWithData: 1, state: 'new' } }],
    silentServices: [{ service: 'batch', lastSeen: 1, silentMinutes: 1200, isReporting: false }],
    reportingServiceCount: 4,
    slow: [],
    containerStderr: [{ key: 'c1', stats: { recent: 1, typicalDay: 0, streakDays: 1, streakTruncated: false, daysWithData: 1, state: 'new' } }],
    errorMessage: 'connect ECONNREFUSED 10.1.2.3:9200',
    stale: false,
    ...over
  }
}

function environment(id: string): HealthEnvironmentView {
  return {
    id,
    name: id === 'prod' ? 'Production' : id,
    snapshot: snapshot({ environmentId: id }),
    kibanaUrl: 'https://kibana.example.com/app/apm',
    serviceUrls: { api: 'https://kibana.example.com/s/api' },
    errorUrls: { api: 'https://kibana.example.com/e/api' },
    podUrls: { 'api-1': 'https://kibana.example.com/p/api-1' },
    slowFlowHours: 24,
    errorWindowHours: 24,
    thresholds: DEFAULT_HEALTH_THRESHOLDS,
    hasKubeState: true,
    k8sIndexSuffix: 'acme-prod'
  }
}

function row(id: string, days: number): MetricRow {
  return {
    id,
    label: `Metric ${id}`,
    kind: 'count',
    direction: 'downIsBad',
    type: 'mixpanel.event',
    connectionId: 'conn-1',
    connectionName: 'Acme analytics',
    provider: 'mixpanel',
    days: Array.from({ length: days }, (_, i) => ({ day: `2026-${String(9 + Math.floor(i / 31)).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, value: 1000 + i })),
    breakdowns: ['$platforms'],
    error: { code: 'unreachable', detail: 'x'.repeat(5000) }
  }
}

function alert(i: number, status: MetricAlert['status'] = 'new'): MetricAlert {
  return { key: `k${i}`, kind: 'jump', severity: 'high', status, firstSeenDay: '2026-12-01', lastSeenDay: '2026-12-04', metric: 'errors', subject: 'checkout-api', source: 'health', lastValue: 130, baseline: 40, changePct: 224, history: Array.from({ length: 30 }, (_, d) => ({ day: `2026-11-${String(d + 1).padStart(2, '0')}`, value: d })) }
}

describe('what a device gets of Health', () => {
  it('keeps each environment’s state and reasons, without links, events, stderr or the connection error', () => {
    const view: HealthView = { state: 'ready', connectionName: 'Acme cluster', refreshMinutes: 10, environments: [environment('prod')], updatedAt: 5 }
    const out = remoteHealthView(view)
    expect(out.connectionName).toBeUndefined()
    expect(out.refreshMinutes).toBe(10)
    const env = out.environments[0]!
    expect(env.name).toBe('Production')
    expect(env.snapshot.state).toBe('degraded')
    expect(env.snapshot.reasons).toEqual([{ code: 'errorsNew', count: 2 }])
    expect(env.kibanaUrl).toBeNull()
    expect(env.serviceUrls).toEqual({})
    expect(env.podUrls).toEqual({})
    expect(env.k8sIndexSuffix).toBe('')
    expect(env.snapshot.events).toEqual([])
    expect(env.snapshot.containerStderr).toEqual([])
    expect(env.snapshot.errorMessage).toBeUndefined()
    expect(env.snapshot.errorServices.length).toBe(30)
    expect(env.snapshot.blindSpots[0]!.detail!.length).toBeLessThanOrEqual(200)
    expect(JSON.stringify(out)).not.toContain('kibana.example.com')
  })

  it('stays within the size budget with many environments', () => {
    const out = remoteHealthView({ state: 'ready', refreshMinutes: 15, environments: Array.from({ length: 40 }, (_, i) => environment(`env-${i}`)) })
    expect(out.environments.length).toBeLessThanOrEqual(20)
    expect(bytes(out)).toBeLessThanOrEqual(HEALTH_MAX_BYTES)
  })

  it('sends the metrics with 90 days, and 30 when 90 do not fit, never the connections, people or log sources', () => {
    const view: MetricsView = {
      enabled: true,
      demo: false,
      hasDocument: true,
      metrics: [row('signups', 120)],
      personSources: [{ id: 'users:x:y', label: 'People', kind: 'events', provider: 'mixpanel' }],
      logSources: [{ id: 'logs', label: 'Logs' }],
      campaignConnection: true,
      views: [{ id: 'onboarding', label: 'Onboarding', metrics: ['signups'], logs: [{ id: 'logs', label: 'Logs' }], flowMap: 'map-1', summary: 'Yesterday {signups}', peopleFunnel: { steps: true, saved: false, windowDays: 7, labels: [] } }]
    }
    const out = remoteMetricsView(view)
    const r = out.metrics[0]!
    expect(r.days.length).toBe(METRIC_DAYS_MAX)
    expect(r.days.at(-1)).toEqual(view.metrics[0]!.days.at(-1))
    expect(r.connectionId).toBeUndefined()
    expect(r.connectionName).toBeUndefined()
    expect(r.breakdowns).toBeUndefined()
    expect(r.error!.detail!.length).toBeLessThanOrEqual(200)
    expect(out.personSources).toBeUndefined()
    expect(out.logSources).toBeUndefined()
    expect(out.campaignConnection).toBeUndefined()
    const v = out.views![0]!
    expect(v.logs).toEqual([])
    expect(v.flowMap).toBeUndefined()
    expect(v.peopleFunnel).toBeUndefined()
    expect(v.summary).toBe('Yesterday {signups}')

    const many = remoteMetricsView({ ...view, metrics: Array.from({ length: 200 }, (_, i) => row(`m${i}`, 90)) })
    expect(many.metrics[0]!.days.length).toBe(METRIC_DAYS_FALLBACK)
    expect(bytes(many)).toBeLessThanOrEqual(HEALTH_MAX_BYTES)
  })

  it('sends open alerts before resolved ones, at most the cap, each with its 14 days', () => {
    const out = remoteMetricAlerts({ enabled: true, demo: false, alerts: [alert(0, 'resolved'), ...Array.from({ length: 300 }, (_, i) => alert(i + 1))] })
    expect(out.alerts.length).toBeLessThanOrEqual(ALERTS_MAX)
    expect(out.alerts[0]!.status).toBe('new')
    expect(out.alerts.every((a) => a.history.length === 14)).toBe(true)
    expect(bytes(out)).toBeLessThanOrEqual(HEALTH_MAX_BYTES)
  })
})

describe('Health through the hub', () => {
  function setup(caps: RemoteCapability[]) {
    const calls: unknown[][] = []
    const inner: IpcRegistrar = { handle: () => undefined, on: () => undefined }
    const { ipc, handlers } = recordIpc(inner)
    ipc.handle('health:get', (_e, ...args) => {
      calls.push(['health:get', ...args])
      return { state: 'ready', connectionName: 'Acme cluster', refreshMinutes: 15, environments: [environment('prod')] }
    })
    ipc.handle('metrics:view', (_e, ...args) => {
      calls.push(['metrics:view', ...args])
      return { enabled: true, demo: false, hasDocument: true, metrics: [row('signups', 10)] }
    })
    ipc.handle('metrics:refresh', () => ({}))
    ipc.handle('metricAlerts:setStatus', () => ({}))
    const hub = new RemoteHub({ handlers, profileFolders: async () => [], startMode: async () => null })
    const events: [string, unknown[]][] = []
    const device: RemoteDevice = { id: 'phone', capabilities: new Set(caps), emit: (channel, args) => void events.push([channel, args]) }
    hub.attach(device)
    return { hub, calls, events }
  }

  it('lists the reads under Health, and no write', () => {
    expect(REMOTE_INVOKES['health:get']).toBe('health')
    expect(REMOTE_INVOKES['metrics:view']).toBe('health')
    expect(REMOTE_EVENTS['metrics:changed']).toBe('health')
    for (const write of ['metrics:refresh', 'metricAlerts:setStatus', 'metricAlerts:refresh', 'metrics:lookupPerson', 'metrics:peopleFunnel', 'metrics:export', 'health:details', 'health:flowMap']) expect(REMOTE_INVOKES[write], write).toBeUndefined()
  })

  it('answers a device with Health, trimmed, and never forces a read', async () => {
    const { hub, calls } = setup(['health'])
    const view = (await hub.invoke('phone', 'health:get', ['work', true])) as HealthView
    expect(calls[0]).toEqual(['health:get', 'work'])
    expect(view.connectionName).toBeUndefined()
    expect(fitsFrame({ t: 'result', id: 1, ok: true, value: view })).toBe(true)
    const metrics = (await hub.invoke('phone', 'metrics:view', ['work'])) as MetricsView
    expect(metrics.metrics[0]!.connectionName).toBeUndefined()
    await expect(hub.invoke('phone', 'metrics:view', [{ id: 'work' }])).rejects.toThrow(/profile is not valid/)
    await expect(hub.invoke('phone', 'metrics:refresh', ['work'])).rejects.toThrow(/not available remotely/)
  })

  it('refuses a device without Health, and sends it no metrics change', async () => {
    const { hub, events } = setup(['sessions'])
    await expect(hub.invoke('phone', 'health:get', ['work'])).rejects.toThrow(/not available remotely/)
    hub.tap('metrics:changed', ['work'])
    expect(events).toEqual([])
    const allowed = setup(['health'])
    allowed.hub.tap('metrics:changed', ['work'])
    expect(allowed.events).toEqual([['metrics:changed', ['work']]])
  })
})
