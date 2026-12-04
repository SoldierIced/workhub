/**
 * Connection registry (PLAN section 4, "Configuration"): named connections to external services.
 * Secrets never live in the connection; `secretRef` points into the SecretStore.
 */

export const CONNECTION_KINDS = ['codeHost', 'tracker', 'chat', 'health', 'calendar', 'metrics'] as const
export type ConnectionKind = (typeof CONNECTION_KINDS)[number]

export interface Connection {
  id: string
  kind: ConnectionKind
  /** Provider id from the provider catalog, e.g. `github`, `jira`. */
  provider: string
  /** Display name; the id is shown when empty. */
  name?: string
  /** Base URL of the service, when the provider needs one (self-hosted Jira, Elastic APM). */
  endpoint?: string
  /** Key of the secret in the SecretStore (token, API key). */
  secretRef?: string
  /** Provider-specific settings (scopes, project keys, index patterns). */
  settings: Record<string, string>
}

export interface ConnectionProvider {
  id: string
  kind: ConnectionKind
  name: string
  /** A token or key is mandatory: the connection needs a `secretRef`. */
  requiresSecret: boolean
  /** The connection needs an `endpoint`. */
  requiresEndpoint: boolean
  /** Used when `endpoint` is empty and the provider has a public default. */
  defaultEndpoint?: string
  /** Implemented in a later phase; listed so configs can be prepared ahead. */
  phase: string
}

/** Providers Workhub plans to support. GitHub and GitLab read through the `gh`/`glab` login: no secret of their own.
 *  Adapters arrive in the phase listed (PLAN section 5). */
export const CONNECTION_PROVIDERS: readonly ConnectionProvider[] = [
  { id: 'github', kind: 'codeHost', name: 'GitHub', requiresSecret: false, requiresEndpoint: false, defaultEndpoint: 'https://api.github.com', phase: 'P3' },
  { id: 'gitlab', kind: 'codeHost', name: 'GitLab', requiresSecret: false, requiresEndpoint: false, defaultEndpoint: 'https://gitlab.com', phase: 'P3' },
  { id: 'jira', kind: 'tracker', name: 'Jira', requiresSecret: true, requiresEndpoint: true, phase: 'P4' },
  { id: 'linear', kind: 'tracker', name: 'Linear', requiresSecret: true, requiresEndpoint: false, defaultEndpoint: 'https://api.linear.app', phase: 'P4' },
  { id: 'github-issues', kind: 'tracker', name: 'GitHub Issues', requiresSecret: false, requiresEndpoint: false, defaultEndpoint: 'https://api.github.com', phase: 'P4' },
  // Slack is read through the agent's own MCP server, as in Workhub 1: no token in Workhub.
  { id: 'slack', kind: 'chat', name: 'Slack (via agent MCP)', requiresSecret: false, requiresEndpoint: false, phase: 'P6' },
  { id: 'elastic-apm', kind: 'health', name: 'Elastic APM', requiresSecret: true, requiresEndpoint: true, phase: 'P6' },
  { id: 'sentry', kind: 'health', name: 'Sentry', requiresSecret: true, requiresEndpoint: false, defaultEndpoint: 'https://sentry.io', phase: 'P6' },
  // The calendar's private ICS address is the secret: it grants read access by itself, so it never goes in `endpoint`.
  { id: 'ics', kind: 'calendar', name: 'Calendar (private ICS address)', requiresSecret: true, requiresEndpoint: false, phase: 'P7' },
  // Metric sources: a user name and an API token (HTTP Basic). What to read is in the profile's metrics file, never here.
  { id: 'mixpanel', kind: 'metrics', name: 'Mixpanel', requiresSecret: true, requiresEndpoint: false, defaultEndpoint: 'https://mixpanel.com', phase: 'P8' },
  { id: 'moengage', kind: 'metrics', name: 'MoEngage', requiresSecret: true, requiresEndpoint: true, phase: 'P8' }
]

export function findProvider(id: string): ConnectionProvider | undefined {
  return CONNECTION_PROVIDERS.find((p) => p.id === id)
}

export function providersOfKind(kind: ConnectionKind): ConnectionProvider[] {
  return CONNECTION_PROVIDERS.filter((p) => p.kind === kind)
}

/**
 * Kinds a profile binds one connection of (`Profile.connections`). Calendars are picked as a list
 * in the profile's Plan setup (`planner.calendarIds`) instead, and metric sources are named by id
 * in the profile's metrics file.
 */
export const PROFILE_CONNECTION_KINDS: readonly ConnectionKind[] = CONNECTION_KINDS.filter((k) => k !== 'calendar' && k !== 'metrics')

