// Types of the metrics bridge (window.hub.metrics): the profile's metrics file and what is stored
// of each metric (see `@workhub/core` metrics). Shared by main, preload and renderer.
import type { CampaignDetail, CampaignInfo, Connection, ConnectionTest, KeptIdOrigin, MetricDirection, MetricGoal, MetricStatusResult, PersonEvent, SecretChange, SegmentOnDay, UserLookupDays } from '@workhub/core'

/** Why a metric has no fresh reading. The renderer translates the code; `detail` is the source's own short message. */
export const METRIC_ERROR_CODES = ['noConnection', 'providerMismatch', 'incomplete', 'auth', 'rateLimited', 'unreachable', 'badResponse', 'unknownMember', 'failed'] as const
export type MetricErrorCode = (typeof METRIC_ERROR_CODES)[number]
export interface MetricRowError {
  code: MetricErrorCode
  detail?: string
}

/** One metric of the file as the Metrics tab shows it. */
export interface MetricRow {
  id: string
  label: string
  /** A rate is a percentage. */
  kind: 'count' | 'rate'
  direction: MetricDirection
  /** The query type of the file (`mixpanel.event`, `ratio`, ...). */
  type: string
  /** The connection the file names; absent for a ratio. */
  connectionId?: string
  connectionName?: string
  provider?: string
  /** Days after a day ended before it counts as complete (1: yesterday is; 3 for a funnel). */
  lagDays?: number
  /** The day in course, so far. */
  today?: number
  yesterday?: number
  /** The days with a value, up to the last 90 (what is kept), oldest first; today's so far is the last when it has one. */
  days: { day: string; value: number }[]
  /** When the source was last read (epoch ms); absent when never. */
  fetchedAt?: number
  /** The oldest day of the unbroken run of reads that ends with the last one: from it on, a day without a value had none; before it, a day may simply not have been read. */
  readFrom?: string
  /** The last read failed or could not start; the stored values stay. */
  error?: MetricRowError
  /** Not read this round: the connection's hourly budget ran out, or a failed read is waiting to retry. */
  stale?: 'budget' | 'backoff'
  /** A share that passed 100: the file should mark the ratio `over100`. */
  warning?: 'ratioOver100'
  link?: string
  /** What the number means, in plain words (the file's `description`). */
  description?: string
  /** Where it should be: a count in its unit, a rate in percent points. */
  goal?: MetricGoal
  /**
   * The traffic light of its last complete day (`lastCompleteDay`) against its goal and its typical
   * day (the mean of the 7 days before), with the numbers used (`metricStatus` in core). Absent
   * before any day was read.
   */
  status?: MetricStatusResult
  /**
   * The ways it can be split per day (`breakdownDays(profileId, id, by, days)`): its file's
   * `breakdowns`, `$steps` of a funnel, `$platforms` and `$failures` of a campaign. Absent when none.
   */
  breakdowns?: string[]
}

export interface MetricsView {
  /** The profile has the Health module on (metrics are read for it). */
  enabled: boolean
  /** Synthetic data (the demo): nothing is read from a source. */
  demo: boolean
  hasDocument: boolean
  /** Why the stored file cannot be used (it was valid when imported; a newer format, say). */
  documentErrors?: string[]
  metrics: MetricRow[]
  /** Epoch ms of the last round of reads. */
  updatedAt?: number
  /** Where a person can be looked up (Health → People); empty when the file names none. */
  personSources?: PersonSourceInfo[]
  /** The file's log sources (Elasticsearch documents that explain a metric), whether or not they name a person; absent when it has none. */
  logSources?: { id: string; label: string }[]
  /** The file's views (what belongs to one business flow); absent when it has none. */
  views?: MetricViewInfo[]
  /** A campaign tool (MoEngage) is connected, whether or not the file reads a campaign from it. */
  campaignConnection?: boolean
}

