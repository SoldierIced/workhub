/**
 * Looking into a metric's day, into one person and into a campaign, in the main process. They are
 * asked for when the user opens them, never on a timer. A day's people and a person's events can
 * name people, so nothing of them is written to disk: an answer is kept in memory for a few minutes
 * so opening it again does not spend the source's small hourly budget twice. The one thing stored
 * is the numbers of a campaign that is over (never what its message said): see `campaignIsOver`.
 */
import { createHash } from 'node:crypto'
import {
  BREAKDOWN_STEPS,
  isDay,
  labelValue,
  LOG_SOURCE_PROVIDER,
  localDay,
  addDays,
  METRIC_HISTORY_DAYS,
  METRIC_QUERY_PROVIDER,
  MetricRateLimitError,
  metricSettleDays,
  insightRange,
  peopleFunnelSteps,
  personId,
  ratioMembers,
  resolvePeopleFunnel,
  segmentsOnDay,
  USER_LOOKUP_DAYS,
  USER_SOURCE_PROVIDER,
  type CampaignDetail,
  type CampaignGoal,
  type CampaignGoalCount,
  type KeptIds,
  type LogSourceSpec,
  type MetricBreakdown,
  type MetricQuery,
  type MetricSpec,
  type MetricsDocument,
  type PeopleFunnelPlan,
  type PersonActivity,
  type SegmentOnDay,
  type StateStore,
  type UserLookupDays
} from '@workhub/core'
import {
  BREAKDOWN_OTHER,
  BREAKDOWN_RANGE_DAYS,
  BREAKDOWN_TOP_SEGMENTS,
  type BreakdownRangeDays,
  type BreakdownSegmentDays,
  type CampaignDetailResult,
  type CampaignDetailView,
  type DayBreakdown,
  type DayLogs,
  type InsightProblem,
  type MetricBreakdownDays,
  type MetricBreakdownDaysResult,
  type MetricDayDetail,
  type MetricDayDetailResult,
  type MoEngageCampaignsResult,
  PEOPLE_FUNNEL_RANGE_DAYS,
  type PeopleFunnel,
  type PeopleFunnelRangeDays,
  type PeopleFunnelResult,
  type PeopleFunnelSource,
  type PersonLookupEvent,
  type PersonLookupResult,
  type PersonLookupSource
} from '../shared/metrics-api'
import { expectedBreakdowns, metricErrorOf, METRICS_RATE_LIMIT_WAIT_MS, personSourcesOf, type InsightAccess, type InsightContext, type PersonSourceOf } from './metrics-service'

export { expectedBreakdowns }

/** How long an opened day is answered from memory. */
export const DAY_DETAIL_CACHE_MS = 10 * 60_000
/** Days kept in that memory at most (each can list people). */
const DAY_DETAIL_CACHE_MAX = 50
const DAY_MS = 86_400_000

type Ready = Extract<InsightContext, { ok: true }>

/** A group of a log source with its label, when the file labels the value (`valueLabels` of its `groupField`). */
function labeled(source: LogSourceSpec, segment: SegmentOnDay): SegmentOnDay {
  if (!source.groupField) return segment
  const label = labelValue(source, source.groupField, segment.segment)
  return label === segment.segment ? segment : { ...segment, label }
}

/**
 * A split's segments over `days`: a count's top 8 by total and the rest summed as `$other`; a
 * rate's (a funnel's steps) in their order, without a rest, since rates do not add up.
 */
export function rangeSegments(split: Pick<MetricBreakdown, 'kind' | 'segments' | 'truncated'>, days: readonly string[]): { segments: BreakdownSegmentDays[]; truncated: boolean } {
  const rate = split.kind === 'rate'
  const all = split.segments.map((s): BreakdownSegmentDays => {
    const byDay = new Map(s.days.map((d) => [d.day, d.value]))
    const values = days.map((d) => byDay.get(d) ?? (rate ? null : 0))
    const known = values.filter((v): v is number => v !== null)
    const sum = known.reduce((a, b) => a + b, 0)
    return { segment: s.segment, values, total: rate ? (known.length ? Math.round((sum / known.length) * 100) / 100 : 0) : sum }
  })
  if (rate) return { segments: all.slice(0, BREAKDOWN_TOP_SEGMENTS), truncated: split.truncated || all.length > BREAKDOWN_TOP_SEGMENTS }
  const shown = all.filter((s) => s.total > 0).sort((a, b) => b.total - a.total || (a.segment < b.segment ? -1 : 1))
  const top = shown.slice(0, BREAKDOWN_TOP_SEGMENTS)
  const rest = shown.slice(BREAKDOWN_TOP_SEGMENTS)
  if (rest.length > 0) top.push({ segment: BREAKDOWN_OTHER, values: days.map((_, i) => rest.reduce((a, s) => a + (s.values[i] ?? 0), 0)), total: rest.reduce((a, s) => a + s.total, 0) })
  return { segments: top, truncated: split.truncated }
}

