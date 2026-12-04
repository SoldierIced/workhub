// Shared fixtures of the metrics-main-*.test.ts files: a clock, in-memory row stores, a fake metric
// provider that records what it was asked, and a service built over them. Synthetic names only.
import { addDays, emptyConfig, localDay, type Connection, type MetricDay, type MetricHistory, type MetricHistoryRows, type MetricProvider, type MetricQuery, type MetricSetRows, type Profile, type SecretStore, type WorkhubConfig } from '@workhub/core'
import { MetricsService, type BuiltMetricProvider, type MetricsServiceDeps } from '../src/main/metrics-service'

export const MIN = 60_000
/** 2026-11-10 12:00 local time. */
export const NOON = new Date(2026, 10, 10, 12).getTime()
export const TODAY = localDay(NOON)

export class Clock {
  constructor(public now = NOON) {}
  advance(ms: number): void {
    this.now += ms
  }
  read = (): number => this.now
}

export class MemorySets implements MetricSetRows {
  readonly rows = new Map<string, string>()
  list = (): string[] => [...this.rows.keys()]
  get = (id: string): string | null => this.rows.get(id) ?? null
  put = (id: string, json: string): void => void this.rows.set(id, json)
  remove = (id: string): boolean => this.rows.delete(id)
}

export class MemoryHistory implements MetricHistoryRows {
  readonly rows = new Map<string, MetricHistory>()
  read = (scope: string, metric: string): MetricHistory | undefined => this.rows.get(`${scope}|${metric}`)
  write = (scope: string, metric: string, history: MetricHistory): void => void this.rows.set(`${scope}|${metric}`, JSON.parse(JSON.stringify(history)) as MetricHistory)
  prune = (): number => 0
}

export interface ProviderCall {
  query: MetricQuery
  fromDay: string
  toDay: string
  at: number
}

/** Answers every day of the asked range with `value(query, day)` (a day for which it gives undefined is left out). */
export class FakeProvider implements MetricProvider {
  readonly provider: string
  readonly calls: ProviderCall[] = []
  failWith: (() => Error) | null = null
  maxDays?: number
  requests?: (query: MetricQuery, fromDay: string, toDay: string) => number
  // Looking into a day or a person: each test gives the answers it needs.
  breakdowns?: MetricProvider['breakdowns']
  breakdownRequests?: MetricProvider['breakdownRequests']
  logDays?: MetricProvider['logDays']
  logPerson?: MetricProvider['logPerson']
  person?: MetricProvider['person']
  personRequests?: MetricProvider['personRequests']
  campaigns?: MetricProvider['campaigns']
  campaignRequests?: MetricProvider['campaignRequests']
  campaignDetail?: MetricProvider['campaignDetail']
  campaignDetailRequests?: MetricProvider['campaignDetailRequests']
  peopleFunnel?: MetricProvider['peopleFunnel']
  savedFunnel?: MetricProvider['savedFunnel']
  peopleFunnelRequests?: MetricProvider['peopleFunnelRequests']
  // Reads that share a request: a test turns them on with `shareEvents`.
  batchKey?: MetricProvider['batchKey']
  batchMax?: number
  daysOfMany?: MetricProvider['daysOfMany']
  /** The requests that answered several queries at once, with the queries of each. */
  readonly sharedCalls: { queries: MetricQuery[]; fromDay: string; toDay: string; at: number }[] = []
  value: (query: MetricQuery, day: string) => number | undefined = () => 10
  constructor(
    provider: string,
    private readonly clock: Clock
  ) {
    this.provider = provider
  }
  async test() {
    return { ok: true as const, account: 'acme' }
  }
  /** Every `mixpanel.event` query goes in one request with the others (at most `max` in each); `failOne` names the events that fail alone. */
  shareEvents(max?: number, failOne: (query: MetricQuery) => Error | undefined = () => undefined): void {
    if (max !== undefined) this.batchMax = max
    this.batchKey = (query) => (query.type === 'mixpanel.event' ? 'events' : undefined)
    this.daysOfMany = async (queries, fromDay, toDay) => {
      this.sharedCalls.push({ queries: [...queries], fromDay, toDay, at: this.clock.now })
      if (this.failWith) throw this.failWith()
      return queries.map((query) => {
        const failed = failOne(query)
        if (failed) return failed
        const out: MetricDay[] = []
        for (let day = fromDay; day <= toDay; day = addDays(day, 1)) {
          const value = this.value(query, day)
          if (value !== undefined) out.push({ day, value })
        }
        return out
      })
    }
  }
  async days(query: MetricQuery, fromDay: string, toDay: string): Promise<MetricDay[]> {
    this.calls.push({ query, fromDay, toDay, at: this.clock.now })
    if (this.failWith) throw this.failWith()
    const out: MetricDay[] = []
    for (let day = fromDay; day <= toDay; day = addDays(day, 1)) {
      const value = this.value(query, day)
      if (value !== undefined) out.push({ day, value })
    }
    return out
  }
}

