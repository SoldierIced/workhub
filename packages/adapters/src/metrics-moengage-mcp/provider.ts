import {
  addDays,
  localDay,
  type CampaignDetail,
  type CampaignGoal,
  type CampaignGoalCount,
  MetricResponseError,
  type CampaignInfo,
  type CampaignPage,
  type ConnectionTest,
  type MetricDay,
  type MetricProvider,
  type MetricQuery
} from '@workhub/core'
import { mcpJson, type McpToolAnswer } from '../shared/mcp-answer'
import { isRecord } from '../shared/metric-http'
import type { McpToolCaller } from '../metrics-mixpanel-mcp/session'

// Reference: help.moengage.com, "MoEngage MCP Server" (read 2026-12-03 through Context7, /websites/help_moengage_hc_en-us).
// Server https://mcp.moengage.com, OAuth as the user's MoEngage account (the consent screen names the workspace and data centre).
// search_push_campaigns / search_email_campaigns / search_sms_campaigns { name?, status?, campaign_id? } →
//   { campaigns: [{ name, status, delivery_type, timestamps: { created_at, updated_at, scheduled_at, completed_at } }] }.
// get_campaign_stats { campaign_ids: "a,b" (up to 50) } → { data: [{ campaign_id, delivery_rate, open_rate,
//   click_through_rate, channel_metrics: { <channel>: { <statistic>: n } } }] }: totals over the campaign's life, no days.
// get_detailed_campaign_stats { campaign_ids, breakdown_by: "device" | "locale" | "ab_test" } →
//   { data: [{ campaign_id, breakdown_dimension, breakdown_values: { <value>: { <statistic>: n } } }] }.
//
// The server as it answers (checked 2026-12-04) differs from that guide, and both shapes are read:
// search_campaigns { id?, name?, limit (max 15) }: one search for every channel →
//   { data: { campaigns: [{ campaign_id, channel: "PUSH", campaign_delivery_type: "ONE_TIME", basic_details: { name },
//     status: "Sent", created_at, sent_time: "2026-11-20 14:30:45.500000" (UTC) }] } }.
// get_campaign_stats { campaign_ids: ["a"], start_date, end_date } (YYYY-MM-DD, at most 30 days) →
//   { campaigns: [{ campaign_id, all_variations: { sent, click, unique_click, … } }] }: totals over the range.
// get_detailed_campaign_stats { campaign_id, start_date, end_date } →
//   { campaign: { campaign_id, overall: { … }, platform_breakdown: [{ platform: "ANDROID", all_locales: { sent, … } }] } }.
// get_chart_data { dashboard_id, chart_id } (a chart of an analytics dashboard, with its own period) →
//   { data: [{ step: 1 | "A", metric: 346, granularity: "2026/10/14" | "2026-10-04" (a week) | "entire" | "2026/12/04 00" (an hour),
//     splitby: [] | [{ key, value }], tseq: 0 | 1 (the period compared with), cseq }] }: counts only, a row per series (or funnel step) and period.

/** MoEngage's hosted MCP server: one for every data centre (the sign-in picks the workspace). */
export const MOENGAGE_MCP_URL = 'https://mcp.moengage.com'

/** The search tool of each channel, as the vendor's guide names them. The server is asked for its real names (see `resolveTools`). */
export const MOENGAGE_SEARCH_TOOLS = { PUSH: 'search_push_campaigns', EMAIL: 'search_email_campaigns', SMS: 'search_sms_campaigns' } as const
type Channel = keyof typeof MOENGAGE_SEARCH_TOOLS
const CHANNELS = Object.keys(MOENGAGE_SEARCH_TOOLS) as Channel[]
/** The statistics tools, as the vendor's guide names them. */
export const MOENGAGE_STATS_TOOLS = { STATS: 'get_campaign_stats', DETAILED: 'get_detailed_campaign_stats' } as const
/** The tool that gives a dashboard chart's data. */
export const MOENGAGE_CHART_TOOL = 'get_chart_data'

/** The tools Workhub uses, by role: a search per channel (or one for every channel), the totals and the per-device totals. */
export interface MoEngageTools {
  search: Partial<Record<Channel, string>>
  /** A search tool that names no channel: used for every channel the server has no own search for. */
  anySearch?: string
  stats?: string
  detailed?: string
  /** The data of a chart of an analytics dashboard. */
  chart?: string
  /** Every tool the server offers, to name them when one is missing. */
  offered: string[]
}

