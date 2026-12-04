/**
 * The metrics file of a profile: which numbers to read (an event, a funnel, a campaign statistic,
 * a count of Elastic documents) and from which connection, plus ratios between them. Nothing here
 * names a company, an event, a campaign or an index: the user's file does.
 *
 * This module validates the file and answers what each metric is (a count or a rate, how long its
 * days stay open, how old a day must be before the alert rules score it).
 */
import { z } from 'zod'
import { STORY_FIELDS_MAX, storyFields } from './story'
import { summaryTemplateErrors, VIEW_SUMMARY_MAX } from './summary'

export const METRICS_FORMAT = 'workhub.metrics'
export const METRICS_VERSION = 1
/**
 * Most metrics in one file. A metric is at most one vendor request per refresh, against a small
 * hourly budget; a source that reads several at once (events of one project, the series of one
 * report or chart) makes room for more of them.
 */
export const METRICS_MAX = 200
export const METRIC_BREAKDOWNS_MAX = 5
export const METRIC_LOGS_PER_METRIC = 5
export const LOG_SOURCES_MAX = 20
export const USER_SOURCES_MAX = 10
export const METRIC_VIEWS_MAX = 20
export const METRIC_VIEW_METRICS_MAX = 30
export const METRIC_VIEW_LOGS_MAX = 10
export const METRIC_VIEW_DESCRIPTION_MAX = 300
export const METRIC_VIEW_GROUP_MAX = 60
/** A metric's plain-language description. */
export const METRIC_DESCRIPTION_MAX = 200
/** Steps of a view's funnel, and the reasons that explain its drops. */
export const FUNNEL_STEPS_RANGE = [2, 8] as const
export const FUNNEL_REASONS_MAX = 4
/** Labels of the values of one split, one field of a log source or one story. */
export const VALUE_LABELS_MAX = 30
export const VALUE_LABEL_FIELDS_MAX = 10
export const FIELD_LABELS_MAX = 20
export const METRIC_VIEW_MARKERS_MAX = 5
/** A log source's story template, and the fields a document's text is taken from. */
export const LOG_STORY_MAX = 200
export const LOG_MESSAGE_FIELDS_MAX = 5

const id = z
  .string()
  .max(80)
  .regex(/^[a-z0-9][a-z0-9-_.]*$/i, 'an id uses letters, digits, "-", "_" or "."')

/** `total`: every occurrence; `unique`: distinct people. */
const count = z.enum(['total', 'unique']).default('total')

const mixpanelEvent = z.object({ type: z.literal('mixpanel.event'), event: z.string().min(1).max(200), count })
/** A saved funnel by its numeric id: the day's overall conversion (0 to 100) over the people who entered it. */
const mixpanelFunnel = z.object({ type: z.literal('mixpanel.funnel'), funnelId: z.string().regex(/^\d{1,20}$/, 'a funnel id is a number') })
/**
 * A saved Mixpanel Insights report by its numeric id (`bookmark_id`), read as it is saved: its own
 * events, filters, formulas and date range. The report must be by day. `series` picks one series
 * (the first when unset); `segment` one value of its breakdown (`$overall` when the report has one,
 * otherwise the sum of the segments). `as: "rate"` says the report already gives a percentage.
 */
const mixpanelReport = z.object({
  type: z.literal('mixpanel.report'),
  bookmarkId: z.string().regex(/^\d{1,20}$/, 'a report id is a number'),
  series: z.string().min(1).max(200).optional(),
  segment: z.string().min(1).max(200).optional(),
  as: z.enum(['count', 'rate']).default('count')
})
/** One statistic of one campaign (`delivered`, `sent`, `clicks`, as the vendor names it); `platform` narrows it to one. */
const moengageCampaign = z.object({ type: z.literal('moengage.campaign'), campaignId: z.string().min(1).max(100), stat: z.string().min(1).max(60), count, platform: z.string().min(1).max(40).optional() })
/**
 * One series of a chart of a MoEngage analytics dashboard, as the chart is saved (its own events
 * and period); the chart must be by day. `series` is a funnel's step number (`"3"`) or a behavior
 * chart's letter (`"B"`): the last step, or `A`, when unset. With `over` (another step or letter)
 * the metric is `series` as a percentage of `over`: a conversion rate.
 */