export const mixpanel = (over: Partial<Connection> = {}): Connection => ({ id: 'analytics', kind: 'metrics', provider: 'mixpanel', name: 'Analytics', endpoint: 'https://mixpanel.example.test', secretRef: 'connection/analytics', settings: { username: 'svc', projectId: '1' }, ...over })
export const moengage = (over: Partial<Connection> = {}): Connection => ({ id: 'engage', kind: 'metrics', provider: 'moengage', name: 'Engage', endpoint: 'https://api-01.example.test', secretRef: 'connection/engage', settings: { workspaceId: 'ws' }, ...over })
export const elastic = (over: Partial<Connection> = {}): Connection => ({ id: 'es', kind: 'health', provider: 'elastic-apm', endpoint: 'https://es.example.test:9200', secretRef: 'connection/es', settings: {}, ...over })

export const profile = (id = 'work'): Profile => ({
  id,
  name: id,
  connections: {},
  accountIds: [],
  modules: { flows: false, health: true, chatWatcher: false, automations: false, flowMaps: true, planner: false, boards: false }
})

export const event = (name: string, connection = 'analytics') => ({ id: name, label: name, connection, query: { type: 'mixpanel.event', event: `Event ${name}` } })
export const doc = (...metrics: object[]): string => JSON.stringify({ format: 'workhub.metrics', version: 1, metrics })

export interface Rig {
  service: MetricsService
  clock: Clock
  sets: MemorySets
  history: MemoryHistory
  config: WorkhubConfig
  secrets: Record<string, string>
  provider: FakeProvider
  /** Providers by provider id (`mixpanel`, `moengage`, `elastic-apm`). */
  providers: Map<string, FakeProvider>
  changed: string[]
  forgotten: { profileId: string; ids: string[] }[]
  enabled: Set<string>
  built: { connection: Connection; secret: string | null }[]
}

export function rig(over: { connections?: Connection[]; profiles?: string[]; secrets?: Record<string, string>; text?: string; demo?: boolean; build?: (c: Connection, secret: string | null) => BuiltMetricProvider } = {}): Rig {
  const clock = new Clock()
  const profiles = over.profiles ?? ['work']
  const config: WorkhubConfig = { ...emptyConfig(), connections: over.connections ?? [mixpanel(), moengage(), elastic()], profiles: profiles.map(profile), activeProfileId: profiles[0]! }
  const secrets: Record<string, string> = over.secrets ?? { 'connection/analytics': 'tok-a', 'connection/engage': 'tok-b', 'connection/es': 'tok-c' }
  const store: SecretStore = { get: async (ref) => secrets[ref] ?? null, set: async () => {}, delete: async () => {}, has: async (ref) => ref in secrets }
  const sets = new MemorySets()
  if (over.text) sets.put(profiles[0]!, over.text)
  const history = new MemoryHistory()
  const providers = new Map<string, FakeProvider>()
  const providerOf = (id: string): FakeProvider => {
    let p = providers.get(id)
    if (!p) providers.set(id, (p = new FakeProvider(id, clock)))
    return p
  }
  const changed: string[] = []
  const forgotten: Rig['forgotten'] = []
  const built: Rig['built'] = []
  const enabled = new Set(profiles)
  const deps: MetricsServiceDeps = {
    configuration: { current: () => config },
    secrets: store,
    sets,
    history,
    providerFor: (connection, secret) => {
      built.push({ connection, secret })
      return over.build ? over.build(connection, secret) : { provider: providerOf(connection.provider) }
    },
    enabled: (id) => enabled.has(id),
    forget: (profileId, ids) => void forgotten.push({ profileId, ids }),
    changed: (id) => void changed.push(id),
    ...(over.demo ? { demoProvider: providerOf('demo') } : {}),
    now: clock.read
  }
  return { service: new MetricsService(deps), clock, sets, history, config, secrets, provider: providerOf('mixpanel'), providers, changed, forgotten, enabled, built }
}