const squash = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '')
/** What a tool that lists campaigns says in its name, the clearest first (`get_campaign` reads one campaign: `search_campaigns` wins). */
const SEARCH_WORDS = ['search', 'list', 'find', 'browse', 'get']

/**
 * The server's tools by role. The vendor's guide names them (`search_push_campaigns`, …), but a
 * server may name them otherwise: the guide's name wins when the server has it, else a tool whose
 * name says what it does (`campaign` + a channel + `search`/`list`/…; `campaign` + `stat`).
 */
export function resolveTools(offered: readonly string[]): MoEngageTools {
  const has = new Set(offered)
  const named = (must: string[], not: string[], word?: string): string | undefined =>
    offered.find((t) => {
      const n = squash(t)
      return must.every((w) => n.includes(w)) && !not.some((w) => n.includes(w)) && (word === undefined || n.includes(word))
    })
  // With `anyOf`, the tool named with the first of those words that any tool has.
  const byWords = (must: string[], not: string[] = [], anyOf: string[] = []): string | undefined => {
    if (anyOf.length === 0) return named(must, not)
    for (const word of anyOf) {
      const hit = named(must, not, word)
      if (hit) return hit
    }
    return undefined
  }
  const search: Partial<Record<Channel, string>> = {}
  for (const channel of CHANNELS) {
    const guide = MOENGAGE_SEARCH_TOOLS[channel]
    const found = has.has(guide) ? guide : byWords(['campaign', channel.toLowerCase()], ['stat', 'content'], SEARCH_WORDS)
    if (found) search[channel] = found
  }
  const anySearch = byWords(['campaign'], ['stat', 'content', 'push', 'email', 'sms', 'click', 'device', 'deliver'], SEARCH_WORDS)
  const stats = has.has(MOENGAGE_STATS_TOOLS.STATS) ? MOENGAGE_STATS_TOOLS.STATS : byWords(['campaign', 'stat'], ['detail', 'deliver', 'device', 'click'])
  const detailed = has.has(MOENGAGE_STATS_TOOLS.DETAILED) ? MOENGAGE_STATS_TOOLS.DETAILED : byWords(['detail', 'stat'])
  const chart = has.has(MOENGAGE_CHART_TOOL) ? MOENGAGE_CHART_TOOL : byWords(['chart', 'data'])
  return { search, ...(anySearch ? { anySearch } : {}), ...(stats ? { stats } : {}), ...(detailed ? { detailed } : {}), ...(chart ? { chart } : {}), offered: [...offered] }
}

/** The tools a server offers, named in an error (at most 20). */
const offeredText = (offered: readonly string[]): string =>
  offered.length === 0 ? 'it lists no tools' : `it offers: ${offered.slice(0, 20).join(', ')}${offered.length > 20 ? ` and ${offered.length - 20} more` : ''}`

/** The message of a campaign whose numbers cannot be put on a day through the sign-in. */
export const MOENGAGE_MCP_NOT_DAILY =
  'Through "Sign in with MoEngage" a campaign has only totals over a range of days, no numbers per day: Workhub puts a one-time campaign\'s total on the day it was sent. Daily numbers of a periodic or triggered campaign need the campaign-report key (connect MoEngage with a workspace id and key).'

/** Campaigns kept from one search (every channel's together). */
const SEARCH_MAX = 60
/** The most campaigns the one search for every channel gives per call. */
const ANY_SEARCH_LIMIT = 15
/** The longest range the statistics tools take, in days. */
const STATS_DAYS_MAX = 30
const VALUE_MAX = 200

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined)

function text(v: unknown): string | undefined {
  const t = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return t ? (t.length > VALUE_MAX ? `${t.slice(0, VALUE_MAX - 1)}…` : t) : undefined
}

/** A vendor time (ISO text, UTC when it names no zone, or epoch seconds or ms) as epoch ms. */
function time(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v
  if (typeof v !== 'string' || !v.trim()) return undefined
  const t = v.trim()
  const iso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(t) ? `${t.replace(' ', 'T')}Z` : t
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : undefined
}

/** A key as compared: lower case, without spaces, dashes or underscores (`Click_Through_Rate` = `clickthroughrate`). */
const norm = (k: string): string => k.toLowerCase().replace(/[\s_-]+/g, '')

