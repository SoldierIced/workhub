/**
 * The metric sources of a profile in the main process: what its metrics file asks for (an event, a
 * funnel, a campaign statistic, a count of Elastic documents, a ratio) is read from the sources a
 * little at a time, kept per day on disk, and served from there to the Metrics tab, the flow maps
 * and the alert engine. A source is asked as little as possible: only for the days not final, not
 * more often than the connection's refresh interval, within an hourly query budget per connection,
 * and not at all while a failed read waits to be retried.
 */
import { createHash } from 'node:crypto'
import {
  addDays,
  BREAKDOWN_FAILURES,
  BREAKDOWN_PLATFORMS,
  BREAKDOWN_STEPS,
  changedMetricIds,
  connectionSignsIn,
  flowMetricErrorText,
  flowMetricParts,
  HEALTH_CONNECTION_SETTINGS,
  localDay,
  LOG_SOURCE_PROVIDER,
  metricDefinitions,
  metricHistoryGap,
  metricHistoryKey,
  metricKind,
  metricLagDays,
  metricRefreshMinutes,
  metricSamples,
  metricSettleDays,
  metricStatus,
  metricStored,
  mergeMetricHistory,
  METRIC_CONNECTION_SETTINGS,
  METRIC_QUERY_PROVIDER,
  METRICS_SOURCE,
  MetricConnectionError,
  MetricRateLimitError,
  MetricResponseError,
  metricAbsentIsZero,
  type MetricDay,
  parseMetricsDocument,
  ratioMembers,
  resolvePeopleFunnel,
  secretForConnectionTest,
  type Connection,
  type ConnectionTest,
  type FlowMap,
  type FlowMetricReading,
  type LogSourceSpec,
  type UserSourceSpec,
  USER_SOURCE_PROVIDER,
  type MetricCollection,
  type MetricDefinition,
  type MetricHistory,
  type MetricHistoryRows,
  type MetricProvider,
  type MetricQuery,
  type MetricSetRows,
  type MetricSource,
  type MetricSpec,
  type MetricStatusResult,
  type MetricStored,
  type MetricsDocument,
  type MetricViewSpec,
  type SecretChange,
  type SecretStore,
  type StateStore,
  type WorkhubConfig
} from '@workhub/core'
import type { MetricRow, MetricRowError, MetricsConnectionUse, MetricsImportResult, MetricsRenameResult, MetricsView, MetricViewInfo, MetricViewPeopleFunnel, PersonSourceInfo } from '../shared/metrics-api'
import { DEMO_METRICS_TEXT } from './metrics-demo'

/** A connection's provider, for a look into a day or a person; or why it cannot be used. */
export type InsightContext = { ok: true; connection: Connection; provider: MetricProvider; secret: string | null } | { ok: false; error: MetricRowError }

/** What `MetricsInsight` uses of the reader (see `MetricsService.insightAccess`). */
export interface InsightAccess {
  now(): number
  demo: boolean
  hasFile(profileId: string): boolean
  document(profileId: string): MetricsDocument | undefined
  config(): Promise<WorkhubConfig>
  context(connectionId: string, wantedProvider: string): Promise<InsightContext>
  /** Takes `cost` requests of the connection's hourly budget; false when they do not fit. */
  charge(connection: Connection, cost: number): boolean
  limited<T>(connection: Connection, task: () => Promise<T>): Promise<T>
  pausedUntil(connectionId: string): number
  pause(connectionId: string, until: number): void
}

/** A source a person can be looked up in, with what the file says about it. */
/** The splits a metric always or by its file has: its `breakdowns`, a funnel's steps, a campaign's platforms and failure reasons. */
export function expectedBreakdowns(spec: MetricSpec): string[] {
  const q = spec.query
  if (q.type === 'mixpanel.funnel') return [BREAKDOWN_STEPS]
  if (q.type === 'moengage.campaign') return [BREAKDOWN_PLATFORMS, BREAKDOWN_FAILURES]
  if (q.type === 'mixpanel.event' || q.type === 'elastic.count') return [...(spec.breakdowns ?? [])]
  return []
}

export type PersonSourceOf = PersonSourceInfo & { spec: { kind: 'user'; source: UserSourceSpec } | { kind: 'logs'; source: LogSourceSpec } }

/** The sources of the file a person can be looked up in: its `users` and the log sources that name a `userField`. */
export function personSourcesOf(document: MetricsDocument, config: Pick<WorkhubConfig, 'connections'>): PersonSourceOf[] {
  const out: PersonSourceOf[] = []
  for (const u of document.users ?? []) {
    const connection = config.connections.find((c) => c.id === u.connection)
    out.push({
      id: `users:${u.type}:${u.connection}`,
      label: u.label ?? (connection?.name || u.connection),
      kind: u.type === 'mixpanel.user' ? 'events' : 'profile',
      provider: USER_SOURCE_PROVIDER[u.type],
      ...(u.idFrom ? { idFrom: u.idFrom } : {}),
      ...(connection && connectionSignsIn(connection) ? { signIn: true } : {}),
      spec: { kind: 'user', source: u }
    })
  }
  for (const l of document.logs ?? [])
    if (l.userField)
      out.push({
        id: `logs:${l.id}`,
        label: l.label,
        kind: 'logs',
        provider: LOG_SOURCE_PROVIDER,
        ...(l.idFrom ? { idFrom: l.idFrom } : {}),
        ...(l.fieldLabels && Object.keys(l.fieldLabels).length ? { fieldLabels: { ...l.fieldLabels } } : {}),
        spec: { kind: 'logs', source: l }
      })
  return out
}

export type BuiltMetricProvider = { provider: MetricProvider } | { missing: 'unsupported' | 'incomplete'; detail?: string }

export interface MetricsServiceDeps {
  /** What HealthService takes today: the configuration service (`current()` is the only call). */
  configuration: { current(): Promise<WorkhubConfig> | WorkhubConfig }
  secrets: SecretStore
  sets: MetricSetRows
  history: MetricHistoryRows
  /** Builds the provider of a connection (Mixpanel, MoEngage, or an Elastic health connection for `elastic.count`). */
  /** `interactive`: a read the user waits for (a day, a person, a funnel), which goes before background reads where the source queues them. */
  providerFor: (connection: Connection, secret: string | null, options?: { interactive?: boolean }) => BuiltMetricProvider
  /** Profiles with the Health module on. */
  enabled: (profileId: string) => Promise<boolean> | boolean
  /** The alert engine forgets these metrics of the profile (`MetricAlertService.forget`). */
  forget: (profileId: string, metricIds: string[]) => void | Promise<void>
  changed: (profileId: string) => void
  /** The demo: every metric is read from this provider, the built-in synthetic file is used, connections are not looked up. */
  demoProvider?: MetricProvider
  /** Where what the reads must remember across a restart is kept (`MetricsRuntimeState`); in memory only when absent. */
  state?: StateStore<MetricsRuntimeState>
  now?: () => number
}

