import { isValidEnvName, type AgentDefinition } from '../domain/agent'
import { BUILTIN_AGENTS } from '../domain/builtin-agents'
import { CONNECTION_KINDS, connectionSignsIn, findProvider } from '../domain/connection'
import { configSchema, type WorkhubConfig } from '../config/schema'

export interface ValidationIssue {
  /** Dotted path of the offending value, e.g. `profiles.work.connections.tracker`. */
  path: string
  message: string
  /** Set on issues that come from the config schema (shape rules): the Zod issue code, e.g. `too_small`. */
  code?: string
}

export type Result<T> = { ok: true; value: T } | { ok: false; issues: ValidationIssue[] }

export const ok = <T>(value: T): Result<T> => ({ ok: true, value })
export const fail = <T = never>(issues: ValidationIssue[]): Result<T> => ({ ok: false, issues })

/** Built-in agents overlaid with the user's agents (same id replaces). */
export function knownAgents(config: Pick<WorkhubConfig, 'agents'>): AgentDefinition[] {
  const byId = new Map<string, AgentDefinition>(BUILTIN_AGENTS.map((a) => [a.id, a]))
  for (const a of config.agents) byId.set(a.id, { ...a, builtIn: false })
  return [...byId.values()]
}

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const i of ids) (seen.has(i) ? dup : seen).add(i)
  return [...dup]
}

// `URL` is not in the ES lib core compiles against (no DOM, no Node), so a strict pattern is used.
const HTTP_URL = /^https?:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?(\/[^\s]*)?$/i

function isUrl(value: string): boolean {
  return HTTP_URL.test(value)
}

function checkEnv(env: Record<string, string> | undefined, path: string, issues: ValidationIssue[]): void {
  for (const name of Object.keys(env ?? {})) {
    if (!isValidEnvName(name)) issues.push({ path: `${path}.${name}`, message: 'not a valid environment variable name' })
  }
}

const LISTS = new Set(['connections', 'agents', 'accounts', 'profiles'])

/**
 * The shape rules of `configSchema` as issues, so a change the store would refuse is refused up
 * front as a result instead of throwing at save time. Zod paths use list positions
 * (`profiles.2.id`); here an item is named by its id (`profiles.work.id`), or `#<position>` while
 * it has no usable id yet.
 */
export function schemaIssues(config: WorkhubConfig): ValidationIssue[] {
  const parsed = configSchema.safeParse(config)
  if (parsed.success) return []
  return parsed.error.issues.map((issue) => {
    const path: string[] = []
    let node: unknown = config
    issue.path.forEach((seg, i) => {
      node = node !== null && typeof node === 'object' ? (node as Record<string | number, unknown>)[seg as string | number] : undefined
      if (i === 1 && LISTS.has(String(issue.path[0]))) {
        const id = (node as { id?: unknown } | undefined)?.id
        path.push(typeof id === 'string' && id.trim() ? id : `#${String(seg)}`)
      } else path.push(String(seg))
    })
    return { path: path.join('.'), message: issue.message, code: issue.code }
  })
}

/**
 * Every shape rule of the schema (`schemaIssues`) plus the cross-reference rules it cannot express: unique ids, providers that exist and match
 * the connection kind, endpoint and secret where the provider needs them, profiles that
 * only reference existing connections of the right kind and existing accounts and agents,
 * automations with unique ids that run in an existing profile, and a chat watcher that runs on
 * an existing account.
 */
