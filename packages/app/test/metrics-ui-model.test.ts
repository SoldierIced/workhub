import { describe, expect, it } from 'vitest'
import { emptyConfig, edgeId, flowMetricErrorText, METRIC_REFRESH_CHOICES, NO_MODULES, parseFlowMap, parseMetricsDocument, type Connection, type FlowMap, type FlowMapReading, type Profile, type WorkhubConfig } from '@workhub/core'
import { METRIC_ERROR_CODES, type MetricRow } from '../src/shared/metrics-api'
import { en } from '../src/renderer/i18n/en'
import { es } from '../src/renderer/i18n/es'
import { METRICS_EXAMPLE, metricsExportOutcome, metricsImportOutcome, pickDroppedMetricsFile } from '../src/renderer/lib/metricsFile'
import { FLOW_METRIC_ERROR_KEY, FLOW_METRIC_HINT_KEY, flowMetricShown, formatMetricValue, METRIC_ERROR_KEY, METRIC_STALE_KEY, METRIC_WARNING_KEY, metricPartIndex, metricRowStatus, metricSource, metricSparkValues, metricSummary, metricChartDays, formatMetricChange, formatMetricAxis, metricToday } from '../src/renderer/lib/metricsUi'
import { connectionIdProblem, metricConnectionProblem, mixpanelHost, connectionProblem, connectionToSave, connectionUses } from '../src/renderer/screens/settings/connections-model'