/**
 * What the reads remember across a restart, so closing the app never resets a limit a source set:
 * the requests of the last hour and the pause after "slow down" per connection, the failed reads
 * that wait per history, where each metric of a profile was last read from, and the metrics the
 * alert engine still has to forget. No secret and no name: keys are connection ids and hashes.
 */
export interface MetricsRuntimeState {
  spent: Record<string, { at: number; cost: number }[]>
  paused: Record<string, number>
  failures: Record<string, Failure>
  slots: Record<string, Record<string, string>>
  forget: Record<string, string[]>
}
const EMPTY_RUNTIME: MetricsRuntimeState = { spent: {}, paused: {}, failures: {}, slots: {}, forget: {} }

/** The loop's first run after `start()`, and the time between runs: it reads what is due. */
export const METRICS_FIRST_DELAY_MS = 45_000
export const METRICS_LOOP_MS = 5 * 60_000
/** The least time between two reads of a metric when the user asks (the refresh button). */
export const METRICS_FORCED_GAP_MS = 5 * 60_000
/** A failed read waits this long, doubled per failure in a row, up to the cap; a rate-limit answer waits its own time. */
export const METRICS_BACKOFF_BASE_MS = 5 * 60_000
export const METRICS_BACKOFF_MAX_MS = 2 * 60 * 60_000
export const METRICS_RATE_LIMIT_WAIT_MS = 60 * 60_000
const HOUR_MS = 60 * 60_000
const FAILURE_KEPT_MS = 7 * 24 * HOUR_MS
/** Longest file the service accepts, in bytes of UTF-8. */
export const METRICS_FILE_MAX_BYTES = 1_000_000
const DETAIL_MAX = 200
/** Days a flow-map part shows. */
const SHOWN_DAYS = 14
/** Days the Metrics tab gets per metric: what is kept on disk, so its chart can show up to that. */
const VIEW_DAYS = 90
/** Longest label of a metric (the file's own limit). */
const LABEL_MAX = 80

/**
 * Queries a connection may make in a rolling hour and how many at once, by provider. `kept` of them
 * are never taken by the scheduled reads (the loop, Refresh): they stay for what the user opens by
 * hand (a day, a person, a funnel by people), which may use the whole hour.
 */
export const METRIC_BUDGETS: Record<string, { perHour: number; concurrency: number; kept: number }> = {
  mixpanel: { perHour: 50, concurrency: 3, kept: 10 },
  moengage: { perHour: 100, concurrency: 3, kept: 20 },
  'elastic-apm': { perHour: 600, concurrency: 4, kept: 100 }
}
const DEFAULT_BUDGET = METRIC_BUDGETS['mixpanel']!
/** Reads the user waits for that run at once on one connection, apart from the background ones. */
export const METRICS_BY_HAND_CONCURRENCY = 2

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

/** The code and short text a failed read is shown with; a known secret is cut out of the text. */
export function metricErrorOf(error: unknown, secret?: string | null): MetricRowError {
  let detail = error instanceof Error ? error.message : String(error)
  if (secret && secret.length >= 4) detail = detail.split(secret).join('***')
  detail = detail.slice(0, DETAIL_MAX)
  const out = (code: MetricRowError['code']): MetricRowError => (detail ? { code, detail } : { code })
  if (error instanceof MetricRateLimitError) return out('rateLimited')
  if (error instanceof MetricConnectionError) return out(error.reason === 'auth' ? 'auth' : 'unreachable')
  if (error instanceof MetricResponseError) return out('badResponse')
  return out('failed')
}

type Ctx =
  | { ok: true; connection: Connection; provider: MetricProvider; scope: string; secret: string | null; refreshMs: number; connectionKey: string }
  | { ok: false; error: MetricRowError; connection?: Connection }

/** What is known about one metric of one scope: where its history lives and how its reads went. */
interface Slot {
  scope: string
  metric: string
  key: string
}

export interface Failure {
  at: number
  /** When the reads started to fail: the first failure since the last read that worked. */
  since: number
  streak: number
  retryAt: number
  error: MetricRowError
}

/** A read to make: one history (shared by every metric and profile that reads the same query from the same connection). */
interface Job {
  slot: Slot
  ctx: Extract<Ctx, { ok: true }>
  query: MetricQuery
  settleDays: number
  profiles: Set<string>
  history: MetricHistory | undefined
  /** The days this read asks for, fixed when it is scheduled so its cost is the cost charged. */
  gap?: { fromDay: string; toDay: string }
}

/** A profile's stored file and what it parsed to, kept until the text changes. */
interface Parsed {
  text: string
  result: { ok: true; document: MetricsDocument } | { ok: false; errors: string[] }
}

export class MetricsService {
  private readonly now: () => number
  private readonly parsed = new Map<string, Parsed>()
  /** Reads under way by slot key: a metric is read once at a time, whoever asks. */
  private readonly inflight = new Map<string, Promise<boolean>>()
  private readonly failures = new Map<string, Failure>()
  /** The slots left out of the last round by the connection's hourly budget. */
  private readonly budgetStale = new Set<string>()
  /** The requests each connection made in the last hour, with when. */
  private readonly spent = new Map<string, { at: number; cost: number }[]>()
  /** Connections a source asked to slow down, with until when: none of their metrics is read meanwhile. */
  private readonly paused = new Map<string, number>()
  /** The history each metric of a profile was last read from, by profile and metric id. */
  private readonly slots = new Map<string, Map<string, string>>()
  /** Metrics the alert engine still has to forget, by profile: tried again every round until it does. */
  private readonly pendingForget = new Map<string, Set<string>>()
  /** The demo's file once a label was edited: kept in memory, the demo never writes to disk. */
  private readonly demoText = new Map<string, string>()
  private readonly running = new Map<string, number>()
  private readonly waiting = new Map<string, (() => void)[]>()
  private readonly rounds = new Map<string, number>()
  private first: ReturnType<typeof setTimeout> | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private ticking = false

  constructor(private readonly deps: MetricsServiceDeps) {
    this.now = deps.now ?? Date.now
    this.restore()
  }