/** Days after a one-time campaign went out when its numbers are taken as final (the default `settleDays` of a metric). */
export const CAMPAIGN_SETTLED_DAYS = 3
/** Campaigns whose numbers are kept; past it, the ones stored longest ago are dropped. */
export const CAMPAIGNS_STORED_MAX = 300

/** A campaign's numbers as stored: everything of `CampaignDetail` but what the message said. */
export type StoredCampaign = Omit<CampaignDetail, 'title' | 'message'>
/** The stored campaigns, by connection and campaign (`campaignStoreKey`), with when each was stored. */
export interface CampaignsStored {
  campaigns: Record<string, { at: number; campaign: StoredCampaign }>
}

/** The key of a stored campaign: the connection as it is set up (another workspace is another campaign) and the campaign's id. */
export function campaignStoreKey(connection: unknown, campaignId: string): string {
  return createHash('sha256').update(JSON.stringify([connection, campaignId])).digest('hex').slice(0, 32)
}

/** The least time between two reads of a campaign the user asked to read again: the answer just read is given meanwhile. */
export const CAMPAIGN_FRESH_GAP_MS = 5 * 60_000

/**
 * A campaign whose numbers will not change any more: a one-time campaign (the source says so) read
 * some whole days after the day it went out, with those days inside what was read. The days are the
 * most of `CAMPAIGN_SETTLED_DAYS`, the metric's own `settleDays` and the campaign's attribution
 * window (a goal's event still counts until it closes) plus one.
 */
export function campaignIsOver(campaign: CampaignDetail, now: number, settleDays = 0): boolean {
  if (campaign.sentAt === undefined || campaign.deliveryType === undefined || !/^one[\s_-]?time$/i.test(campaign.deliveryType)) return false
  const window = campaign.attributionHours !== undefined ? Math.ceil(campaign.attributionHours / 24) + 1 : 0
  const last = addDays(localDay(campaign.sentAt), Math.max(CAMPAIGN_SETTLED_DAYS, Math.floor(settleDays), window))
  return localDay(now) > last && campaign.toDay >= last
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const numbersOf = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries(isRecord(v) ? v : {}).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1])))
const textOf = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' && v.length <= 400 ? v : undefined)

/**
 * A stored campaign as read back: rebuilt field by field, so a damaged row gives nothing (the
 * campaign is then read from its source) and no field of another shape reaches the screen. The
 * message's title and text are never taken, whatever the row holds.
 */
export function storedCampaignOf(value: unknown): StoredCampaign | undefined {
  if (!isRecord(value)) return undefined
  const id = textOf(value['id'])
  const fromDay = textOf(value['fromDay'])
  const toDay = textOf(value['toDay'])
  if (!id || !fromDay || !toDay || !isDay(fromDay) || !isDay(toDay) || !isRecord(value['totals']) || !Array.isArray(value['goals']) || !Array.isArray(value['platforms'])) return undefined
  const count = (v: unknown): CampaignGoalCount | undefined => {
    if (!isRecord(v) || typeof v['people'] !== 'number' || typeof v['times'] !== 'number') return undefined
    return { people: v['people'], times: v['times'], ...(typeof v['rate'] === 'number' ? { rate: v['rate'] } : {}) }
  }
  const goals: CampaignGoal[] = []
  for (const g of value['goals']) {
    const name = isRecord(g) ? textOf(g['name']) : undefined
    if (!isRecord(g) || !name) return undefined
    const event = textOf(g['event'])
    const viewed = count(g['viewed'])
    const clicked = count(g['clicked'])
    goals.push({ name, ...(event ? { event } : {}), ...(g['primary'] === true ? { primary: true } : {}), ...(viewed ? { viewed } : {}), ...(clicked ? { clicked } : {}) })
  }
  const platforms: StoredCampaign['platforms'] = []
  for (const p of value['platforms']) {
    const platform = isRecord(p) ? textOf(p['platform']) : undefined
    if (!isRecord(p) || !platform) return undefined
    platforms.push({ platform, totals: numbersOf(p['totals']) })
  }
  const optional = <K extends 'name' | 'channel' | 'status' | 'deliveryType'>(key: K) => {
    const v = textOf(value[key])
    return v ? ({ [key]: v } as Pick<StoredCampaign, K>) : {}
  }
  const time = (key: 'sentAt' | 'attributionHours') => (typeof value[key] === 'number' && Number.isFinite(value[key]) ? ({ [key]: value[key] } as Pick<StoredCampaign, typeof key>) : {})
  return { id, ...optional('name'), ...optional('channel'), ...optional('status'), ...optional('deliveryType'), ...time('sentAt'), fromDay, toDay, ...time('attributionHours'), totals: numbersOf(value['totals']), goals, platforms }
}

