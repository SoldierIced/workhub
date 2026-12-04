import { CALENDAR_CONNECTION_SETTINGS, HEALTH_CONNECTION_SETTINGS, METRIC_CONNECTION_SETTINGS, MIXPANEL_AUTH, MOENGAGE_AUTH, connectionSignsIn, findProvider, type Connection, type ConnectionKind, type WorkhubConfig } from '@workhub/core'
import type { MetricsConnectionUse } from '@shared/metrics-api'
import type { MessageKey } from '../../i18n/translate'
import { looksLikeCalendarUrl } from '../../lib/plan'
import { uniqueConnectionId } from '../../lib/tickets'
import { TRACKER_SETTINGS, trackerSiteUrl } from '../../lib/trackerSettings'
import { connectionUsers } from './shared'

/** The groups of Settings → Connections, in order, each holding the connections of one kind. */
export const CONNECTION_GROUPS: readonly { id: 'code' | 'tickets' | 'calendars' | 'slack' | 'health' | 'metrics'; kind: ConnectionKind }[] = [
  { id: 'code', kind: 'codeHost' },
  { id: 'tickets', kind: 'tracker' },
  { id: 'calendars', kind: 'calendar' },
  { id: 'slack', kind: 'chat' },
  { id: 'health', kind: 'health' },
  { id: 'metrics', kind: 'metrics' }
]
export type ConnectionGroupId = (typeof CONNECTION_GROUPS)[number]['id']

/** The screen of a profile that reads a connection of each kind. */
export const SCREEN_OF_KIND: Record<ConnectionKind, MessageKey> = {
  codeHost: 'settingsConnections.screen.pullRequests',
  tracker: 'settingsConnections.screen.tickets',
  chat: 'settingsConnections.screen.slack',
  health: 'settingsConnections.screen.health',
  calendar: 'settingsConnections.screen.plan',
  metrics: 'settingsConnections.screen.metrics'
}

/** One profile using a connection, and the screen that reads it. */
export interface ConnectionUse {
  profileId: string
  profileName: string
  screen: MessageKey
}

/**
 * Who uses a connection: every profile that picks it (`connectionUsers`), with the screen it is picked for, and every profile
 * whose metrics file names it (`metricUses`, from `window.hub.metrics.usage()`; an Elastic health connection can be named there too).
 */
export function connectionUses(config: WorkhubConfig, connectionId: string, metricUses: readonly MetricsConnectionUse[] = []): ConnectionUse[] {
  const out: ConnectionUse[] = []
  for (const p of connectionUsers(config, connectionId)) {
    const profileName = p.name || p.id
    for (const [kind, id] of Object.entries(p.connections) as [ConnectionKind, string][]) if (id === connectionId) out.push({ profileId: p.id, profileName, screen: SCREEN_OF_KIND[kind] })
    if ((p.planner?.calendarIds ?? []).includes(connectionId)) out.push({ profileId: p.id, profileName, screen: SCREEN_OF_KIND.calendar })
  }
  const metricsScreen = SCREEN_OF_KIND.metrics
  for (const use of metricUses) {
    if (use.connectionId !== connectionId || out.some((u) => u.profileId === use.profileId && u.screen === metricsScreen)) continue
    // A profile the config no longer has is left out: its file goes away with it.
    const profile = config.profiles.find((p) => p.id === use.profileId)
    if (profile) out.push({ profileId: profile.id, profileName: profile.name || profile.id, screen: metricsScreen })
  }
  return out
}

/** The connections of each group, in the order of `CONNECTION_GROUPS`; a group may be empty. */
export function groupConnections(connections: readonly Connection[]): { id: ConnectionGroupId; kind: ConnectionKind; connections: Connection[] }[] {
  return CONNECTION_GROUPS.map((g) => ({ ...g, connections: connections.filter((c) => c.kind === g.kind) }))
}

/** A blank connection of a kind and provider (its id is made on save). */
export function newConnection(kind: ConnectionKind, provider: string): Connection {
  return { id: '', kind, provider, settings: {} }
}