  /** Takes up what the last run left: limits and waits that have not passed, and what is still to forget. */
  private restore(): void {
    const stored = this.deps.state?.load(EMPTY_RUNTIME)
    if (!stored) return
    const now = this.now()
    const record = (value: unknown): [string, unknown][] => (value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [])
    for (const [id, list] of record(stored.spent)) {
      const recent = (Array.isArray(list) ? list : []).filter((t): t is { at: number; cost: number } => Number.isFinite(t?.at) && Number.isFinite(t?.cost) && t.at > now - HOUR_MS && t.at <= now)
      if (recent.length) this.spent.set(id, recent)
    }
    for (const [id, until] of record(stored.paused)) if (typeof until === 'number' && until > now) this.paused.set(id, until)
    for (const [key, f] of record(stored.failures)) {
      const failure = f as Partial<Failure> | null
      if (failure && Number.isFinite(failure.at) && Number.isFinite(failure.since) && Number.isFinite(failure.retryAt) && Number.isFinite(failure.streak) && failure.error && typeof failure.error.code === 'string') this.failures.set(key, failure as Failure)
    }
    for (const [profileId, map] of record(stored.slots)) this.slots.set(profileId, new Map(record(map).filter((e): e is [string, string] => typeof e[1] === 'string')))
    for (const [profileId, ids] of record(stored.forget)) if (Array.isArray(ids) && ids.length) this.pendingForget.set(profileId, new Set(ids.filter((id): id is string => typeof id === 'string')))
  }

  private persist(): void {
    if (!this.deps.state) return
    const now = this.now()
    const spent: MetricsRuntimeState['spent'] = {}
    for (const [id, list] of this.spent) {
      const recent = list.filter((t) => t.at > now - HOUR_MS)
      if (recent.length) spent[id] = recent
    }
    const paused: MetricsRuntimeState['paused'] = {}
    for (const [id, until] of this.paused) if (until > now) paused[id] = until
    // A failed read of a history nobody reads any more (a connection edited or deleted) is dropped after a week.
    for (const [key, failure] of this.failures) if (failure.at < now - FAILURE_KEPT_MS) this.failures.delete(key)
    this.deps.state.save({
      spent,
      paused,
      failures: Object.fromEntries(this.failures),
      slots: Object.fromEntries([...this.slots].map(([profileId, map]) => [profileId, Object.fromEntries(map)])),
      forget: Object.fromEntries([...this.pendingForget].filter(([, ids]) => ids.size > 0).map(([profileId, ids]) => [profileId, [...ids]]))
    })
  }

  // ---- the loop -------------------------------------------------------------------------------

  /** Reads what is due, for every profile with Health on, 45 s after the start and every 5 minutes. Not driven by the alert engine. */
  start(): void {
    if (this.first || this.timer) return
    this.first = setTimeout(() => {
      this.first = null
      void this.tick()
      this.timer = setInterval(() => void this.tick(), METRICS_LOOP_MS)
      this.timer.unref?.()
    }, METRICS_FIRST_DELAY_MS)
    this.first.unref?.()
  }

  stop(): void {
    if (this.first) clearTimeout(this.first)
    if (this.timer) clearInterval(this.timer)
    this.first = null
    this.timer = null
  }