const moengageChart = z.object({
  type: z.literal('moengage.chart'),
  dashboardId: z.string().regex(/^[0-9a-f]{24}$/i, 'a dashboard id is 24 hex characters'),
  chartId: z.string().regex(/^[0-9a-f]{24}$/i, 'a chart id is 24 hex characters'),
  series: z.string().regex(/^[A-Za-z0-9]{1,8}$/, 'a series is a step number or a letter').optional(),
  over: z.string().regex(/^[A-Za-z0-9]{1,8}$/, 'a series is a step number or a letter').optional()
})
/** Documents of `index` matching `query` (query string syntax) per day of `timeField`. */
const elasticCount = z.object({ type: z.literal('elastic.count'), index: z.string().min(1).max(200), query: z.string().max(2000).default('*'), timeField: z.string().min(1).max(100).default('@timestamp') })
/**
 * One metric over another, as a percentage. A share stays between 0 and 100 and is scored in
 * points; `over100` says the ratio can pass 100, and it is then scored like a count, by relative change.
 */
const ratio = z.object({ type: z.literal('ratio'), numerator: id, denominator: id, over100: z.boolean().default(false) })

const query = z.discriminatedUnion('type', [mixpanelEvent, mixpanelFunnel, mixpanelReport, moengageCampaign, moengageChart, elasticCount, ratio])