export class MetricsInsight {
  private readonly days = new Map<string, { at: number; detail: Promise<MetricDayDetail> }>()
  private readonly ranges = new Map<string, { at: number; detail: Promise<MetricBreakdownDays> }>()
  private readonly funnels = new Map<string, { at: number; funnel: Promise<PeopleFunnel> }>()
  private readonly campaigns = new Map<string, { at: number; detail: Promise<CampaignDetailView> }>()
  private readonly stored: CampaignsStored['campaigns']

  /** `campaignStore`: where the numbers of campaigns that are over are kept across restarts; in memory only without it. */
  constructor(
    private readonly access: InsightAccess,
    private readonly campaignStore?: StateStore<CampaignsStored>
  ) {
    const loaded = campaignStore?.load({ campaigns: {} }).campaigns
    this.stored = {}
    // Only entries of the stored shape are taken up: a damaged one is read again from the source.
    for (const [key, entry] of Object.entries(isRecord(loaded) ? loaded : {})) {
      const campaign = isRecord(entry) ? storedCampaignOf(entry['campaign']) : undefined
      if (campaign && isRecord(entry) && typeof entry['at'] === 'number' && Number.isFinite(entry['at'])) this.stored[key] = { at: entry['at'], campaign }
    }
  }

  async dayDetail(profileId: string, metricId: string, day: string): Promise<MetricDayDetailResult> {
    const now = this.access.now()
    const today = localDay(now)
    if (!isDay(day) || day > addDays(today, 1) || day < addDays(today, -METRIC_HISTORY_DAYS)) return { ok: false, reason: 'invalid' }
    const document = this.access.document(profileId)
    if (!document) return { ok: false, reason: 'noFile' }
    const spec = document.metrics.find((m) => m.id === metricId)
    if (!spec) return { ok: false, reason: 'unknown' }
    // What the answer depends on: a file that changed what the metric reads is a new answer.
    const used = [spec.connection, ...[ratioMembers(document, spec)?.numerator, ratioMembers(document, spec)?.denominator].map((m) => m?.connection), ...(document.logs ?? []).map((l) => l.connection)]
    const connections = await this.connectionsKey(used)
    const key = `${profileId}|${metricId}|${day}|${JSON.stringify([spec, ratioMembers(document, spec), document.logs, connections])}`
    for (const [k, v] of this.days) if (v.at <= now - DAY_DETAIL_CACHE_MS) this.days.delete(k)
    const hit = this.days.get(key)
    if (hit) return { ok: true, detail: await hit.detail }
    const detail = this.readDay(document, spec, day)
    this.days.set(key, { at: now, detail })
    while (this.days.size > DAY_DETAIL_CACHE_MAX) this.days.delete(this.days.keys().next().value!)
    try {
      const out = await detail
      // A part that failed or ran out of budget is asked again next time, not answered from memory.
      if ([...out.breakdowns, ...out.logs].some((p) => p.error || p.stale)) this.days.delete(key)
      return { ok: true, detail: out }
    } catch (error) {
      this.days.delete(key)
      throw error
    }
  }

  /** What the named connections read (a connection pointed elsewhere, at another project, host or key, is a new answer). */
  private async connectionsKey(ids: readonly (string | undefined)[]): Promise<unknown[]> {
    const used = new Set(ids)
    return (await this.access.config()).connections.filter((c) => used.has(c.id)).map((c) => [c.id, c.provider, c.endpoint, c.settings, c.secretRef])
  }

