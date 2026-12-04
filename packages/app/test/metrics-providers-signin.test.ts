import { afterEach, describe, expect, it } from 'vitest'
import { MixpanelMetricProvider } from '@workhub/adapters/metrics-mixpanel'
import { MixpanelMcpMetricProvider } from '@workhub/adapters/metrics-mixpanel-mcp'
import { MoEngageMetricProvider } from '@workhub/adapters/metrics-moengage'
import { MoEngageMcpMetricProvider } from '@workhub/adapters/metrics-moengage-mcp'
import { connectionSignInRef, emptyConfig, MetricConnectionError, type Connection } from '@workhub/core'
import { McpOAuth } from '../src/main/mcp-oauth'
import { buildMetricProvider } from '../src/main/metrics-providers'
import { mixpanelSignIn, signInServer } from '../src/main/mixpanel-signin'

class MemorySecrets {
  readonly map = new Map<string, string>()
  async get(ref: string) {
    return this.map.get(ref) ?? null
  }
  async set(ref: string, value: string) {
    this.map.set(ref, value)
  }
  async delete(ref: string) {
    this.map.delete(ref)
  }
}

const signIn: Connection = { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', settings: { auth: 'signIn', projectId: '1234567' } }
const serviceAccount: Connection = { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', settings: { username: 'reader.abc.mp-service-account', projectId: '1234567' } }

/** Configures the app's sign-in service over an in-memory secret store and a `fetch` that must never be called. */
function configure() {
  const secrets = new MemorySecrets()
  const requests: string[] = []
  const fetch = (async (input: Parameters<typeof globalThis.fetch>[0]) => {
    requests.push(String(input))
    throw new TypeError('no network in tests')
  }) as typeof globalThis.fetch
  mixpanelSignIn.configure({ oauth: new McpOAuth({ secrets, openExternal: async () => undefined, fetch }), config: () => ({ ...emptyConfig(), connections: [signIn] }), fetch })
  return { secrets, requests }
}

describe('buildMetricProvider for "Sign in with Mixpanel"', () => {
  afterEach(async () => {
    await mixpanelSignIn.signOut('acme-analytics')
  })

  it('builds the MCP provider for a connection in sign-in mode, with no secret of its own', () => {
    configure()
    const built = buildMetricProvider(signIn, null)
    expect('provider' in built && built.provider).toBeInstanceOf(MixpanelMcpMetricProvider)
    // The service account path is unchanged.
    const svc = buildMetricProvider(serviceAccount, 'secret')
    expect('provider' in svc && svc.provider).toBeInstanceOf(MixpanelMetricProvider)
    expect(buildMetricProvider(serviceAccount, null)).toEqual({ missing: 'incomplete', detail: 'secret' })
  })

  it('says what is missing: the project id, a region with a sign-in', () => {
    configure()
    expect(buildMetricProvider({ ...signIn, settings: { auth: 'signIn' } }, null)).toEqual({ missing: 'incomplete', detail: 'project' })
    expect(buildMetricProvider({ ...signIn, endpoint: 'https://proxy.example.com' }, null)).toEqual({ missing: 'incomplete', detail: 'region' })
  })

  it('a connection never signed in fails its test and its reads with a clear sign-in message, without asking Mixpanel', async () => {
    const { secrets, requests } = configure()
    expect(await secrets.get(connectionSignInRef('acme-analytics'))).toBeNull()
    const built = buildMetricProvider(signIn, null)
    if (!('provider' in built)) throw new Error('no provider')
    const test = await built.provider.test()
    expect(test.ok).toBe(false)
    expect(!test.ok && test.error).toMatch(/Not signed in to Mixpanel, or the sign-in expired/)
    const read = await built.provider.days({ type: 'mixpanel.event', event: 'Checkout Completed', count: 'total' }, '2026-12-01', '2026-12-02').catch((e: unknown) => e)
    expect(read).toBeInstanceOf(MetricConnectionError)
    expect((read as MetricConnectionError).reason).toBe('auth')
    expect((read as Error).message).toMatch(/press "Sign in…"/)
    expect(requests).toEqual([])
  })
})

describe('buildMetricProvider for "Sign in with MoEngage"', () => {
  const moengage: Connection = { id: 'acme-campaigns', kind: 'metrics', provider: 'moengage', settings: { auth: 'signIn' } }
  afterEach(async () => {
    await mixpanelSignIn.signOut('acme-campaigns')
  })

  it('builds the MoEngage MCP provider with no key, host or workspace, and keeps the key path', async () => {
    const { requests } = configure()
    const built = buildMetricProvider(moengage, null)
    expect('provider' in built && built.provider).toBeInstanceOf(MoEngageMcpMetricProvider)
    const keyed = buildMetricProvider({ ...moengage, endpoint: 'https://api-01.example.test', settings: { workspaceId: 'ws' } }, 'key')
    expect('provider' in keyed && keyed.provider).toBeInstanceOf(MoEngageMetricProvider)
    if (!('provider' in built)) throw new Error('no provider')
    const read = (await built.provider.campaigns!(undefined, 1).catch((e: unknown) => e)) as MetricConnectionError
    expect(read).toBeInstanceOf(MetricConnectionError)
    expect(read.reason).toBe('auth')
    expect(read.message).toMatch(/Not signed in to MoEngage/)
    expect(requests).toEqual([])
  })

  it('signs in against MoEngage’s one MCP server, whatever the connection’s host', () => {
    expect(signInServer({ provider: 'moengage', endpoint: 'https://api-02.example.test' })).toBe('https://mcp.moengage.com')
    expect(signInServer({ provider: 'mixpanel', endpoint: 'https://eu.mixpanel.com' })).toBe('https://mcp-eu.mixpanel.com/mcp')
    expect(signInServer({ provider: 'elastic-apm' })).toBeNull()
  })
})