export function validateConfig(config: WorkhubConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = schemaIssues(config)
  for (const [list, items] of [
    ['connections', config.connections],
    ['agents', config.agents],
    ['accounts', config.accounts],
    ['profiles', config.profiles]
  ] as const) {
    for (const d of duplicates(items.map((i) => i.id))) issues.push({ path: `${list}.${d}`, message: 'duplicate id' })
  }

  for (const c of config.connections) {
    const path = `connections.${c.id}`
    const provider = findProvider(c.provider)
    if (!provider) {
      issues.push({ path: `${path}.provider`, message: `unknown provider "${c.provider}"` })
      continue
    }
    if (provider.kind !== c.kind) {
      issues.push({ path: `${path}.provider`, message: `provider "${c.provider}" is a ${provider.kind} provider, not ${c.kind}` })
    }
    const endpoint = c.endpoint?.trim()
    // A connection signed in through the vendor's MCP server reads from that server, not from an API host of its own.
    if (provider.requiresEndpoint && !endpoint && !connectionSignsIn(c)) issues.push({ path: `${path}.endpoint`, message: 'endpoint is required' })
    if (endpoint && !isUrl(endpoint)) issues.push({ path: `${path}.endpoint`, message: 'endpoint must be an http(s) URL' })
    // A Mixpanel or MoEngage connection signed in with the user's own account keeps its tokens under its sign-in key, not `secretRef`.
    if (provider.requiresSecret && !c.secretRef && !connectionSignsIn(c)) issues.push({ path: `${path}.secretRef`, message: 'a secret is required' })
  }

  const agents = new Map(knownAgents(config).map((a) => [a.id, a]))
  for (const a of config.agents) {
    if (a.adapter !== 'terminal' && !a.command.trim()) issues.push({ path: `agents.${a.id}.command`, message: 'command is required' })
    checkEnv(a.env, `agents.${a.id}.env`, issues)
  }
  for (const acc of config.accounts) {
    if (!agents.has(acc.agentId)) issues.push({ path: `accounts.${acc.id}.agentId`, message: `unknown agent "${acc.agentId}"` })
    checkEnv(acc.env, `accounts.${acc.id}.env`, issues)
  }

  const connections = new Map(config.connections.map((c) => [c.id, c]))
  const accounts = new Set(config.accounts.map((a) => a.id))
  for (const p of config.profiles) {
    const path = `profiles.${p.id}`
    for (const kind of CONNECTION_KINDS) {
      const ref = p.connections[kind]
      if (ref === undefined) continue
      const c = connections.get(ref)
      if (!c) issues.push({ path: `${path}.connections.${kind}`, message: `unknown connection "${ref}"` })
      else if (c.kind !== kind) {
        issues.push({ path: `${path}.connections.${kind}`, message: `connection "${ref}" is a ${c.kind} connection, not ${kind}` })
      }
    }
    for (const a of p.accountIds) {
      if (!accounts.has(a)) issues.push({ path: `${path}.accountIds`, message: `unknown account "${a}"` })
    }
    for (const a of p.agentIds ?? []) {
      if (!agents.has(a)) issues.push({ path: `${path}.agentIds`, message: `unknown agent "${a}"` })
    }
    for (const ref of p.planner?.calendarIds ?? []) {
      const c = connections.get(ref)
      if (!c) issues.push({ path: `${path}.planner.calendarIds`, message: `unknown connection "${ref}"` })
      else if (c.kind !== 'calendar') issues.push({ path: `${path}.planner.calendarIds`, message: `connection "${ref}" is a ${c.kind} connection, not calendar` })
    }
    for (const [list, items] of [
      ['rules', p.planner?.rules ?? []],
      ['people', p.planner?.people ?? []]
    ] as const) {
      for (const d of duplicates(items.map((i) => i.id))) issues.push({ path: `${path}.planner.${list}`, message: `duplicate id "${d}"` })
    }
  }
  if (config.activeProfileId && !config.profiles.some((p) => p.id === config.activeProfileId)) {
    issues.push({ path: 'activeProfileId', message: `unknown profile "${config.activeProfileId}"` })
  }

  const profiles = new Set(config.profiles.map((p) => p.id))
  const automations = config.automations ?? []
  for (const d of duplicates(automations.map((a) => a.id))) issues.push({ path: `automations.${d}`, message: 'duplicate id' })
  for (const a of automations) {
    if (a.profileId && !profiles.has(a.profileId)) issues.push({ path: `automations.${a.id}.profileId`, message: `unknown profile "${a.profileId}"` })
  }
  const watcherAccount = config.chatWatcher?.accountId
  if (watcherAccount && !accounts.has(watcherAccount)) issues.push({ path: 'chatWatcher.accountId', message: `unknown account "${watcherAccount}"` })
  return issues
}