  /**
   * A metric split by `by` per day over the last `days` days, today included: the top 8 segments
   * and the rest. One read of the source, against the connection's budget; kept in memory like a day.
   */
  async breakdownDays(profileId: string, metricId: string, by: unknown, days: unknown): Promise<MetricBreakdownDaysResult> {
    if (typeof by !== 'string' || by.length === 0 || by.length > 200 || !BREAKDOWN_RANGE_DAYS.includes(days as BreakdownRangeDays)) return { ok: false, reason: 'invalid' }
    const document = this.access.document(profileId)
    if (!document) return { ok: false, reason: 'noFile' }
    const spec = document.metrics.find((m) => m.id === metricId)
    if (!spec) return { ok: false, reason: 'unknown' }
    if (!spec.connection || spec.query.type === 'ratio' || !expectedBreakdowns(spec).includes(by)) return { ok: false, reason: 'noSplit' }
    const query = spec.query as MetricQuery
    const ctx = await this.access.context(spec.connection, METRIC_QUERY_PROVIDER[query.type])
    const range = days as BreakdownRangeDays
    if (ctx.ok && ctx.provider.maxDays !== undefined && range > ctx.provider.maxDays) return { ok: false, reason: 'tooLong', maxDays: ctx.provider.maxDays }
    const now = this.access.now()
    const toDay = localDay(now)
    const fromDay = addDays(toDay, -(range - 1))
    const key = `${profileId}|${metricId}|${by}|${range}|${toDay}|${JSON.stringify([spec.query, spec.connection, spec.breakdowns, await this.connectionsKey([spec.connection])])}`
    for (const [k, v] of this.ranges) if (v.at <= now - DAY_DETAIL_CACHE_MS) this.ranges.delete(k)
    const hit = this.ranges.get(key)
    if (hit) return { ok: true, detail: await hit.detail }
    const detail = this.readRange(ctx, spec, query, by, fromDay, toDay)
    this.ranges.set(key, { at: now, detail })
    while (this.ranges.size > DAY_DETAIL_CACHE_MAX) this.ranges.delete(this.ranges.keys().next().value!)
    try {
      const out = await detail
      if (out.error || out.stale) this.ranges.delete(key)
      return { ok: true, detail: out }
    } catch (error) {
      this.ranges.delete(key)
      throw error
    }
  }

  private async readRange(ctx: InsightContext, spec: MetricSpec, query: MetricQuery, by: string, fromDay: string, toDay: string): Promise<MetricBreakdownDays> {
    const days: string[] = []
    for (let d = fromDay; d <= toDay; d = addDays(d, 1)) days.push(d)
    const kind: 'count' | 'rate' = by === BREAKDOWN_STEPS ? 'rate' : 'count'
    const empty = (problem: InsightProblem): MetricBreakdownDays => ({ metricId: spec.id, by, kind, days, segments: [], readAt: this.access.now(), ...problem })
    if (!ctx.ok) return empty({ error: ctx.error })
    const provider = ctx.provider
    if (!provider.breakdowns) return empty({ error: { code: 'providerMismatch' } })
    // A property is asked for by name; a funnel's steps and a campaign's platforms or failures come with every split.
    const asked = (spec.breakdowns ?? []).includes(by) ? [by] : []
    const cost = provider.breakdownRequests?.(query, asked, fromDay, toDay) ?? 1
    // No request to make: the source cannot split this query (a saved report or a funnel through a sign-in).
    if (cost <= 0) return empty({ error: { code: 'providerMismatch' } })
    const problem = this.spend(ctx, cost)
    if (problem) return empty(problem)
    try {
      const answer = await this.access.limited(ctx.connection, () => provider.breakdowns!(query, asked, fromDay, toDay))
      const split = answer.find((b) => b.by === by)
      if (!split) return empty({})
      const { segments, truncated } = rangeSegments(split, days)
      return { metricId: spec.id, by, kind: split.kind, days, segments, ...(truncated ? { truncated: true } : {}), readAt: this.access.now() }
    } catch (error) {
      return empty(this.failed(ctx, error))
    }
  }