/**
 * The value of the statistic `stat` in a record: a top-level number, else the one under
 * `all_variations` or `all_locales` (where the server nests a campaign's or a platform's totals),
 * else the sum over its `channel_metrics`.
 */
function statOf(entry: Record<string, unknown>, stat: string): number | undefined {
  const wanted = norm(stat)
  for (const [k, v] of Object.entries(entry)) if (norm(k) === wanted && num(v) !== undefined) return num(v)
  for (const nested of ['all_variations', 'all_locales']) {
    const all = isRecord(entry[nested]) ? entry[nested] : undefined
    for (const [k, v] of Object.entries(all ?? {})) if (norm(k) === wanted && num(v) !== undefined) return num(v)
  }
  const channels = isRecord(entry['channel_metrics']) ? entry['channel_metrics'] : undefined
  let total: number | undefined
  for (const metrics of Object.values(channels ?? {})) {
    if (!isRecord(metrics)) continue
    for (const [k, v] of Object.entries(metrics)) if (norm(k) === wanted && num(v) !== undefined) total = (total ?? 0) + num(v)!
  }
  return total
}

/** A campaign of a search answer, with the channel of the tool that found it. */
function campaignOf(raw: unknown, channel: Channel): (CampaignInfo & { oneTime: boolean }) | undefined {
  if (!isRecord(raw)) return undefined
  const id = text(raw['campaign_id'] ?? raw['id'] ?? raw['_id'])
  if (!id) return undefined
  const stamps = isRecord(raw['timestamps']) ? raw['timestamps'] : {}
  const basics = isRecord(raw['basic_details']) ? raw['basic_details'] : {}
  // A search of every channel says each campaign's own.
  const own = text(raw['channel'])?.toUpperCase()
  const status = text(raw['status'])
  const deliveryType = text(raw['delivery_type'] ?? raw['campaign_delivery_type'])
  const createdAt = time(stamps['created_at'] ?? raw['created_at'])
  // A campaign goes out at its scheduled time; one that never ran (a draft, one still scheduled) has not been sent.
  const sent = status && /^(DRAFT|SCHEDULED)$/i.test(status) ? undefined : time(raw['sent_time'] ?? stamps['sent_at'] ?? stamps['scheduled_at'] ?? stamps['completed_at'])
  return {
    id,
    name: text(raw['name'] ?? raw['campaign_name'] ?? basics['name']) ?? id,
    channel: own ?? channel,
    ...(status ? { status } : {}),
    ...(deliveryType ? { deliveryType } : {}),
    ...(sent !== undefined && sent <= Date.now() ? { sentAt: sent } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    oneTime: deliveryType === undefined || /^one[\s_-]?time$/i.test(deliveryType)
  }
}

const listOf = (answer: unknown): unknown[] => {
  if (Array.isArray(answer)) return answer
  if (!isRecord(answer)) return []
  for (const key of ['campaigns', 'data', 'results']) {
    const v = answer[key]
    if (Array.isArray(v)) return v
    if (isRecord(v) && Array.isArray(v['campaigns'])) return v['campaigns']
  }
  return []
}

/**
 * A server's tools by role, by the caller that reaches it: a provider is built for every round of
 * reads, the caller (the connection's MCP session) stays, and so does what its server offers.
 */
const KNOWN_TOOLS = new WeakMap<object, Promise<MoEngageTools>>()
/** The search tools a lookup by id takes on that server, once its tools were listed. */
const KNOWN_SEARCHES = new WeakMap<object, number>()

export interface MoEngageMcpMetricOptions {
  /** Calls the tools of MoEngage's MCP server as the signed-in user. */
  caller: McpToolCaller
  now?: () => number
}

/**
 * Campaign numbers through MoEngage's hosted MCP server, as the user who signed in (OAuth): no key.
 * Its statistics are totals over a range of days, so a `moengage.campaign` metric is the total of a
 * one-time campaign over the 30 days from the day it was sent, put on that day (and nothing on the
 * other days); a periodic or triggered campaign is not read per day this way. Campaigns are listed
 * with the search tools.
 * Workhub calls the tools itself: no agent or model is involved.
 */
export class MoEngageMcpMetricProvider implements MetricProvider {
  /** The same provider id as the key-based one: the same hourly budget applies. */
  readonly provider = 'moengage'
  private readonly now: () => number

  constructor(private readonly options: MoEngageMcpMetricOptions) {
    this.now = options.now ?? Date.now
  }

  /** The searches a lookup by id may take: one per channel until the server's tools are known. */
  private get searchCount(): number {
    return KNOWN_SEARCHES.get(this.options.caller) ?? CHANNELS.length
  }

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    return mcpJson((await this.options.caller.call(name, args)) as McpToolAnswer, 'MoEngage', { arrays: true })
  }

  /** The server's tools by role, asked once per caller (a caller that cannot list them gets the guide's names). */
  private resolved(): Promise<MoEngageTools> {
    const caller = this.options.caller
    let tools = KNOWN_TOOLS.get(caller)
    if (!tools) {
      const list = caller.listTools
      tools = list ? list.call(caller).then((names) => resolveTools(names)) : Promise.resolve(resolveTools([...Object.values(MOENGAGE_SEARCH_TOOLS), ...Object.values(MOENGAGE_STATS_TOOLS), MOENGAGE_CHART_TOOL]))
      KNOWN_TOOLS.set(caller, tools)
      // A failed listing is asked again next time.
      tools.catch(() => KNOWN_TOOLS.delete(caller))
    }
    return tools
  }

  /** The search tool of each channel the server can search, one call per distinct tool. */
  private async searches(): Promise<[Channel, string][]> {
    const tools = await this.resolved()
    const out: [Channel, string][] = []
    const used = new Set<string>()
    for (const channel of CHANNELS) {
      const tool = tools.search[channel] ?? tools.anySearch
      if (!tool || used.has(tool)) continue
      used.add(tool)
      out.push([channel, tool])
    }
    if (out.length === 0) throw new MetricResponseError(`MoEngage's sign-in server has no tool to search campaigns; ${offeredText(tools.offered)}`)
    KNOWN_SEARCHES.set(this.options.caller, out.length)
    return out
  }

  /**
   * What a search tool is asked. The one search for every channel names the id `id`, takes a page
   * size and, to list, the channels whose numbers can be read (it adds in-app campaigns otherwise);
   * a channel's own search names the id `campaign_id`.
   */
  private async searchArgs(tool: string, by: { id?: string; name?: string }): Promise<Record<string, unknown>> {
    if (tool !== (await this.resolved()).anySearch) return { ...(by.id ? { campaign_id: by.id } : {}), ...(by.name ? { name: by.name } : {}) }
    if (by.id) return { id: by.id, limit: 1 }
    return { ...(by.name ? { name: by.name } : {}), channels: [...CHANNELS], limit: ANY_SEARCH_LIMIT }
  }

  async test(): Promise<ConnectionTest> {
    try {
      const first = (await this.searches())[0]!
      await this.call(first[1], {})
      return { ok: true, account: 'MoEngage (signed in)' }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'MoEngage could not be reached' }
    }
  }

  /** One search per search tool: one per channel, or one for all of them. */
  campaignRequests(): number {
    return this.searchCount
  }

  /** The campaigns of every channel whose name matches `search`; the search tools have no pages, so page 2 on is empty. */
  async campaigns(search: string | undefined, page: number): Promise<CampaignPage> {
    if (page > 1) return { campaigns: [], more: false }
    const name = search?.trim()
    const found: CampaignInfo[] = []
    for (const [channel, tool] of await this.searches()) {
      const answer = await this.call(tool, await this.searchArgs(tool, name ? { name } : {}))
      for (const raw of listOf(answer)) {
        const c = campaignOf(raw, channel)
        if (!c) continue
        const { oneTime: _oneTime, ...info } = c
        found.push(info)
      }
    }
    found.sort((a, b) => (b.sentAt ?? b.createdAt ?? 0) - (a.sentAt ?? a.createdAt ?? 0))
    return { campaigns: found.slice(0, SEARCH_MAX), more: found.length > SEARCH_MAX }
  }

  /** A campaign: up to one search per search tool to find it, and one statistics call. A chart: one call. */
  requests(query?: MetricQuery): number {
    return query?.type === 'moengage.chart' ? 1 : this.searchCount + 1
  }

  /** The most metrics of one chart read with one call. */
  readonly batchMax = 30

  /** Every metric of one chart is read from one answer. */
  batchKey(query: MetricQuery): string | undefined {
    return query.type === 'moengage.chart' ? `chart:${query.dashboardId}:${query.chartId}` : undefined
  }

  async daysOfMany(queries: readonly MetricQuery[], fromDay: string, toDay: string): Promise<(MetricDay[] | Error)[]> {
    const first = queries[0]
    if (first?.type === 'moengage.chart' && queries.every((q) => q.type === 'moengage.chart' && q.dashboardId === first.dashboardId && q.chartId === first.chartId)) {
      const rows = await this.chartRows(first)
      return (queries as ChartQuery[]).map((query) => {
        try {
          return chartDays(rows, query, fromDay, toDay)
        } catch (error) {
          return error instanceof Error ? error : new MetricResponseError(String(error))
        }
      })
    }
    // Queries that do not share a call (never sent together by the reader): each on its own.
    return Promise.all(queries.map((query) => this.days(query, fromDay, toDay).catch((error: unknown) => (error instanceof Error ? error : new MetricResponseError(String(error))))))
  }

  /** The rows of a dashboard chart, with the period the chart was saved with. */
  private async chartRows(query: ChartQuery): Promise<Record<string, unknown>[]> {
    const tools = await this.resolved()
    if (!tools.chart) throw new MetricResponseError(`MoEngage's sign-in server has no tool to read a dashboard chart; ${offeredText(tools.offered)}`)
    const answer = await this.call(tools.chart, { dashboard_id: query.dashboardId, chart_id: query.chartId })
    const rows = isRecord(answer) && Array.isArray(answer['data']) ? answer['data'] : Array.isArray(answer) ? answer : undefined
    if (!rows) throw new MetricResponseError('MoEngage answered a chart without data')
    return rows.filter(isRecord)
  }

  async days(query: MetricQuery, fromDay: string, toDay: string): Promise<MetricDay[]> {
    if (query.type === 'moengage.chart') return chartDays(await this.chartRows(query), query, fromDay, toDay)
    if (query.type !== 'moengage.campaign') throw new MetricResponseError(`MoEngage cannot answer a ${query.type} query`)
    const campaign = await this.find(query.campaignId)
    if (!campaign) throw new MetricResponseError(`MoEngage has no campaign "${query.campaignId}" that your user can see`)
    if (!campaign.oneTime) throw new MetricResponseError(MOENGAGE_MCP_NOT_DAILY)
    // Not sent yet (a draft, a scheduled one): no day has a value.
    if (campaign.sentAt === undefined) return []
    const day = localDay(campaign.sentAt)
    if (day < fromDay || day > toDay) return []
    // The totals of the range the tools take around the day it went out: what came after that day
    // counts too, and the range starts a day early because the server may count its days in
    // another time zone than this computer (a one-time campaign has nothing before it was sent).
    const first = addDays(day, -1)
    const last = addDays(first, STATS_DAYS_MAX - 1)
    const value = await this.stat(query, first, last < toDay ? last : toDay)
    return value === undefined ? [] : [{ day, value }]
  }

  /** The campaign by id: the search of each channel, until one has it. `raw` is the search's own entry. */
  private async find(id: string): Promise<(CampaignInfo & { oneTime: boolean; raw: Record<string, unknown> }) | undefined> {
    for (const [channel, tool] of await this.searches()) {
      const answer = await this.call(tool, await this.searchArgs(tool, { id }))
      for (const raw of listOf(answer)) {
        if (!isRecord(raw)) continue
        const c = campaignOf(raw, channel)
        // A search answer may leave the id out: the one campaign a search by id returns is that campaign.
        if (c && c.id === id) return { ...c, raw }
        if (!c) {
          const withId = campaignOf({ ...raw, campaign_id: id }, channel)
          if (withId) return { ...withId, raw }
        }
      }
    }
    return undefined
  }

  /** The search that finds the campaign, and its statistics by device (which carry the totals and the goals). */
  campaignDetailRequests(): number {
    return this.searchCount + 1
  }

  async campaignDetail(campaignId: string): Promise<CampaignDetail> {
    // Before any search: a server without the tool cannot answer, whatever the campaign.
    const tools = await this.resolved()
    if (!tools.detailed) throw new MetricResponseError(`MoEngage's sign-in server has no detailed statistics tool; ${offeredText(tools.offered)}`)
    const found = await this.find(campaignId)
    if (!found) throw new MetricResponseError(`MoEngage has no campaign "${campaignId}" that your user can see`)
    const { raw, oneTime, ...info } = found
    const today = localDay(this.now())
    // A one-time campaign: from the day before it went out (see `days`), or before it was made when the
    // search does not say when it went out, for as long as the tool takes. One that keeps running: the last days.
    const began = oneTime ? (info.sentAt ?? info.createdAt) : undefined
    const first = began !== undefined ? addDays(localDay(began), -1) : addDays(today, -(STATS_DAYS_MAX - 1))
    const last = addDays(first, STATS_DAYS_MAX - 1)
    const toDay = last < today ? last : today
    const answer = await this.call(tools.detailed, { campaign_id: campaignId, start_date: first, end_date: toDay })
    const campaign = isRecord(answer) && isRecord(answer['campaign']) ? answer['campaign'] : {}
    const flags = goalFlags(raw)
    const listed = Array.isArray(campaign['conversion_goals']) ? campaign['conversion_goals'].filter(isRecord) : []
    const goals: CampaignGoal[] = []
    for (const g of listed) {
      const event = text(g['event_name'] ?? g['goal_id'])
      const name = text(g['goal_name']) ?? event
      if (!name) continue
      const metrics = isRecord(g['metrics']) ? g['metrics'] : {}
      const viewed = goalCount(metrics['metric_impression'])
      const clicked = goalCount(metrics['metric_click'])
      // The main goal is told by its name; by its event only when no other goal counts the same event.
      const sameEvent = event ? listed.filter((o) => text(o['event_name'] ?? o['goal_id']) === event).length : 0
      const primary = flags.names.has(name) || (!flags.known.has(name) && event !== undefined && sameEvent === 1 && flags.events.has(event))
      goals.push({ name, ...(event ? { event } : {}), ...(primary ? { primary: true } : {}), ...(viewed ? { viewed } : {}), ...(clicked ? { clicked } : {}) })
      if (goals.length >= DETAIL_GOALS_MAX) break
    }
    const platforms: CampaignDetail['platforms'] = []
    for (const row of Array.isArray(campaign['platform_breakdown']) ? campaign['platform_breakdown'] : []) {
      const platform = isRecord(row) ? text(row['platform']) : undefined
      if (!platform || !isRecord(row)) continue
      platforms.push({ platform, totals: totalsOf(row['all_locales']) })
      if (platforms.length >= DETAIL_PLATFORMS_MAX) break
    }
    const said = messageOf(raw)
    return {
      ...info,
      ...(said.title ? { title: said.title } : {}),
      ...(said.message ? { message: said.message } : {}),
      fromDay: first,
      toDay,
      ...(flags.hours !== undefined ? { attributionHours: flags.hours } : {}),
      totals: totalsOf(campaign['overall']),
      goals,
      platforms
    }
  }

  private async stat(query: Extract<MetricQuery, { type: 'moengage.campaign' }>, fromDay: string, toDay: string): Promise<number | undefined> {
    const stat = query.count === 'unique' ? `unique_${query.stat}` : query.stat
    const range = { start_date: fromDay, end_date: toDay }
    const tools = await this.resolved()
    if (query.platform) {
      if (!tools.detailed) throw new MetricResponseError(`MoEngage's sign-in server has no per-device statistics tool; ${offeredText(tools.offered)}`)
      const answer = await this.call(tools.detailed, { campaign_id: query.campaignId, ...range })
      const n = platformStat(answer, query.campaignId, query.platform, stat)
      if (n === undefined) throw new MetricResponseError(`MoEngage reports no statistic "${stat}" on the platform "${query.platform}" for the campaign "${query.campaignId}"`)
      return n
    }
    if (!tools.stats) throw new MetricResponseError(`MoEngage's sign-in server has no campaign statistics tool; ${offeredText(tools.offered)}`)
    const answer = await this.call(tools.stats, { campaign_ids: [query.campaignId], ...range })
    const entry = listOf(answer).find((e) => isRecord(e) && text(e['campaign_id']) === query.campaignId) ?? (isRecord(answer) && isRecord(answer['data']) ? answer['data'] : undefined)
    if (!isRecord(entry)) return undefined
    const n = statOf(entry, stat)
    if (n === undefined) throw new MetricResponseError(`MoEngage reports no statistic "${stat}" for the campaign "${query.campaignId}" through the sign-in`)
    return n
  }
}