/** A Mixpanel property or an Elastic field a day can be split by: no quotes or backslashes, which would end the expression they go in. */
const breakdownName = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[^"\\\u0000-\u001f]+$/, 'a property name has no quotes, backslashes or control characters')
/** An Elastic field name. */
const FIELD_NAME = /^[A-Za-z0-9_@$][A-Za-z0-9_@$.\-]*$/
const fieldName = z.string().min(1).max(200).regex(FIELD_NAME, 'a field name uses letters, digits, "_", "@", "$", "." or "-"')

/** Days a value may wait before the alert rules score it: the rules ignore a value older than a week, so the lag stays short. */
export const METRIC_LAG_RANGE = [1, 4] as const
export const METRIC_SETTLE_RANGE = [1, 45] as const

/** A value as people read it (a reason code → "Not enough income"). */
const humanLabel = z.string().trim().min(1).max(80)
/** Raw values (of a split, of a field) and how they are shown. */
const valueLabels = z.record(z.string().min(1).max(200), humanLabel).refine((m) => Object.keys(m).length <= VALUE_LABELS_MAX, `at most ${VALUE_LABELS_MAX} labels`)

/**
 * The band a metric should stay in: a count in its own unit, a rate in percent points. Either end
 * may be left open; `min` is never above `max`.
 */
const goal = z
  .object({ min: z.number().finite().min(0).optional(), max: z.number().finite().min(0).optional() })
  .strict()
  .refine((g) => g.min !== undefined || g.max !== undefined, 'a goal has a "min", a "max" or both')
  .refine((g) => g.min === undefined || g.max === undefined || g.min <= g.max, 'a goal\'s "min" is not above its "max"')

const metric = z.object({
  id,
  label: z.string().trim().min(1).max(80),
  /** What the number means, in plain words, for people who did not set it up. */
  description: z.string().trim().min(1).max(METRIC_DESCRIPTION_MAX).optional(),
  /** Where the number should be (see `metricStatus`). */
  goal: goal.optional(),
  /** The connection (by id) the number is read from; a ratio has none. */
  connection: z.string().min(1).max(200).optional(),
  query,
  /** Which way is bad for the alert rules. */
  direction: z.enum(['upIsBad', 'downIsBad']).default('downIsBad'),
  /** A value is expected every business day: none for more than a day is itself an alert. */
  expectDaily: z.boolean().optional(),
  /** Where the number can be looked at (a board, a report). */
  link: z.string().max(500).regex(/^https?:\/\//i, 'a link starts with http:// or https://').optional(),
  /** Days after a day ended before the alert rules score it (see `metricLagDays`). */
  lagDays: z.number().int().min(METRIC_LAG_RANGE[0]).max(METRIC_LAG_RANGE[1]).optional(),
  /** Days after a day ended during which it is read again (see `metricSettleDays`). */
  settleDays: z.number().int().min(METRIC_SETTLE_RANGE[0]).max(METRIC_SETTLE_RANGE[1]).optional(),
  /** The health environments (by id) the metric belongs to on a flow map; every environment when unset. */
  environments: z.array(z.string().min(1).max(100)).min(1).max(20).optional(),
  /**
   * What a day of the metric can be split by when it is looked into: Mixpanel properties for an
   * event (`$os`), Elastic fields for a count (`service.name`). A funnel is always split by its steps.
   */
  breakdowns: z.array(breakdownName).min(1).max(METRIC_BREAKDOWNS_MAX).optional(),
  /** Log sources (ids of the file's `logs`) whose groups and people are shown when a day is looked into. */
  logs: z.array(id).min(1).max(METRIC_LOGS_PER_METRIC).optional()
})

/**
 * Documents of an Elasticsearch index that explain what happened: errors, a service's log lines.
 * A day of a metric is compared with the days before it by `groupField`; `userField` names the
 * person a document is about, so a day can list the people it touched and a person's documents can
 * be listed.
 */
const logSource = z.object({
  id,
  label: z.string().trim().min(1).max(80),
  /** A Health (Elasticsearch) connection. */
  connection: z.string().min(1).max(200),
  index: z.string().min(1).max(200),
  query: z.string().max(2000).default('*'),
  timeField: fieldName.default('@timestamp'),
  /** The text shown for a document: a field, or fields of which the first one a document has is shown. */
  messageField: z.union([fieldName, z.array(fieldName).min(1).max(LOG_MESSAGE_FIELDS_MAX)]).default('message'),
  /**
   * A document told as a sentence: `{field}` placeholders replaced by the document's values (with
   * `valueLabels`), "—" for a field it lacks; the message is shown when it lacks them all.
   */
  story: z.string().trim().min(1).max(LOG_STORY_MAX).optional(),
  /** Per field, how its values are shown (in the story, the groups and the fields of a person's documents). */
  valueLabels: z
    .record(fieldName, valueLabels)
    .refine((m) => Object.keys(m).length <= VALUE_LABEL_FIELDS_MAX, `at most ${VALUE_LABEL_FIELDS_MAX} fields`)
    .optional(),
  /** How the fields shown with a person's documents are named on screen. */
  fieldLabels: z
    .record(fieldName, humanLabel)
    .refine((m) => Object.keys(m).length <= FIELD_LABELS_MAX, `at most ${FIELD_LABELS_MAX} fields`)
    .optional(),
  /** Its level (`error`, `warn`); documents are not told apart by level without it. */
  levelField: fieldName.optional(),
  /** What a day's documents are grouped by (an error type, a service); by `messageField` when unset. */
  groupField: fieldName.optional(),
  /** The id of the person a document is about. */
  userField: fieldName.optional(),
  /** More fields shown with each document of a person (a trace id, a path). */
  fields: z.array(fieldName).max(10).optional(),
  /**
   * The person's id in this source is the value of this property of their Mixpanel profile (read
   * from the file's `mixpanel.user` source), not the id typed in the lookup.
   */
  idFrom: breakdownName.optional()
})

/**
 * Where one person can be looked up by id: their events in Mixpanel, their profile in MoEngage.
 * Log sources with a `userField` are looked up as well.
 */
const userSource = z.object({
  type: z.enum(['mixpanel.user', 'moengage.user']),
  connection: z.string().min(1).max(200),
  label: z.string().trim().min(1).max(80).optional(),
  /** `moengage.user` only: the person's id here is this property of their Mixpanel profile (see the log sources' `idFrom`). */
  idFrom: breakdownName.optional()
})

/** Limits of a people funnel: its steps, and the days a person has to finish them. */
export const PEOPLE_FUNNEL_STEPS_RANGE = [2, 8] as const
export const PEOPLE_FUNNEL_WINDOW_RANGE = [1, 90] as const
/** Most saved funnel reports one view lists. */
export const PEOPLE_FUNNEL_SAVED_MAX = 12

/** A view's people funnel: events run in order over a range, and/or a saved funnel report of the same connection. */
const peopleFunnel = z
  .object({
    /** A Mixpanel connection (by id) that signs in with the user's own account. */
    connection: z.string().min(1).max(200),
    steps: z
      .array(z.object({ event: z.string().min(1).max(200), label: humanLabel.optional() }).strict())
      .min(PEOPLE_FUNNEL_STEPS_RANGE[0])
      .max(PEOPLE_FUNNEL_STEPS_RANGE[1])
      .optional(),
    /** Days a person has to finish the steps (7 when unset). */
    windowDays: z.number().int().min(PEOPLE_FUNNEL_WINDOW_RANGE[0]).max(PEOPLE_FUNNEL_WINDOW_RANGE[1]).optional(),
    /** The numeric id of a saved funnel report. */
    savedReport: z.string().regex(/^\d{1,20}$/, 'a report id is a number').optional(),
    /** Several saved funnel reports, each with the name its choice shows (listed by its id when unset). Instead of `savedReport`. */
    savedReports: z
      .array(z.object({ id: z.string().regex(/^\d{1,20}$/, 'a report id is a number'), label: humanLabel.optional() }).strict())
      .min(1)
      .max(PEOPLE_FUNNEL_SAVED_MAX)
      .optional()
  })
  .strict()

/**
 * What belongs to one business flow, shown together: its metrics (from any source), the log
 * sources that explain them and the flow map that draws it. A view reads nothing of its own.
 */
const view = z.object({
  id,
  label: z.string().trim().min(1).max(80),
  description: z.string().trim().max(METRIC_VIEW_DESCRIPTION_MAX).optional(),
  /** What the Health → Metrics list puts the view under (a domain, a team), as a flow map's `group`. */
  group: z.string().trim().min(1).max(METRIC_VIEW_GROUP_MAX).optional(),
  link: z.string().max(500).regex(/^https?:\/\//i, 'a link starts with http:// or https://').optional(),
  /** Ids of the file's metrics, in the order shown. */
  metrics: z.array(id).min(1).max(METRIC_VIEW_METRICS_MAX),
  /** Ids of the file's log sources. */
  logs: z.array(id).max(METRIC_VIEW_LOGS_MAX).optional(),
  /**
   * The flow as steps people go through, from metrics of any source (an app event, a backend
   * count, a campaign statistic), and the splits that explain the drop before a step.
   */
  funnel: z
    .object({
      steps: z
        .array(z.object({ metric: id, label: humanLabel.optional() }))
        .min(FUNNEL_STEPS_RANGE[0])
        .max(FUNNEL_STEPS_RANGE[1]),
      reasons: z
        .array(
          z
            .object({
              /** The step (1-based) whose drop from the step before it this explains. */
              step: z.number().int().min(2),
              /** An `elastic.count` or `mixpanel.event` metric of the file, split by `by`. */
              metric: id,
              by: breakdownName,
              labels: valueLabels.optional(),
              /**
               * The raw value of the split that is not a loss: the people who went on (an approved
               * check). Charts then split the total into went on and lost, and the lost by reason.
               */
              pass: z.string().min(1).max(200).optional()
            })
        )
        .max(FUNNEL_REASONS_MAX)
        .optional()
    })
    .optional(),
  /**
   * The dashboard's summary as one sentence template in the user's language, with `{day}`,
   * `{<metricId>}`, `{<metricId>:delta|typical|per100|goal}`, `{reason}` and `{reason:share}`.
   * Without it the dashboard writes a short list of insight rows.
   */
  summary: z.string().trim().min(1).max(VIEW_SUMMARY_MAX).optional(),
  /** Metrics drawn as markers on the view's charts (a campaign going out that day). */
  markers: z.array(id).min(1).max(METRIC_VIEW_MARKERS_MAX).optional(),
  /**
   * The same people going through steps in order, as the product analytics tool draws a funnel.
   * `steps` (2 to 8 events) are run over a range; `savedReport` names a saved funnel report that is
   * read as it is. Without both, the view's `funnel` supplies the steps (its `mixpanel.event` metrics
   * of this connection).
   */
  peopleFunnel: peopleFunnel.optional(),
  /** The id of a flow map of the profile (Flow maps screen). */
  flowMap: z
    .string()
    .max(200)
    .regex(/^[a-z0-9][a-z0-9-_.]*$/i, 'a flow map id uses letters, digits, "-", "_" or "."')
    .optional()
})

export const metricsDocumentSchema = z.object({
  format: z.literal(METRICS_FORMAT),
  version: z.literal(METRICS_VERSION),
  metrics: z.array(metric).max(METRICS_MAX),
  logs: z.array(logSource).max(LOG_SOURCES_MAX).optional(),
  users: z.array(userSource).max(USER_SOURCES_MAX).optional(),
  views: z.array(view).max(METRIC_VIEWS_MAX).optional()
})

export type MetricsDocument = z.infer<typeof metricsDocumentSchema>
export type MetricSpec = z.infer<typeof metric>
export type MetricSpecQuery = z.infer<typeof query>
export type MetricRatioQuery = z.infer<typeof ratio>
export type LogSourceSpec = z.infer<typeof logSource>
export type UserSourceSpec = z.infer<typeof userSource>
export type MetricViewSpec = z.infer<typeof view>
export type MetricGoal = z.infer<typeof goal>
export type PeopleFunnelSpec = z.infer<typeof peopleFunnel>
export type FunnelSpec = NonNullable<MetricViewSpec['funnel']>
/** A query a provider answers (everything but a ratio, which is computed from two stored metrics). */
export type MetricQuery = Exclude<MetricSpecQuery, { type: 'ratio' }>

export type MetricsDocumentParse = { ok: true; document: MetricsDocument } | { ok: false; errors: string[] }

/** The provider (`ConnectionProvider.id`) that answers each query type. */
export const METRIC_QUERY_PROVIDER: Record<MetricQuery['type'], string> = {
  'mixpanel.event': 'mixpanel',
  'mixpanel.funnel': 'mixpanel',
  'mixpanel.report': 'mixpanel',
  'moengage.campaign': 'moengage',
  'moengage.chart': 'moengage',
  'elastic.count': 'elastic-apm'
}

/** The provider that answers each person lookup. */
export const USER_SOURCE_PROVIDER: Record<UserSourceSpec['type'], string> = {
  'mixpanel.user': 'mixpanel',
  'moengage.user': 'moengage'
}
/** Log sources are read from an Elasticsearch (Health) connection. */
export const LOG_SOURCE_PROVIDER = 'elastic-apm'

/** Validates a metrics file: the schema, then ids and the members of each ratio. Connections are checked when it is read. */
export function parseMetricsDocument(input: unknown): MetricsDocumentParse {
  const parsed = metricsDocumentSchema.safeParse(input)
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) }
  const document = parsed.data
  const errors: string[] = []
  const byId = new Map<string, MetricSpec>()
  for (const m of document.metrics) {
    if (byId.has(m.id)) errors.push(`metric "${m.id}" is defined twice`)
    byId.set(m.id, m)
  }
  const logIds = new Set<string>()
  for (const l of document.logs ?? []) {
    if (logIds.has(l.id)) errors.push(`log source "${l.id}" is defined twice`)
    logIds.add(l.id)
  }
  const users = new Set<string>()
  const hasMixpanelUser = (document.users ?? []).some((u) => u.type === 'mixpanel.user')
  for (const u of document.users ?? []) {
    const key = `${u.type}|${u.connection}`
    if (users.has(key)) errors.push(`users: "${u.type}" on "${u.connection}" is listed twice`)
    users.add(key)
    if (u.idFrom !== undefined && u.type !== 'moengage.user') errors.push(`users: "${u.type}" on "${u.connection}": only a moengage.user source has "idFrom"`)
    else if (u.idFrom !== undefined && !hasMixpanelUser) errors.push(`users: "${u.type}" on "${u.connection}": "idFrom" needs a mixpanel.user entry in "users"`)
  }
  for (const l of document.logs ?? []) {
    if (l.idFrom === undefined) continue
    if (!l.userField) errors.push(`log source "${l.id}": "idFrom" needs a "userField"`)
    if (!hasMixpanelUser) errors.push(`log source "${l.id}": "idFrom" needs a mixpanel.user entry in "users"`)
  }
  const viewIds = new Set<string>()
  for (const v of document.views ?? []) {
    if (viewIds.has(v.id)) errors.push(`view "${v.id}" is defined twice`)
    viewIds.add(v.id)
    const seen = new Set<string>()
    for (const m of v.metrics) {
      if (!byId.has(m)) errors.push(`view "${v.id}": unknown metric "${m}"`)
      else if (seen.has(m)) errors.push(`view "${v.id}": metric "${m}" is listed twice`)
      seen.add(m)
    }
    for (const l of new Set(v.logs ?? [])) if (!logIds.has(l)) errors.push(`view "${v.id}": unknown log source "${l}"`)
    const steps = v.funnel?.steps ?? []
    const stepIds = new Set<string>()
    steps.forEach((s, i) => {
      if (!byId.has(s.metric)) errors.push(`view "${v.id}": funnel step ${i + 1}: unknown metric "${s.metric}"`)
      else if (stepIds.has(s.metric)) errors.push(`view "${v.id}": funnel step ${i + 1}: metric "${s.metric}" is already a step`)
      stepIds.add(s.metric)
    })
    v.funnel?.reasons?.forEach((r, i) => {
      const at = `view "${v.id}": funnel reason ${i + 1}`
      if (r.step > steps.length) errors.push(`${at}: step ${r.step} is past the last step (${steps.length})`)
      const m = byId.get(r.metric)
      if (!m) errors.push(`${at}: unknown metric "${r.metric}"`)
      else if (m.query.type !== 'elastic.count' && m.query.type !== 'mixpanel.event') errors.push(`${at}: "${r.metric}" is a ${m.query.type}; a reason is an elastic.count or a mixpanel.event metric`)
      else if (!(m.breakdowns ?? []).includes(r.by)) errors.push(`${at}: "${r.by}" is not in the "breakdowns" of "${r.metric}"`)
    })
    if (v.summary !== undefined) for (const e of summaryTemplateErrors(v.summary, new Set(byId.keys()), (v.funnel?.reasons ?? []).length > 0)) errors.push(`view "${v.id}": summary: ${e}`)
    if (v.peopleFunnel?.savedReports) {
      const ids = v.peopleFunnel.savedReports.map((r) => r.id)
      if (v.peopleFunnel.savedReport !== undefined) errors.push(`view "${v.id}": peopleFunnel has "savedReport" and "savedReports": keep one of them`)
      for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) errors.push(`view "${v.id}": peopleFunnel: saved report "${id}" is listed twice`)
    }
    if (v.peopleFunnel && !v.peopleFunnel.steps && !v.peopleFunnel.savedReport && !v.peopleFunnel.savedReports) {
      const pf = v.peopleFunnel
      const fromFunnel = steps.filter((s) => {
        const m = byId.get(s.metric)
        return m?.query.type === 'mixpanel.event' && m.connection === pf.connection
      }).length
      if (fromFunnel < 2) errors.push(`view "${v.id}": peopleFunnel needs "steps", a "savedReport" (or "savedReports"), or a funnel with at least 2 mixpanel.event steps on connection "${pf.connection}"`)
    }
    const markers = new Set<string>()
    for (const m of v.markers ?? []) {
      if (!byId.has(m)) errors.push(`view "${v.id}": marker: unknown metric "${m}"`)
      else if (markers.has(m)) errors.push(`view "${v.id}": marker "${m}" is listed twice`)
      markers.add(m)
    }
  }
  for (const l of document.logs ?? []) {
    if (l.story === undefined) continue
    const fields = storyFields(l.story)
    if (fields.length === 0) errors.push(`log source "${l.id}": "story" has no {field} placeholder`)
    if (fields.length > STORY_FIELDS_MAX) errors.push(`log source "${l.id}": "story" has more than ${STORY_FIELDS_MAX} placeholders`)
    for (const f of fields) if (!FIELD_NAME.test(f)) errors.push(`log source "${l.id}": "story": "{${f}}" is not a field name`)
  }
  for (const m of document.metrics) {
    for (const l of m.logs ?? []) if (!logIds.has(l)) errors.push(`metric "${m.id}": unknown log source "${l}"`)
    if (m.breakdowns && m.query.type !== 'mixpanel.event' && m.query.type !== 'elastic.count') errors.push(`metric "${m.id}": only a mixpanel.event or an elastic.count metric has "breakdowns"`)
    if (m.query.type !== 'ratio') {
      if (!m.connection) errors.push(`metric "${m.id}": a ${m.query.type} metric needs a "connection"`)
      continue
    }
    if (m.connection) errors.push(`metric "${m.id}": a ratio has no "connection"`)
    if (m.query.numerator === m.query.denominator) errors.push(`metric "${m.id}": numerator and denominator are the same metric`)
    for (const member of [m.query.numerator, m.query.denominator]) {
      const other = byId.get(member)
      if (!other) errors.push(`metric "${m.id}": unknown metric "${member}"`)
      else if (other.query.type === 'ratio') errors.push(`metric "${m.id}": "${member}" is a ratio; a ratio divides two read metrics`)
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, document }
}

/** A conversion between steps (a saved funnel, or a chart's step over another): people keep converting for days after they entered. */
const isFunnelRate = (query: MetricSpec['query']): boolean => query.type === 'mixpanel.funnel' || (query.type === 'moengage.chart' && query.over !== undefined)

/** A rate is a percentage scored in points; a count is scored by relative change. */
export function metricKind(spec: Pick<MetricSpec, 'query'>): 'count' | 'rate' {
  if (spec.query.type === 'mixpanel.funnel') return 'rate'
  if (spec.query.type === 'mixpanel.report') return spec.query.as === 'rate' ? 'rate' : 'count'
  if (spec.query.type === 'moengage.chart') return spec.query.over !== undefined ? 'rate' : 'count'
  if (spec.query.type === 'ratio') return spec.query.over100 ? 'count' : 'rate'
  return 'count'
}

/**
 * A read day with nothing stored means zero: a count read over the days the reader asks for (the
 * event did not happen). Never a rate or a ratio, nor a chart saved with its own period, whose days
 * outside that period were not read at all (the chart gives its zeros itself).
 */
export function metricAbsentIsZero(spec: Pick<MetricSpec, 'query'>): boolean {
  return spec.query.type !== 'ratio' && spec.query.type !== 'moengage.chart' && metricKind(spec) === 'count'
}

/** The members of a ratio, or nothing when one is missing or the metric is not a ratio. */
export function ratioMembers(document: MetricsDocument, spec: MetricSpec): { numerator: MetricSpec; denominator: MetricSpec } | undefined {
  if (spec.query.type !== 'ratio') return undefined
  const { numerator: n, denominator: d } = spec.query
  const numerator = document.metrics.find((m) => m.id === n)
  const denominator = document.metrics.find((m) => m.id === d)
  return numerator && denominator ? { numerator, denominator } : undefined
}

/**
 * Days a day stays open (read again) after it ended: late events fill in recent days and a funnel
 * day keeps rising while people finish it. 3 for counts, 14 for funnels, unless the metric says.
 * A saved report counts each day from that day's events, so it settles like a count, even as a rate.
 */
export function metricSettleDays(spec: Pick<MetricSpec, 'query' | 'settleDays'>): number {
  return spec.settleDays ?? (isFunnelRate(spec.query) ? 14 : 3)
}

/**
 * How old a day must be before the alert rules score it: 1 (yesterday is the newest day scored)
 * for counts, 3 for funnels, unless the metric says; a ratio waits for the slower of its members.
 * Today is never scored: a day in course reads as a drop.
 */
export function metricLagDays(document: MetricsDocument, spec: MetricSpec): number {
  const own = spec.lagDays ?? (isFunnelRate(spec.query) ? 3 : 1)
  const members = ratioMembers(document, spec)
  return members ? Math.max(own, metricLagDays(document, members.numerator), metricLagDays(document, members.denominator)) : own
}

/** What makes a metric's stored numbers what they are: its query, its kind and, for a ratio, its members' queries. */
function fingerprint(document: MetricsDocument, spec: MetricSpec): string {
  const members = ratioMembers(document, spec)
  return JSON.stringify([spec.query, metricKind(spec), spec.connection ?? null, members ? [members.numerator.query, members.numerator.connection, members.denominator.query, members.denominator.connection] : null])
}

/**
 * The metric ids whose history no longer stands after the file changed from `before` to `after`:
 * the ones that are gone and the ones that now read something else. Their alert series are forgotten.
 */
export function changedMetricIds(before: MetricsDocument | undefined, after: MetricsDocument | undefined): string[] {
  if (!before) return []
  const next = new Map((after?.metrics ?? []).map((m) => [m.id, m]))
  return before.metrics.filter((m) => !next.has(m.id) || fingerprint(before, m) !== fingerprint(after!, next.get(m.id)!)).map((m) => m.id)
}