  /**
   * A view's people funnel: the same people through its steps in order. `steps` runs the view's
   * events over `days` complete days ending yesterday; `saved` reads the saved report as it is
   * (`days` is then ignored). One request of the connection's budget, kept in memory 10 minutes
   * unless it failed or ran out of budget.
   */
  async peopleFunnel(profileId: string, viewId: string, source: unknown, days: unknown, reportId?: unknown): Promise<PeopleFunnelResult> {
    if (source !== 'steps' && source !== 'saved') return { ok: false, reason: 'invalid' }
    if (reportId !== undefined && reportId !== null && (typeof reportId !== 'string' || !/^\d{1,20}$/.test(reportId))) return { ok: false, reason: 'invalid' }
    if (source === 'steps' && !PEOPLE_FUNNEL_RANGE_DAYS.includes(days as PeopleFunnelRangeDays)) return { ok: false, reason: 'invalid' }
    const document = this.access.document(profileId)
    if (!document) return { ok: false, reason: 'noFile' }
    const view = document.views?.find((v) => v.id === viewId)
    if (!view) return { ok: false, reason: 'unknown' }
    const spec = resolvePeopleFunnel(document, view)
    // The saved report asked for, or the view's first; one the view does not name is not read.
    const report = source === 'saved' ? (typeof reportId === 'string' ? spec?.savedReports.find((r) => r.id === reportId) : spec?.savedReports[0]) : undefined
    if (!spec || (source === 'steps' ? !spec.steps : report === undefined)) return { ok: false, reason: 'noFunnel' }
    const ctx = await this.access.context(spec.connection, 'mixpanel')
    if (ctx.ok && !(source === 'steps' ? ctx.provider.peopleFunnel : ctx.provider.savedFunnel)) return { ok: false, reason: 'unsupported' }
    const range = source === 'steps' ? (days as PeopleFunnelRangeDays) : undefined
    const now = this.access.now()
    const toDay = addDays(localDay(now), -1)
    const key = `${profileId}|${viewId}|${source}|${range ?? ''}|${source === 'steps' ? toDay : ''}|${JSON.stringify([source === 'steps' ? [spec.steps, spec.windowDays] : report!.id, spec.connection, await this.connectionsKey([spec.connection])])}`
    for (const [k, v] of this.funnels) if (v.at <= now - DAY_DETAIL_CACHE_MS) this.funnels.delete(k)
    const hit = this.funnels.get(key)
    if (hit) return { ok: true, funnel: await hit.funnel }
    const funnel = this.readFunnel(ctx, viewId, source, spec, range === undefined ? undefined : { fromDay: addDays(toDay, -(range - 1)), toDay }, report?.id)
    this.funnels.set(key, { at: now, funnel })
    while (this.funnels.size > DAY_DETAIL_CACHE_MAX) this.funnels.delete(this.funnels.keys().next().value!)
    try {
      const out = await funnel
      if (out.error || out.stale) this.funnels.delete(key)
      return { ok: true, funnel: out }
    } catch (error) {
      this.funnels.delete(key)
      throw error
    }
  }

  private async readFunnel(ctx: InsightContext, viewId: string, source: PeopleFunnelSource, spec: PeopleFunnelPlan, range: { fromDay: string; toDay: string } | undefined, reportId: string | undefined): Promise<PeopleFunnel> {
    const own = source === 'saved'
    const empty = (problem: InsightProblem): PeopleFunnel => ({
      viewId,
      source,
      ...(own ? { ownRange: true, ...(reportId ? { reportId } : {}) } : { fromDay: range!.fromDay, toDay: range!.toDay, windowDays: spec.windowDays }),
      steps: [],
      readAt: this.access.now(),
      ...problem
    })
    if (!ctx.ok) return empty({ error: ctx.error })
    const provider = ctx.provider
    if (!(own ? provider.savedFunnel : provider.peopleFunnel)) return empty({ error: { code: 'providerMismatch' } })
    const problem = this.spend(ctx, provider.peopleFunnelRequests?.() ?? 1)
    if (problem) return empty(problem)
    try {
      const steps = spec.steps ?? []
      const read = await this.access.limited(ctx.connection, () => (own ? provider.savedFunnel!(reportId!) : provider.peopleFunnel!(steps, range!.fromDay, range!.toDay, spec.windowDays)))
      const shown = own ? peopleFunnelSteps(read) : peopleFunnelSteps(read, steps.map((s) => s.label ?? s.event), steps.map((s) => s.event))
      return {
        viewId,
        source,
        ...(own ? { ownRange: true, ...(reportId ? { reportId } : {}) } : { fromDay: range!.fromDay, toDay: range!.toDay, windowDays: spec.windowDays }),
        steps: shown,
        ...(read.name ? { name: read.name } : {}),
        ...(read.url ? { url: read.url } : {}),
        readAt: this.access.now()
      }
    } catch (error) {
      return empty(this.failed(ctx, error))
    }
  }