/**
 * The statistic of one platform in a per-device answer: `{ campaign: { platform_breakdown: [{ platform,
 * all_locales: {…} }] } }` as the server answers, or the guide's `{ data: [{ campaign_id, breakdown_values: { <platform>: {…} } }] }`.
 */
function platformStat(answer: unknown, campaignId: string, platform: string, stat: string): number | undefined {
  const wanted = platform.toLowerCase()
  const campaign = isRecord(answer) && isRecord(answer['campaign']) ? answer['campaign'] : undefined
  if (campaign && Array.isArray(campaign['platform_breakdown'])) {
    const row = campaign['platform_breakdown'].find((r) => isRecord(r) && text(r['platform'])?.toLowerCase() === wanted)
    return isRecord(row) ? statOf(row, stat) : undefined
  }
  const entry = listOf(answer).find((e) => isRecord(e) && text(e['campaign_id']) === campaignId)
  const values = isRecord(entry) && isRecord(entry['breakdown_values']) ? entry['breakdown_values'] : {}
  const row = Object.entries(values).find(([k]) => k.toLowerCase() === wanted)?.[1]
  return isRecord(row) ? statOf(row, stat) : undefined
}

/** Goals and platforms kept from one campaign's detail, and statistics kept from one record. */
const DETAIL_GOALS_MAX = 10
const DETAIL_PLATFORMS_MAX = 8
const DETAIL_TOTALS_MAX = 80
const MESSAGE_MAX = 400