/** A view of the metrics file: metrics of any source, log sources and a flow map shown together. Reads nothing of its own. */
export interface MetricViewInfo {
  id: string
  label: string
  description?: string
  /** What the Metrics list puts the view under. */
  group?: string
  link?: string
  /** Ids of `MetricsView.metrics`, in the file's order. */
  metrics: string[]
  /** The log sources of the view, with their labels. */
  logs: { id: string; label: string }[]
  /** The id of a flow map of the profile. */
  flowMap?: string
  /** The flow as steps of metrics from any source, and the splits that explain the drop before a step. */
  funnel?: MetricViewFunnel
  /** The summary card's sentence template (`{day}`, `{metricId:delta}`, `{reason}`…), in the user's language. */
  summary?: string
  /**
   * Metrics (ids of `MetricsView.metrics`) drawn as markers on the view's charts: a marker on each
   * day the metric has a value above 0 (a campaign that went out that day).
   */
  markers?: string[]
  /** The view's people funnel (the same people going through the steps in order); absent when it has none a source can answer. */
  peopleFunnel?: MetricViewPeopleFunnel
}

/**
 * What a view's people funnel offers. From the file's `peopleFunnel`, or, without one, from the
 * view's funnel when at least two of its steps are app events of one connection that signs in.
 */
export interface MetricViewPeopleFunnel {
  /** It can be read from its steps over a range: `peopleFunnel(profileId, viewId, 'steps', days)`. */
  steps: boolean
  /** It names a saved report: `peopleFunnel(profileId, viewId, 'saved')`. */
  saved: boolean
  /** The saved reports it names, in the file's order, when there are several: `peopleFunnel(profileId, viewId, 'saved', undefined, id)`. */
  savedReports?: { id: string; label?: string }[]
  /** The file asks for a people funnel but its connection does not sign in with the user's own account, so neither can be read. */
  needsSignIn?: boolean
  /** Days a person has to finish the steps (the saved report has its own). */
  windowDays: number
  /** The steps' labels, in order (the file's, else the event names); empty for a saved report only. */
  labels: string[]
  /** Labels of the view's funnel steps left out: not app events of that connection. */
  skipped?: string[]
}

/** A view's funnel: each step is a metric of the file (`MetricsView.metrics` has its days). */
export interface MetricViewFunnel {
  /** 2 to 8 steps, in order; `label` is the file's step label, else the metric's label. */
  steps: { metric: string; label: string }[]
  /**
   * What explains the drop before step `step` (1-based, from 2): `metric` split by `by` (ask
   * `breakdownDays(profileId, metric, by, days)`), with `labels` for its raw values; `pass` is the
   * raw value that is not a loss (the people who went on).
   */
  reasons: { step: number; metric: string; by: string; labels?: Record<string, string>; pass?: string }[]
}

/** A source a person is looked up in. */
export interface PersonSourceInfo {
  /** `users:<type>:<connection>` or `logs:<log source id>`. */
  id: string
  label: string
  /** `events`: what they did (Mixpanel); `profile`: their attributes (MoEngage); `logs`: documents about them (Elasticsearch). */
  kind: 'events' | 'profile' | 'logs'
  provider: string
  /** The person is looked up here by this property of their Mixpanel profile, not by the id typed. */
  idFrom?: string
  /** A log source's names for the fields of its documents (`PersonEvent.properties` keys → label). */
  fieldLabels?: Record<string, string>
  /** Its connection signs in with the user's own account (Mixpanel then gives counts per event and hour, not each event). */
  signIn?: boolean
}

/** Why one part of a look could not be shown: the read failed, or the connection's hourly budget ran out. */
export interface InsightProblem {
  error?: MetricRowError
  stale?: 'budget'
}

/** A metric's day split one way. */
export interface DayBreakdown extends InsightProblem {
  /** The property or field, or `$steps`, `$platforms`, `$failures`. */
  by: string
  /** For a ratio: the label of the member metric this split is of. */
  of?: string
  kind: 'count' | 'rate'
  segments: SegmentOnDay[]
  truncated?: boolean
}