  /**
   * The campaign of a campaign metric in full: what was sent, its totals, its conversion goals and
   * its platforms. Read when the user opens the campaign, against the connection's budget, and kept
   * in memory 10 minutes unless it failed or ran out of budget. The numbers of a campaign that is
   * over (`campaignIsOver`) are stored, without the message's text, and answered from there with
   * no request; `fresh` asks the source again whatever is kept.
   */
  async campaignDetail(profileId: string, metricId: string, fresh = false): Promise<CampaignDetailResult> {
    const document = this.access.document(profileId)
    if (!document) return { ok: false, reason: 'noFile' }
    const spec = document.metrics.find((m) => m.id === metricId)
    if (!spec || spec.query.type !== 'moengage.campaign') return { ok: false, reason: 'unknown' }
    const ctx = await this.access.context(spec.connection ?? '', 'moengage')
    if (ctx.ok && !ctx.provider.campaignDetail) return { ok: false, reason: 'unsupported' }
    const campaignId = spec.query.campaignId
    const now = this.access.now()
    const connection = await this.connectionsKey([spec.connection])
    const key = `${profileId}|${metricId}|${JSON.stringify([campaignId, connection])}`
    const storeKey = campaignStoreKey(connection, campaignId)
    for (const [k, v] of this.campaigns) if (v.at <= now - DAY_DETAIL_CACHE_MS) this.campaigns.delete(k)
    // Asked to read again: the source is asked unless it answered a moment ago (that answer is given).
    if (fresh && (this.campaigns.get(key)?.at ?? 0) <= now - CAMPAIGN_FRESH_GAP_MS) this.campaigns.delete(key)
    const hit = this.campaigns.get(key)
    if (hit) return { ok: true, detail: await hit.detail }
    const stored = (): CampaignDetailView | undefined => {
      const kept = this.stored[storeKey]
      return kept ? { metricId, campaign: kept.campaign, readAt: kept.at, storedAt: kept.at } : undefined
    }
    const kept = fresh ? undefined : stored()
    if (kept) return { ok: true, detail: kept }
    const detail = this.readCampaign(ctx, metricId, campaignId, storeKey, metricSettleDays(spec))
    this.campaigns.set(key, { at: now, detail })
    while (this.campaigns.size > DAY_DETAIL_CACHE_MAX) this.campaigns.delete(this.campaigns.keys().next().value!)
    try {
      const out = await detail
      if (!out.error && !out.stale) return { ok: true, detail: out }
      this.campaigns.delete(key)
      // The read failed: the numbers stored before are still shown, next to why it failed.
      const before = stored()
      return { ok: true, detail: before ? { ...before, ...(out.error ? { error: out.error } : {}), ...(out.stale ? { stale: out.stale } : {}) } : out }
    } catch (error) {
      this.campaigns.delete(key)
      throw error
    }
  }

  private async readCampaign(ctx: InsightContext, metricId: string, campaignId: string, storeKey: string, settleDays: number): Promise<CampaignDetailView> {
    const empty = (problem: InsightProblem): CampaignDetailView => ({ metricId, readAt: this.access.now(), ...problem })
    if (!ctx.ok) return empty({ error: ctx.error })
    const provider = ctx.provider
    if (!provider.campaignDetail) return empty({ error: { code: 'providerMismatch' } })
    const problem = this.spend(ctx, provider.campaignDetailRequests?.() ?? 1)
    if (problem) return empty(problem)
    try {
      const campaign = await this.access.limited(ctx.connection, () => provider.campaignDetail!(campaignId))
      const readAt = this.access.now()
      if (campaignIsOver(campaign, readAt, settleDays)) this.keepCampaign(storeKey, campaign, readAt)
      return { metricId, campaign, readAt }
    } catch (error) {
      return empty(this.failed(ctx, error))
    }
  }

  /** Stores a campaign's numbers (never what the message said); past the limit the ones stored longest ago go. */
  private keepCampaign(storeKey: string, campaign: CampaignDetail, at: number): void {
    const numbers = storedCampaignOf(campaign)
    if (!numbers) return
    delete this.stored[storeKey]
    this.stored[storeKey] = { at, campaign: numbers }
    const keys = Object.keys(this.stored)
    for (const old of keys.slice(0, Math.max(0, keys.length - CAMPAIGNS_STORED_MAX))) delete this.stored[old]
    this.campaignStore?.save({ campaigns: { ...this.stored } })
  }

  /** One page of a MoEngage connection's campaigns, to pick an id; one request (or the source's own count) of its budget. */
  async moengageCampaigns(connectionId: unknown, search: unknown, page: unknown): Promise<MoEngageCampaignsResult> {
    if (typeof connectionId !== 'string' || connectionId.length === 0 || connectionId.length > 200) return { ok: false, reason: 'invalid' }
    if (search !== undefined && search !== null && (typeof search !== 'string' || search.length > 200)) return { ok: false, reason: 'invalid' }
    const at = page === undefined || page === null ? 1 : page
    if (typeof at !== 'number' || !Number.isInteger(at) || at < 1 || at > 50) return { ok: false, reason: 'invalid' }
    const ctx = await this.access.context(connectionId, 'moengage')
    if (!ctx.ok) return ctx.error.code === 'providerMismatch' ? { ok: false, reason: 'unsupported' } : { ok: false, reason: 'problem', error: ctx.error }
    const provider = ctx.provider
    if (!provider.campaigns) return { ok: false, reason: 'unsupported' }
    const problem = this.spend(ctx, provider.campaignRequests?.() ?? 1)
    if (problem) return { ok: false, reason: 'problem', ...problem }
    try {
      const text = typeof search === 'string' && search.trim() ? search.trim() : undefined
      const found = await this.access.limited(ctx.connection, () => provider.campaigns!(text, at))
      return { ok: true, campaigns: found.campaigns, more: found.more }
    } catch (error) {
      return { ok: false, reason: 'problem', ...this.failed(ctx, error) }
    }
  }