/** Every statistic of a record that is a number, by the vendor's name. */
function totalsOf(value: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isRecord(value)) return out
  for (const [k, v] of Object.entries(value)) {
    const n = num(v)
    if (n === undefined || typeof v === 'boolean' || k.length > 60) continue
    out[k] = n
    if (Object.keys(out).length >= DETAIL_TOTALS_MAX) break
  }
  return out
}

/** One way of counting a goal: `{ total, unique, cvr }`. Nothing when the record has no count. */
function goalCount(value: unknown): CampaignGoalCount | undefined {
  if (!isRecord(value)) return undefined
  const people = num(value['unique'])
  const times = num(value['total'])
  if (people === undefined && times === undefined) return undefined
  const rate = num(value['cvr'])
  return { people: people ?? 0, times: times ?? 0, ...(rate !== undefined ? { rate } : {}) }
}

/**
 * The campaign's goals as its search entry lists them (`conversion_goal_details`): every goal's name,
 * the names and the events of the main ones, and the attribution window.
 */
function goalFlags(raw: Record<string, unknown>): { known: Set<string>; names: Set<string>; events: Set<string>; hours?: number } {
  const details = isRecord(raw['conversion_goal_details']) ? raw['conversion_goal_details'] : {}
  const known = new Set<string>()
  const names = new Set<string>()
  const events = new Set<string>()
  for (const g of Array.isArray(details['goals']) ? details['goals'] : []) {
    if (!isRecord(g)) continue
    const name = text(g['goal_name'])
    if (name) known.add(name)
    if (g['is_primary_goal'] !== true) continue
    if (name) names.add(name)
    const event = text(g['goal_event_name'])
    if (event) events.add(event)
  }
  const hours = num(details['attribution_window_in_hours'])
  return { known, names, events, ...(hours !== undefined && hours > 0 ? { hours } : {}) }
}

