import {
  addDays,
  BREAKDOWN_FAILURES,
  BREAKDOWN_PLATFORMS,
  localDay,
  MetricConnectionError,
  MetricResponseError,
  type CampaignInfo,
  type CampaignPage,
  type ConnectionTest,
  type MetricBreakdown,
  type MetricDay,
  type MetricProvider,
  type MetricQuery,
  type PersonActivity,
  type UserSourceSpec
} from '@workhub/core'
import { basicAuth, isRecord, metricRequest, trimTrailingSlashes, type MetricHttpOptions } from '../shared/metric-http'

export interface MoEngageMetricOptions extends MetricHttpOptions {
  /** The data-centre API host, `https://api-01.moengage.com` and the like. */
  baseUrl: string
  /** The workspace id: the Basic user name and the `MOE-APPKEY` header. */
  workspaceId: string
  /** The API key (the Basic password). */
  secret: string
}

type CampaignQuery = Extract<MetricQuery, { type: 'moengage.campaign' }>

/** The longest range one request takes, by the vendor's reference. */
const KNOWN_RANGE_DAYS = 30

const PROFILE_KEYS_MAX = 40
/** Campaigns per page of a search: the vendor's own maximum. */
export const MOENGAGE_CAMPAIGNS_PAGE = 15
/** The message of a refused campaign search: what the user must ask for. */
export const MOENGAGE_SEARCH_AUTH =
  'MoEngage refused the campaign search. The Search Campaigns API must be enabled for the workspace by MoEngage support (it is off by default), and it takes the same legacy "Campaign report" key (Basic Auth (Legacy)) as the campaign statistics; a key made with "+ Create new key" is not accepted.'
const VALUE_MAX = 200

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** The entry of `map` whose key equals `name`, ignoring case. */
function pick(map: Record<string, unknown>, name: string): unknown {
  const wanted = name.toLowerCase()
  for (const [k, v] of Object.entries(map)) if (k.toLowerCase() === wanted) return v
  return undefined
}

/**
 * Daily statistics of one campaign from the MoEngage Campaign Stats API. The API aggregates over the
 * date range it is given and has no per-day breakdown in its reference, so each day is one request
 * with `start_date` = `end_date` (the app's time zone, as the vendor names it), one after another.
 */
export class MoEngageMetricProvider implements MetricProvider {
  readonly provider = 'moengage'
  /** One request per day, so a read asks for at most this many days. */
  readonly maxDays = 14
  private readonly base: string
  private readonly header: string

  constructor(private readonly options: MoEngageMetricOptions) {
    this.base = trimTrailingSlashes(options.baseUrl.trim())
    this.header = basicAuth(options.workspaceId, options.secret)
  }

