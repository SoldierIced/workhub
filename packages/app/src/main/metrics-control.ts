/**
 * The profile's metrics file over the control endpoint: what an agent in a Workhub session may read
 * and change of it (the `workhub-metrics` skill). `GET /v1/metrics` answers the file as stored, the
 * connections it may name (id, provider and label only: never a setting or a secret), the file's
 * limits and each connection's hourly request budget. `POST /v1/metrics` adds or replaces items of
 * the file by id and removes the ids it lists; the merged file is validated as a whole
 * (`parseMetricsDocument`), every connection the request names must exist with the right provider,
 * and it is stored through the same path as Settings' import (`MetricsService.importDocument`).
 *
 * The merge is generic: every top-level array of the file whose items carry an `id` is a section
 * (`metrics`, `logs`, `views`, and whatever the format adds), and `users` items are keyed by
 * `type|connection`. A section the format does not know is refused, so a typo never sits in the file.
 * The change applies at once; the journal (`agent-changes.ts`) lets the user revert it.
 */
import {
  LOG_SOURCE_PROVIDER,
  LOG_SOURCES_MAX,
  connectionSignsIn,
  METRIC_BREAKDOWNS_MAX,
  METRIC_LOGS_PER_METRIC,
  METRIC_QUERY_PROVIDER,
  METRIC_VIEW_LOGS_MAX,
  METRIC_VIEW_METRICS_MAX,
  METRIC_VIEWS_MAX,
  METRICS_FORMAT,
  METRICS_MAX,
  METRICS_VERSION,
  parseMetricsDocument,
  PEOPLE_FUNNEL_STEPS_RANGE,
  PEOPLE_FUNNEL_WINDOW_RANGE,
  USER_SOURCE_PROVIDER,
  USER_SOURCES_MAX,
  type Connection,
  type MetricsDocument
} from '@workhub/core'
import type { MetricsImportResult } from '../shared/metrics-api'
import type { ControlReply } from './control-server'
import { resolveControlProfile, type ControlProfileDeps } from './plan-control'

/** The biggest metrics file, in bytes of UTF-8 (the import's own cap). */
export const METRICS_CONTROL_FILE_MAX = 1_000_000

/** Keys of a request body that are not sections of the file. */
const RESERVED = new Set(['session', 'cwd', 'profile', 'remove'])
const SECTION_NAME = /^[a-z][A-Za-z0-9]{0,40}$/
const KEY_MAX = 300

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** What the control needs of the metrics service: the file as stored, and the Settings import path. */
export interface MetricsFileStore {
  /** The stored file as text; null without one. */
  document(profileId: string): string | null
  /** Validates and stores the text as the profile's file (Settings' import). */
  importDocument(profileId: string, text: string): Promise<MetricsImportResult>
  /** Deletes the profile's file; false when it had none. */
  removeDocument(profileId: string): Promise<boolean>
}

export interface MetricsControlDeps extends ControlProfileDeps {
  store: MetricsFileStore
  /** Every connection of the configuration (a metrics file names them by id). */
  connections: () => Promise<readonly Connection[]>
  /** Whether the profile shows its metrics (the Health screen is on). */
  enabled?: (profileId: string) => Promise<boolean> | boolean
  /** Requests each provider's connection may make in a rolling hour (`METRIC_BUDGETS`). */
  budgets?: Readonly<Record<string, { perHour: number }>>
}

/** A saved change, for the journal: the profile and the file before (null: there was none) and after. Never sent to the caller. */
export interface MetricsSaved {
  profileId: string
  session: string | null
  before: Obj | null
  after: Obj
}

export type MetricsSaveReply = ControlReply & { saved?: MetricsSaved }

export interface MetricsControl {
  get(params: URLSearchParams): Promise<ControlReply>
  save(body: unknown, params: URLSearchParams): Promise<MetricsSaveReply>
}

const fail = (status: number, error: string, errors?: string[]): ControlReply => ({ status, body: { ok: false, error, ...(errors?.length ? { errors } : {}) } })

function askOf(params: URLSearchParams, body?: unknown) {
  const b = isObj(body) ? body : {}
  return { session: b['session'] ?? params.get('session') ?? undefined, profile: b['profile'] ?? params.get('profile') ?? undefined, cwd: b['cwd'] ?? params.get('cwd') ?? undefined }
}

/** The providers a metrics file reads from. */
export const METRICS_PROVIDERS: readonly string[] = [...new Set([...Object.values(METRIC_QUERY_PROVIDER), ...Object.values(USER_SOURCE_PROVIDER), LOG_SOURCE_PROVIDER])].sort()