/**
 * What a campaign says: the title (or an e-mail's subject) and the message of the first platform
 * that has them, from a search entry's `campaign_content.content.<channel>.<platform>.basic_details`.
 */
function messageOf(raw: Record<string, unknown>): { title?: string; message?: string } {
  const content = isRecord(raw['campaign_content']) && isRecord(raw['campaign_content']['content']) ? raw['campaign_content']['content'] : undefined
  const clip = (v: unknown): string | undefined => {
    const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : ''
    return t ? (t.length > MESSAGE_MAX ? `${t.slice(0, MESSAGE_MAX - 1)}…` : t) : undefined
  }
  let found: { title?: string; message?: string } | undefined
  const visit = (value: unknown, depth: number): void => {
    if (found || depth > 4 || !isRecord(value)) return
    const title = clip(value['title'] ?? value['subject'])
    const message = clip(value['message'])
    if (title || message) {
      found = { ...(title ? { title } : {}), ...(message ? { message } : {}) }
      return
    }
    for (const v of Object.values(value)) visit(v, depth + 1)
  }
  visit(content, 0)
  return found ?? {}
}

type ChartQuery = Extract<MetricQuery, { type: 'moengage.chart' }>

/** A chart row's day (`2026/10/14` → `2026-10-14`); nothing for a total, a week or an hour. */
const chartDay = (granularity: unknown): string | undefined => {
  const m = typeof granularity === 'string' ? /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(granularity.trim()) : null
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined
}