/** What stops a connection from being saved or tested, as the named fields say it; null when nothing does. */
export function connectionProblem(c: Connection, typedSecret: string, storedSecret: boolean): MessageKey | null {
  const s = c.settings
  const secret = typedSecret.trim() !== '' || storedSecret
  switch (c.kind) {
    case 'tracker':
      if (c.provider === 'jira' && !c.endpoint?.trim()) return 'trackers.missing.site'
      if (c.provider === 'jira' && !s[TRACKER_SETTINGS.email]?.trim()) return 'trackers.missing.email'
      // GitHub Issues reads through the `gh` login: no token.
      if (c.provider === 'github-issues') return null
      return secret ? null : 'trackers.missing.token'
    case 'health':
      if (!c.endpoint?.trim()) return 'health.settings.missing.url'
      if (s[HEALTH_CONNECTION_SETTINGS.auth] === 'basic' && (!s[HEALTH_CONNECTION_SETTINGS.username]?.trim() || s[HEALTH_CONNECTION_SETTINGS.username]!.includes(':'))) return 'health.settings.missing.user'
      if (!secret) return 'health.settings.missing.secret'
      if (s[HEALTH_CONNECTION_SETTINGS.tls] === 'pinned' && (s[HEALTH_CONNECTION_SETTINGS.fingerprint] ?? '').replace(/[^0-9a-fA-F]/g, '').length !== 64) return 'health.settings.missing.fingerprint'
      return null
    case 'metrics':
      return metricConnectionProblem(c, secret)
    case 'calendar':
      if (typedSecret.trim() && !looksLikeCalendarUrl(typedSecret)) return 'plan.settings.badAddress'
      return secret ? null : 'plan.settings.missingAddress'
    default:
      return null
  }
}

/** The Mixpanel data centres: the host each region's projects are read from. */
export const MIXPANEL_HOSTS = [
  { value: 'https://mixpanel.com', label: 'metrics.conn.region.us' },
  { value: 'https://eu.mixpanel.com', label: 'metrics.conn.region.eu' },
  { value: 'https://in.mixpanel.com', label: 'metrics.conn.region.in' }
] as const satisfies readonly { value: string; label: MessageKey }[]

const isWebAddress = (text: string): boolean => {
  try {
    const url = new URL(text)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname !== ''
  } catch {
    return false
  }
}

/** The Mixpanel host a connection reads: its endpoint without a trailing slash, else the default US one. */
export function mixpanelHost(c: Pick<Connection, 'endpoint'>): string {
  return c.endpoint?.trim().replace(/\/+$/, '') || findProvider('mixpanel')?.defaultEndpoint || MIXPANEL_HOSTS[0].value
}

export type MixpanelAuthMode = (typeof MIXPANEL_AUTH)[keyof typeof MIXPANEL_AUTH]

/** How a Mixpanel connection signs in: its service account (the default) or the user's own Mixpanel account. */
export function mixpanelAuthMode(c: Pick<Connection, 'kind' | 'provider' | 'settings'>): MixpanelAuthMode {
  return connectionSignsIn(c) ? MIXPANEL_AUTH.signIn : MIXPANEL_AUTH.serviceAccount
}

export type MoEngageAuthMode = (typeof MOENGAGE_AUTH)[keyof typeof MOENGAGE_AUTH]

/** How a MoEngage connection reads: its workspace id and key (the default) or the user's own MoEngage account. */
export function moengageAuthMode(c: Pick<Connection, 'kind' | 'provider' | 'settings'>): MoEngageAuthMode {
  return connectionSignsIn(c) ? MOENGAGE_AUTH.signIn : MOENGAGE_AUTH.key
}

/** The connection with another sign-in mode (Mixpanel's or MoEngage's); the other fields stay as typed, so switching back loses nothing. */
export function withMixpanelAuthMode(c: Connection, mode: MixpanelAuthMode | MoEngageAuthMode): Connection {
  return { ...c, settings: { ...c.settings, [METRIC_CONNECTION_SETTINGS.auth]: mode } }
}

/** What stops a metric source from being saved or tested: the named fields of its provider; null when nothing does. */
export function metricConnectionProblem(c: Connection, hasSecret: boolean): MessageKey | null {
  const s = c.settings
  const endpoint = c.endpoint?.trim() ?? ''
  if (c.provider === 'mixpanel') {
    const signIn = connectionSignsIn(c)
    const user = s[METRIC_CONNECTION_SETTINGS.username]?.trim() ?? ''
    if (!signIn && (!user || user.includes(':'))) return 'metrics.conn.missing.username'
    const project = s[METRIC_CONNECTION_SETTINGS.projectId]?.trim() ?? ''
    if (!project) return 'metrics.conn.missing.projectId'
    if (!/^\d+$/.test(project)) return 'metrics.conn.bad.projectId'
    if (endpoint && !isWebAddress(endpoint)) return 'metrics.conn.bad.endpoint'
    // Signing in reads through Mixpanel's own MCP server of the region, and keeps no secret of the connection.
    if (signIn) return MIXPANEL_HOSTS.some((h) => h.value === mixpanelHost(c)) ? null : 'settingsConnections.mixpanel.failed.region'
  } else if (c.provider === 'moengage') {
    // Signing in reads through MoEngage's own MCP server: no host, workspace id or key of the connection.
    if (connectionSignsIn(c)) return null
    if (!endpoint) return 'metrics.conn.missing.endpoint'
    if (!isWebAddress(endpoint)) return 'metrics.conn.bad.endpoint'
    if (!s[METRIC_CONNECTION_SETTINGS.workspaceId]?.trim()) return 'metrics.conn.missing.workspaceId'
  }
  return hasSecret ? null : 'metrics.conn.missing.secret'
}

