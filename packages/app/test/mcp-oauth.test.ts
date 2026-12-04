import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { McpToolSession } from '@workhub/adapters/metrics-mixpanel-mcp'
import { MetricConnectionError } from '@workhub/core'
import { McpOAuth, openableAuthorizationUrl, parseStoredSignIn, type StoredSignIn } from '../src/main/mcp-oauth'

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
  async has(ref: string) {
    return this.map.has(ref)
  }
}

const REF = 'connection/acme-analytics/sign-in'
const STATE = 'state-1234567890'
const b64url = (buf: Buffer): string => buf.toString('base64url')

/**
 * A stand-in OAuth authorization server and MCP server on 127.0.0.1: protected resource and
 * authorization server metadata, dynamic registration, the token endpoint (PKCE checked) and an
 * MCP endpoint that wants `valid` as its bearer token.
 */
async function fakeServers() {
  const s = {
    url: '',
    registered: [] as { client_id: string; redirect_uris: string[] }[],
    codes: new Map<string, { challenge: string; redirect: string; client: string }>(),
    tokenRequests: [] as URLSearchParams[],
    valid: 'access-1',
    refreshOk: true,
    mcpCalls: 0
  }
  const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    res.end(JSON.stringify(body))
  }
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
      if (path.startsWith('/.well-known/oauth-protected-resource')) return send(res, 200, { resource: `${s.url}/mcp`, authorization_servers: [s.url] })
      if (path === '/.well-known/oauth-authorization-server')
        return send(res, 200, {
          issuer: s.url,
          authorization_endpoint: `${s.url}/authorize`,
          token_endpoint: `${s.url}/token`,
          registration_endpoint: `${s.url}/register`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none']
        })
      if (path === '/register') {
        const meta = JSON.parse(body) as { redirect_uris: string[] }
        const client = { ...meta, client_id: `client-${s.registered.length + 1}` }
        s.registered.push(client)
        return send(res, 201, client)
      }
      if (path === '/token') {
        const form = new URLSearchParams(body)
        s.tokenRequests.push(form)
        if (form.get('grant_type') === 'authorization_code') {
          const code = s.codes.get(form.get('code') ?? '')
          const verifier = form.get('code_verifier') ?? ''
          if (!code || code.redirect !== form.get('redirect_uri') || code.client !== form.get('client_id') || b64url(createHash('sha256').update(verifier).digest()) !== code.challenge) return send(res, 400, { error: 'invalid_grant' })
          s.codes.delete(form.get('code') ?? '')
          return send(res, 200, { access_token: 'access-1', refresh_token: 'refresh-1', token_type: 'Bearer', expires_in: 3600 })
        }
        if (form.get('grant_type') === 'refresh_token') {
          if (!s.refreshOk || form.get('refresh_token') !== 'refresh-1') return send(res, 400, { error: 'invalid_grant', error_description: 'refresh token revoked' })
          return send(res, 200, { access_token: 'access-2', refresh_token: 'refresh-2', token_type: 'Bearer', expires_in: 3600 })
        }
        return send(res, 400, { error: 'unsupported_grant_type' })
      }
      if (path === '/mcp') {
        if (req.method !== 'POST') return send(res, 405, {})
        if (req.headers['authorization'] !== `Bearer ${s.valid}`) return send(res, 401, { error: 'invalid_token' }, { 'WWW-Authenticate': `Bearer resource_metadata="${s.url}/.well-known/oauth-protected-resource/mcp"` })
        const msg = JSON.parse(body) as { id?: number; method: string }
        if (msg.method === 'initialize') return send(res, 200, { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stand-in', version: '1' } } })
        if (msg.id === undefined) {
          res.writeHead(202)
          return res.end()
        }
        s.mcpCalls++
        return send(res, 200, { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: '{"projects":[]}' }] } })
      }
      send(res, 404, {})
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  s.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const close = () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections()
      server.close(() => resolve())
    })
  return { s, close }
}

/** A browser that "approves" the authorization page: it records the page and goes back to the redirect with `code` and the state it is told to use. */
function fakeBrowser(s: Awaited<ReturnType<typeof fakeServers>>['s'], act: (url: URL, back: (params: Record<string, string>) => Promise<number>) => Promise<void> | void) {
  const opened: URL[] = []
  const openExternal = async (raw: string) => {
    const url = new URL(raw)
    opened.push(url)
    const back = async (params: Record<string, string>) => {
      const target = new URL(url.searchParams.get('redirect_uri')!)
      for (const [k, v] of Object.entries(params)) target.searchParams.set(k, v)
      return (await fetch(target)).status
    }
    // The page answers after the opener returns, as a real browser does.
    setTimeout(() => void act(url, back), 5)
  }
  const approve = (url: URL) => {
    s.codes.set('code-1', { challenge: url.searchParams.get('code_challenge')!, redirect: url.searchParams.get('redirect_uri')!, client: url.searchParams.get('client_id')! })
    return 'code-1'
  }
  return { opened, openExternal, approve }
}