/** The key of one item of a section: its `id`, or `type|connection` for a people source. Null when it has none. */
export function itemKey(item: unknown): string | null {
  if (!isObj(item)) return null
  if (typeof item['id'] === 'string' && item['id']) return item['id']
  if (typeof item['type'] === 'string' && typeof item['connection'] === 'string' && item['type'] && item['connection']) return `${item['type']}|${item['connection']}`
  return null
}

/** Whether a top-level value of the file is a section: an array whose items all have a key. */
const isSection = (value: unknown): value is unknown[] => Array.isArray(value) && value.every((v) => itemKey(v) !== null)

/**
 * The file as flat fields, for the journal: every item of a section is one field (`metrics:<id>`,
 * `users:<type>|<connection>`), anything else is kept under its own name. A small change of a big
 * file then records only what changed, each value under the journal's cap.
 */
export function metricsFileFields(document: Obj | null): Obj | null {
  if (!document) return null
  const out: Obj = {}
  for (const [key, value] of Object.entries(document)) {
    if (isSection(value) && value.length > 0) for (const item of value) out[`${key}:${itemKey(item)!}`] = item
    else out[key] = value
  }
  return out
}

/**
 * The file from flat fields (`metricsFileFields`), in the order of `order` (the stored file): items
 * keep their place, a removed one comes back at the end of its section, a section left empty stays
 * an empty array.
 */
export function metricsFileFromFields(fields: Obj, order: Obj | null): Obj {
  const out: Obj = {}
  const items = new Map<string, Map<string, unknown>>()
  for (const [field, value] of Object.entries(fields)) {
    const at = field.indexOf(':')
    if (at <= 0) {
      out[field] = value
      continue
    }
    const section = field.slice(0, at)
    if (!items.has(section)) items.set(section, new Map())
    items.get(section)!.set(field.slice(at + 1), value)
  }
  for (const [key, value] of Object.entries(order ?? {})) {
    if (!isSection(value)) continue
    const wanted = items.get(key)
    const kept: unknown[] = []
    for (const item of value) {
      const k = itemKey(item)!
      if (wanted?.has(k)) {
        kept.push(wanted.get(k))
        wanted.delete(k)
      }
    }
    if (wanted) for (const v of wanted.values()) kept.push(v)
    items.delete(key)
    out[key] = kept
  }
  for (const [key, wanted] of items) out[key] = [...wanted.values()]
  // The format's own fields first, as a file is written.
  const { format, version, ...rest } = out
  return { ...(format !== undefined ? { format } : {}), ...(version !== undefined ? { version } : {}), ...rest }
}

/** The text a file is stored as. */
export const metricsFileText = (document: Obj) => `${JSON.stringify(document, null, 2)}\n`

/** The stored file as an object; null without one, a string when it is not a JSON object. */
function storedDocument(store: MetricsFileStore, profileId: string): Obj | null | string {
  const text = store.document(profileId)
  if (text === null) return null
  try {
    const parsed = JSON.parse(text) as unknown
    return isObj(parsed) ? parsed : 'the stored metrics file is not a JSON object'
  } catch {
    return 'the stored metrics file is not valid JSON'
  }
}

interface MergePlan {
  /** Section → items to add or replace, in the order sent. */
  upserts: Map<string, Map<string, Obj>>
  /** Section → keys to remove. */
  removes: Map<string, string[]>
}