  /** One round of the loop; a round still running makes the next one wait for its turn. */
  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const config = await this.deps.configuration.current()
      await this.readProfiles(
        config.profiles.map((p) => p.id),
        false
      )
    } catch {
      // The next round tries again; each metric keeps its own error.
    } finally {
      this.ticking = false
    }
  }

  // ---- reading --------------------------------------------------------------------------------

  /** Reads the profile's metrics that are due (any that are, when `force`: at most every 5 minutes) and answers when done. */
  async read(profileId: string, options: { force?: boolean } = {}): Promise<void> {
    await this.readProfiles([profileId], options.force === true)
  }

  /** The view after a forced read. */
  async refresh(profileId: string): Promise<MetricsView> {
    await this.read(profileId, { force: true })
    return this.view(profileId)
  }

  private async readProfiles(profileIds: string[], force: boolean): Promise<void> {
    const config = await this.deps.configuration.current()
    const now = this.now()
    const contexts = new Map<string, Promise<Ctx>>()
    const jobs = new Map<string, Job>()
    for (const profileId of profileIds) {
      await this.retryForget(profileId)
      if (!(await this.deps.enabled(profileId))) continue
      const document = this.documentOf(profileId)
      if (!document) continue
      const before = this.slots.get(profileId) ?? new Map<string, string>()
      const after = new Map<string, string>()
      const moved = new Set<string>()
      for (const spec of document.metrics) {
        if (spec.query.type === 'ratio') continue
        const ctx = await this.contextOf(config, spec, contexts)
        if (!ctx.ok) {
          // A connection that cannot be used right now (a missing secret) is not one pointed elsewhere.
          const kept = before.get(spec.id)
          if (kept) after.set(spec.id, kept)
          continue
        }
        const slot = slotOf(ctx.scope, spec.query)
        // The same metric now reads another project, workspace or host: its old days measured something else.
        if (before.has(spec.id) && before.get(spec.id) !== slot.key) moved.add(spec.id)
        after.set(spec.id, slot.key)
        const known = jobs.get(slot.key)
        if (known) {
          known.profiles.add(profileId)
          known.settleDays = Math.max(known.settleDays, metricSettleDays(spec))
          continue
        }
        jobs.set(slot.key, { slot, ctx, query: spec.query, settleDays: metricSettleDays(spec), profiles: new Set([profileId]), history: this.deps.history.read(slot.scope, slot.metric) })
      }
      this.slots.set(profileId, after)
      if (moved.size > 0) {
        for (const spec of document.metrics) {
          const members = ratioMembers(document, spec)
          if (members && (moved.has(members.numerator.id) || moved.has(members.denominator.id))) moved.add(spec.id)
        }
        await this.forgetIds(profileId, [...moved])
      }
    }

    const reads: { profiles: Set<string>; run: Promise<boolean> }[] = []
    const due: Job[] = []
    for (const job of jobs.values()) {
      const under = this.inflight.get(job.slot.key)
      if (under) {
        reads.push({ profiles: job.profiles, run: under })
        continue
      }
      const interval = force ? METRICS_FORCED_GAP_MS : job.ctx.refreshMs
      if (job.history && now - job.history.fetchedAt < interval) {
        this.budgetStale.delete(job.slot.key)
        continue
      }
      // A failed read waits for its back-off, unless the user asked to read now (a fix to the file,
      // the connection or the sign-in is checked at once). "Slow down" is never skipped: the source
      // asked for that pause, and the connection's pause below still applies.
      const failed = this.failures.get(job.slot.key)
      if (failed && failed.retryAt > now && !(force && failed.error.code !== 'rateLimited')) continue
      // "Slow down" is said to the whole connection: none of its metrics is read until it passes.
      if ((this.paused.get(job.ctx.connection.id) ?? 0) > now) continue
      due.push(job)
    }
    // The metrics read longest ago (or never) go first, so a budget that cannot cover all of them rotates.
    due.sort((a, b) => (a.history?.fetchedAt ?? 0) - (b.history?.fetchedAt ?? 0) || (a.slot.key < b.slot.key ? -1 : 1))
    // Reads one request answers together (several events of a project, several series of one saved
    // report) go out as one: a unit is one read, or the reads of one batch key over the same days.
    const units: Job[][] = []
    const open = new Map<string, Job[]>()
    for (const job of due) {
      const provider = job.ctx.provider
      job.gap = metricHistoryGap(job.history, now, provider.maxDays)
      const batch = provider.daysOfMany ? provider.batchKey?.(job.query) : undefined
      if (batch === undefined) {
        units.push([job])
        continue
      }
      const key = `${job.ctx.connection.id}|${batch}|${job.gap.fromDay}|${job.gap.toDay}`
      let unit = open.get(key)
      if (!unit || unit.length >= Math.max(1, provider.batchMax ?? Number.POSITIVE_INFINITY)) {
        unit = []
        open.set(key, unit)
        units.push(unit)
      }
      unit.push(job)
    }
    for (const unit of units) {
      const first = unit[0]!
      const gap = first.gap!
      // A read is charged what it costs the source (a provider may need one request per day) and is
      // never split; reads sent together cost the one request they share.
      const cost = unit.length > 1 ? 1 : Math.max(1, Math.round(first.ctx.provider.requests?.(first.query, gap.fromDay, gap.toDay) ?? 1))
      if (!this.reserve(first.ctx, now, cost, true)) {
        for (const job of unit) this.budgetStale.add(job.slot.key)
        continue
      }
      // One request for the unit; each of its reads then stores (or fails with) its own part.
      const shared =
        unit.length > 1
          ? this.limited(first.ctx, () =>
              first.ctx.provider.daysOfMany!(
                unit.map((j) => j.query),
                gap.fromDay,
                gap.toDay
              )
            )
          : undefined
      shared?.catch(() => undefined)
      // The reads of a request that fails wait the same time (the shortest of theirs), so they come due together again.
      const streak = shared ? Math.min(...unit.map((j) => (this.failures.get(j.slot.key)?.streak ?? 0) + 1)) : undefined
      unit.forEach((job, at) => {
        this.budgetStale.delete(job.slot.key)
        const run = (
          shared
            ? this.readJob(
                job,
                async () => {
                  const part = (await shared)[at]
                  if (part === undefined) throw new MetricResponseError('The source answered fewer series than it was asked for')
                  if (part instanceof Error) throw part
                  return part
                },
                streak
              )
            : this.limited(job.ctx, () => this.readJob(job))
        ).finally(() => this.inflight.delete(job.slot.key))
        this.inflight.set(job.slot.key, run)
        reads.push({ profiles: job.profiles, run })
      })
    }

    const results = await Promise.all(reads.map(async (r) => ({ profiles: r.profiles, changed: await r.run })))
    const at = this.now()
    for (const profileId of profileIds) this.rounds.set(profileId, at)
    const changed = new Set<string>()
    for (const r of results) if (r.changed) for (const p of r.profiles) changed.add(p)
    this.persist()
    for (const p of changed) this.deps.changed(p)
  }

  /**
   * Takes `cost` requests of the connection's hourly budget; false when they do not fit. A
   * `scheduled` read leaves the part kept for reads by hand. The demo has no budget.
   */
  private reserve(ctx: Extract<Ctx, { ok: true }>, now: number, cost: number, scheduled = false): boolean {
    if (this.deps.demoProvider) return true
    const budget = METRIC_BUDGETS[ctx.connection.provider] ?? DEFAULT_BUDGET
    const limit = budget.perHour - (scheduled ? budget.kept : 0)
    const recent = (this.spent.get(ctx.connection.id) ?? []).filter((t) => t.at > now - HOUR_MS)
    if (recent.reduce((sum, t) => sum + t.cost, 0) + cost > limit) {
      this.spent.set(ctx.connection.id, recent)
      return false
    }
    recent.push({ at: now, cost })
    this.spent.set(ctx.connection.id, recent)
    return true
  }

  /**
   * Runs `task` once fewer than the connection's concurrency of its reads are under way. Reads the
   * user waits for (`byHand`) have their own few places, so a round of background reads never makes them wait.
   */
  private async limited<T>(ctx: Extract<Ctx, { ok: true }>, task: () => Promise<T>, byHand = false): Promise<T> {
    if (this.deps.demoProvider) return task()
    const id = byHand ? `${ctx.connection.id}|by-hand` : ctx.connection.id
    const max = byHand ? METRICS_BY_HAND_CONCURRENCY : (METRIC_BUDGETS[ctx.connection.provider] ?? DEFAULT_BUDGET).concurrency
    while ((this.running.get(id) ?? 0) >= max) await new Promise<void>((resolve) => this.waiting.set(id, [...(this.waiting.get(id) ?? []), resolve]))
    this.running.set(id, (this.running.get(id) ?? 0) + 1)
    try {
      return await task()
    } finally {
      this.running.set(id, (this.running.get(id) ?? 1) - 1)
      const queue = this.waiting.get(id)
      queue?.shift()?.()
    }
  }

  /**
   * The days a history lacks, from one query to the source or from `days` (its part of a request
   * shared with other reads, which wait `waitStreak` failures' time when it fails); true when what
   * is stored (or the error shown) changed.
   */
  private async readJob(job: Job, days?: () => Promise<MetricDay[]>, waitStreak?: number): Promise<boolean> {
    const { slot, ctx } = job
    const before = this.deps.history.read(slot.scope, slot.metric)
    const failedBefore = this.failures.get(slot.key)
    try {
      const gap = job.gap ?? metricHistoryGap(before, this.now(), ctx.provider.maxDays)
      const read = days ? await days() : await ctx.provider.days(job.query, gap.fromDay, gap.toDay)
      const after = mergeMetricHistory(before, read, gap.fromDay, this.now(), job.settleDays)
      this.deps.history.write(slot.scope, slot.metric, after)
      this.failures.delete(slot.key)
      return Boolean(failedBefore) || JSON.stringify(before?.days) !== JSON.stringify(after.days)
    } catch (error) {
      const at = this.now()
      const streak = (failedBefore?.streak ?? 0) + 1
      const wait = error instanceof MetricRateLimitError ? Math.max(1000, error.retryAfterMs ?? METRICS_RATE_LIMIT_WAIT_MS) : Math.min(METRICS_BACKOFF_MAX_MS, METRICS_BACKOFF_BASE_MS * 2 ** (Math.min(streak, waitStreak ?? streak) - 1))
      const mapped = metricErrorOf(error, ctx.secret)
      if (error instanceof MetricRateLimitError) this.paused.set(ctx.connection.id, at + wait)
      this.failures.set(slot.key, { at, since: failedBefore?.since ?? at, streak, retryAt: at + wait, error: mapped })
      return failedBefore?.error.code !== mapped.code
    }
  }

  // ---- connections ----------------------------------------------------------------------------

  /** The provider, history scope and refresh interval of the connection a metric names, or why there is none. */
  private contextOf(config: WorkhubConfig, spec: MetricSpec, cache: Map<string, Promise<Ctx>>): Promise<Ctx> {
    const wanted = METRIC_QUERY_PROVIDER[spec.query.type as MetricQuery['type']]
    const id = spec.connection ?? ''
    const cacheKey = `${id}|${wanted}`
    let hit = cache.get(cacheKey)
    if (!hit) {
      hit = this.resolveContext(config, id, wanted)
      cache.set(cacheKey, hit)
    }
    return hit
  }

  private async resolveContext(config: WorkhubConfig, id: string, wanted: string | undefined, interactive = false): Promise<Ctx> {
    const demo = this.deps.demoProvider
    if (demo) {
      const connection: Connection = { id, kind: 'metrics', provider: wanted ?? 'demo', name: id, settings: {} }
      return { ok: true, connection, provider: demo, scope: sha(`demo|${id}`), secret: null, refreshMs: metricRefreshMinutes(connection) * 60_000, connectionKey: id }
    }
    const connection = config.connections.find((c) => c.id === id)
    if (!connection) return { ok: false, error: { code: 'noConnection' } }
    if (connection.provider !== wanted) return { ok: false, error: { code: 'providerMismatch' }, connection }
    const secret = connection.secretRef ? await this.deps.secrets.get(connection.secretRef) : null
    let built: BuiltMetricProvider
    try {
      built = interactive ? this.deps.providerFor(connection, secret, { interactive: true }) : this.deps.providerFor(connection, secret)
    } catch (error) {
      return { ok: false, error: metricErrorOf(error, secret), connection }
    }
    if ('missing' in built) return { ok: false, error: built.missing === 'incomplete' ? { code: 'incomplete', ...(built.detail ? { detail: built.detail.slice(0, DETAIL_MAX) } : {}) } : { code: 'providerMismatch' }, connection }
    return { ok: true, connection, provider: built.provider, scope: scopeOf(connection, secret), secret, refreshMs: metricRefreshMinutes(connection) * 60_000, connectionKey: connection.id }
  }

  // ---- what is stored, as the screens use it --------------------------------------------------

  /** The profile's metrics file (the demo's own in the demo); undefined without one. A file that no longer parses is `{ ok: false }`. */
  private fileOf(profileId: string): Parsed | undefined {
    const text = this.deps.demoProvider ? (this.demoText.get(profileId) ?? DEMO_METRICS_TEXT) : this.deps.sets.get(profileId)
    if (text === null) return undefined
    const known = this.parsed.get(profileId)
    if (known?.text === text) return known
    const next: Parsed = { text, result: parseText(text) }
    this.parsed.set(profileId, next)
    return next
  }

  private documentOf(profileId: string): MetricsDocument | undefined {
    const file = this.fileOf(profileId)
    return file?.result.ok ? file.result.document : undefined
  }

  /** Each metric's connection context and stored history, read from disk only. */
  private async stored(document: MetricsDocument): Promise<{ ctx: Map<string, Ctx>; history: Map<string, MetricHistory | undefined>; slot: Map<string, Slot> }> {
    const config = await this.deps.configuration.current()
    const cache = new Map<string, Promise<Ctx>>()
    const ctx = new Map<string, Ctx>()
    const history = new Map<string, MetricHistory | undefined>()
    const slot = new Map<string, Slot>()
    for (const spec of document.metrics) {
      if (spec.query.type === 'ratio') continue
      const c = await this.contextOf(config, spec, cache)
      ctx.set(spec.id, c)
      if (!c.ok) continue
      const s = slotOf(c.scope, spec.query)
      slot.set(spec.id, s)
      history.set(spec.id, this.deps.history.read(s.scope, s.metric))
    }
    return { ctx, history, slot }
  }

  /** Why a metric has no fresh reading: its connection, or its last failed read. */
  private errorOf(id: string, s: Awaited<ReturnType<MetricsService['stored']>>): { error?: MetricRowError; stale?: 'budget' | 'backoff' } {
    const c = s.ctx.get(id)
    if (!c) return {}
    if (!c.ok) return { error: c.error }
    const key = s.slot.get(id)!.key
    const failed = this.failures.get(key)
    if (failed) return { error: failed.error, ...(failed.retryAt > this.now() ? { stale: 'backoff' as const } : {}) }
    if ((this.paused.get(c.connection.id) ?? 0) > this.now()) return { stale: 'backoff' }
    return this.budgetStale.has(key) ? { stale: 'budget' } : {}
  }

  /** What the Metrics tab shows; never asks a source. */
  async view(profileId: string): Promise<MetricsView> {
    const enabled = await this.deps.enabled(profileId)
    const demo = this.deps.demoProvider !== undefined
    const file = this.fileOf(profileId)
    const updatedAt = this.rounds.get(profileId)
    const head = { enabled, demo, ...(updatedAt ? { updatedAt } : {}) }
    if (!file) return { ...head, hasDocument: false, metrics: [] }
    if (!file.result.ok) return { ...head, hasDocument: true, documentErrors: file.result.errors.slice(0, 10), metrics: [] }
    const document = file.result.document
    const s = await this.stored(document)
    const historyOf = (spec: MetricSpec) => s.history.get(spec.id)
    const config = await this.deps.configuration.current()
    const today = localDay(this.now())
    const yesterday = addDays(today, -1)
    const metrics = document.metrics.map((spec): MetricRow => {
      const kind = shownKind(spec)
      const row: MetricRow = {
        id: spec.id,
        label: spec.label,
        kind,
        direction: spec.direction,
        type: spec.query.type,
        days: [],
        lagDays: metricLagDays(document, spec),
        ...(spec.link ? { link: spec.link } : {}),
        ...(spec.description ? { description: spec.description } : {}),
        ...(spec.goal ? { goal: spec.goal } : {})
      }
      const splits = expectedBreakdowns(spec)
      if (splits.length > 0) row.breakdowns = splits
      let problem: { error?: MetricRowError; stale?: 'budget' | 'backoff' } = {}
      if (spec.query.type === 'ratio') {
        const members = ratioMembers(document, spec)
        if (!members) problem = { error: { code: 'unknownMember' } }
        else problem = [members.numerator.id, members.denominator.id].map((id) => this.errorOf(id, s)).find((p) => p.error || p.stale) ?? {}
      } else {
        const c = s.ctx.get(spec.id)
        const connection = c?.connection ?? config.connections.find((x) => x.id === spec.connection)
        if (spec.connection) row.connectionId = spec.connection
        if (connection) {
          row.connectionName = connection.name || connection.id
          row.provider = connection.provider
        }
        problem = this.errorOf(spec.id, s)
      }
      const stored = metricStored(document, spec, historyOf)
      if (stored) {
        row.days = stored.days.slice(-VIEW_DAYS).map((d) => ({ day: d.day, value: d.value }))
        const t = stored.days.find((d) => d.day === today)
        const y = stored.days.find((d) => d.day === yesterday)
        if (t) row.today = t.value
        if (y) row.yesterday = y.value
        row.fetchedAt = stored.fetchedAt
        // The screen reads a count's day without a value as zero from here on: not for a chart with its own period.
        if (spec.query.type !== 'moengage.chart') row.readFrom = stored.readFrom
        if (spec.query.type === 'ratio' && !spec.query.over100 && stored.days.some((d) => d.value > 100)) row.warning = 'ratioOver100'
        row.status = statusOf(document, spec, stored, today)
      }
      if (problem.error) row.error = problem.error
      if (problem.stale) row.stale = problem.stale
      return row
    })
    const personSources = personSourcesOf(document, config)
    const views = viewsOf(document, config, this.deps.demoProvider !== undefined)
    return {
      ...head,
      hasDocument: true,
      metrics,
      ...(config.connections.some((c) => c.provider === 'moengage') ? { campaignConnection: true } : {}),
      ...(personSources.length ? { personSources: personSources.map(({ spec: _spec, ...info }) => info) } : {}),
      ...(document.logs?.length ? { logSources: document.logs.map((l) => ({ id: l.id, label: l.label })) } : {}),
      ...(views.length ? { views } : {})
    }
  }

  /**
   * What looking into a day or a person needs from the reader: the profile's file, a connection's
   * provider, and the same hourly budget, concurrency and rate-limit pause as the daily reads.
   */
  insightAccess(): InsightAccess {
    return {
      now: () => this.now(),
      demo: this.deps.demoProvider !== undefined,
      hasFile: (profileId) => this.fileOf(profileId) !== undefined,
      document: (profileId) => this.documentOf(profileId),
      config: async () => this.deps.configuration.current(),
      context: async (connectionId, wanted) => {
        const ctx = await this.resolveContext(await this.deps.configuration.current(), connectionId, wanted, true)
        return ctx.ok ? { ok: true, connection: ctx.connection, provider: ctx.provider, secret: ctx.secret } : { ok: false, error: ctx.error }
      },
      charge: (connection, cost) => {
        const fits = this.reserve({ connection } as Extract<Ctx, { ok: true }>, this.now(), cost)
        if (fits) this.persist()
        return fits
      },
      limited: (connection, task) => this.limited({ connection } as Extract<Ctx, { ok: true }>, task, true),
      pausedUntil: (connectionId) => (this.deps.demoProvider ? 0 : (this.paused.get(connectionId) ?? 0)),
      pause: (connectionId, until) => {
        this.paused.set(connectionId, Math.max(this.paused.get(connectionId) ?? 0, until))
        this.persist()
      }
    }
  }

  /** The profile's metrics as a source of the alert engine: definitions from the file, samples from what is stored; never a source call. */
  sourceFor(profileId: string): MetricSource {
    return {
      id: METRICS_SOURCE,
      definitions: (): readonly MetricDefinition[] => {
        const document = this.documentOf(profileId)
        return document ? metricDefinitions(document) : []
      },
      collect: async (_profile: string, now: number): Promise<MetricCollection> => {
        const document = this.documentOf(profileId)
        if (!document) return { samples: [], covered: [] }
        const s = await this.stored(document)
        // Since when a metric's reads fail (for a ratio, either member's): what turns days that wait for a read into "missing data".
        const failingOf = (spec: MetricSpec): number | undefined => {
          const key = s.slot.get(spec.id)?.key
          return key ? this.failures.get(key)?.since : undefined
        }
        const failingSince = (spec: MetricSpec): number | undefined => {
          const members = ratioMembers(document, spec)
          if (!members) return failingOf(spec)
          const both = [failingOf(members.numerator), failingOf(members.denominator)].filter((n): n is number => n !== undefined)
          return both.length ? Math.min(...both) : undefined
        }
        return metricSamples(document, (spec) => s.history.get(spec.id), now, failingSince)
      }
    }
  }

  /** The metric parts of a flow map: each metric's stored days, or the reason there are none. */
  async flowMetrics(profileId: string, environmentId: string, map: FlowMap): Promise<{ metrics: Record<string, FlowMetricReading>; errors: Record<string, string> }> {
    const metrics: Record<string, FlowMetricReading> = {}
    const errors: Record<string, string> = {}
    const parts = flowMetricParts(map)
    if (parts.length === 0) return { metrics, errors }
    const document = this.documentOf(profileId)
    const s = document ? await this.stored(document) : undefined
    const today = localDay(this.now())
    const yesterday = addDays(today, -1)
    for (const part of parts) {
      const spec = document?.metrics.find((m) => m.id === part.id)
      if (!document || !s || !spec) {
        errors[part.key] = flowMetricErrorText('unknownMetric')
        continue
      }
      if (spec.environments && !spec.environments.includes(environmentId)) {
        errors[part.key] = flowMetricErrorText('notInEnvironment')
        continue
      }
      const stored = metricStored(document, spec, (m) => s.history.get(m.id))
      if (!stored) {
        const ids = ratioMembers(document, spec) ? [ratioMembers(document, spec)!.numerator.id, ratioMembers(document, spec)!.denominator.id] : [spec.id]
        const failed = ids.some((id) => this.errorOf(id, s).error)
        errors[part.key] = flowMetricErrorText(failed ? 'failed' : 'notRead')
        continue
      }
      const t = stored.days.find((d) => d.day === today)
      const y = stored.days.find((d) => d.day === yesterday)
      metrics[part.key] = {
        id: spec.id,
        label: spec.label,
        kind: shownKind(spec),
        ...(t ? { today: t.value } : {}),
        ...(y ? { yesterday: y.value } : {}),
        days: stored.days.slice(-SHOWN_DAYS).map((d) => ({ day: d.day, value: d.value })),
        fetchedAt: stored.fetchedAt
      }
    }
    return { metrics, errors }
  }

  // ---- the file -------------------------------------------------------------------------------

  /** The stored file as text (the demo's in the demo); null without one. */
  document(profileId: string): string | null {
    return this.fileOf(profileId)?.text ?? null
  }

  exportDocument(profileId: string): string | null {
    return this.document(profileId)
  }

  /** Validates and stores `text` as the profile's metrics file; the metrics that are gone or now read something else are forgotten by the alert engine. */
  async importDocument(profileId: string, text: string): Promise<MetricsImportResult> {
    if (this.deps.demoProvider) return { ok: false, reason: 'demo' }
    if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > METRICS_FILE_MAX_BYTES) return { ok: false, reason: 'tooBig' }
    const parsed = parseText(text)
    if (!parsed.ok) return { ok: false, reason: 'invalid', errors: parsed.errors }
    const before = this.documentOf(profileId)
    const replaced = this.deps.sets.get(profileId) !== null
    this.deps.sets.put(profileId, text)
    this.parsed.delete(profileId)
    const gone = changedMetricIds(before, parsed.document)
    // They start again under the new file: where they were read from before says nothing about it.
    for (const id of gone) this.slots.get(profileId)?.delete(id)
    await this.forgetIds(profileId, gone)
    this.deps.changed(profileId)
    return { ok: true, metrics: parsed.document.metrics.length, replaced }
  }

  /**
   * Gives one metric of the profile's file a new label, from the Metrics tab. Only the label of the
   * stored file changes: what is read, its stored days and its alerts stay. The file is written back
   * as formatted JSON, so an export shows the new label.
   */
  async rename(profileId: string, metricId: string, label: string): Promise<MetricsRenameResult> {
    const clean = typeof label === 'string' ? label.trim() : ''
    if (!clean || clean.length > LABEL_MAX) return { ok: false, reason: 'invalid' }
    const file = this.fileOf(profileId)
    if (!file?.result.ok) return { ok: false, reason: 'noFile' }
    const raw = JSON.parse(file.text) as { metrics?: { id?: unknown; label?: unknown }[] }
    const metric = raw.metrics?.find((m) => m.id === metricId)
    if (!metric) return { ok: false, reason: 'unknown' }
    if (metric.label === clean) return { ok: true }
    metric.label = clean
    const text = JSON.stringify(raw, null, 2)
    if (!parseText(text).ok) return { ok: false, reason: 'invalid' }
    if (this.deps.demoProvider) this.demoText.set(profileId, text)
    else this.deps.sets.put(profileId, text)
    this.parsed.delete(profileId)
    this.deps.changed(profileId)
    return { ok: true }
  }

  /** Deletes the profile's file and makes the alert engine forget its metrics; false when it had none. */
  async removeDocument(profileId: string): Promise<boolean> {
    if (this.deps.demoProvider) return false
    const before = this.documentOf(profileId)
    const removed = this.deps.sets.remove(profileId)
    this.parsed.delete(profileId)
    if (!removed) return false
    await this.forgetIds(profileId, before?.metrics.map((m) => m.id) ?? [])
    this.deps.changed(profileId)
    return true
  }

  /** Removes the files of profiles that no longer exist, and has their metrics forgotten. Never prunes against an empty list: that is a config that failed to load. */
  async pruneProfiles(existingProfileIds: readonly string[]): Promise<void> {
    if (this.deps.demoProvider || existingProfileIds.length === 0) return
    const keep = new Set(existingProfileIds)
    for (const profileId of this.deps.sets.list()) {
      if (keep.has(profileId)) continue
      const before = this.documentOf(profileId)
      this.deps.sets.remove(profileId)
      this.parsed.delete(profileId)
      this.rounds.delete(profileId)
      this.slots.delete(profileId)
      await this.forgetIds(profileId, before?.metrics.map((m) => m.id) ?? [])
    }
  }

  /**
   * Has the alert engine forget these metrics of the profile. The ids are noted first, so a forget
   * that fails (or an app closed in between) is done again on the next round instead of leaving the
   * old series under the new file.
   */
  private async forgetIds(profileId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return
    const pending = this.pendingForget.get(profileId) ?? new Set<string>()
    for (const id of ids) pending.add(id)
    this.pendingForget.set(profileId, pending)
    this.persist()
    await this.retryForget(profileId)
  }

  private async retryForget(profileId: string): Promise<void> {
    const pending = this.pendingForget.get(profileId)
    if (!pending || pending.size === 0) return
    const ids = [...pending]
    try {
      await this.deps.forget(profileId, ids)
    } catch {
      return
    }
    for (const id of ids) pending.delete(id)
    if (pending.size === 0) this.pendingForget.delete(profileId)
    this.persist()
  }

  /** Which profiles' files name which connections (the "used by" of Settings → Connections). */
  usage(): MetricsConnectionUse[] {
    const out: MetricsConnectionUse[] = []
    for (const profileId of this.deps.sets.list().slice().sort()) {
      const document = this.documentOf(profileId)
      if (!document) continue
      const ids = new Set([...document.metrics.flatMap((m) => (m.connection ? [m.connection] : [])), ...(document.logs ?? []).map((l) => l.connection), ...(document.users ?? []).map((u) => u.connection)])
      for (const connectionId of [...ids].sort()) out.push({ connectionId, profileId })
    }
    return out
  }

  /** Checks a connection as typed in Settings (saved or not): the secret is the typed one, or the saved one for `keep`. */
  async test(probe: Connection, change: SecretChange): Promise<ConnectionTest> {
    if (this.deps.demoProvider) return this.deps.demoProvider.test()
    const resolved = await secretForConnectionTest(await this.deps.configuration.current(), this.deps.secrets, probe, change)
    if (!resolved.ok) return resolved
    let built: BuiltMetricProvider
    try {
      built = this.deps.providerFor(probe, resolved.secret)
    } catch (error) {
      return { ok: false, error: metricErrorOf(error, resolved.secret).detail ?? 'The connection is not valid' }
    }
    if ('missing' in built) return { ok: false, error: built.missing === 'unsupported' ? 'This metric source is not supported yet' : `The ${built.detail ?? 'connection'} is missing or invalid` }
    try {
      return await built.provider.test()
    } catch (error) {
      return { ok: false, error: metricErrorOf(error, resolved.secret).detail ?? 'The test failed' }
    }
  }
}