/** The SecretStore key Workhub uses for a connection's secret. */
export function connectionSecretRef(connectionId: string): string {
  return `connection/${connectionId}`
}

/** The connection setting that says how often Workhub reads it, in minutes (a string, like every setting). */
export const CONNECTION_REFRESH_SETTING = 'refreshMinutes'
/** The minutes offered for a code host's pull requests and a tracker's tickets. */
export const CONNECTION_REFRESH_CHOICES = [1, 2, 3, 5, 10, 15, 30, 60] as const
/** How often each kind is read when its connection does not say: pull requests every 3 minutes, tickets every 5 (Workhub 1). */
export const DEFAULT_REFRESH_MINUTES = { codeHost: 3, tracker: 5 } as const
export type RefreshedKind = keyof typeof DEFAULT_REFRESH_MINUTES

/** Minutes between reads of a connection: its setting clamped to 1–60, else the kind's default. */
export function connectionRefreshMinutes(connection: Pick<Connection, 'settings'> | undefined, kind: RefreshedKind): number {
  const raw = Number(connection?.settings[CONNECTION_REFRESH_SETTING])
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_REFRESH_MINUTES[kind]
  return Math.min(60, Math.max(1, Math.round(raw)))
}

/** Milliseconds between reads of the `kind` connection a profile picks; the default when it picks none. */
export function profileRefreshMs(
  config: { profiles: readonly { id: string; connections: Partial<Record<ConnectionKind, string>> }[]; connections: readonly Connection[] },
  profileId: string | null,
  kind: RefreshedKind
): number {
  const id = config.profiles.find((p) => p.id === profileId)?.connections[kind]
  const connection = id ? config.connections.find((c) => c.id === id && c.kind === kind) : undefined
  return connectionRefreshMinutes(connection, kind) * 60_000
}

/**
 * Settings of a metric source connection. Mixpanel signs in as `username` (a service account) and
 * reads `projectId`; MoEngage signs in as `workspaceId`. The token is the connection's secret.
 * Mixpanel's `auth` is `signIn` when the user signed in with their own Mixpanel account instead
 * (OAuth through Mixpanel's MCP server); absent, or `serviceAccount`, it uses the service account.
 * MoEngage's `auth` is `signIn` the same way (MoEngage's MCP server); absent, it uses the workspace id and key.
 */
export const METRIC_CONNECTION_SETTINGS = { username: 'username', projectId: 'projectId', workspaceId: 'workspaceId', auth: 'auth', refreshMinutes: CONNECTION_REFRESH_SETTING } as const
/** The values of a Mixpanel connection's `auth` setting. */
export const MIXPANEL_AUTH = { serviceAccount: 'serviceAccount', signIn: 'signIn' } as const

/** The values of a MoEngage connection's `auth` setting: its workspace id and key (the default), or the user's own sign-in. */
export const MOENGAGE_AUTH = { key: 'key', signIn: 'signIn' } as const
/** The metric sources that can read as the user who signed in, through the vendor's MCP server. */
export const SIGN_IN_PROVIDERS: readonly string[] = ['mixpanel', 'moengage']

/** A Mixpanel or MoEngage connection that reads as the user who signed in (no service account or key, no secret of its own). */
export function connectionSignsIn(connection: Pick<Connection, 'kind' | 'provider' | 'settings'>): boolean {
  return connection.kind === 'metrics' && SIGN_IN_PROVIDERS.includes(connection.provider) && connection.settings[METRIC_CONNECTION_SETTINGS.auth] === MIXPANEL_AUTH.signIn
}

/** The SecretStore key of a connection's sign-in (OAuth client and tokens, as JSON); never in config.json. */
export function connectionSignInRef(connectionId: string): string {
  return `connection/${connectionId}/sign-in`
}
/** The minutes offered for a metric source: vendors allow few queries per hour, so nothing under 15. */
export const METRIC_REFRESH_CHOICES = [15, 30, 60, 120, 240, 720, 1440] as const
export const DEFAULT_METRIC_REFRESH_MINUTES = 60
/** An Elastic health connection has no metrics setting: its document counts are read this often. */
export const METRIC_ELASTIC_REFRESH_MINUTES = 30

/** Minutes between reads of a metric source: its setting clamped to 15–1440, else 60; 30 for an Elastic health connection. */
export function metricRefreshMinutes(connection: Pick<Connection, 'kind' | 'settings'> | undefined): number {
  if (connection && connection.kind !== 'metrics') return METRIC_ELASTIC_REFRESH_MINUTES
  const raw = Number(connection?.settings[CONNECTION_REFRESH_SETTING])
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_METRIC_REFRESH_MINUTES
  return Math.min(1440, Math.max(15, Math.round(raw)))
}
