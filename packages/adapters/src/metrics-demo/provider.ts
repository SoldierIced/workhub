import {
  addDays,
  documentTitle,
  labelValue,
  messageFields,
  localDay,
  type CampaignDetail,
  type CampaignInfo,
  type CampaignPage,
  BREAKDOWN_FAILURES,
  BREAKDOWN_PLATFORMS,
  BREAKDOWN_STEPS,
  INSIGHT_PEOPLE_MAX,
  metricHistoryKey,
  newestEvents,
  type ConnectionTest,
  type LogDays,
  type LogSourceSpec,
  type MetricBreakdown,
  type MetricDay,
  type MetricProvider,
  type MetricQuery,
  type PeopleFunnelRead,
  type PeopleFunnelStepQuery,
  type PersonActivity,
  type PersonEvent,
  type SegmentDays,
  type UserSourceSpec
} from '@workhub/core'

/** FNV-1a over a text: the seed of a series. */
function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** A number in [0, 1) that depends only on `seed`. */
function unit(seed: number): number {
  let t = (seed + 0x6d2b79f5) >>> 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** Weekday shape: quieter on the weekend. */
const WEEKDAY = [0.6, 1, 1.05, 1.1, 1.05, 0.95, 0.65] as const

/** The day's volume of a series: its level, the weekday shape and noise. */
function volumeOf(key: string, level: number, day: string): number {
  const weekday = new Date(`${day}T12:00:00`).getDay()
  const noise = 0.9 + unit(hash(`${key}|${day}`)) * 0.2
  return Math.max(1, Math.round(level * (WEEKDAY[weekday] ?? 1) * noise))
}

const eachDay = (fromDay: string, toDay: string): string[] => {
  const out: string[] = []
  for (let d = fromDay; d <= toDay && out.length < 400; d = addDays(d, 1)) out.push(d)
  return out
}

/** The values a split by `by` has: operating systems, versions, services, results of a check, or generic ones. */
function valuesFor(by: string): string[] {
  const name = by.toLowerCase()
  if (by === '$os') return ['iOS', 'Android', 'Web']
  if (name.includes('version')) return ['2.4.0', '2.3.1', '2.2.0']
  if (name.includes('service')) return ['checkout-api', 'catalog-service', 'notifier-worker']
  if (name.includes('result')) return ['approved', 'declined', 'timeout', 'over_limit', 'blocked']
  return ['a', 'b', 'c']
}

const SHARES = [0.5, 0.32, 0.18, 0.07, 0.02] as const
/** Share of the day that falls to the segments of a split, with the day looked into (`toDay`) dropping the `dropping` one by 40 %. */
function split(key: string, names: readonly string[], total: (day: string) => number, fromDay: string, toDay: string, dropping: number, spiking = -1): SegmentDays[] {
  return names.map((segment, i) => ({
    segment,
    days: eachDay(fromDay, toDay).map((day) => {
      const noise = 0.95 + unit(hash(`${key}|${segment}|${day}`)) * 0.1
      let value = total(day) * (SHARES[i] ?? 0.1) * noise
      if (day === toDay && i === dropping) value *= 0.6
      if (day === toDay && i === spiking) value *= 3.5
      return { day, value: Math.max(0, Math.round(value)) }
    })
  }))
}

/** Counts of a people funnel: deterministic from the steps and the days asked. */
function funnelCounts(key: string, names: readonly string[], days: number, windowDays: number): { name: string; count: number }[] {
  const level = 150 + Math.floor(unit(hash(key)) * 250)
  let count = Math.round(level * days * (0.95 + unit(hash(`${key}|first`)) * 0.1) * (1 + Math.min(windowDays, 30) / 100))
  return names.map((name, i) => {
    if (i > 0) count = Math.round(count * (0.35 + unit(hash(`${key}|${i}`)) * 0.5))
    return { name, count }
  })
}

const PERSON_FRACTIONS = [0.04, 0.09, 0.16, 0.3, 0.42, 0.55, 0.63, 0.74, 0.86, 0.93, 0.97] as const

/**
 * Synthetic daily numbers for any query: the same query and day always give the same value, with
 * a weekday shape and some noise. No network. A funnel returns a rate (0 to 100) with a base.
 */
export class DemoMetricProvider implements MetricProvider {
  readonly provider = 'demo'

  async test(): Promise<ConnectionTest> {
    return { ok: true, account: 'demo' }
  }

  async days(query: MetricQuery, fromDay: string, toDay: string): Promise<MetricDay[]> {
    const key = metricHistoryKey(query)
    const seed = hash(key)
    const level = 200 + Math.floor(unit(seed) * 4800)
    const out: MetricDay[] = []
    for (let day = fromDay, n = 0; day <= toDay && n < 400; day = addDays(day, 1), n++) {
      const weekday = new Date(`${day}T12:00:00`).getDay()
      const noise = 0.9 + unit(hash(`${key}|${day}`)) * 0.2
      const volume = volumeOf(key, level, day)
      if (query.type === 'mixpanel.funnel') {
        const rate = 25 + unit(seed ^ 0x9e3779b9) * 50
        const shaped = Math.min(100, Math.max(0, rate + (noise - 1) * 40 + ((WEEKDAY[weekday] ?? 1) - 1) * 10))
        out.push({ day, value: Math.round(shaped * 100) / 100, base: volume })
      } else if (query.type === 'moengage.campaign' && query.campaignId.startsWith('promo')) {
        // A promotion goes out on a few days only: the markers of a view.
        if (hash(`${query.campaignId}|${day}`) % 6 === 0) out.push({ day, value: Math.round(volume * 3) })
      } else if (query.type === 'moengage.campaign' && query.count === 'unique') {
        out.push({ day, value: Math.round(volume * 0.7) })
      } else {
        out.push({ day, value: volume })
      }
    }
    return out
  }

  peopleFunnelRequests(): number {
    return 1
  }

  /** People through the steps: the first grows with the days asked, each later one keeps a stable 35 to 85 % of the one before. */
  async peopleFunnel(steps: readonly PeopleFunnelStepQuery[], fromDay: string, toDay: string, windowDays: number): Promise<PeopleFunnelRead> {
    const key = `people|${steps.map((s) => s.event).join('>')}`
    return { steps: funnelCounts(key, steps.map((s) => s.event), eachDay(fromDay, toDay).length, windowDays) }
  }

  /** A saved report: its steps over its own period, a name and no link. Report 1002 is the registration, any other the checkout. */
  async savedFunnel(reportId: string): Promise<PeopleFunnelRead> {
    // A report of raw event names and many steps, as a saved funnel of a long sign-up often is.
    const signUp = ['signup_web_page_start', 'signup_web_page_email', 'signup_web_email_confirmed', 'signup_web_page_profile', 'signup_web_page_address', 'signup_web_page_card', 'signup_web_page_phone', 'signup_web_done']
    if (reportId === '1002') return { name: 'Demo registration steps', steps: funnelCounts(`saved|${reportId}`, signUp, 30, 7) }
    const names = ['Visited the app', 'Chose a plan', 'Tapped pay', 'Order placed']
    return { name: 'Demo checkout conversion', steps: funnelCounts(`saved|${reportId}`, names, 30, 7) }
  }

  breakdownRequests(): number {
    return 1
  }

  /** On `toDay` one segment of every split drops by about 40 %, a funnel's third step drops, one failure reason spikes. */
  async breakdowns(query: MetricQuery, by: readonly string[], fromDay: string, toDay: string): Promise<MetricBreakdown[]> {
    const key = metricHistoryKey(query)
    const level = 200 + Math.floor(unit(hash(key)) * 4800)
    const total = (day: string) => volumeOf(key, level, day)
    if (query.type === 'mixpanel.funnel') {
      const steps = ['2. Product Viewed', '3. Cart Updated', '4. Checkout Completed']
      const base = [82, 64, 71]
      const segments = steps.map((segment, i) => ({
        segment,
        days: eachDay(fromDay, toDay).map((day) => {
          let value = (base[i] ?? 60) + (unit(hash(`${key}|${segment}|${day}`)) - 0.5) * 4
          // The third step is where people are lost on the day looked into.
          if (day === toDay && i === 1) value *= 0.6
          return { day, value: Math.round(value * 100) / 100 }
        })
      }))
      return [{ by: BREAKDOWN_STEPS, kind: 'rate', segments, truncated: false }]
    }
    if (query.type === 'moengage.campaign') {
      const reasons = split(`${key}|failures`, ['token_expired', 'rate_limited', 'invalid_device'], (day) => total(day) * 0.06, fromDay, toDay, -1, 1)
      return [
        { by: BREAKDOWN_PLATFORMS, kind: 'count', segments: split(`${key}|platforms`, ['android', 'ios', 'web'], total, fromDay, toDay, 1), truncated: false },
        { by: BREAKDOWN_FAILURES, kind: 'count', segments: reasons, truncated: false }
      ]
    }
    return by.map((property) => ({
      by: property,
      kind: 'count' as const,
      segments: split(`${key}|${property}`, valuesFor(property), total, fromDay, toDay, hash(property) % 3),
      truncated: false
    }))
  }

  /** Synthetic campaigns, by name. */
  async campaigns(search: string | undefined, page: number): Promise<CampaignPage> {
    const day = 86_400_000
    const now = Date.now()
    const all: CampaignInfo[] = [
      { id: 'promo-weekend', name: 'Weekend promotion', channel: 'PUSH', status: 'SENT', deliveryType: 'ONE_TIME', sentAt: now - 2 * day, createdAt: now - 6 * day },
      { id: 'welcome', name: 'Welcome series', channel: 'PUSH', status: 'ACTIVE', deliveryType: 'EVENT_TRIGGERED', createdAt: now - 90 * day },
      { id: 'cart-reminder', name: 'Cart reminder', channel: 'PUSH', status: 'ACTIVE', deliveryType: 'EVENT_TRIGGERED', createdAt: now - 60 * day },
      { id: 'monthly-digest', name: 'Monthly digest', channel: 'EMAIL', status: 'ACTIVE', deliveryType: 'PERIODIC', createdAt: now - 120 * day },
      { id: 'order-code', name: 'Order code', channel: 'SMS', status: 'ACTIVE', deliveryType: 'BUSINESS_EVENT_TRIGGERED', createdAt: now - 30 * day }
    ]
    const wanted = search?.trim().toLowerCase()
    const found = wanted ? all.filter((c) => c.name.toLowerCase().includes(wanted) || c.id.includes(wanted)) : all
    return page > 1 ? { campaigns: [], more: false } : { campaigns: found, more: false }
  }

  /** A synthetic campaign in full: what it said, its totals, two goals and two platforms; the same numbers for the same id. */
  async campaignDetail(campaignId: string): Promise<CampaignDetail> {
    const day = 86_400_000
    const now = Date.now()
    const listed = (await this.campaigns(undefined, 1)).campaigns.find((c) => c.id === campaignId)
    const seed = hash(`campaign|${campaignId}`)
    const sent = 6000 + Math.floor(unit(seed) * 6000)
    const round = (n: number): number => Math.round(n * 100) / 100
    const totals = (share: number): Record<string, number> => {
      const s = Math.round(sent * share)
      const attempted = Math.round(s * 1.12)
      const impression = Math.round(s * 0.68)
      const click = Math.round(s * (0.02 + unit(seed + 1) * 0.02))
      return { attempted, sent: s, failed: attempted - s, impression, click, unique_click: Math.round(click * 0.96), ctr: round((click / impression) * 100), delivery_rate: round((s / attempted) * 100) }
    }
    const all = totals(1)
    const goal = (viewShare: number, clickShare: number) => {
      const viewed = Math.round(all['impression']! * viewShare)
      const clicked = Math.round(all['unique_click']! * clickShare)
      return {
        viewed: { people: viewed, times: Math.round(viewed * 1.4), rate: round((viewed / all['impression']!) * 100) },
        clicked: { people: clicked, times: Math.round(clicked * 1.2), rate: round((clicked / Math.max(1, all['unique_click']!)) * 100) }
      }
    }
    const sentAt = listed?.sentAt ?? now - 2 * day
    return {
      id: campaignId,
      name: listed?.name ?? `Campaign ${campaignId}`,
      channel: listed?.channel ?? 'PUSH',
      status: listed?.status ?? 'SENT',
      deliveryType: listed?.deliveryType ?? 'ONE_TIME',
      sentAt,
      title: 'Weekend deals are here',
      message: '20 % back on your next order when you pay in installments.',
      fromDay: localDay(sentAt - day),
      toDay: localDay(now),
      attributionHours: 36,
      totals: all,
      goals: [
        { name: 'Order paid', event: 'Order Paid', primary: true, ...goal(0.011, 0.09) },
        { name: 'App opened', event: 'App Opened', ...goal(0.21, 0.83) }
      ],
      platforms: [
        { platform: 'ANDROID', totals: totals(0.74) },
        { platform: 'IOS', totals: totals(0.26) }
      ]
    }
  }

  async logDays(source: LogSourceSpec, fromDay: string, toDay: string, peopleOn: string): Promise<LogDays> {
    const key = `log|${source.id}`
    const level = 40 + Math.floor(unit(hash(key)) * 160)
    const totalOf = (day: string) => volumeOf(key, level, day)
    const groups = source.groupField ? split(key, ['TimeoutError', 'PaymentDeclined', 'NullReferenceError'], totalOf, fromDay, toDay, -1, 0) : []
    const total = eachDay(fromDay, toDay).map((day) => {
      const spike = day === toDay && groups.length > 0 ? (groups[0]?.days.find((d) => d.day === day)?.value ?? 0) : 0
      return { day, value: totalOf(day) + spike }
    })
    const people = source.userField
      ? Array.from({ length: 12 }, (_, i) => ({ id: `user-${1001 + i}`, count: Math.max(1, Math.round((totalOf(peopleOn) / 6) * (1 - i * 0.07) * (0.9 + unit(hash(`${key}|${peopleOn}|${i}`)) * 0.2))) })).slice(0, INSIGHT_PEOPLE_MAX)
      : []
    return { total, groups, people, truncated: false }
  }

  async logPerson(source: LogSourceSpec, personId: string, fromMs: number, toMs: number): Promise<PersonActivity> {
    if (personId.startsWith('unknown')) return { events: [], truncated: false, notFound: true }
    const docs: [string, PersonEvent['level']][] = [
      ['GET /catalog completed', 'info'],
      ['GET /cart completed', 'info'],
      ['POST /checkout started', 'info'],
      ['Payment gateway call retried', 'warning'],
      ['TimeoutError: payment gateway did not answer', 'error']
    ]
    const events: PersonEvent[] = docs.map(([message, level], i) => {
      // The document's fields, as Elasticsearch would hold them; then titled and labeled like the real source does.
      const raw: Record<string, string> = {
        ...(source.groupField ? { [source.groupField]: i === docs.length - 1 ? 'TimeoutError' : 'checkout-api' } : {}),
        ...Object.fromEntries((source.fields ?? []).map((f) => [f, f === 'service.name' ? 'checkout-api' : `${f}-${(hash(`${personId}|${f}|${i}`) % 9000) + 1000}`]))
      }
      const read = (field: string): string | undefined => (messageFields(source).includes(field) ? message : raw[field])
      const told = documentTitle(source.story && level === 'error' ? source : { ...source, story: undefined }, read, message)
      const properties = Object.fromEntries(Object.entries(raw).map(([f, v]) => [f, labelValue(source, f, v)]))
      return { at: timeAt(personId, fromMs, toMs, [3, 5, 7, 8, 10][i] ?? 10, i), title: told.title ?? message, ...(told.fromStory ? { detail: message } : {}), level, properties }
    })
    const { events: newest, truncated } = newestEvents(events)
    return { events: newest, truncated }
  }

  personRequests(): number {
    return 1
  }

  async person(source: UserSourceSpec, personId: string, fromMs: number, toMs: number): Promise<PersonActivity> {
    if (personId.startsWith('unknown')) return { events: [], truncated: false, notFound: true }
    const seed = hash(personId)
    const profile: Record<string, string> = {
      plan: ['free', 'plus', 'pro'][seed % 3] ?? 'free',
      platform: ['ios', 'android', 'web'][(seed >>> 3) % 3] ?? 'ios',
      push_opt_in: seed % 5 === 0 ? 'false' : 'true',
      last_seen: new Date(toMs - (seed % 3_600_000)).toISOString()
    }
    if (source.type === 'moengage.user') return { events: [], profile, truncated: false }
    // Mixpanel's own profile properties: where and on what the person uses the app.
    const analytics: Record<string, string> = {
      $os: ['iOS', 'Android', 'Web'][(seed >>> 3) % 3] ?? 'iOS',
      $app_version_string: ['2.4.0', '2.3.1', '2.2.0'][(seed >>> 5) % 3] ?? '2.4.0',
      $city: ['Springfield', 'Riverside', 'Fairview'][(seed >>> 7) % 3] ?? 'Springfield',
      $last_seen: profile['last_seen']!
    }
    const timeline: [string, PersonEvent['level'], Record<string, string>][] = [
      ['App Open', undefined, { $browser: 'Chrome' }],
      ['Screen Viewed', undefined, { screen: 'home' }],
      ['Screen Viewed', undefined, { screen: 'catalog' }],
      ['Product Viewed', undefined, { sku: 'sku-1001' }],
      ['Cart Updated', undefined, { items: '2' }],
      ['Push Received', undefined, { campaign: 'cart-reminder' }],
      ['App Open', undefined, {}],
      ['Checkout Started', undefined, { total: '42.50' }],
      ['Checkout Completed', undefined, {}],
      ['Payment Error', 'error', { reason: 'gateway_timeout' }]
    ]
    const events: PersonEvent[] = timeline.map(([title, level, properties], i) => ({
      at: timeAt(personId, fromMs, toMs, i, i),
      title,
      ...(level ? { level } : {}),
      ...(Object.keys(properties).length ? { properties } : {})
    }))
    const { events: newest, truncated } = newestEvents(events)
    return { events: newest, profile: analytics, truncated }
  }
}

/** A moment inside [fromMs, toMs]: slot `slot` of the person's timeline, with a little jitter that depends on the id. */
function timeAt(personId: string, fromMs: number, toMs: number, slot: number, n: number): number {
  const span = Math.max(0, toMs - fromMs)
  const base = PERSON_FRACTIONS[Math.min(slot, PERSON_FRACTIONS.length - 1)] ?? 0.5
  const jitter = (unit(hash(`${personId}|${n}`)) - 0.5) * 0.02
  return Math.min(toMs, Math.max(fromMs, Math.round(fromMs + span * (base + jitter))))
}
