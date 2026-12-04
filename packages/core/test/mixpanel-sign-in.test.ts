import { describe, expect, it } from 'vitest'
import { ConfigurationService, connectionSignInRef, connectionSignsIn, emptyConfig, validateConfig, type Connection } from '../src'
import { MemoryConfigStore, MemorySecrets } from './fixtures'

const signIn: Connection = { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', settings: { auth: 'signIn', projectId: '1234567' } }
const serviceAccount: Connection = { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', settings: { username: 'reader.abc.mp-service-account', projectId: '1234567' } }

describe('a Mixpanel connection signed in with the user’s own account', () => {
  it('is told apart from a service account one', () => {
    expect(connectionSignsIn(signIn)).toBe(true)
    expect(connectionSignsIn(serviceAccount)).toBe(false)
    expect(connectionSignsIn({ ...signIn, provider: 'moengage' })).toBe(true)
    expect(connectionSignsIn({ ...signIn, provider: 'elastic-apm' })).toBe(false)
    expect(connectionSignInRef('acme-analytics')).toBe('connection/acme-analytics/sign-in')
  })

  it('needs no secret of its own; a service account still does', () => {
    expect(validateConfig({ ...emptyConfig(), connections: [signIn] }).filter((i) => i.path.endsWith('secretRef'))).toEqual([])
    expect(validateConfig({ ...emptyConfig(), connections: [serviceAccount] }).map((i) => i.path)).toContain('connections.acme-analytics.secretRef')
  })

  it('takes its sign-in with it when deleted, and drops it when switched back to a service account', async () => {
    const secrets = new MemorySecrets()
    const svc = new ConfigurationService(new MemoryConfigStore(), secrets)
    expect((await svc.saveConnection(signIn)).ok).toBe(true)
    await secrets.set(connectionSignInRef('acme-analytics'), '{"v":1}')
    expect((await svc.saveConnection(signIn)).ok).toBe(true)
    expect(await secrets.has(connectionSignInRef('acme-analytics'))).toBe(true)
    expect((await svc.saveConnection(serviceAccount, { action: 'set', value: 'secret' })).ok).toBe(true)
    expect(await secrets.has(connectionSignInRef('acme-analytics'))).toBe(false)

    expect((await svc.saveConnection(signIn)).ok).toBe(true)
    await secrets.set(connectionSignInRef('acme-analytics'), '{"v":1}')
    expect((await svc.deleteConnection('acme-analytics')).ok).toBe(true)
    expect(await secrets.has(connectionSignInRef('acme-analytics'))).toBe(false)
  })
})

describe('a MoEngage connection signed in with the user’s own account', () => {
  it('needs neither a key nor an API host', () => {
    const moengage: Connection = { id: 'acme-campaigns', kind: 'metrics', provider: 'moengage', settings: { auth: 'signIn' } }
    expect(validateConfig({ ...emptyConfig(), connections: [moengage] }).filter((i) => i.path.startsWith('connections.'))).toEqual([])
    const keyed: Connection = { ...moengage, settings: { workspaceId: 'ws' } }
    expect(validateConfig({ ...emptyConfig(), connections: [keyed] }).map((i) => i.path)).toEqual(expect.arrayContaining(['connections.acme-campaigns.endpoint', 'connections.acme-campaigns.secretRef']))
  })
})