/** A log source on the day looked into. */
export interface DayLogs extends InsightProblem {
  id: string
  label: string
  /** Its documents that day against a typical day. */
  total?: SegmentOnDay
  groups: SegmentOnDay[]
  /** The people of that day, most documents first; a person opens Health → People. */
  people: { id: string; count: number }[]
  /** The source has a `userField`: its people can be looked up. */
  hasPeople: boolean
  truncated?: boolean
}

/** What one day of one metric was made of. Asked for when the user opens the day; kept in memory for a few minutes, never on disk. */
export interface MetricDayDetail {
  metricId: string
  day: string
  /** Its splits; a ratio shows the splits of its members. */
  breakdowns: DayBreakdown[]
  logs: DayLogs[]
  /** Epoch ms the sources were asked. */
  readAt: number
}
export type MetricDayDetailResult = { ok: true; detail: MetricDayDetail } | { ok: false; reason: 'invalid' | 'noFile' | 'unknown' }

/** One source of a person lookup and how it went. */
export interface PersonLookupSource extends PersonSourceInfo, InsightProblem {
  count: number
  profile?: Record<string, string>
  truncated?: boolean
  notFound?: boolean
  /**
   * The source was asked by an id from Mixpanel (`idFrom`): taken from the person's profile, or
   * from their newest event of the range that carries the property (named). The id itself is not here.
   */
  idFound?: { property: string } & KeptIdOrigin
  /**
   * The source was not asked: its id comes from Mixpanel (`idFrom`), and neither the profile nor
   * the events of the range have the property (`missing`), the events lack it and the profile could
   * not be read (`profileUnread`), or the Mixpanel source could not be read at all (`unread`).
   */
  noId?: { property: string; reason: 'missing' | 'profileUnread' | 'unread' }
}

export interface PersonLookupEvent extends PersonEvent {
  /** `PersonSourceInfo.id`. */
  source: string
}

/** What the sources hold about one person over a range, newest first. Never stored. */
export interface PersonLookup {
  personId: string
  days: UserLookupDays
  fromMs: number
  toMs: number
  sources: PersonLookupSource[]
  events: PersonLookupEvent[]
  readAt: number
}
export type PersonLookupResult = { ok: true; lookup: PersonLookup } | { ok: false; reason: 'invalid' | 'noFile' | 'noSources' }

/** Ranges a split can be drawn over, in days. */
export const BREAKDOWN_RANGE_DAYS = [7, 30, 90] as const
export type BreakdownRangeDays = (typeof BREAKDOWN_RANGE_DAYS)[number]
/** Segments drawn one by one; the rest add up into `BREAKDOWN_OTHER`. */
export const BREAKDOWN_TOP_SEGMENTS = 8
/** The segment that sums the ones past the top 8 (a count only). */
export const BREAKDOWN_OTHER = '$other'

/** One segment of a split over the range: its value on each day of `MetricBreakdownDays.days` (0 for a count without one; null for a rate). */
export interface BreakdownSegmentDays {
  /** The raw value (`$other` for the rest). */
  segment: string
  values: (number | null)[]
  /** The sum over the range (a count), or the mean of the known days (a rate): what the segments are ranked by. */
  total: number
}

/**
 * A metric split one way over the last 7, 30 or 90 days (today included), for stacked bars of
 * "reasons per day". One read of the source, counted against the connection's hourly budget, kept
 * in memory 10 minutes; never on disk.
 */
export interface MetricBreakdownDays extends InsightProblem {
  metricId: string
  by: string
  kind: 'count' | 'rate'
  /** Every day of the range, oldest first. */
  days: string[]
  /** The top 8 segments, largest first, then `$other` when some were left out (a count only). */
  segments: BreakdownSegmentDays[]
  /** The source returned only its top segments, so `$other` misses some. */
  truncated?: boolean
  readAt: number
}
/**
 * `invalid`: a bad argument; `noFile`; `unknown`: no such metric; `noSplit`: the metric is not split
 * by `by` (its `breakdowns`, `$steps` of a funnel, `$platforms`/`$failures` of a campaign);
 * `tooLong`: the source reads at most `maxDays` days at once (a key-based MoEngage campaign, 14).
 */