/** The settings a metric source keeps: only those its provider reads (the others are dropped when the provider is picked). */
const METRIC_SETTINGS_OF: Record<string, readonly string[]> = {
  mixpanel: [METRIC_CONNECTION_SETTINGS.auth, METRIC_CONNECTION_SETTINGS.username, METRIC_CONNECTION_SETTINGS.projectId, METRIC_CONNECTION_SETTINGS.refreshMinutes],
  moengage: [METRIC_CONNECTION_SETTINGS.auth, METRIC_CONNECTION_SETTINGS.workspaceId, METRIC_CONNECTION_SETTINGS.refreshMinutes]
}

/**
 * A new connection never takes the id of another one: saving it would replace that connection,
 * whatever its kind, and write the new secret over its secret.
 */
export function connectionIdProblem(c: Connection, isNew: boolean, takenIds: readonly string[]): MessageKey | null {
  const id = c.id.trim()
  if (!isNew || id === '') return null
  if (takenIds.includes(id)) return 'settingsConnections.idTaken'
  // What the settings file accepts as an id, said before saving instead of by the save itself.
  return id.length <= 64 && /^[a-z0-9][a-z0-9._-]*$/.test(id) ? null : 'settingsConnections.idInvalid'
}

/**
 * The connection as stored: an id for a new one (from its name or provider), values trimmed,
 * empty name and endpoint left out, a Jira site made a URL, a calendar owner in lower case.
 */
export function connectionToSave(c: Connection, takenIds: readonly string[]): Connection {
  const id = c.id.trim() || uniqueConnectionId(c.name?.trim() || c.provider, takenIds)
  const settings: Record<string, string> = {}
  for (const [k, v] of Object.entries(c.settings)) if (k.trim() && v.trim()) settings[k.trim()] = v.trim()
  const owner = settings[CALENDAR_CONNECTION_SETTINGS.ownerEmail]
  if (c.kind === 'calendar' && owner) settings[CALENDAR_CONNECTION_SETTINGS.ownerEmail] = owner.toLowerCase()
  if (c.kind === 'tracker' && c.provider !== 'jira') delete settings[TRACKER_SETTINGS.email]
  if (c.kind === 'metrics') {
    const keep = METRIC_SETTINGS_OF[c.provider]
    if (keep) for (const k of Object.keys(settings)) if (!keep.includes(k)) delete settings[k]
    // A service account is the default, so it is not written; a sign-in has no service account user.
    if ((c.provider === 'mixpanel' || c.provider === 'moengage') && settings[METRIC_CONNECTION_SETTINGS.auth] !== MIXPANEL_AUTH.signIn) delete settings[METRIC_CONNECTION_SETTINGS.auth]
    if (c.provider === 'mixpanel' && settings[METRIC_CONNECTION_SETTINGS.auth] === MIXPANEL_AUTH.signIn) delete settings[METRIC_CONNECTION_SETTINGS.username]
  }
  let endpoint = c.endpoint?.trim()
  if (endpoint && c.kind === 'metrics') endpoint = endpoint.replace(/\/+$/, '')
  // Mixpanel's own default host is left unset, so the connection follows the default.
  if (c.kind === 'metrics' && c.provider === 'mixpanel' && endpoint === findProvider('mixpanel')?.defaultEndpoint) endpoint = undefined
  if (endpoint && c.kind === 'tracker' && c.provider === 'jira') endpoint = trackerSiteUrl(endpoint)
  if (c.kind === 'tracker' && c.provider !== 'jira') endpoint = undefined
  const out: Connection = { id, kind: c.kind, provider: c.provider, settings }
  if (c.name?.trim()) out.name = c.name.trim()
  if (endpoint) out.endpoint = endpoint
  if (c.secretRef) out.secretRef = c.secretRef
  return out
}
