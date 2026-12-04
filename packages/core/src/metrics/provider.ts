import type { ConnectionTest } from '../tickets/types'
import type { LogSourceSpec, MetricQuery, UserSourceSpec } from './document'
import type { PeopleFunnelRead, PeopleFunnelStepQuery } from './people-funnel'
import type { LogDays, MetricBreakdown, PersonActivity } from './insight'

/** One value of one query on one day (`YYYY-MM-DD`, as the source names its days). */
export interface MetricDay {
  day: string
  /** A count, or for a rate a percentage. */
  value: number
  /** The denominator of a rate (people entering a funnel, the other metric of a ratio). */
  base?: number
}

/** A campaign of a campaign tool, as listed to pick its id. */
export interface CampaignInfo {
  id: string
  name: string
  /** `PUSH`, `EMAIL`, `SMS`, as the vendor names it. */
  channel?: string
  /** `ACTIVE`, `SENT`, `PAUSED`, as the vendor names it. */
  status?: string
  /** `ONE_TIME`, `PERIODIC`, `EVENT_TRIGGERED`, as the vendor names it. */
  deliveryType?: string
  /** Epoch ms it was sent (a one-time campaign), when the vendor says. */
  sentAt?: number
  /** Epoch ms it was created. */
  createdAt?: number
}

/** One page of a campaign search. */
export interface CampaignPage {
  campaigns: CampaignInfo[]
  /** A full page came back: the next page may have more. */
  more: boolean
}

/** How many people did a campaign goal's event after the message, counted one way. */
export interface CampaignGoalCount {
  /** Distinct people. */
  people: number
  /** Times the event happened. */
  times: number
  /** The conversion rate the vendor gives, as a percentage. */
  rate?: number
}

/** One conversion goal of a campaign: an app event counted after the message, within the campaign's attribution window. */
export interface CampaignGoal {
  name: string
  /** The app event that counts as the goal. */
  event?: string
  /** The goal the campaign was made for. */
  primary?: boolean
  /** Among the people who saw the message. */
  viewed?: CampaignGoalCount
  /** Among the people who clicked it. */
  clicked?: CampaignGoalCount
}

/** A campaign in full, as its tool knows it: what was sent, its totals, its goals and its platforms. Read when asked, never stored. */
export interface CampaignDetail {
  id: string
  name?: string
  channel?: string
  status?: string
  deliveryType?: string
  /** Epoch ms it was sent (a one-time campaign). */
  sentAt?: number
  /** What was sent: the message's title and text. */
  title?: string
  message?: string
  /** The days the totals cover (`YYYY-MM-DD`, both included). */
  fromDay: string
  toDay: string
  /** Hours after the message in which a goal's event counts. */
  attributionHours?: number
  /** The totals by statistic, as the vendor names them (`sent`, `click`, `unique_click`, `ctr`). */
  totals: Record<string, number>
  goals: CampaignGoal[]
  /** The same totals per platform (`ANDROID`, `IOS`, `WEB`). */
  platforms: { platform: string; totals: Record<string, number> }[]
}

/** The source could not be reached or refused the credentials. The message never carries the token. */
export class MetricConnectionError extends Error {
  constructor(
    message: string,
    /** `auth`: refused credentials; `unreachable`: no answer. */
    readonly reason: 'auth' | 'unreachable' = 'unreachable'
  ) {
    super(message)
    this.name = 'MetricConnectionError'
  }
}

/** The source said to slow down; `retryAfterMs` is its own wait when it gave one. */
export class MetricRateLimitError extends MetricConnectionError {
  constructor(
    message: string,
    readonly retryAfterMs?: number
  ) {
    super(message, 'unreachable')
    this.name = 'MetricRateLimitError'
  }
}

/** The source answered, but not with what the query expects (an unknown event, funnel, campaign or statistic; a changed format). */
export class MetricResponseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MetricResponseError'
  }
}

/**
 * Daily numbers of one metric source (a product analytics tool, a campaign tool, a count of
 * Elastic documents). A provider is read-only: it never writes to the system it reads.
 */