/** The sections and removals of a request body; a string when it is not one. */
export function parseMetricsChange(body: unknown): MergePlan | string {
  if (!isObj(body)) return 'the body must be a JSON object: { "metrics"?: [...], "logs"?: [...], "users"?: [...], "views"?: [...], "remove"?: { "metrics"?: [ids], ... } }'
  const upserts = new Map<string, Map<string, Obj>>()
  for (const [section, value] of Object.entries(body)) {
    if (RESERVED.has(section)) continue
    if (!SECTION_NAME.test(section)) return `unknown section "${section.slice(0, 50)}"`
    if (section === 'format' || section === 'version') return `"${section}" is set by Workhub`
    if (!Array.isArray(value)) return `"${section}" must be an array of items to add or replace`
    const items = new Map<string, Obj>()
    for (const [i, item] of value.entries()) {
      const key = itemKey(item)
      if (!key) return section === 'users' ? `users[${i}]: needs "type" and "connection"` : `${section}[${i}]: needs an "id"`
      if (key.length > KEY_MAX) return `${section}[${i}]: the id is too long`
      if (items.has(key)) return `${section}: "${key}" is sent twice`
      items.set(key, item as Obj)
    }
    if (items.size) upserts.set(section, items)
  }
  const removes = new Map<string, string[]>()
  const remove = body['remove']
  if (remove !== undefined && remove !== null) {
    if (!isObj(remove)) return '"remove" must be an object: { "metrics"?: [ids], "logs"?: [ids], "views"?: [ids], "users"?: ["type|connection"] }'
    for (const [section, keys] of Object.entries(remove)) {
      if (!SECTION_NAME.test(section)) return `remove: unknown section "${section.slice(0, 50)}"`
      if (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string' || !k || k.length > KEY_MAX)) return `remove.${section} must be an array of ids`
      if (keys.length) removes.set(section, [...new Set(keys as string[])])
    }
  }
  if (upserts.size === 0 && removes.size === 0) return 'nothing to change: send items in "metrics", "logs", "users" or "views", or ids in "remove"'
  return { upserts, removes }
}

/** The stored file with the change applied; what was added, replaced, removed and not found. */
export function mergeMetricsFile(base: Obj | null, plan: MergePlan): { document: Obj; added: string[]; replaced: string[]; removed: string[]; notFound: string[] } {
  const document: Obj = base ? structuredClone(base) : { format: METRICS_FORMAT, version: METRICS_VERSION, metrics: [] }
  const added: string[] = []
  const replaced: string[] = []
  const removed: string[] = []
  const notFound: string[] = []
  for (const [section, keys] of plan.removes) {
    const list = Array.isArray(document[section]) ? (document[section] as unknown[]) : []
    for (const key of keys) {
      const at = list.findIndex((item) => itemKey(item) === key)
      if (at < 0) notFound.push(`${section}/${key}`)
      else {
        list.splice(at, 1)
        removed.push(`${section}/${key}`)
      }
    }
    if (Array.isArray(document[section])) document[section] = list
  }
  for (const [section, items] of plan.upserts) {
    const list = Array.isArray(document[section]) ? (document[section] as unknown[]) : []
    for (const [key, item] of items) {
      const at = list.findIndex((existing) => itemKey(existing) === key)
      if (at >= 0) {
        list[at] = item
        replaced.push(`${section}/${key}`)
      } else {
        list.push(item)
        added.push(`${section}/${key}`)
      }
    }
    document[section] = list
  }
  return { document, added, replaced, removed, notFound }
}

/**
 * Every connection the touched items name, checked against the configuration: it must exist and
 * be of the provider the item reads from. Untouched items are left to the Metrics tab, which shows
 * their own errors: a file the user broke by hand does not block the agent.
 */
export function connectionProblems(document: MetricsDocument, touched: ReadonlySet<string>, connections: readonly Connection[]): string[] {
  const problems: string[] = []
  const check = (what: string, id: string | undefined, provider: string | undefined, kind: string) => {
    if (!id) return
    const c = connections.find((x) => x.id === id)
    if (!c) problems.push(`${what}: unknown connection "${id}" (metrics_get lists the connections)`)
    else if (provider && c.provider !== provider) problems.push(`${what}: connection "${id}" is ${c.provider}; ${kind} reads from a ${provider} connection`)
  }
  for (const m of document.metrics) {
    if (!touched.has(`metrics/${m.id}`) || m.query.type === 'ratio') continue
    check(`metric "${m.id}"`, m.connection, (METRIC_QUERY_PROVIDER as Record<string, string>)[m.query.type], `a ${m.query.type} metric`)
  }
  for (const v of document.views ?? []) if (v.peopleFunnel && touched.has(`views/${v.id}`)) check(`view "${v.id}" peopleFunnel`, v.peopleFunnel.connection, 'mixpanel', 'a people funnel')
  for (const l of document.logs ?? []) if (touched.has(`logs/${l.id}`)) check(`log source "${l.id}"`, l.connection, LOG_SOURCE_PROVIDER, 'a log source')
  for (const u of document.users ?? []) if (touched.has(`users/${u.type}|${u.connection}`)) check(`users "${u.type}"`, u.connection, (USER_SOURCE_PROVIDER as Record<string, string>)[u.type], `a ${u.type} source`)
  return problems
}

/** Sections the format keeps: a section sent but dropped by the parser is not part of the format. */
function unknownSections(merged: Obj, parsed: MetricsDocument, sent: Iterable<string>): string[] {
  const kept = parsed as unknown as Obj
  return [...sent].filter((s) => merged[s] !== undefined && kept[s] === undefined)
}

export function createMetricsControl(deps: MetricsControlDeps): MetricsControl {
  return {
    async get(params) {
      const who = await resolveControlProfile(deps, askOf(params))
      if (!who.ok) return fail(who.status, who.error)
      const stored = storedDocument(deps.store, who.profileId)
      const connections = (await deps.connections()).filter((c) => METRICS_PROVIDERS.includes(c.provider))
      const enabled = deps.enabled ? await deps.enabled(who.profileId) : true
      const budget: Record<string, { perHour: number }> = {}
      if (deps.budgets) for (const c of connections) budget[c.id] = { perHour: deps.budgets[c.provider]?.perHour ?? deps.budgets['mixpanel']?.perHour ?? 0 }
      return {
        status: 200,
        body: {
          ok: true,
          profileId: who.profileId,
          document: typeof stored === 'string' ? null : stored,
          ...(typeof stored === 'string' ? { error: stored } : {}),
          connections: connections.map((c) => ({ id: c.id, provider: c.provider, label: c.name || c.id, signsIn: connectionSignsIn(c) })),
          limits: {
            metrics: METRICS_MAX,
            logs: LOG_SOURCES_MAX,
            users: USER_SOURCES_MAX,
            views: METRIC_VIEWS_MAX,
            metricsPerView: METRIC_VIEW_METRICS_MAX,
            logsPerView: METRIC_VIEW_LOGS_MAX,
            breakdownsPerMetric: METRIC_BREAKDOWNS_MAX,
            logsPerMetric: METRIC_LOGS_PER_METRIC,
            peopleFunnelSteps: { min: PEOPLE_FUNNEL_STEPS_RANGE[0], max: PEOPLE_FUNNEL_STEPS_RANGE[1] },
            peopleFunnelWindowDays: { min: PEOPLE_FUNNEL_WINDOW_RANGE[0], max: PEOPLE_FUNNEL_WINDOW_RANGE[1] },
            fileBytes: METRICS_CONTROL_FILE_MAX
          },
          budget,
          enabled,
          note: `Each metric costs about one request to its connection per refresh, inside the connection's hourly budget (a Mixpanel connection that signs in reads its events together, and the series of one saved report together); keep views small.${enabled ? '' : ' The Health screen, where metrics show, is off in this profile: the user turns it on in Settings → Profiles → Screens.'}`
        }
      }
    },
    async save(body, params) {
      const plan = parseMetricsChange(body)
      if (typeof plan === 'string') return fail(400, plan)
      const who = await resolveControlProfile(deps, askOf(params, body), { write: true })
      if (!who.ok) return fail(who.status, who.error)
      const before = storedDocument(deps.store, who.profileId)
      if (typeof before === 'string') return fail(409, `${before}: import a valid file in Settings → Profiles → Screens → Metrics first`)
      const merged = mergeMetricsFile(before, plan)
      const parsed = parseMetricsDocument(merged.document)
      if (!parsed.ok) return fail(400, `the metrics file would not be valid: ${parsed.errors.slice(0, 5).join('; ')}`, parsed.errors)
      const unknown = unknownSections(merged.document, parsed.document, plan.upserts.keys())
      if (unknown.length) return fail(400, `unknown section${unknown.length > 1 ? 's' : ''} ${unknown.map((s) => `"${s}"`).join(', ')}: the file has metrics, logs, users and views`)
      const problems = connectionProblems(parsed.document, new Set([...merged.added, ...merged.replaced]), await deps.connections())
      if (problems.length) return fail(400, problems.slice(0, 5).join('; '), problems)
      const answer = { ok: true, profileId: who.profileId, added: merged.added, replaced: merged.replaced, removed: merged.removed, ...(merged.notFound.length ? { notFound: merged.notFound } : {}), metrics: parsed.document.metrics.length }
      // The same file again: nothing is written, nothing is journaled.
      if (before && JSON.stringify(before) === JSON.stringify(merged.document)) return { status: 200, body: { ...answer, unchanged: true } }
      const text = metricsFileText(merged.document)
      if (Buffer.byteLength(text, 'utf8') > METRICS_CONTROL_FILE_MAX) return fail(413, 'the metrics file would be over 1 MB: remove metrics or log sources first')
      const r = await deps.store.importDocument(who.profileId, text)
      if (!r.ok) {
        if (r.reason === 'invalid') return fail(400, `the metrics file would not be valid: ${r.errors.slice(0, 5).join('; ')}`, r.errors)
        if (r.reason === 'tooBig') return fail(413, 'the metrics file would be over 1 MB: remove metrics or log sources first')
        if (r.reason === 'demo') return fail(409, 'the demo shows its built-in metrics only: the file cannot be changed')
        return fail(409, 'the metrics file was not saved')
      }
      return { status: 200, body: answer, saved: { profileId: who.profileId, session: who.session, before, after: merged.document } }
    }
  }
}