export type MetricBreakdownDaysResult = { ok: true; detail: MetricBreakdownDays } | { ok: false; reason: 'invalid' | 'noFile' | 'unknown' | 'noSplit' } | { ok: false; reason: 'tooLong'; maxDays: number }

/** Ranges a people funnel is read over, in complete days ending yesterday. */
export const PEOPLE_FUNNEL_RANGE_DAYS = [1, 7, 30] as const
export type PeopleFunnelRangeDays = (typeof PEOPLE_FUNNEL_RANGE_DAYS)[number]
/** `steps`: run from the steps over a range; `saved`: a saved report, with its own steps and period. */
export type PeopleFunnelSource = 'steps' | 'saved'

/** One step of a people funnel. */
export interface PeopleFunnelStep {
  label: string
  /** The event the step counts; absent for a saved report's step, which names itself. */
  event?: string
  /** People who reached the step. */
  count: number
  /** Share (0 to 100) of the people of the step before it; absent on the first step. */
  ofPrevious?: number
  /** Share (0 to 100) of the people of the first step; absent on the first step. */
  ofFirst?: number
  /** People of the step before it who did not reach this one; absent on the first step. */
  lost?: number
}

/**
 * The same people going through a view's steps in order, as the source counts them. One read of
 * the source, counted against the connection's hourly budget, kept in memory 10 minutes; never on disk.
 */
export interface PeopleFunnel extends InsightProblem {
  viewId: string
  source: PeopleFunnelSource
  /** The complete days read, both included; absent for a saved report, which has its own period. */
  fromDay?: string
  toDay?: string
  /** A saved report, read with the period it was saved with. */
  ownRange?: boolean
  /** The saved report read, by its id. */
  reportId?: string
  /** Days a person has to finish the steps; absent for a saved report. */
  windowDays?: number
  /** Empty when the read failed (`error`) or the budget ran out (`stale`). */
  steps: PeopleFunnelStep[]
  /** The saved report's name in the source. */
  name?: string
  /** Where the same funnel opens in the source. */
  url?: string
  readAt: number
}
/**
 * `invalid`: a bad argument; `noFile`; `unknown`: no such view; `noFunnel`: the view has no people
 * funnel of that source; `unsupported`: its connection cannot run one (it does not sign in with the user's account).
 */
export type PeopleFunnelResult = { ok: true; funnel: PeopleFunnel } | { ok: false; reason: 'invalid' | 'noFile' | 'unknown' | 'noFunnel' | 'unsupported' }

/** A page of a MoEngage connection's campaigns, to pick a campaign id for a metric. */
/** A campaign metric's campaign in full, read when its row is opened. Kept in memory only: it carries what the message said. */
export interface CampaignDetailView extends InsightProblem {
  metricId: string
  /** Absent when it could not be read. */
  campaign?: CampaignDetail
  readAt: number
  /**
   * Epoch ms these numbers were stored: the campaign was over when it was read, so they are shown
   * from the app's database and the source is not asked again. Stored numbers carry no message text.
   */
  storedAt?: number
}

export type CampaignDetailResult =
  | { ok: true; detail: CampaignDetailView }
  /** `unknown`: no such metric, or it is not a campaign's; `unsupported`: its source cannot read a campaign in full. */
  | { ok: false; reason: 'invalid' | 'noFile' | 'unknown' | 'unsupported' }

export type MoEngageCampaignsResult =
  | { ok: true; campaigns: CampaignInfo[]; more: boolean }
  /** `invalid`: a bad argument; `unsupported`: the connection is not a MoEngage one, or its source cannot list campaigns. */
  | { ok: false; reason: 'invalid' | 'unsupported' }
  /** The source could not be read, or the connection's hourly budget ran out. */
  | ({ ok: false; reason: 'problem' } & InsightProblem)

/** Where on the page a picture is taken from, in CSS pixels of the window's viewport. */
export interface CaptureRect {
  x: number
  y: number
  width: number
  height: number
}
/** What "Save as image" did: the file written, or why not. */
export type MetricsImageResult = { ok: true; file: string } | { ok: false; reason: 'invalid' | 'canceled' | 'failed'; detail?: string }

