/**
 * "Sign in with Mixpanel" and "Sign in with MoEngage": a metric connection that reads as the user's
 * own account, through the vendor's hosted MCP server, for people who cannot get a service account
 * or a key. Builds the connection's provider (one MCP client per connection, reused and closed when
 * idle), runs the browser sign-in for a saved connection, and answers the Settings bridge (named
 * after Mixpanel, the first vendor; it serves both by the connection's provider).
 */
import { McpToolSession, MixpanelMcpMetricProvider, mixpanelMcpUrl } from '@workhub/adapters/metrics-mixpanel-mcp'
import { MOENGAGE_MCP_URL, MoEngageMcpMetricProvider } from '@workhub/adapters/metrics-moengage-mcp'
import { connectionSignInRef, connectionSignsIn, METRIC_CONNECTION_SETTINGS, type Connection, type WorkhubConfig } from '@workhub/core'
import type { MixpanelSignInResult, MixpanelSignInStatus } from '../shared/mixpanel-signin-api'
import type { IpcRegistrar } from './ipc-guard'
import type { McpOAuth } from './mcp-oauth'
import type { BuiltMetricProvider } from './metrics-service'

/** The MCP server a signed-in connection reads from: Mixpanel's of its region, MoEngage's one; null when there is none. */
export function signInServer(connection: Pick<Connection, 'provider' | 'endpoint'>): string | null {
  if (connection.provider === 'mixpanel') return mixpanelMcpUrl(connection.endpoint)
  if (connection.provider === 'moengage') return MOENGAGE_MCP_URL
  return null
}

export interface MixpanelSignInDeps {
  oauth: McpOAuth
  config: () => Promise<WorkhubConfig> | WorkhubConfig
  /** Replaces the platform `fetch` of the MCP client (tests). */
  fetch?: typeof fetch
}

export class MixpanelSignIn {
  private deps: MixpanelSignInDeps | undefined
  private readonly sessions = new Map<string, { server: string; session: McpToolSession }>()

  constructor(deps?: MixpanelSignInDeps) {
    this.deps = deps
  }

  /** Set once by the main process, before the first metric read. */
  configure(deps: MixpanelSignInDeps): void {
    this.deps = deps
  }

  /** The provider of a connection in sign-in mode; `incomplete` names what is missing. `interactive`: its calls go before the background reads. */
  provider(connection: Connection, options: { interactive?: boolean } = {}): BuiltMetricProvider {
    if (!connectionSignsIn(connection)) return { missing: 'unsupported' }
    // Before the main process configured it (never in the app; a test or a stand-alone build): nothing to sign in with.
    if (!this.deps) return { missing: 'incomplete', detail: 'sign-in' }
    const server = signInServer(connection)
    if (!server) return { missing: 'incomplete', detail: 'region' }
    if (!connection.id) return { missing: 'incomplete', detail: 'sign-in' }
    const caller = (vendor: string) => {
      const session = this.session(connection.id, server, vendor)
      return options.interactive ? session.urgent() : session
    }
    if (connection.provider === 'moengage') return { provider: new MoEngageMcpMetricProvider({ caller: caller('MoEngage') }) }
    const projectId = (connection.settings[METRIC_CONNECTION_SETTINGS.projectId] ?? '').trim()
    if (!/^\d{1,20}$/.test(projectId)) return { missing: 'incomplete', detail: 'project' }
    return { provider: new MixpanelMcpMetricProvider({ caller: caller('Mixpanel'), projectId }) }
  }

  private session(connectionId: string, server: string, vendor: string): McpToolSession {
    const known = this.sessions.get(connectionId)
    if (known?.server === server) return known.session
    if (known) void known.session.close()
    const deps = this.deps!
    const session = new McpToolSession({ serverUrl: server, authProvider: deps.oauth.backgroundProvider(connectionSignInRef(connectionId), server), vendor, ...(deps.fetch ? { fetch: deps.fetch } : {}) })
    this.sessions.set(connectionId, { server, session })
    return session
  }

  /** Closes the connection's MCP client: the next read starts one with what is stored now. */
  private async forget(connectionId: string): Promise<void> {
    const known = this.sessions.get(connectionId)
    this.sessions.delete(connectionId)
    await known?.session.close()
  }

  private async saved(connectionId: string): Promise<{ connection: Connection; server: string } | MixpanelSignInResult> {
    if (!this.deps) return { ok: false, reason: 'failed', detail: 'Sign-in is not available' }
    const connection = (await this.deps.config()).connections.find((c) => c.id === connectionId)
    if (!connection) return { ok: false, reason: 'noConnection' }
    if (!connectionSignsIn(connection)) return { ok: false, reason: 'notSignInMode' }
    const server = signInServer(connection)
    if (!server) return { ok: false, reason: 'region' }
    return { connection, server }
  }

  /** Signs a saved connection in, in the browser. The server is the one of the saved region: the renderer never names it. */
  async start(connectionId: string): Promise<MixpanelSignInResult> {
    const target = await this.saved(connectionId)
    if ('ok' in target) return target
    const result = await this.deps!.oauth.signIn(connectionSignInRef(connectionId), target.server)
    if (result.ok) await this.forget(connectionId)
    return result
  }

  cancel(connectionId: string): void {
    this.deps?.oauth.cancel(connectionSignInRef(connectionId))
  }

  async signOut(connectionId: string): Promise<void> {
    if (!this.deps) return
    await this.forget(connectionId)
    await this.deps.oauth.signOut(connectionSignInRef(connectionId))
  }

  async status(connectionId: string): Promise<MixpanelSignInStatus> {
    const target = await this.saved(connectionId)
    if ('ok' in target) return { signedIn: false }
    return this.deps!.oauth.status(connectionSignInRef(connectionId), target.server)
  }
}

/** The one the main process configures and `metrics-providers.ts` builds providers with. */
export const mixpanelSignIn = new MixpanelSignIn()

const idOf = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 && value.length <= 64 && /^[a-z0-9][a-z0-9._-]*$/.test(value) ? value : null)

/** The Settings bridge (`window.hub.mixpanelSignIn`); every argument is checked before the service sees it. */
export function registerMixpanelSignInIpc(ipc: IpcRegistrar, service: Pick<MixpanelSignIn, 'start' | 'cancel' | 'signOut' | 'status'>): void {
  ipc.handle('mixpanelSignIn:start', async (_e, connectionId: unknown): Promise<MixpanelSignInResult> => {
    const id = idOf(connectionId)
    return id ? service.start(id) : { ok: false, reason: 'noConnection' }
  })
  ipc.handle('mixpanelSignIn:cancel', async (_e, connectionId: unknown): Promise<void> => {
    const id = idOf(connectionId)
    if (id) service.cancel(id)
  })
  ipc.handle('mixpanelSignIn:signOut', async (_e, connectionId: unknown): Promise<void> => {
    const id = idOf(connectionId)
    if (id) await service.signOut(id)
  })
  ipc.handle('mixpanelSignIn:status', async (_e, connectionId: unknown): Promise<MixpanelSignInStatus> => {
    const id = idOf(connectionId)
    return id ? service.status(id) : { signedIn: false }
  })
}
