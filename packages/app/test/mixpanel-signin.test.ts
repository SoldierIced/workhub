import { describe, expect, it } from 'vitest'
import { MixpanelMcpMetricProvider } from '@workhub/adapters/metrics-mixpanel-mcp'
import { MoEngageMcpMetricProvider } from '@workhub/adapters/metrics-moengage-mcp'
import { emptyConfig, type Connection, type WorkhubConfig } from '@workhub/core'
import type { McpOAuth } from '../src/main/mcp-oauth'
import { MixpanelSignIn, registerMixpanelSignInIpc } from '../src/main/mixpanel-signin'

const signInConnection = (extra: Partial<Connection> = {}): Connection => ({ id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', settings: { auth: 'signIn', projectId: '1234567' }, ...extra })

function fakeOAuth() {
  const calls: string[] = []
  const oauth = {
    backgroundProvider: () => ({}) as never,
    signIn: async (ref: string, server: string) => {
      calls.push(`signIn ${ref} ${server}`)
      return { ok: true as const }
    },
    signOut: async (ref: string) => void calls.push(`signOut ${ref}`),
    cancel: (ref: string) => void calls.push(`cancel ${ref}`),
    status: async (ref: string, server: string) => {
      calls.push(`status ${ref} ${server}`)
      return { signedIn: true, signedInAt: 5 }
    }
  }
  return { calls, oauth: oauth as unknown as McpOAuth }
}

const configWith = (...connections: Connection[]): WorkhubConfig => ({ ...emptyConfig(), connections })

describe('MixpanelSignIn.provider', () => {
  it('builds the MCP provider of a connection in sign-in mode, and says what is missing otherwise', () => {
    const { oauth } = fakeOAuth()
    const service = new MixpanelSignIn({ oauth, config: () => configWith() })
    expect((service.provider(signInConnection()) as { provider: unknown }).provider).toBeInstanceOf(MixpanelMcpMetricProvider)
    expect(service.provider(signInConnection({ endpoint: 'https://eu.mixpanel.com' }))).toHaveProperty('provider')
    expect(service.provider(signInConnection({ endpoint: 'https://proxy.example.com' }))).toEqual({ missing: 'incomplete', detail: 'region' })
    expect(service.provider(signInConnection({ settings: { auth: 'signIn', projectId: 'abc' } }))).toEqual({ missing: 'incomplete', detail: 'project' })
    expect(service.provider(signInConnection({ settings: { username: 'svc', projectId: '1234567' } }))).toEqual({ missing: 'unsupported' })
  })

  it('says the sign-in is missing until the main process configures it', () => {
    expect(new MixpanelSignIn().provider(signInConnection())).toEqual({ missing: 'incomplete', detail: 'sign-in' })
  })
})

describe('MixpanelSignIn sign-in', () => {
  it('signs in a saved connection against the MCP server of its saved region', async () => {
    const { oauth, calls } = fakeOAuth()
    const service = new MixpanelSignIn({ oauth, config: () => configWith(signInConnection({ endpoint: 'https://eu.mixpanel.com' })) })
    expect(await service.start('acme-analytics')).toEqual({ ok: true })
    expect(calls).toEqual(['signIn connection/acme-analytics/sign-in https://mcp-eu.mixpanel.com/mcp'])
    expect(await service.status('acme-analytics')).toEqual({ signedIn: true, signedInAt: 5 })
  })

  it('refuses an unknown connection, a service-account one and a region without a server', async () => {
    const { oauth, calls } = fakeOAuth()
    const service = new MixpanelSignIn({
      oauth,
      config: () => configWith(signInConnection({ id: 'proxy', endpoint: 'https://proxy.example.com' }), signInConnection({ id: 'svc', settings: { username: 'svc', projectId: '1234567' } }))
    })
    expect(await service.start('missing')).toEqual({ ok: false, reason: 'noConnection' })
    expect(await service.start('svc')).toEqual({ ok: false, reason: 'notSignInMode' })
    expect(await service.start('proxy')).toEqual({ ok: false, reason: 'region' })
    expect(await service.status('svc')).toEqual({ signedIn: false })
    expect(calls).toEqual([])
  })

  it('answers the bridge only with a valid connection id', async () => {
    const { oauth, calls } = fakeOAuth()
    const service = new MixpanelSignIn({ oauth, config: () => configWith(signInConnection()) })
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    registerMixpanelSignInIpc({ handle: (channel, fn) => void handlers.set(channel, (...args) => fn({} as never, ...args)), on: () => undefined }, service)
    expect([...handlers.keys()].sort()).toEqual(['mixpanelSignIn:cancel', 'mixpanelSignIn:signOut', 'mixpanelSignIn:start', 'mixpanelSignIn:status'])
    expect(await handlers.get('mixpanelSignIn:start')!({ id: 'x' })).toEqual({ ok: false, reason: 'noConnection' })
    expect(await handlers.get('mixpanelSignIn:status')!('../etc')).toEqual({ signedIn: false })
    expect(await handlers.get('mixpanelSignIn:start')!('acme-analytics')).toEqual({ ok: true })
    await handlers.get('mixpanelSignIn:cancel')!('acme-analytics')
    await handlers.get('mixpanelSignIn:signOut')!('acme-analytics')
    expect(calls).toEqual(['signIn connection/acme-analytics/sign-in https://mcp.mixpanel.com/mcp', 'cancel connection/acme-analytics/sign-in', 'signOut connection/acme-analytics/sign-in'])
  })
})

describe('the same sign-in for a MoEngage connection', () => {
  const moengage = (extra: Partial<Connection> = {}): Connection => ({ id: 'acme-campaigns', kind: 'metrics', provider: 'moengage', settings: { auth: 'signIn' }, ...extra })

  it('signs in against MoEngage’s MCP server and builds its provider; a keyed connection is not in sign-in mode', async () => {
    const { oauth, calls } = fakeOAuth()
    const service = new MixpanelSignIn({ oauth, config: () => configWith(moengage(), moengage({ id: 'keyed', settings: { workspaceId: 'ws' } })) })
    expect((service.provider(moengage()) as { provider: unknown }).provider).toBeInstanceOf(MoEngageMcpMetricProvider)
    expect(await service.start('acme-campaigns')).toEqual({ ok: true })
    expect(calls).toEqual(['signIn connection/acme-campaigns/sign-in https://mcp.moengage.com'])
    expect(await service.start('keyed')).toEqual({ ok: false, reason: 'notSignInMode' })
  })
})