/** Why a chart has no value per day, from how its rows name their period. */
function notDaily(rows: readonly Record<string, unknown>[]): string {
  const periods = rows.map((r) => (typeof r['granularity'] === 'string' ? r['granularity'].trim() : ''))
  if (periods.some((p) => /^\d{4}\/\d{2}\/\d{2} \d{1,2}/.test(p))) return 'it is by hour'
  if (periods.some((p) => /^\d{4}-\d{2}-\d{2}$/.test(p))) return 'it is by week'
  if (periods.some((p) => p === 'entire')) return 'it is one total over its period'
  return 'its rows name no day'
}

/**
 * The days of one series of a chart. A row is a series (a funnel's step number or a behavior
 * chart's letter) on a period; only rows of the chart's own period and segment count (`tseq` and
 * `cseq` 0: the others are what it is compared with). A day's value is its row without a split when
 * there is one, else the sum of its split rows. Without `series`: the last step of a funnel, else
 * `A`. The chart has its own period: a day inside it without a row for the series is a 0 (nobody
 * got there), a day outside it has no value. With `over`, the value is `series` as a percentage of
 * `over` that day, and a day when `over` is 0 has no value.
 */
function chartDays(rows: readonly Record<string, unknown>[], query: ChartQuery, fromDay: string, toDay: string): MetricDay[] {
  const zero = (v: unknown): boolean => v === undefined || v === null || num(v) === 0
  const own = rows.filter((r) => zero(r['tseq']) && zero(r['cseq']))
  const idOf = (r: Record<string, unknown>): string => (typeof r['step'] === 'number' || typeof r['step'] === 'string' ? String(r['step']).trim() : '')
  const ids = [...new Set(own.map(idOf).filter((id) => id !== ''))]
  if (ids.length === 0) return []
  const period = [...new Set(own.map((r) => chartDay(r['granularity'])).filter((d): d is string => d !== undefined))].sort()
  if (period.length === 0) throw new MetricResponseError(`This chart has no value per day: ${notDaily(own)}`)
  const numeric = ids.every((id) => /^\d+$/.test(id))
  const wanted = (id: string | undefined, fallback: string): string => {
    if (id === undefined) return fallback
    const hit = ids.find((x) => x.toLowerCase() === id.toLowerCase())
    if (hit === undefined) throw new MetricResponseError(`The chart has no series "${id}"; it has ${ids.slice(0, 12).join(', ')}`)
    return hit
  }
  const series = wanted(query.series, numeric ? String(Math.max(...ids.map(Number))) : (ids.find((x) => x.toUpperCase() === 'A') ?? ids[0]!))
  const over = query.over !== undefined ? wanted(query.over, '') : undefined
  const perDay = (id: string): Map<string, number> => {
    const whole = new Map<string, number>()
    const split = new Map<string, number>()
    for (const r of own) {
      if (idOf(r) !== id) continue
      const day = chartDay(r['granularity'])
      if (!day) continue
      const n = num(r['metric'])
      if (n === undefined) throw new MetricResponseError(`MoEngage answered a value that is not a number for ${day}`)
      const into = Array.isArray(r['splitby']) && r['splitby'].length > 0 ? split : whole
      into.set(day, (into.get(day) ?? 0) + n)
    }
    // A row without a split is the day's total: the split rows are then its parts, not more of it.
    return new Map(period.map((day) => [day, whole.get(day) ?? split.get(day) ?? 0]))
  }
  const days = period.filter((day) => day >= fromDay && day <= toDay)
  const values = perDay(series)
  if (over === undefined) return days.map((day) => ({ day, value: values.get(day)! }))
  const base = perDay(over)
  const out: MetricDay[] = []
  for (const day of days) {
    const b = base.get(day)!
    if (b > 0) out.push({ day, value: Math.round((values.get(day)! / b) * 10000) / 100, base: b })
  }
  return out
}