export interface MetricProvider {
  readonly provider: string
  /** Checks the connection and the credentials with one cheap call. Never throws. */
  test(): Promise<ConnectionTest>
  /**
   * The value of `query` for each day from `fromDay` to `toDay`, both included. A day the source
   * has nothing for is left out. Throws `MetricConnectionError` (or its rate-limit subclass) when
   * the source cannot be read and `MetricResponseError` when its answer does not fit the query.
   */
  days(query: MetricQuery, fromDay: string, toDay: string): Promise<MetricDay[]>
  /**
   * How many requests to the source a read of these days takes; one when absent. A source that
   * only answers for a whole range asks once per day, and the reader counts every request against
   * the connection's hourly budget.
   */
  requests?(query: MetricQuery, fromDay: string, toDay: string): number
  /** The most days one read may ask for; the first read then imports this many days instead of `METRIC_IMPORT_DAYS`. */
  readonly maxDays?: number
  /**
   * The key of the queries one request answers together: the reads of a round with the same key
   * and the same days go out as one `daysOfMany` (several events of one project, several series of
   * one saved report). Undefined when `query` is read alone; used only with `daysOfMany`.
   */
  batchKey?(query: MetricQuery): string | undefined
  /** The most queries one `daysOfMany` takes; the rest go in further requests. */
  readonly batchMax?: number
  /**
   * The days of several queries of one batch key, in the order asked, with one request: each
   * query's days, or the error of that query alone (a series the answer lacks). Throws like `days`
   * when the request itself failed, which fails every query of it.
   */
  daysOfMany?(queries: readonly MetricQuery[], fromDay: string, toDay: string): Promise<(MetricDay[] | Error)[]>

  // ---- looking into a day or a person (optional: a source without them offers none) -----------

  /**
   * `query` split each way of `by` (properties or fields) over the days, plus the splits the source
   * always offers (a funnel's steps, a campaign's platforms and failure reasons). A split the
   * source cannot make is left out. Throws like `days`.
   */
  breakdowns?(query: MetricQuery, by: readonly string[], fromDay: string, toDay: string): Promise<MetricBreakdown[]>
  /** How many requests `breakdowns` takes; 0 when the source cannot split `query` (nothing is then asked or charged). */
  breakdownRequests?(query: MetricQuery, by: readonly string[], fromDay: string, toDay: string): number
  /** A log source over the days: total, groups and the people of `peopleOn`. */
  logDays?(source: LogSourceSpec, fromDay: string, toDay: string, peopleOn: string): Promise<LogDays>
  /** The documents of a log source about one person, from `fromMs` to `toMs`. */
  logPerson?(source: LogSourceSpec, personId: string, fromMs: number, toMs: number): Promise<PersonActivity>
  /**
   * One person's events or profile in the source. `keep` names profile properties whose values
   * are returned in `PersonActivity.keep` (the ids other sources know the person by), at no extra request.
   */
  person?(source: UserSourceSpec, personId: string, fromMs: number, toMs: number, keep?: readonly string[]): Promise<PersonActivity>
  /** How many requests `person` takes. */
  personRequests?(source: UserSourceSpec): number

  // ---- the same people through steps (optional) ------------------------------------------------

  /**
   * The people who went through `steps` (app events) in order within `windowDays` days of the
   * first one, counted from `fromDay` to `toDay` (both included) as distinct people: the funnel
   * the source itself draws, not the sum of daily counts. One request. Throws like `days`.
   */
  peopleFunnel?(steps: readonly PeopleFunnelStepQuery[], fromDay: string, toDay: string, windowDays: number): Promise<PeopleFunnelRead>
  /** A saved funnel report by its id, with its own steps and period, and its name and link when the source gives them. Throws like `days`. */
  savedFunnel?(reportId: string): Promise<PeopleFunnelRead>
  /** How many requests `peopleFunnel` or `savedFunnel` takes; one when absent. */
  peopleFunnelRequests?(): number

  // ---- picking what to read (optional) ---------------------------------------------------------

  /** One page (from 1) of the source's campaigns whose name matches `search` (all without it); one request. */
  campaigns?(search: string | undefined, page: number): Promise<CampaignPage>
  /** How many requests `campaigns` takes; one when absent. */
  campaignRequests?(): number
  /**
   * One campaign in full: what was sent, its totals over the longest range the source takes from
   * the day it went out (the last days for a campaign that keeps running), its conversion goals
   * and its platforms. Throws like `days`; `MetricResponseError` for a campaign the user cannot see.
   */
  campaignDetail?(campaignId: string): Promise<CampaignDetail>
  /** How many requests `campaignDetail` takes; one when absent. */
  campaignDetailRequests?(): number
}