/**
 * The traffic light of a metric's last complete day: the newest day old enough to be scored
 * (`metricLagDays`) that was read after it ended. A count's day read with nothing stored is 0.
 */
export function statusOf(document: MetricsDocument, spec: MetricSpec, stored: MetricStored, today: string): MetricStatusResult {
  const newest = addDays(today, -Math.max(1, metricLagDays(document, spec)))
  const complete = addDays(stored.readThrough, -1)
  const day = complete < newest ? complete : newest
  const absentIsZero = metricAbsentIsZero(spec) && day >= stored.readFrom
  return metricStatus({ days: stored.days, kind: metricKind(spec), direction: spec.direction, ...(spec.goal ? { goal: spec.goal } : {}), day, absentIsZero })
}

/** The file's views as the renderer gets them: log sources with their labels, a funnel's steps with theirs. */
export function viewsOf(document: MetricsDocument, config: Pick<WorkhubConfig, 'connections'> = { connections: [] }, demo = false): MetricViewInfo[] {
  const logLabel = new Map((document.logs ?? []).map((l) => [l.id, l.label]))
  const metricLabel = new Map(document.metrics.map((m) => [m.id, m.label]))
  /**
   * A people funnel runs only in the demo or on a Mixpanel connection that signs in with the user's
   * own account (`ok`). `signIn`: a Mixpanel connection that does not. `other`: no such connection,
   * or not a Mixpanel one: signing in would not fix that, so the read itself says what is wrong.
   */
  const canRun = (connectionId: string): 'ok' | 'signIn' | 'other' => {
    if (demo) return 'ok'
    const c = config.connections.find((x) => x.id === connectionId)
    if (c === undefined || c.provider !== 'mixpanel') return 'other'
    return connectionSignsIn(c) ? 'ok' : 'signIn'
  }
  const peopleFunnelOf = (v: MetricViewSpec): MetricViewPeopleFunnel | undefined => {
    const spec = resolvePeopleFunnel(document, v)
    if (!spec) return undefined
    const can = canRun(spec.connection)
    const labels = (spec.steps ?? []).map((st) => st.label ?? st.event)
    const skipped = spec.skipped.length ? { skipped: spec.skipped } : {}
    if (!spec.explicit) return can === 'ok' ? { steps: true, saved: false, windowDays: spec.windowDays, labels, ...skipped } : undefined
    // A block the file wrote always gets an answer: its tabs, or why they cannot be read.
    const offered = can !== 'signIn'
    const saved = offered && spec.savedReports.length > 0
    return { steps: offered && spec.steps !== undefined, saved, ...(saved && spec.savedReports.length > 1 ? { savedReports: spec.savedReports } : {}), ...(can === 'signIn' ? { needsSignIn: true } : {}), windowDays: spec.windowDays, labels, ...skipped }
  }
  return (document.views ?? []).map((v) => ({
    id: v.id,
    label: v.label,
    ...(v.description ? { description: v.description } : {}),
    ...(v.group ? { group: v.group } : {}),
    ...(v.link ? { link: v.link } : {}),
    metrics: [...v.metrics],
    logs: [...new Set(v.logs ?? [])].map((id) => ({ id, label: logLabel.get(id) ?? id })),
    ...(v.flowMap ? { flowMap: v.flowMap } : {}),
    ...(v.funnel
      ? {
          funnel: {
            steps: v.funnel.steps.map((st) => ({ metric: st.metric, label: st.label ?? metricLabel.get(st.metric) ?? st.metric })),
            reasons: (v.funnel.reasons ?? []).map((r) => ({ step: r.step, metric: r.metric, by: r.by, ...(r.labels ? { labels: { ...r.labels } } : {}), ...(r.pass !== undefined ? { pass: r.pass } : {}) }))
          }
        }
      : {}),
    ...(v.summary ? { summary: v.summary } : {}),
    ...(v.markers ? { markers: [...v.markers] } : {}),
    ...(peopleFunnelOf(v) ? { peopleFunnel: peopleFunnelOf(v) } : {})
  }))
}