  private async readDay(document: MetricsDocument, spec: MetricSpec, day: string): Promise<MetricDayDetail> {
    const members = ratioMembers(document, spec)
    const read = members ? [members.numerator, members.denominator] : spec.query.type === 'ratio' ? [] : [spec]
    const logIds = [...new Set([...(spec.logs ?? []), ...(members ? [...(members.numerator.logs ?? []), ...(members.denominator.logs ?? [])] : [])])]
    const [breakdowns, logs] = await Promise.all([
      Promise.all(read.map((m) => this.breakdownsOf(m, day, members ? m.label : undefined))).then((all) => all.flat()),
      Promise.all(logIds.map((id) => document.logs?.find((l) => l.id === id)).filter((l): l is LogSourceSpec => l !== undefined).map((l) => this.logsOf(l, day)))
    ])
    return { metricId: spec.id, day, breakdowns, logs, readAt: this.access.now() }
  }

  private async breakdownsOf(spec: MetricSpec, day: string, of: string | undefined): Promise<DayBreakdown[]> {
    const expected = expectedBreakdowns(spec)
    if (expected.length === 0 || !spec.connection) return []
    const query = spec.query as MetricQuery
    const kindOf = (by: string): 'count' | 'rate' => (by === BREAKDOWN_STEPS ? 'rate' : 'count')
    const each = (problem: InsightProblem): DayBreakdown[] => expected.map((by) => ({ by, ...(of ? { of } : {}), kind: kindOf(by), segments: [], ...problem }))
    const ctx = await this.access.context(spec.connection, METRIC_QUERY_PROVIDER[query.type])
    if (!ctx.ok) return each({ error: ctx.error })
    const provider = ctx.provider
    if (!provider.breakdowns) return []
    const { fromDay, toDay } = insightRange(day)
    const by = spec.breakdowns ?? []
    const cost = provider.breakdownRequests?.(query, by, fromDay, toDay) ?? 1
    // No request to make: the source cannot split this query, so the day shows no split and nothing is spent.
    if (cost <= 0) return []
    const problem = this.spend(ctx, cost)
    if (problem) return each(problem)
    try {
      const answer = await this.access.limited(ctx.connection, () => provider.breakdowns!(query, by, fromDay, toDay))
      return answer.map((b) => ({ by: b.by, ...(of ? { of } : {}), kind: b.kind, segments: segmentsOnDay(b.segments, day, b.kind), ...(b.truncated ? { truncated: true } : {}) }))
    } catch (error) {
      return each(this.failed(ctx, error))
    }
  }

