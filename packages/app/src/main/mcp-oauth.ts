/**
 * Signing in to an MCP server with the user's own account (OAuth 2.1, as the MCP authorization spec
 * describes it), through the MCP SDK's client: discovery of the protected resource and of its
 * authorization server, dynamic client registration, authorization code with PKCE and `state`,
 * and token refresh. The browser comes back to a one-time server on 127.0.0.1 (a random port).
 *
 * What a sign-in keeps (the registered client, the tokens, what discovery found) lives only in
 * Workhub's encrypted secret store, as JSON under the connection's sign-in key; never in
 * config.json and never in a log or an error message.
 */
import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  mcpAuth,
  McpSignInRequiredError,
  type OAuthClientInformationMixed,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type OAuthTokens
} from '@workhub/adapters/metrics-mixpanel-mcp'
import type { SecretStore } from '@workhub/core'

/** How long Workhub waits for the browser to come back. */
export const SIGN_IN_TIMEOUT_MS = 5 * 60_000
export const CALLBACK_PATH = '/callback'

/** What the secret store keeps for one sign-in, bound to the MCP server it was made for. */
export interface StoredSignIn {
  v: 1
  server: string
  client?: OAuthClientInformationMixed
  tokens?: OAuthTokens
  discovery?: OAuthDiscoveryState
  /** When the user signed in (ms). */
  signedInAt?: number
}

export type SignInResult = { ok: true } | { ok: false; reason: 'timeout' | 'denied' | 'cancelled' | 'failed'; detail?: string }

export interface SignInStatus {
  signedIn: boolean
  signedInAt?: number
}

/** The sign-in of `text` when it was made for `server`; null otherwise (another region, nothing, unreadable). */
export function parseStoredSignIn(text: string | null, server: string): StoredSignIn | null {
  if (!text) return null
  try {
    const value = JSON.parse(text) as Partial<StoredSignIn>
    if (value?.v !== 1 || value.server !== server) return null
    return value as StoredSignIn
  } catch {
    return null
  }
}

/** What Workhub registers itself as: a public client (PKCE, no secret) that comes back to `redirectUrl`. */
export function clientMetadataFor(redirectUrl: string): OAuthClientMetadata {
  return {
    client_name: 'Workhub',
    redirect_uris: [redirectUrl],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none'
  }
}

const redirectOf = (client: OAuthClientInformationMixed | undefined): string => {
  const uris = (client as { redirect_uris?: unknown } | undefined)?.redirect_uris
  return Array.isArray(uris) && typeof uris[0] === 'string' ? uris[0] : `http://127.0.0.1${CALLBACK_PATH}`
}

/**
 * The OAuth client of background reads, backed by the secret store. It refreshes tokens (the SDK
 * calls it on a 401) but never opens a browser: when the server wants a new sign-in, or nothing is
 * stored, it throws `McpSignInRequiredError` and the read fails with "sign in again".
 */
export class StoredOAuthProvider implements OAuthClientProvider {
  private cache: StoredSignIn | null | undefined

  constructor(
    private readonly secrets: Pick<SecretStore, 'get' | 'set' | 'delete'>,
    private readonly ref: string,
    private readonly server: string
  ) {}

  private async load(): Promise<StoredSignIn | null> {
    if (this.cache === undefined) this.cache = parseStoredSignIn(await this.secrets.get(this.ref), this.server)
    return this.cache
  }

  private async update(patch: (s: StoredSignIn) => StoredSignIn | null): Promise<void> {
    const current = await this.load()
    if (!current) throw new McpSignInRequiredError()
    const next = patch(current)
    this.cache = next
    if (next) await this.secrets.set(this.ref, JSON.stringify(next))
    else await this.secrets.delete(this.ref)
  }

  get redirectUrl(): string {
    return redirectOf(this.cache?.client)
  }

  get clientMetadata(): OAuthClientMetadata {
    return clientMetadataFor(this.redirectUrl)
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    const client = (await this.load())?.client
    // No registration of a new client in the background: that is part of signing in.
    if (!client) throw new McpSignInRequiredError()
    return client
  }

  async saveClientInformation(client: OAuthClientInformationMixed): Promise<void> {
    await this.update((s) => ({ ...s, client }))
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    const tokens = (await this.load())?.tokens
    if (!tokens) throw new McpSignInRequiredError()
    return tokens
  }

  async saveTokens(tokens: OAuthTokens): Promise<void> {
    await this.update((s) => ({ ...s, tokens }))
  }