/**
 * How a metric's value is shown: a ratio is a percentage on screen even when it may pass 100 and the
 * alert rules score it like a count (`metricKind`).
 */
function shownKind(spec: MetricSpec): 'count' | 'rate' {
  return spec.query.type === 'ratio' ? 'rate' : metricKind(spec)
}

function parseText(text: string): { ok: true; document: MetricsDocument } | { ok: false; errors: string[] } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['The file is not valid JSON'] }
  }
  return parseMetricsDocument(raw)
}

function slotOf(scope: string, query: MetricQuery): Slot {
  const metric = sha(metricHistoryKey(query))
  return { scope, metric, key: `${scope}|${metric}` }
}

/** What a connection reads: provider, endpoint, who it signs in as and the secret (hashed). Changing any starts a new history. */
export function scopeOf(connection: Connection, secret: string | null): string {
  const s = connection.settings
  const identity =
    connection.provider === 'mixpanel'
      ? [s[METRIC_CONNECTION_SETTINGS.username] ?? '', s[METRIC_CONNECTION_SETTINGS.projectId] ?? '']
      : connection.provider === 'moengage'
        ? // Signed in, the account (and its workspace) is the sign-in's: the connection is what tells histories apart.
          connectionSignsIn(connection)
          ? ['signIn', connection.id]
          : [s[METRIC_CONNECTION_SETTINGS.workspaceId] ?? '']
        : [s[HEALTH_CONNECTION_SETTINGS.auth] ?? '', s[HEALTH_CONNECTION_SETTINGS.username] ?? '']
  return sha(JSON.stringify([connection.provider, (connection.endpoint ?? '').trim(), identity, sha(secret ?? '')]))
}