  async test(): Promise<ConnectionTest> {
    try {
      const today = localDay(Date.now())
      await this.post({ request_id: 'workhub-test', start_date: today, end_date: today, attribution_type: 'VIEW_THROUGH', metric_type: 'TOTAL' })
      return { ok: true, account: this.options.workspaceId }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'MoEngage could not be reached' }
    }
  }

  /** One request per day of the range, and one more when the campaign shows in none of them (to tell a quiet campaign from an unknown one). */
  requests(query: MetricQuery, fromDay: string, toDay: string): number {
    // A query this source refuses (a dashboard chart) is never sent: the least the reader charges.
    if (query.type !== 'moengage.campaign') return 1
    const days = daysBetween(fromDay, toDay)
    return days > 0 ? days + 1 : 0
  }

  async days(query: MetricQuery, fromDay: string, toDay: string): Promise<MetricDay[]> {
    if (query.type === 'moengage.chart') throw new MetricResponseError('A dashboard chart is read as your MoEngage user: it needs a MoEngage connection that signs in, not a key')
    if (query.type !== 'moengage.campaign') throw new MetricResponseError(`MoEngage cannot answer a ${query.type} query`)
    const asked = daysBetween(fromDay, toDay)
    if (asked > this.maxDays) throw new MetricResponseError(`MoEngage is asked one day at a time: ${asked} days is more than the ${this.maxDays} one read may take`)
    const out: MetricDay[] = []
    let campaignSeen = false
    let statsSeen = false
    let statFound = false
    for (let day = fromDay; day <= toDay; day = addDays(day, 1)) {
      const answer = await this.stats(query, day)
      if (answer.campaign) campaignSeen = true
      if (answer.hasStats) statsSeen = true
      if (answer.value !== undefined) {
        statFound = true
        out.push({ day, value: answer.value })
      } else if (answer.statKnown) statFound = true
    }
    // A campaign that sent nothing on the days asked is not an error: those days are read, with nothing
    // (a zero for a count). It is one only when the campaign shows nowhere in the widest range one request takes.
    if (!campaignSeen && !(await this.known(query, toDay))) throw new MetricResponseError(`MoEngage has no statistics for the campaign "${query.campaignId}" in the last ${KNOWN_RANGE_DAYS} days (a wrong id, or a campaign that has not run)`)
    if (statsSeen && !statFound) throw new MetricResponseError(`MoEngage reports no statistic named "${query.stat}" for the campaign "${query.campaignId}"`)
    return out
  }

  // Reference: https://www.moengage.com/docs/api/stats/get-campaign-stats (read 2026-12-02)
  // POST {host}/core-services/v1/campaign-stats, HTTP Basic (workspace id : API key) and header MOE-APPKEY: workspace id.
  // Body: { request_id, campaign_ids (max 10), start_date, end_date (YYYY-MM-DD, at most 30 days apart),
  // attribution_type, metric_type: TOTAL | UNIQUE }. Answer: { data: { "<campaign id>": [ { platforms: { "<platform>":
  // { locales: { "<locale>": { variations: { all_variations: { performance_stats: { "<statistic>": n }, delivery_funnel } } } } } } } ] } }.
  /** Whether the campaign has statistics at all in the 30 days up to `toDay` (the longest range the API takes). */
  private async known(query: CampaignQuery, toDay: string): Promise<boolean> {
    return (await this.entries(query, addDays(toDay, -(KNOWN_RANGE_DAYS - 1)), toDay)) !== undefined
  }

  private async entries(query: CampaignQuery, fromDay: string, toDay: string): Promise<unknown> {
    const answer = await this.post({
      request_id: `workhub-${fromDay}-${toDay}`,
      campaign_ids: [query.campaignId],
      start_date: fromDay,
      end_date: toDay,
      attribution_type: 'VIEW_THROUGH',
      metric_type: query.count === 'unique' ? 'UNIQUE' : 'TOTAL'
    })
    const data = isRecord(answer) ? answer['data'] : undefined
    if (!isRecord(data)) throw new MetricResponseError('MoEngage answered without data')
    return data[query.campaignId]
  }

  private async stats(query: CampaignQuery, day: string): Promise<{ campaign: boolean; hasStats: boolean; statKnown: boolean; value?: number }> {
    const entries = await this.entries(query, day, day)
    if (entries === undefined) return { campaign: false, hasStats: false, statKnown: false }
    const list = Array.isArray(entries) ? entries : [entries]
    let hasStats = false
    let statKnown = false
    let total: number | undefined
    for (const entry of list) {
      const platforms = isRecord(entry) ? entry['platforms'] : undefined
      if (!isRecord(platforms)) continue
      for (const [platform, body] of Object.entries(platforms)) {
        if (query.platform && platform.toLowerCase() !== query.platform.toLowerCase()) continue
        for (const stats of this.variationStats(body)) {
          hasStats = true
          const value = pick(stats.performance, query.stat) ?? pick(stats.funnel, query.stat)
          if (value === undefined) continue
          statKnown = true
          const n = num(value)
          if (n === undefined) throw new MetricResponseError(`MoEngage answered a value that is not a number for "${query.stat}" on ${day}`)
          total = (total ?? 0) + n
        }
      }
    }
    return { campaign: true, hasStats, statKnown, ...(total === undefined ? {} : { value: total }) }
  }

  /** The statistics of the "all variations" row of the "all locales" entry (or of every locale when there is no such entry) of one platform. */
  private variationStats(platform: unknown): { performance: Record<string, unknown>; funnel: Record<string, unknown>; failures: Record<string, unknown> }[] {
    const locales = isRecord(platform) ? platform['locales'] : undefined
    if (!isRecord(locales)) return []
    const all = pick(locales, 'all_locales')
    const chosen = all !== undefined ? [all] : Object.values(locales)
    const out: { performance: Record<string, unknown>; funnel: Record<string, unknown>; failures: Record<string, unknown> }[] = []
    for (const locale of chosen) {
      const variations = isRecord(locale) ? locale['variations'] : undefined
      const row = isRecord(variations) ? variations['all_variations'] : undefined
      if (!isRecord(row)) continue
      const performance = isRecord(row['performance_stats']) ? row['performance_stats'] : {}
      const funnel = isRecord(row['delivery_funnel']) ? row['delivery_funnel'] : {}
      const failures = isRecord(row['failure_breakdown']) ? row['failure_breakdown'] : {}
      if (Object.keys(performance).length > 0 || Object.keys(funnel).length > 0 || Object.keys(failures).length > 0) out.push({ performance, funnel, failures })
    }
    return out
  }

  breakdownRequests(_query: MetricQuery, _by: readonly string[], fromDay: string, toDay: string): number {
    return daysBetween(fromDay, toDay)
  }

  /** The metric's statistic per platform and the failure reasons, per day; one request per day serves both. Property names in `by` are ignored. */
  async breakdowns(query: MetricQuery, _by: readonly string[], fromDay: string, toDay: string): Promise<MetricBreakdown[]> {
    if (query.type !== 'moengage.campaign') throw new MetricResponseError(`MoEngage cannot answer a ${query.type} query`)
    const asked = daysBetween(fromDay, toDay)
    if (asked > this.maxDays) throw new MetricResponseError(`MoEngage is asked one day at a time: ${asked} days is more than the ${this.maxDays} one read may take`)
    const platforms = new Map<string, { day: string; value: number }[]>()
    const failures = new Map<string, { day: string; value: number }[]>()
    for (let day = fromDay; day <= toDay; day = addDays(day, 1)) {
      const entries = await this.entries(query, day, day)
      if (entries === undefined) continue
      const dayPlatform = new Map<string, number>()
      const dayFailure = new Map<string, number>()
      for (const entry of Array.isArray(entries) ? entries : [entries]) {
        const byPlatform = isRecord(entry) ? entry['platforms'] : undefined
        if (!isRecord(byPlatform)) continue
        for (const [platform, body] of Object.entries(byPlatform)) {
          // A metric of one platform is split within that platform only, like its daily number.
          if (query.platform && platform.toLowerCase() !== query.platform.toLowerCase()) continue
          for (const stats of this.variationStats(body)) {
            const value = pick(stats.performance, query.stat) ?? pick(stats.funnel, query.stat)
            if (value !== undefined) {
              const n = num(value)
              if (n === undefined) throw new MetricResponseError(`MoEngage answered a value that is not a number for "${query.stat}" on ${day}`)
              dayPlatform.set(platform, (dayPlatform.get(platform) ?? 0) + n)
            }
            for (const [reason, count] of Object.entries(stats.failures)) {
              const n = num(count)
              if (n !== undefined) dayFailure.set(reason, (dayFailure.get(reason) ?? 0) + n)
            }
          }
        }
      }
      for (const [name, value] of dayPlatform) platforms.set(name, [...(platforms.get(name) ?? []), { day, value }])
      for (const [name, value] of dayFailure) failures.set(name, [...(failures.get(name) ?? []), { day, value }])
    }
    const segments = (m: Map<string, { day: string; value: number }[]>) => [...m.entries()].map(([segment, days]) => ({ segment, days }))
    return [
      { by: BREAKDOWN_PLATFORMS, kind: 'count', segments: segments(platforms), truncated: false },
      { by: BREAKDOWN_FAILURES, kind: 'count', segments: segments(failures), truncated: false }
    ]
  }

  personRequests(): number {
    return 1
  }

  // Reference: https://www.moengage.com/docs/api/data/get-user (read 2026-12-02)
  // POST {host}/v1/customers/export?app_id={workspace id}, HTTP Basic, body { data: { identifiers: [{ identifier_type, identifier }] } }.
  // Answer: { status: "success", data: { users: [{ user_attributes }], users_not_found: [...] } }.
  async person(source: UserSourceSpec, personId: string, _fromMs?: number, _toMs?: number): Promise<PersonActivity> {
    if (source.type !== 'moengage.user') throw new MetricResponseError(`MoEngage cannot look up a ${source.type} person`)
    let answer: unknown
    try {
      answer = await metricRequest(
        {
          vendor: 'MoEngage',
          method: 'POST',
          url: `${this.base}/v1/customers/export?app_id=${encodeURIComponent(this.options.workspaceId)}`,
          headers: { Authorization: this.header, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ data: { identifiers: [{ identifier_type: 'customer_id', identifier: personId }] } }),
          hide: [this.options.secret, this.header]
        },
        this.options
      )
    } catch (error) {
      if (error instanceof MetricConnectionError && error.reason === 'auth') {
        throw new MetricConnectionError('MoEngage refused the credentials for the user lookup. This endpoint (Get User) must be enabled by MoEngage support and needs a Data API key with the "Get User" scope; the key of the campaign reports is not accepted.', 'auth')
      }
      throw error
    }
    if (!isRecord(answer)) throw new MetricResponseError('MoEngage did not answer with JSON')
    if (answer['status'] === 'fail') {
      const detail = isRecord(answer['error']) && typeof answer['error']['message'] === 'string' ? `: ${answer['error']['message'].slice(0, 200)}` : ''
      throw new MetricResponseError(`MoEngage could not look the user up${detail}`)
    }
    const data = answer['data']
    const users = isRecord(data) ? data['users'] : undefined
    if (!Array.isArray(users)) throw new MetricResponseError('MoEngage answered without data.users')
    const first = users[0]
    if (!isRecord(first)) return { events: [], truncated: false, notFound: true }
    const attributes = isRecord(first['user_attributes']) ? first['user_attributes'] : {}
    const profile: Record<string, string> = {}
    for (const [k, v] of Object.entries(attributes)) {
      if (Object.keys(profile).length >= PROFILE_KEYS_MAX) break
      if (v === null || v === undefined) continue
      const t = typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)
      profile[k] = t.length > VALUE_MAX ? `${t.slice(0, VALUE_MAX - 1)}…` : t
    }
    return { events: [], profile, truncated: false }
  }

  // Reference: https://www.moengage.com/docs/api/get-campaign-details/search-campaigns (read 2026-12-03)
  // POST {host}/core-services/v1/campaigns/search, HTTP Basic (workspace id : the legacy "Campaign report" key)
  // and header MOE-APPKEY: workspace id. Not enabled by default (MoEngage support turns it on).
  // Body: { request_id, limit (1-15), page (from 1), campaign_fields?: { name, channels, status, ... } }.
  // Answer: an array of campaigns: { campaign_id, channel, status, campaign_delivery_type, created_at, sent_time, basic_details: { name } }.
  /** One page of the workspace's Push, Email and SMS campaigns, by name when `search` is given; one request. */
  async campaigns(search: string | undefined, page: number): Promise<CampaignPage> {
    const name = search?.trim()
    let answer: unknown
    try {
      answer = await metricRequest(
        {
          vendor: 'MoEngage',
          method: 'POST',
          url: `${this.base}/core-services/v1/campaigns/search`,
          headers: { Authorization: this.header, 'MOE-APPKEY': this.options.workspaceId, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ request_id: `workhub-search-${page}`, limit: MOENGAGE_CAMPAIGNS_PAGE, page: Math.max(1, Math.floor(page)), ...(name ? { campaign_fields: { name } } : {}) }),
          hide: [this.options.secret, this.header]
        },
        this.options
      )
    } catch (error) {
      if (error instanceof MetricConnectionError && error.reason === 'auth') throw new MetricConnectionError(`${MOENGAGE_SEARCH_AUTH} (${error.message})`, 'auth')
      throw error
    }
    const list = Array.isArray(answer) ? answer : isRecord(answer) ? [answer['data'], answer['campaigns']].find(Array.isArray) : undefined
    if (!Array.isArray(list)) throw new MetricResponseError('MoEngage answered the campaign search without a list of campaigns')
    const campaigns: CampaignInfo[] = []
    for (const c of list) {
      if (!isRecord(c)) continue
      const id = text(c['campaign_id'] ?? c['id'])
      if (!id) continue
      const basic = isRecord(c['basic_details']) ? c['basic_details'] : {}
      const scheduling = isRecord(c['scheduling_details']) ? c['scheduling_details'] : {}
      const sentAt = time(c['sent_time'])
      const createdAt = time(c['created_at'])
      const channel = text(c['channel'])
      const status = text(c['status'])
      const deliveryType = text(c['campaign_delivery_type'] ?? scheduling['delivery_type'])
      campaigns.push({
        id,
        name: text(basic['name'] ?? c['name'] ?? c['campaign_name']) ?? id,
        ...(channel ? { channel } : {}),
        ...(status ? { status } : {}),
        ...(deliveryType ? { deliveryType } : {}),
        ...(sentAt !== undefined ? { sentAt } : {}),
        ...(createdAt !== undefined ? { createdAt } : {})
      })
    }
    return { campaigns, more: list.length >= MOENGAGE_CAMPAIGNS_PAGE }
  }

  private post(body: Record<string, unknown>): Promise<unknown> {
    return metricRequest(
      {
        vendor: 'MoEngage',
        method: 'POST',
        url: `${this.base}/core-services/v1/campaign-stats`,
        headers: { Authorization: this.header, 'MOE-APPKEY': this.options.workspaceId, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        hide: [this.options.secret, this.header]
      },
      this.options
    )
  }
}

/** A short text value (an id, a name, a status); undefined when empty or not text. */
function text(v: unknown): string | undefined {
  const t = typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  return t ? (t.length > VALUE_MAX ? `${t.slice(0, VALUE_MAX - 1)}…` : t) : undefined
}

/** A vendor time (ISO text, UTC, or epoch seconds or ms) as epoch ms. */
function time(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v
  if (typeof v !== 'string' || !v.trim()) return undefined
  // A date-time without a zone is UTC, as the vendor documents.
  const iso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v.trim()) ? `${v.trim().replace(' ', 'T')}Z` : v.trim()
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : undefined
}

/** Days from `from` to `to`, both included (0 when `to` is before `from`). */
function daysBetween(from: string, to: string): number {
  let n = 0
  for (let d = from; d <= to && n <= 400; d = addDays(d, 1)) n++
  return n
}