  redirectToAuthorization(): never {
    throw new McpSignInRequiredError()
  }

  saveCodeVerifier(): void {}

  codeVerifier(): never {
    throw new McpSignInRequiredError()
  }

  async discoveryState(): Promise<OAuthDiscoveryState | undefined> {
    return (await this.load())?.discovery
  }

  async saveDiscoveryState(discovery: OAuthDiscoveryState): Promise<void> {
    if (await this.load()) await this.update((s) => ({ ...s, discovery }))
  }

  /** The server refused what is stored: the tokens (a refused refresh token) or the whole client. */
  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): Promise<void> {
    if (scope === 'verifier' || !(await this.load())) return
    if (scope === 'all') return this.update(() => null)
    await this.update((s) => {
      const next = { ...s }
      if (scope === 'tokens') delete next.tokens
      if (scope === 'client') delete next.client
      if (scope === 'discovery') delete next.discovery
      return next
    })
  }
}

/** The client of one interactive sign-in: everything in memory until the sign-in succeeds. */
class InteractiveOAuthProvider implements OAuthClientProvider {
  client: OAuthClientInformationMixed | undefined
  saved: OAuthTokens | undefined
  discovery: OAuthDiscoveryState | undefined
  private verifier: string | undefined

  constructor(
    readonly redirectUrl: string,
    private readonly expectedState: string,
    private readonly open: (url: URL) => Promise<void>
  ) {}

  get clientMetadata(): OAuthClientMetadata {
    return clientMetadataFor(this.redirectUrl)
  }
  state(): string {
    return this.expectedState
  }
  clientInformation(): OAuthClientInformationMixed | undefined {
    return this.client
  }
  saveClientInformation(client: OAuthClientInformationMixed): void {
    this.client = client
  }
  tokens(): OAuthTokens | undefined {
    return this.saved
  }
  saveTokens(tokens: OAuthTokens): void {
    this.saved = tokens
  }
  redirectToAuthorization(url: URL): Promise<void> {
    return this.open(url)
  }
  saveCodeVerifier(verifier: string): void {
    this.verifier = verifier
  }
  codeVerifier(): string {
    if (!this.verifier) throw new Error('No sign-in is under way')
    return this.verifier
  }
  discoveryState(): OAuthDiscoveryState | undefined {
    return this.discovery
  }
  saveDiscoveryState(state: OAuthDiscoveryState): void {
    this.discovery = state
  }
}

const isLoopback = (url: URL): boolean => url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]'

/** Only a web page is opened: an `https:` address (or `http:` on this machine, for a stand-in server). */
export function openableAuthorizationUrl(url: URL): boolean {
  return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url))
}

const PAGE = (ok: boolean): string => {
  const line = ok
    ? 'Workhub is signed in to Mixpanel. You can close this tab. / Workhub inició sesión en Mixpanel. Ya puedes cerrar esta pestaña.'
    : 'Workhub could not sign in. Go back to Workhub and try again. / Workhub no pudo iniciar sesión. Vuelve a Workhub e inténtalo de nuevo.'
  return `<!doctype html><html><head><meta charset="utf-8"><title>Workhub</title></head><body style="font-family:system-ui,sans-serif;margin:3rem"><p>${line}</p></body></html>`
}

type Callback = { code: string } | { error: string }

/**
 * A one-time server on 127.0.0.1 (a random port) that waits for the browser to come back to
 * `/callback` with `state`. A request with another state is refused and the wait goes on; the
 * first one with the right state ends it, and every later request is refused.
 */
export async function listenForCallback(expectedState: string): Promise<{ redirectUrl: string; result: Promise<Callback>; close: () => void }> {
  let settle: (c: Callback) => void = () => undefined
  const result = new Promise<Callback>((resolve) => (settle = resolve))
  let done = false
  const reply = (res: ServerResponse, status: number, ok: boolean): void => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    res.end(PAGE(ok))
  }
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method !== 'GET' || url.pathname !== CALLBACK_PATH) return reply(res, 404, false)
    if (done) return reply(res, 410, false)
    if (url.searchParams.get('state') !== expectedState) return reply(res, 400, false)
    done = true
    const code = url.searchParams.get('code')
    const error = url.searchParams.get('error')
    if (code && !error) {
      reply(res, 200, true)
      settle({ code })
    } else {
      reply(res, 400, false)
      settle({ error: (error ?? 'no code').slice(0, 100) })
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const { port } = server.address() as AddressInfo
  return {
    redirectUrl: `http://127.0.0.1:${port}${CALLBACK_PATH}`,
    result,
    close: () => {
      server.close()
      server.closeAllConnections?.()
    }
  }
}