describe('McpOAuth sign-in', () => {
  let close: (() => Promise<void>) | undefined
  afterEach(async () => {
    await close?.()
    close = undefined
  })

  it('discovers, registers, signs in with PKCE and state, and keeps the tokens only in the secret store', async () => {
    const { s, close: stop } = await fakeServers()
    close = stop
    const secrets = new MemorySecrets()
    const browser = fakeBrowser(s, async (url, back) => {
      expect(await back({ code: browser.approve(url), state: url.searchParams.get('state')! })).toBe(200)
    })
    const oauth = new McpOAuth({ secrets, openExternal: browser.openExternal, newState: () => STATE, now: () => 1_700_000_000_000 })
    const result = await oauth.signIn(REF, `${s.url}/mcp`)
    expect(result).toEqual({ ok: true })

    const page = browser.opened[0]!
    expect(`${page.origin}${page.pathname}`).toBe(`${s.url}/authorize`)
    expect(page.searchParams.get('response_type')).toBe('code')
    expect(page.searchParams.get('code_challenge_method')).toBe('S256')
    expect(page.searchParams.get('state')).toBe(STATE)
    expect(page.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)
    expect(s.registered[0]!.redirect_uris).toEqual([page.searchParams.get('redirect_uri')])
    expect(s.tokenRequests.map((f) => f.get('grant_type'))).toEqual(['authorization_code'])

    expect([...secrets.map.keys()]).toEqual([REF])
    const stored = JSON.parse(secrets.map.get(REF)!) as StoredSignIn
    expect(stored).toMatchObject({ v: 1, server: `${s.url}/mcp`, signedInAt: 1_700_000_000_000, client: { client_id: 'client-1' }, tokens: { access_token: 'access-1', refresh_token: 'refresh-1' } })
    expect(await oauth.status(REF, `${s.url}/mcp`)).toEqual({ signedIn: true, signedInAt: 1_700_000_000_000 })
    // Another region's server does not see this sign-in.
    expect(await oauth.status(REF, 'https://mcp-eu.mixpanel.com/mcp')).toEqual({ signedIn: false })
  })

  it('refuses a callback with another state and keeps waiting for the right one', async () => {
    const { s, close: stop } = await fakeServers()
    close = stop
    const secrets = new MemorySecrets()
    const statuses: number[] = []
    const browser = fakeBrowser(s, async (url, back) => {
      const code = browser.approve(url)
      statuses.push(await back({ code, state: 'forged-state' }))
      statuses.push(await back({ code, state: url.searchParams.get('state')! }))
      // Single use: the server is gone or refuses once the sign-in ended.
      statuses.push(await back({ code, state: url.searchParams.get('state')! }).catch(() => 0))
    })
    const oauth = new McpOAuth({ secrets, openExternal: browser.openExternal, newState: () => STATE })
    expect(await oauth.signIn(REF, `${s.url}/mcp`)).toEqual({ ok: true })
    await new Promise((r) => setTimeout(r, 50))
    expect(statuses[0]).toBe(400)
    expect(statuses[1]).toBe(200)
    expect([0, 410]).toContain(statuses[2])
  })

  it('times out when the browser never comes back, and stores nothing', async () => {
    const { s, close: stop } = await fakeServers()
    close = stop
    const secrets = new MemorySecrets()
    let redirect = ''
    const browser = fakeBrowser(s, (url) => {
      redirect = url.searchParams.get('redirect_uri')!
    })
    const oauth = new McpOAuth({ secrets, openExternal: browser.openExternal, timeoutMs: 100 })
    expect(await oauth.signIn(REF, `${s.url}/mcp`)).toEqual({ ok: false, reason: 'timeout' })
    expect(secrets.map.size).toBe(0)
    // The one-time server is closed.
    await expect(fetch(`${redirect}?code=x&state=y`)).rejects.toThrow()
  })

  it('reports a refused authorization and a cancelled sign-in', async () => {
    const { s, close: stop } = await fakeServers()
    close = stop
    const secrets = new MemorySecrets()
    const denied = fakeBrowser(s, async (url, back) => void (await back({ error: 'access_denied', state: url.searchParams.get('state')! })))
    expect(await new McpOAuth({ secrets, openExternal: denied.openExternal }).signIn(REF, `${s.url}/mcp`)).toEqual({ ok: false, reason: 'denied', detail: 'access_denied' })

    const idle = fakeBrowser(s, () => undefined)
    const oauth = new McpOAuth({ secrets, openExternal: idle.openExternal })
    const waiting = oauth.signIn(REF, `${s.url}/mcp`)
    await new Promise((r) => setTimeout(r, 50))
    oauth.cancel(REF)
    expect(await waiting).toEqual({ ok: false, reason: 'cancelled' })
    expect(secrets.map.size).toBe(0)
  })

  it('keeps an earlier sign-in when a new one fails', async () => {
    const { s, close: stop } = await fakeServers()
    close = stop
    const secrets = new MemorySecrets()
    const good = fakeBrowser(s, async (url, back) => void (await back({ code: good.approve(url), state: url.searchParams.get('state')! })))
    expect(await new McpOAuth({ secrets, openExternal: good.openExternal }).signIn(REF, `${s.url}/mcp`)).toEqual({ ok: true })
    const before = secrets.map.get(REF)
    const bad = fakeBrowser(s, () => undefined)
    expect((await new McpOAuth({ secrets, openExternal: bad.openExternal, timeoutMs: 50 }).signIn(REF, `${s.url}/mcp`)).ok).toBe(false)
    expect(secrets.map.get(REF)).toBe(before)
  })
})