const mixpanel: Connection = { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', name: 'Acme analytics', settings: { username: 'reader.abc.mp-service-account', projectId: '1234567' } }
const moengage: Connection = { id: 'acme-campaigns', kind: 'metrics', provider: 'moengage', name: 'Acme campaigns', endpoint: 'https://api-01.moengage.com', settings: { workspaceId: 'ABC123' } }

describe('metric source forms: what stops a save or a test', () => {
  it('asks Mixpanel for a user name, a numeric project id and a secret', () => {
    expect(metricConnectionProblem({ ...mixpanel, settings: { projectId: '1' } }, true)).toBe('metrics.conn.missing.username')
    expect(metricConnectionProblem({ ...mixpanel, settings: { username: 'a:b', projectId: '1' } }, true)).toBe('metrics.conn.missing.username')
    expect(metricConnectionProblem({ ...mixpanel, settings: { username: 'reader' } }, true)).toBe('metrics.conn.missing.projectId')
    expect(metricConnectionProblem({ ...mixpanel, settings: { username: 'reader', projectId: 'abc' } }, true)).toBe('metrics.conn.bad.projectId')
    expect(metricConnectionProblem({ ...mixpanel, endpoint: 'mixpanel' }, true)).toBe('metrics.conn.bad.endpoint')
    expect(metricConnectionProblem(mixpanel, false)).toBe('metrics.conn.missing.secret')
    expect(metricConnectionProblem(mixpanel, true)).toBeNull()
    expect(metricConnectionProblem({ ...mixpanel, endpoint: 'https://eu.mixpanel.com' }, true)).toBeNull()
  })

  it('asks MoEngage for the data centre host, a workspace id and an API key', () => {
    expect(metricConnectionProblem({ ...moengage, endpoint: '' }, true)).toBe('metrics.conn.missing.endpoint')
    expect(metricConnectionProblem({ ...moengage, endpoint: 'api-01' }, true)).toBe('metrics.conn.bad.endpoint')
    expect(metricConnectionProblem({ ...moengage, settings: {} }, true)).toBe('metrics.conn.missing.workspaceId')
    expect(metricConnectionProblem(moengage, false)).toBe('metrics.conn.missing.secret')
    expect(metricConnectionProblem(moengage, true)).toBeNull()
  })

  it('is what the shared connection check answers for the metrics kind', () => {
    expect(connectionProblem(mixpanel, '', false)).toBe('metrics.conn.missing.secret')
    expect(connectionProblem(mixpanel, 'token', false)).toBeNull()
    expect(connectionProblem(mixpanel, '', true)).toBeNull()
  })

  it('names a message that exists in both languages for every problem', () => {
    const problems = [metricConnectionProblem({ ...mixpanel, settings: {} }, true), metricConnectionProblem({ ...mixpanel, settings: { username: 'u' } }, true), metricConnectionProblem({ ...moengage, endpoint: '' }, true), metricConnectionProblem({ ...moengage, settings: {} }, true), metricConnectionProblem(mixpanel, false), metricConnectionProblem({ ...mixpanel, endpoint: 'x' }, true), metricConnectionProblem({ ...mixpanel, settings: { username: 'u', projectId: 'x' } }, true)]
    for (const key of problems) {
      expect(key).not.toBeNull()
      expect(en[key!]).toBeTruthy()
      expect(es[key!]).toBeTruthy()
    }
  })
})

describe('metric source forms: what is stored', () => {
  it('keeps only the settings of the provider, trims them and leaves Mixpanel\'s own default host unset', () => {
    const next = connectionToSave({ id: '', kind: 'metrics', provider: 'mixpanel', name: ' Acme analytics ', endpoint: 'https://mixpanel.com/', settings: { username: ' reader ', projectId: ' 42 ', workspaceId: 'stale', refreshMinutes: '30', email: 'x' } }, [])
    expect(next).toEqual({ id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', name: 'Acme analytics', settings: { username: 'reader', projectId: '42', refreshMinutes: '30' } })
  })

  it('keeps the EU or India host of Mixpanel without a trailing slash', () => {
    expect(connectionToSave({ ...mixpanel, endpoint: 'https://in.mixpanel.com/' }, []).endpoint).toBe('https://in.mixpanel.com')
    expect(mixpanelHost({ endpoint: 'https://eu.mixpanel.com/' })).toBe('https://eu.mixpanel.com')
    expect(mixpanelHost({})).toBe('https://mixpanel.com')
  })

  it('keeps MoEngage\'s host and workspace id and drops the Mixpanel settings', () => {
    const next = connectionToSave({ ...moengage, id: '', settings: { workspaceId: ' ABC123 ', username: 'left-over', projectId: '7' } }, ['acme-campaigns'])
    expect(next.id).toBe('acme-campaigns-2')
    expect(next.endpoint).toBe('https://api-01.moengage.com')
    expect(next.settings).toEqual({ workspaceId: 'ABC123' })
  })

  it('offers the refresh choices core allows', () => {
    expect([...METRIC_REFRESH_CHOICES][0]).toBeGreaterThanOrEqual(15)
  })
})

describe('Settings → Connections: used by, with the metrics files', () => {
  const profile = (id: string, name: string, over: Partial<Profile> = {}): Profile => ({ id, name, connections: {}, accountIds: [], modules: { ...NO_MODULES }, ...over })
  const elastic: Connection = { id: 'elastic', kind: 'health', provider: 'elastic-apm', name: 'Elasticsearch', endpoint: 'https://elastic.example.com:9200', settings: {} }
  const config: WorkhubConfig = { ...emptyConfig(), connections: [mixpanel, moengage, elastic], profiles: [profile('acme', 'Acme web', { connections: { health: 'elastic' } }), profile('side', 'Side project')] }

  it('lists the profiles whose metrics file names a metric source', () => {
    const uses = connectionUses(config, 'acme-analytics', [
      { connectionId: 'acme-analytics', profileId: 'acme' },
      { connectionId: 'acme-campaigns', profileId: 'side' }
    ])
    expect(uses).toEqual([{ profileId: 'acme', profileName: 'Acme web', screen: 'settingsConnections.screen.metrics' }])
    expect(connectionUses(config, 'acme-campaigns', [])).toEqual([])
  })

  it('lists an Elastic health connection once for the profile that picks it and once for a profile whose file names it', () => {
    const uses = connectionUses(config, 'elastic', [
      { connectionId: 'elastic', profileId: 'acme' },
      { connectionId: 'elastic', profileId: 'acme' },
      { connectionId: 'elastic', profileId: 'side' }
    ])
    expect(uses.map((u) => [u.profileName, u.screen])).toEqual([
      ['Acme web', 'settingsConnections.screen.health'],
      ['Acme web', 'settingsConnections.screen.metrics'],
      ['Side project', 'settingsConnections.screen.metrics']
    ])
  })

  it('ignores a profile that no longer exists', () => {
    expect(connectionUses(config, 'acme-analytics', [{ connectionId: 'acme-analytics', profileId: 'gone' }])).toEqual([])
  })
})

describe('Health → Metrics: values and status text', () => {
  it('shows rates as percentages and counts with thousands separators', () => {
    expect(formatMetricValue(12.34, 'rate', 'en')).toBe('12.3 %')
    expect(formatMetricValue(100, 'rate', 'en')).toBe('100 %')
    expect(formatMetricValue(1234567, 'count', 'en')).toBe('1,234,567')
    expect(formatMetricValue(1234567, 'count', 'es')).toBe('1.234.567')
    expect(formatMetricValue(0, 'count', 'en')).toBe('0')
    expect(formatMetricValue(2.5, 'count', 'en')).toBe('2.5')
    expect(formatMetricValue(undefined, 'count', 'en')).toBe('–')
    expect(formatMetricValue(Number.NaN, 'rate', 'en')).toBe('–')
  })

  it('translates every error code, both stale reasons and the warning, in both languages', () => {
    for (const code of METRIC_ERROR_CODES) {
      const key = metricRowStatus({ error: { code } }).error!.key
      expect(key).toBe(METRIC_ERROR_KEY[code])
      expect(en[key]).toBeTruthy()
      expect(es[key]).toBeTruthy()
      expect(es[key]).not.toBe(en[key])
    }
    for (const key of [...Object.values(METRIC_STALE_KEY), ...Object.values(METRIC_WARNING_KEY)]) {
      expect(en[key]).toBeTruthy()
      expect(es[key]).not.toBe(en[key])
    }
  })

  it('keeps the source\'s own words as the detail and picks the stale reason and the warning', () => {
    expect(metricRowStatus({ error: { code: 'auth', detail: 'HTTP 401' } })).toEqual({ error: { key: 'metrics.error.auth', detail: 'HTTP 401' } })
    expect(metricRowStatus({ stale: 'budget' })).toEqual({ stale: 'metrics.stale.budget' })
    expect(metricRowStatus({ stale: 'backoff', warning: 'ratioOver100' })).toEqual({ stale: 'metrics.stale.backoff', warning: 'metrics.warning.ratioOver100' })
    expect(metricRowStatus({})).toEqual({})
  })

  it('falls back to the generic failure for a code a newer main process adds', () => {
    expect(metricRowStatus({ error: { code: 'somethingNew' as never } }).error!.key).toBe('metrics.error.failed')
  })

  it('names the source as the connection and its provider, and none for a ratio', () => {
    expect(metricSource({ connectionId: 'acme-analytics', connectionName: 'Acme analytics', provider: 'mixpanel' })).toEqual({ name: 'Acme analytics', provider: 'Mixpanel' })
    expect(metricSource({ connectionId: 'deleted', provider: 'moengage' })).toEqual({ name: 'deleted', provider: 'MoEngage' })
    expect(metricSource({})).toBeNull()
  })

  it('gives the sparkline the 14 days oldest first', () => {
    const row = { days: [{ day: '2026-01-01', value: 3 }, { day: '2026-01-02', value: 5 }] } as MetricRow
    expect(metricSparkValues(row)).toEqual([3, 5])
  })
})

describe('Settings → Metrics: the file', () => {
  it('ships an example that is itself a valid metrics file with synthetic names', () => {
    const parsed = parseMetricsDocument(JSON.parse(METRICS_EXAMPLE))
    expect(parsed.ok).toBe(true)
    expect(METRICS_EXAMPLE).toContain('acme-analytics')
  })

  it('reads the answer of an import: imported, refused with each error, or canceled', () => {
    expect(metricsImportOutcome({ ok: true, metrics: 3, replaced: true })).toEqual({ kind: 'imported', metrics: 3, replaced: true })
    expect(metricsImportOutcome({ ok: false, reason: 'invalid', errors: ['metrics.0.id: required', 'metrics.1: unknown'] })).toEqual({ kind: 'invalid', errors: ['metrics.0.id: required', 'metrics.1: unknown'] })
    expect(metricsImportOutcome({ ok: false, reason: 'canceled' })).toEqual({ kind: 'canceled' })
  })

  it('reads the answer of an export', () => {
    expect(metricsExportOutcome({ ok: true, file: '/tmp/example/metrics.json' })).toEqual({ kind: 'saved', file: 'metrics.json' })
    expect(metricsExportOutcome({ ok: true, file: 'C:\\data\\metrics.json' })).toEqual({ kind: 'saved', file: 'metrics.json' })
    expect(metricsExportOutcome({ ok: false, reason: 'empty' })).toEqual({ kind: 'empty' })
    expect(metricsExportOutcome({ ok: false, reason: 'failed', detail: 'disk full' })).toEqual({ kind: 'failed', detail: 'disk full' })
    expect(metricsExportOutcome({ ok: false, reason: 'canceled' })).toEqual({ kind: 'canceled' })
  })

  it('takes the first dropped .json file and counts the rest as skipped', () => {
    expect(pickDroppedMetricsFile([{ name: 'notes.txt' }, { name: 'Metrics.JSON' }, { name: 'other.json' }])).toEqual({ file: { name: 'Metrics.JSON' }, skipped: 2 })
    expect(pickDroppedMetricsFile([{ name: 'a.png' }])).toEqual({ file: null, skipped: 1 })
  })
})

describe('Flow maps: what a part that carries a metric shows', () => {
  const base = parseFlowMap({
    format: 'workhub.flow-map',
    version: 1,
    id: 'shop',
    name: 'Shop',
    lanes: [{ id: 'main', label: 'Main' }],
    nodes: [
      { id: 'web', label: 'Web', lane: 'main', measure: { type: 'metric', id: 'visits' } },
      { id: 'api', label: 'API', lane: 'main', measure: { type: 'apm.transaction', service: 'shop-api', transaction: 'GET /orders' } }
    ],
    edges: [{ from: 'web', to: 'api', measure: { type: 'metric', id: 'push.reach' } }],
    stages: []
  } as unknown) as { ok: true; map: FlowMap } | { ok: false; errors: string[] }
  if (!base.ok) throw new Error(base.errors.join('; '))
  const map = base.map
  const edge = edgeId(map, 0)
  const reading = (over: Partial<FlowMapReading> = {}): FlowMapReading => ({ at: 1, windowHours: 24, nodes: {}, edges: {}, stages: {}, errors: {}, ...over })

  it('finds the metric parts of a map and none in a map without them', () => {
    expect([...metricPartIndex(map)]).toEqual([
      [`edges:${edge}`, 'push.reach'],
      ['nodes:web', 'visits']
    ])
    expect(metricPartIndex({ ...map, nodes: map.nodes.map((n) => ({ ...n, measure: undefined })), edges: [] }).size).toBe(0)
  })

  it('shows the reading, the reason it has none, or "no numbers yet" without a reading', () => {
    const r: FlowMapReading = reading({ metrics: { web: { id: 'visits', label: 'Visits', kind: 'count', today: 10, yesterday: 20, days: [{ day: '2026-01-01', value: 20 }] } } })
    const shown = flowMetricShown(map, r, { of: 'nodes', key: 'web' })
    expect(shown).toMatchObject({ id: 'visits', state: 'reading' })
    expect(flowMetricShown(map, undefined, { of: 'nodes', key: 'web' })).toEqual({ id: 'visits', state: 'pending' })
    expect(flowMetricShown(map, reading(), { of: 'nodes', key: 'web' })).toEqual({ id: 'visits', state: 'error', code: 'notRead' })
    expect(flowMetricShown(map, reading({ errors: { web: flowMetricErrorText('notInEnvironment') } }), { of: 'nodes', key: 'web' })).toEqual({ id: 'visits', state: 'error', code: 'notInEnvironment' })
    expect(flowMetricShown(map, reading({ errors: { web: 'boom' } }), { of: 'nodes', key: 'web' })).toEqual({ id: 'visits', state: 'error', code: 'failed' })
    // An APM part is not a metric part.
    expect(flowMetricShown(map, r, { of: 'nodes', key: 'api' })).toBeNull()
  })

  it('translates the four reasons, with a longer explanation, in both languages', () => {
    for (const code of ['unknownMetric', 'notInEnvironment', 'notRead', 'failed'] as const) {
      for (const key of [FLOW_METRIC_ERROR_KEY[code], FLOW_METRIC_HINT_KEY[code]]) {
        expect(en[key]).toBeTruthy()
        expect(es[key]).not.toBe(en[key])
      }
    }
  })
})

describe('the id of a new connection', () => {
  const typed = (id: string): Connection => ({ id, kind: 'metrics', provider: 'moengage', name: 'Acme campaigns', settings: {} })

  it('refuses the id of another connection, of any kind, so saving never replaces it or its secret', () => {
    const taken = ['analytics', 'elastic']
    expect(connectionIdProblem(typed('analytics'), true, taken)).toBe('settingsConnections.idTaken')
    expect(connectionIdProblem(typed(' elastic '), true, taken)).toBe('settingsConnections.idTaken')
    expect(en['settingsConnections.idTaken']).toContain('already has this id')
    expect(es['settingsConnections.idTaken']).toBeTruthy()
  })

  it('accepts a free id, an empty one (made from the name) and the own id of a saved connection', () => {
    const taken = ['analytics']
    expect(connectionIdProblem(typed('campaigns'), true, taken)).toBeNull()
    expect(connectionIdProblem(typed(''), true, taken)).toBeNull()
    expect(connectionIdProblem(typed('analytics'), false, taken)).toBeNull()
    expect(connectionToSave(typed(''), ['acme-campaigns']).id).not.toBe('acme-campaigns')
  })

  it('says before saving that an id has capitals, spaces or is too long', () => {
    for (const id of ['Acme Analytics', 'acme analytics', '-acme', 'a'.repeat(65)]) expect(connectionIdProblem(typed(id), true, [])).toBe('settingsConnections.idInvalid')
    for (const id of ['acme-analytics', 'a', 'acme.analytics_2']) expect(connectionIdProblem(typed(id), true, [])).toBeNull()
    expect(en['settingsConnections.idInvalid']).toContain('lowercase')
    expect(es['settingsConnections.idInvalid']).toBeTruthy()
  })

  it('tells an import refused for its size or by the demo apart from a file with mistakes', () => {
    expect(metricsImportOutcome({ ok: false, reason: 'tooBig' })).toEqual({ kind: 'refused', key: 'metrics.settings.tooBig' })
    expect(metricsImportOutcome({ ok: false, reason: 'demo' })).toEqual({ kind: 'refused', key: 'metrics.settings.demoRefuses' })
    expect(en['metrics.settings.tooBig']).toContain('1 MB')
    expect(es['metrics.settings.demoRefuses']).toBeTruthy()
  })
})

describe('Health → Metrics: what a card compares', () => {
  const d = (day: string, value: number) => ({ day, value })
  const week = [d('2026-03-01', 100), d('2026-03-02', 100), d('2026-03-03', 100), d('2026-03-04', 100), d('2026-03-05', 100), d('2026-03-06', 100), d('2026-03-07', 100), d('2026-03-08', 100)]

  it('compares yesterday with the mean of up to 7 days before it, never with today', () => {
    const s = metricSummary({ kind: 'count', direction: 'downIsBad', days: [...week.slice(0, 7), d('2026-03-08', 80), d('2026-03-09', 3)] }, '2026-03-09')
    expect(s).toMatchObject({ yesterday: 80, today: 3, typical: 100, change: { value: -20, unit: 'pct' }, worse: true })
    // Only the 7 days right before yesterday count.
    expect(metricSummary({ kind: 'count', direction: 'downIsBad', days: [d('2026-02-20', 10_000), ...week] }, '2026-03-09').typical).toBe(100)
  })

  it('compares the last complete day of a metric with a longer lag (a funnel), not its still-rising yesterday', () => {
    const days = [d('2026-03-01', 50), d('2026-03-02', 50), d('2026-03-03', 50), d('2026-03-04', 50), d('2026-03-05', 50), d('2026-03-06', 48), d('2026-03-07', 30), d('2026-03-08', 10)]
    const s = metricSummary({ kind: 'rate', direction: 'downIsBad', lagDays: 3, days }, '2026-03-09')
    expect(s).toMatchObject({ day: '2026-03-06', yesterday: 48, typical: 50, change: { value: -2, unit: 'pts' } })
  })

  it('reads a rate in points and calls a rise worse when up is bad', () => {
    const s = metricSummary({ kind: 'rate', direction: 'upIsBad', days: [d('2026-03-06', 10), d('2026-03-07', 12), d('2026-03-08', 15)] }, '2026-03-09')
    expect(s.change).toEqual({ value: 4, unit: 'pts' })
    expect(s.worse).toBe(true)
  })

  it('compares nothing without yesterday, without earlier days, or against a typical zero count', () => {
    expect(metricSummary({ kind: 'count', direction: 'downIsBad', days: [d('2026-03-07', 5)] }, '2026-03-09').change).toBeUndefined()
    expect(metricSummary({ kind: 'count', direction: 'downIsBad', days: [d('2026-03-08', 5)] }, '2026-03-09')).toEqual({ day: '2026-03-08', yesterday: 5 })
    expect(metricSummary({ kind: 'count', direction: 'downIsBad', days: [d('2026-03-07', 0), d('2026-03-08', 5)] }, '2026-03-09').change).toBeUndefined()
  })

  it('lays out the calendar days of a chart, today last and partial, a day without a value as a gap, across a month end', () => {
    const days = metricChartDays({ days: [d('2026-02-27', 4), d('2026-03-01', 6)] }, '2026-03-01', 3)
    expect(days).toEqual([{ day: '2026-02-27', value: 4, partial: false }, { day: '2026-02-28', partial: false }, { day: '2026-03-01', value: 6, partial: true }])
  })

  it('writes a change with a real minus sign, and short axis values', () => {
    expect(formatMetricChange({ value: -2.34, unit: 'pts' }, 'en')).toBe('\u22122.3 pts')
    expect(formatMetricChange({ value: 12.6, unit: 'pct' }, 'en')).toBe('+13 %')
    expect(formatMetricChange({ value: 0, unit: 'pct' }, 'en')).toBe('0 %')
    expect(formatMetricAxis(4520, 'count', 'en')).toBe('4.5K')
    expect(formatMetricAxis(63.4, 'rate', 'en')).toBe('63 %')
  })

  it('takes the newest stored day as today when the source is already a day ahead', () => {
    const noon = new Date(2026, 2, 9, 12).getTime()
    expect(metricToday({ days: [d('2026-03-08', 1)] }, noon)).toBe('2026-03-09')
    expect(metricToday({ days: [d('2026-03-10', 1)] }, noon)).toBe('2026-03-10')
  })
})