export interface McpOAuthDeps {
  secrets: Pick<SecretStore, 'get' | 'set' | 'delete'>
  /** Opens the authorization page in the system browser (Electron's `shell.openExternal`). */
  openExternal(url: string): Promise<void>
  /** Replaces the platform `fetch` (tests). */
  fetch?: typeof fetch
  timeoutMs?: number
  /** A fresh, unguessable `state` (tests may fix it). */
  newState?: () => string
  now?: () => number
}

/** The message of an error, on one line and short (OAuth error answers carry no token). */
const detailOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').slice(0, 300)

/** Interactive sign-ins and what is stored of them, one per secret-store key. */
export class McpOAuth {
  private readonly running = new Map<string, () => void>()

  constructor(private readonly deps: McpOAuthDeps) {}

  /** The OAuth client background reads use for `ref` on `server`. */
  backgroundProvider(ref: string, server: string): StoredOAuthProvider {
    return new StoredOAuthProvider(this.deps.secrets, ref, server)
  }

  async status(ref: string, server: string): Promise<SignInStatus> {
    const stored = parseStoredSignIn(await this.deps.secrets.get(ref), server)
    return stored?.tokens ? { signedIn: true, ...(stored.signedInAt ? { signedInAt: stored.signedInAt } : {}) } : { signedIn: false }
  }

  async signOut(ref: string): Promise<void> {
    this.cancel(ref)
    await this.deps.secrets.delete(ref)
  }

  /** Stops a sign-in that is waiting for the browser. */
  cancel(ref: string): void {
    this.running.get(ref)?.()
  }

  /**
   * Signs in to `server` in the browser and keeps the client and tokens under `ref`. A sign-in
   * already waiting for `ref` is cancelled. What was stored is replaced only when this one succeeds.
   */
  async signIn(ref: string, server: string): Promise<SignInResult> {
    this.cancel(ref)
    const state = this.deps.newState?.() ?? randomBytes(32).toString('base64url')
    const loopback = await listenForCallback(state)
    let timer: ReturnType<typeof setTimeout> | undefined
    let cancelled: (r: SignInResult) => void = () => undefined
    const stop = new Promise<SignInResult>((resolve) => (cancelled = resolve))
    const cancel = (): void => cancelled({ ok: false, reason: 'cancelled' })
    this.running.set(ref, cancel)
    try {
      // A new client is registered for every sign-in: the redirect address (its port) changes each time.
      const provider = new InteractiveOAuthProvider(loopback.redirectUrl, state, async (url) => {
        if (!openableAuthorizationUrl(url)) throw new Error('The authorization address is not a web address')
        await this.deps.openExternal(url.toString())
      })
      const fetchFn = this.deps.fetch
      const first = await Promise.race([mcpAuth(provider, { serverUrl: server, ...(fetchFn ? { fetchFn } : {}) }), stop])
      if (typeof first === 'object') return first
      if (first === 'REDIRECT') {
        const timeout = new Promise<SignInResult>((resolve) => {
          timer = setTimeout(() => resolve({ ok: false, reason: 'timeout' }), this.deps.timeoutMs ?? SIGN_IN_TIMEOUT_MS)
        })
        const back = await Promise.race([loopback.result, stop, timeout])
        if ('ok' in back) return back
        if ('error' in back) return { ok: false, reason: 'denied', detail: back.error }
        const second = await mcpAuth(provider, { serverUrl: server, authorizationCode: back.code, ...(fetchFn ? { fetchFn } : {}) })
        if (second !== 'AUTHORIZED') return { ok: false, reason: 'failed', detail: 'Mixpanel did not accept the sign-in' }
      }
      if (!provider.saved || !provider.client) return { ok: false, reason: 'failed', detail: 'Mixpanel gave no tokens' }
      const stored: StoredSignIn = { v: 1, server, client: provider.client, tokens: provider.saved, ...(provider.discovery ? { discovery: provider.discovery } : {}), signedInAt: (this.deps.now ?? Date.now)() }
      await this.deps.secrets.set(ref, JSON.stringify(stored))
      return { ok: true }
    } catch (error) {
      return { ok: false, reason: 'failed', detail: detailOf(error) }
    } finally {
      if (timer) clearTimeout(timer)
      if (this.running.get(ref) === cancel) this.running.delete(ref)
      loopback.close()
    }
  }
}