/** What an import did: how many metrics the file has, or why it was refused. */
export type MetricsImportResult =
  | { ok: true; metrics: number; replaced: boolean }
  | { ok: false; reason: 'canceled' }
  /** Over 1 MB, or the demo, which only shows its built-in metrics. */
  | { ok: false; reason: 'tooBig' | 'demo' }
  | { ok: false; reason: 'invalid'; errors: string[] }
/** What renaming a metric did: done, or why not (an empty or too long label, no usable file, no such metric). */
export type MetricsRenameResult = { ok: true } | { ok: false; reason: 'invalid' | 'noFile' | 'unknown' }
export type MetricsExportResult = { ok: true; file: string } | { ok: false; reason: 'canceled' | 'empty' | 'failed'; detail?: string }

/** A profile whose metrics file names a connection. */
export interface MetricsConnectionUse {
  connectionId: string
  profileId: string
}

export interface MetricsApi {
  /** What is stored for the profile's metrics; never asks a source. */
  view(profileId: string): Promise<MetricsView>
  /** Reads the metrics that are due now (at most once every few minutes per metric) and answers when done. */
  refresh(profileId: string): Promise<MetricsView>
  /** Asks for a JSON file, validates it and stores it as the profile's metrics file (replacing the one there). */
  importFile(profileId: string): Promise<MetricsImportResult>
  /** The same for a text already read (pasted or dropped). */
  importText(profileId: string, text: string): Promise<MetricsImportResult>
  /** Saves the profile's metrics file, as it was imported, to a file the user picks. */
  exportFile(profileId: string): Promise<MetricsExportResult>
  /** Gives one metric of the profile's file a new label; what it reads, its days and its alerts stay. */
  rename(profileId: string, metricId: string, label: string): Promise<MetricsRenameResult>
  /** What a metric's day was made of, from its sources (counted against each connection's hourly budget). */
  dayDetail(profileId: string, metricId: string, day: string): Promise<MetricDayDetailResult>
  /** What the profile's sources hold about one person over the last `days` days. */
  lookupPerson(profileId: string, personId: string, days: UserLookupDays): Promise<PersonLookupResult>
  /** A metric split by `by` per day over the last `days` days (top 8 segments and the rest); one read of its source. */
  breakdownDays(profileId: string, metricId: string, by: string, days: BreakdownRangeDays): Promise<MetricBreakdownDaysResult>
  /** A view's people funnel: from its steps over the last `days` complete days (`steps`), or its saved report (`saved`, which ignores `days`); one read of its source. */
  peopleFunnel(profileId: string, viewId: string, source: PeopleFunnelSource, days?: PeopleFunnelRangeDays, reportId?: string): Promise<PeopleFunnelResult>
  /** One page (from 1) of a MoEngage connection's campaigns matching `search` (by name); one request of its budget (three when signed in). */
  moengageCampaigns(connectionId: string, search?: string, page?: number): Promise<MoEngageCampaignsResult>
  /**
   * The campaign of a campaign metric in full (what was sent, totals, goals, platforms): one read
   * of the source, kept 10 minutes in memory. The numbers of a campaign that was over when read are
   * stored and answered from there; `fresh` asks the source again whatever is kept.
   */
  campaignDetail(profileId: string, metricId: string, fresh?: boolean): Promise<CampaignDetailResult>
  /** Takes a picture of `rect` of the calling window and saves it as a PNG file the user picks (suggesting `name`). */
  saveImage(rect: CaptureRect, name: string): Promise<MetricsImageResult>
  /** Deletes the profile's metrics file; false when it had none. The stored numbers age out on their own. */
  remove(profileId: string): Promise<boolean>
  /** Checks a metric source connection as typed in Settings (saved or not). */
  test(probe: Connection, secret: SecretChange): Promise<ConnectionTest>
  /** Which profiles' metrics files name which connections (Settings → Connections "used by"). */
  usage(): Promise<MetricsConnectionUse[]>
  /** The stored numbers or the file of a profile changed. */
  onChanged(cb: (profileId: string) => void): () => void
}