  private async logsOf(source: LogSourceSpec, day: string): Promise<DayLogs> {
    const base: DayLogs = { id: source.id, label: source.label, groups: [], people: [], hasPeople: Boolean(source.userField) }
    const ctx = await this.access.context(source.connection, LOG_SOURCE_PROVIDER)
    if (!ctx.ok) return { ...base, error: ctx.error }
    const provider = ctx.provider
    if (!provider.logDays) return { ...base, error: { code: 'providerMismatch' } }
    const problem = this.spend(ctx, 1)
    if (problem) return { ...base, ...problem }
    const { fromDay, toDay } = insightRange(day)
    try {
      const answer = await this.access.limited(ctx.connection, () => provider.logDays!(source, fromDay, toDay, day))
      const total = segmentsOnDay([{ segment: source.label, days: answer.total }], day, 'count')[0]
      return {
        ...base,
        total: total ?? { segment: source.label, value: 0 },
        groups: segmentsOnDay(answer.groups, day, 'count').map((g) => labeled(source, g)),
        people: [...answer.people].sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1)).slice(0, 50),
        ...(answer.truncated ? { truncated: true } : {})
      }
    } catch (error) {
      return { ...base, ...this.failed(ctx, error) }
    }
  }

  async lookupPerson(profileId: string, rawId: unknown, days: unknown): Promise<PersonLookupResult> {
    const id = personId(rawId)
    if (!id || !USER_LOOKUP_DAYS.includes(days as UserLookupDays)) return { ok: false, reason: 'invalid' }
    const document = this.access.document(profileId)
    if (!document) return { ok: false, reason: 'noFile' }
    const sources = personSourcesOf(document, await this.access.config())
    if (sources.length === 0) return { ok: false, reason: 'noSources' }
    const toMs = this.access.now()
    const fromMs = toMs - (days as number) * DAY_MS
    // A source with `idFrom` knows the person by a property Mixpanel holds: the first mixpanel.user
    // source is read first, asked for those properties (from the profile, else the newest event of
    // the range carrying them), and the others wait for it. The ids found stay in this call: they
    // are neither returned nor stored.
    const wanted = [...new Set(sources.flatMap((s) => (s.idFrom ? [s.idFrom] : [])))]
    const mixpanel = wanted.length > 0 ? sources.find((s) => s.spec.kind === 'user' && s.spec.source.type === 'mixpanel.user') : undefined
    const profile = mixpanel ? this.personIn(mixpanel, id, fromMs, toMs, wanted) : undefined
    const results = await Promise.all(
      sources.map(async (s) => {
        if (s === mixpanel) return profile!
        if (!s.idFrom) return this.personIn(s, id, fromMs, toMs)
        const keep = profile ? (await profile).keep : undefined
        const found = keep?.ids[s.idFrom]
        const translated = found ? personId(found.value) : null
        if (found && translated) {
          const asked = await this.personIn(s, translated, fromMs, toMs)
          const idFound = found.from === 'event' ? { property: s.idFrom, from: 'event' as const, event: found.event } : { property: s.idFrom, from: 'profile' as const }
          return { ...asked, source: { ...asked.source, idFound } }
        }
        // No id from Mixpanel: the id typed may already be this source's own (a UUID typed for logs
        // keyed by UUID), so the source is asked with it as typed, and the note says so.
        const reason: NonNullable<PersonLookupSource['noId']>['reason'] = !keep ? 'unread' : keep.profileRead ? 'missing' : 'profileUnread'
        const asked = await this.personIn(s, id, fromMs, toMs)
        return { ...asked, source: { ...asked.source, noId: { property: s.idFrom, reason } } }
      })
    )
    const events: PersonLookupEvent[] = results.flatMap((r) => r.events).sort((a, b) => b.at - a.at)
    return { ok: true, lookup: { personId: id, days: days as UserLookupDays, fromMs, toMs, sources: results.map((r) => r.source), events, readAt: this.access.now() } }
  }

  private async personIn(source: PersonSourceOf, id: string, fromMs: number, toMs: number, keep?: readonly string[]): Promise<{ source: PersonLookupSource; events: PersonLookupEvent[]; keep?: KeptIds }> {
    const { spec, ...info } = source
    const head: PersonLookupSource = { ...info, count: 0 }
    const connectionId = spec.source.connection
    const ctx = await this.access.context(connectionId, spec.kind === 'logs' ? LOG_SOURCE_PROVIDER : USER_SOURCE_PROVIDER[spec.source.type])
    if (!ctx.ok) return { source: { ...head, error: ctx.error }, events: [] }
    const provider = ctx.provider
    const ask: (() => Promise<PersonActivity>) | undefined =
      spec.kind === 'logs' ? (provider.logPerson ? () => provider.logPerson!(spec.source, id, fromMs, toMs) : undefined) : provider.person ? () => provider.person!(spec.source, id, fromMs, toMs, keep) : undefined
    if (!ask) return { source: { ...head, error: { code: 'providerMismatch' } }, events: [] }
    const cost = spec.kind === 'user' ? (provider.personRequests?.(spec.source) ?? 1) : 1
    const problem = this.spend(ctx, cost)
    if (problem) return { source: { ...head, ...problem }, events: [] }
    try {
      const activity = await this.access.limited(ctx.connection, ask)
      const events = activity.events.filter((e) => e.at >= fromMs && e.at <= toMs).map((e): PersonLookupEvent => ({ ...e, source: info.id }))
      return {
        source: { ...head, count: events.length, ...(activity.profile && Object.keys(activity.profile).length ? { profile: activity.profile } : {}), ...(activity.truncated ? { truncated: true } : {}), ...(activity.notFound ? { notFound: true } : {}) },
        events,
        ...(activity.keep ? { keep: activity.keep } : {})
      }
    } catch (error) {
      return { source: { ...head, ...this.failed(ctx, error) }, events: [] }
    }
  }

  /** Takes the requests from the connection's budget; why not when it is paused or spent. */
  private spend(ctx: Ready, cost: number): InsightProblem | null {
    if (this.access.pausedUntil(ctx.connection.id) > this.access.now()) return { error: { code: 'rateLimited' } }
    return this.access.charge(ctx.connection, Math.max(1, cost)) ? null : { stale: 'budget' }
  }

  private failed(ctx: Ready, error: unknown): InsightProblem {
    if (error instanceof MetricRateLimitError) this.access.pause(ctx.connection.id, this.access.now() + Math.max(1000, error.retryAfterMs ?? METRICS_RATE_LIMIT_WAIT_MS))
    return { error: metricErrorOf(error, ctx.secret) }
  }
}
