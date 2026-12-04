/**
 * Builds the provider of a metric source from its connection: Mixpanel and MoEngage sign in with a
 * user name and the connection's secret (HTTP Basic), and an Elastic health connection lends its
 * client (same URL, credential and TLS policy) to count documents. A Mixpanel connection in
 * "Sign in with Mixpanel" mode reads through Mixpanel's MCP server as the user who signed in
 * (`mixpanel-signin.ts`; its tokens are in the secret store, not in `secret`); a MoEngage connection
 * in "Sign in with MoEngage" mode the same way, through MoEngage's MCP server.
 */
import { ElasticCountMetricProvider } from '@workhub/adapters/metrics-elastic'
import { MixpanelMetricProvider } from '@workhub/adapters/metrics-mixpanel'
import { MoEngageMetricProvider } from '@workhub/adapters/metrics-moengage'
import { createElasticTransport, type TlsPolicy } from '@workhub/adapters/health-elastic'
import type { HttpClient } from '@workhub/adapters/http'
import { connectionSignsIn, findProvider, METRIC_CONNECTION_SETTINGS, type Connection } from '@workhub/core'
import { buildElasticClient } from './health-service'
import type { BuiltMetricProvider } from './metrics-service'
import { mixpanelSignIn } from './mixpanel-signin'

/** An `https://` address (or `http://` on this machine, for a stand-in server), without credentials in it. */
export function metricEndpoint(raw: string | undefined): string | null {
  const text = raw?.trim()
  if (!text) return null
  try {
    const url = new URL(text)
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null
    if (url.username || url.password) return null
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return null
  }
}

/** The provider of a saved or typed connection; `incomplete` names the field that is missing. */
export function buildMetricProvider(connection: Connection, secret: string | null, httpFor: (tls: TlsPolicy) => HttpClient = createElasticTransport, options: { interactive?: boolean } = {}): BuiltMetricProvider {
  const setting = (key: string): string => (connection.settings[key] ?? '').trim()
  if (connection.provider === 'mixpanel') {
    // Signed in with the user's own Mixpanel account: read through Mixpanel's MCP server (no service account, no secret).
    if (connectionSignsIn(connection)) return mixpanelSignIn.provider(connection, options)
    const baseUrl = metricEndpoint(connection.endpoint?.trim() || findProvider('mixpanel')?.defaultEndpoint)
    if (!baseUrl) return { missing: 'incomplete', detail: 'url' }
    const username = setting(METRIC_CONNECTION_SETTINGS.username)
    const projectId = setting(METRIC_CONNECTION_SETTINGS.projectId)
    if (!username) return { missing: 'incomplete', detail: 'user' }
    if (!/^\d{1,20}$/.test(projectId)) return { missing: 'incomplete', detail: 'project' }
    if (!secret) return { missing: 'incomplete', detail: 'secret' }
    return { provider: new MixpanelMetricProvider({ baseUrl, username, secret, projectId }) }
  }
  if (connection.provider === 'moengage') {
    // Signed in with the user's own MoEngage account: read through MoEngage's MCP server (no key).
    if (connectionSignsIn(connection)) return mixpanelSignIn.provider(connection, options)
    const baseUrl = metricEndpoint(connection.endpoint)
    if (!baseUrl) return { missing: 'incomplete', detail: 'url' }
    const workspaceId = setting(METRIC_CONNECTION_SETTINGS.workspaceId)
    if (!workspaceId) return { missing: 'incomplete', detail: 'workspace' }
    if (!secret) return { missing: 'incomplete', detail: 'secret' }
    return { provider: new MoEngageMetricProvider({ baseUrl, workspaceId, secret }) }
  }
  if (connection.provider === 'elastic-apm') {
    const built = buildElasticClient(connection, secret, httpFor)
    return 'client' in built ? { provider: new ElasticCountMetricProvider({ client: built.client }) } : built
  }
  return { missing: 'unsupported' }
}