describe('McpOAuth background reads', () => {
  let close: (() => Promise<void>) | undefined
  afterEach(async () => {
    await close?.()
    close = undefined
  })

  async function signedIn() {
    const { s, close: stop } = await fakeServers()
    close = stop
    const secrets = new MemorySecrets()
    const browser = fakeBrowser(s, async (url, back) => void (await back({ code: browser.approve(url), state: url.searchParams.get('state')! })))
    const oauth = new McpOAuth({ secrets, openExternal: browser.openExternal })
    expect(await oauth.signIn(REF, `${s.url}/mcp`)).toEqual({ ok: true })
    const session = new McpToolSession({ serverUrl: `${s.url}/mcp`, authProvider: oauth.backgroundProvider(REF, `${s.url}/mcp`), vendor: 'Mixpanel' })
    return { s, secrets, oauth, session }
  }

  it('reads with the stored token', async () => {
    const { s, session } = await signedIn()
    expect(await session.call('Get-Projects', {})).toEqual({ isError: false, text: '{"projects":[]}' })
    expect(s.mcpCalls).toBe(1)
    await session.close()
  })

  it('refreshes an expired token and stores the new ones', async () => {
    const { s, secrets, session } = await signedIn()
    s.valid = 'access-2'
    expect((await session.call('Get-Projects', {})).isError).toBe(false)
    expect(s.tokenRequests.map((f) => f.get('grant_type'))).toEqual(['authorization_code', 'refresh_token'])
    expect(JSON.parse(secrets.map.get(REF)!).tokens).toMatchObject({ access_token: 'access-2', refresh_token: 'refresh-2' })
    await session.close()
  })

  it('says "sign in again" (auth) and forgets the tokens when the refresh token is refused', async () => {
    const { s, secrets, oauth, session } = await signedIn()
    s.valid = 'access-2'
    s.refreshOk = false
    const error = await session.call('Get-Projects', {}).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MetricConnectionError)
    expect((error as MetricConnectionError).reason).toBe('auth')
    expect((error as Error).message).not.toMatch(/access-1|refresh-1/)
    expect(JSON.parse(secrets.map.get(REF)!).tokens).toBeUndefined()
    expect(await oauth.status(REF, `${s.url}/mcp`)).toEqual({ signedIn: false })
    // No new client is registered in the background.
    expect(s.registered).toHaveLength(1)
    await session.close()
  })

  it('signs out by removing the stored sign-in', async () => {
    const { s, secrets, oauth } = await signedIn()
    await oauth.signOut(REF)
    expect(secrets.map.size).toBe(0)
    expect(await oauth.status(REF, `${s.url}/mcp`)).toEqual({ signedIn: false })
  })
})

describe('helpers', () => {
  it('only opens web addresses', () => {
    expect(openableAuthorizationUrl(new URL('https://mixpanel.com/oauth/authorize'))).toBe(true)
    expect(openableAuthorizationUrl(new URL('http://127.0.0.1:1234/authorize'))).toBe(true)
    expect(openableAuthorizationUrl(new URL('http://example.com/authorize'))).toBe(false)
    expect(openableAuthorizationUrl(new URL('file:///etc/passwd'))).toBe(false)
  })

  it('reads a stored sign-in only for the server it was made for', () => {
    const text = JSON.stringify({ v: 1, server: 'https://mcp.mixpanel.com/mcp', tokens: { access_token: 'a', token_type: 'Bearer' } })
    expect(parseStoredSignIn(text, 'https://mcp.mixpanel.com/mcp')?.tokens?.access_token).toBe('a')
    expect(parseStoredSignIn(text, 'https://mcp-eu.mixpanel.com/mcp')).toBeNull()
    expect(parseStoredSignIn('not json', 'https://mcp.mixpanel.com/mcp')).toBeNull()
    expect(parseStoredSignIn(null, 'https://mcp.mixpanel.com/mcp')).toBeNull()
  })
})
