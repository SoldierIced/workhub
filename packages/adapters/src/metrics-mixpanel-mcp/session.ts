import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { OAuthError, ServerError } from '@modelcontextprotocol/sdk/server/auth/errors.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import { MetricConnectionError, MetricRateLimitError, MetricResponseError } from '@workhub/core'
import { safeText } from '../shared/metric-http'

import type { McpToolAnswer } from '../shared/mcp-answer'

export type { McpToolAnswer } from '../shared/mcp-answer'

/** Calls one tool of an MCP server. Throws the errors of the `MetricProvider` port. */
export interface McpToolCaller {
  call(name: string, args: Record<string, unknown>): Promise<McpToolAnswer>
  /** The names of the server's tools (its `tools/list`), when the caller can ask for them. */
  listTools?(): Promise<string[]>
}

/**
 * Thrown by an `OAuthClientProvider` that cannot open a browser (a background read) when the
 * server wants a new sign-in: no tokens, or the refresh token was refused.
 */
/** What a read says when the vendor wants a new sign-in. */
export const mcpSignInMessage = (vendor: string): string => `Not signed in to ${vendor}, or the sign-in expired: open Settings, Connections, the ${vendor} connection and press "Sign in…"`

export class McpSignInRequiredError extends Error {
  constructor(message = mcpSignInMessage('Mixpanel')) {
    super(message)
    this.name = 'McpSignInRequiredError'
  }
}

/** A tool call waits this long (a Mixpanel query can take a while); the client closes after this long unused. */
export const MCP_CALL_TIMEOUT_MS = 60_000
export const MCP_IDLE_CLOSE_MS = 60_000

export interface McpToolSessionOptions {
  /** The MCP server, e.g. `https://mcp.mixpanel.com/mcp`. */
  serverUrl: string
  /** Gives the bearer token and refreshes it; never opens a browser here. */
  authProvider: OAuthClientProvider
  /** The name used in messages ("Mixpanel"). */
  vendor: string
  /** Replaces the platform `fetch` (tests). */
  fetch?: typeof fetch
  timeoutMs?: number
  idleMs?: number
}

const host = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/**
 * One MCP client for one connection, kept while it is used and closed after `idleMs` without a
 * call. Calls run one at a time: a token refresh is never raced by a second one with the same
 * refresh token (a rotated token would be refused and the sign-in lost). A call the user is
 * waiting for (`urgent()`) goes before the background reads still waiting, never in the middle of one.
 */
export class McpToolSession implements McpToolCaller {
  private client: Promise<Client> | undefined
  /** Calls waiting for their turn: the urgent ones first, each lane in the order asked. */
  private readonly pending: { urgent: boolean; start: () => void }[] = []
  private busy = false
  private idle: ReturnType<typeof setTimeout> | undefined
  /** Set when a request of the current call could not reach the server (a refresh that failed on the network is not a refused sign-in). */
  private networkFailed = false
  private readonly timeoutMs: number
  private readonly idleMs: number

  constructor(private readonly options: McpToolSessionOptions) {
    this.timeoutMs = options.timeoutMs ?? MCP_CALL_TIMEOUT_MS
    this.idleMs = options.idleMs ?? MCP_IDLE_CLOSE_MS
  }

  call(name: string, args: Record<string, unknown>): Promise<McpToolAnswer> {
    return this.turn(() => this.run(name, args, true), false)
  }

  /** The server's tool names (`tools/list`, every page up to 10), in the same queue as the calls. */
  listTools(): Promise<string[]> {
    return this.turn(() => this.listing(), false)
  }

  private urgentCaller: McpToolCaller | undefined

  /** The same session for a read the user is waiting for: its calls go before the background ones still waiting. One object per session. */
  urgent(): McpToolCaller {
    this.urgentCaller ??= {
      call: (name, args) => this.turn(() => this.run(name, args, true), true),
      listTools: () => this.turn(() => this.listing(), true)
    }
    return this.urgentCaller
  }

  /** Runs `job` when the calls before it in its lane (and every urgent one) are done. */
  private turn<T>(job: () => Promise<T>, urgent: boolean): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        job()
          .then(resolve, reject)
          .finally(() => {
            this.busy = false
            this.next()
          })
      }
      const at = urgent ? this.pending.findIndex((p) => !p.urgent) : -1
      if (at < 0) this.pending.push({ urgent, start })
      else this.pending.splice(at, 0, { urgent, start })
      this.next()
    })
  }

  private next(): void {
    if (this.busy) return
    const first = this.pending.shift()
    if (!first) return
    this.busy = true
    first.start()
  }

  private async listing(): Promise<string[]> {
    if (this.idle) clearTimeout(this.idle)
    this.idle = undefined
    this.networkFailed = false
    try {
      const client = await this.connect()
      const names: string[] = []
      let cursor: string | undefined
      for (let page = 0; page < 10; page++) {
        const answer = await client.listTools(cursor ? { cursor } : undefined, { timeout: this.timeoutMs })
        for (const tool of answer.tools ?? []) if (typeof tool?.name === 'string') names.push(tool.name)
        cursor = typeof answer.nextCursor === 'string' && answer.nextCursor ? answer.nextCursor : undefined
        if (!cursor) break
      }
      this.idle = setTimeout(() => void this.close(), this.idleMs)
      this.idle.unref?.()
      return names
    } catch (error) {
      await this.close()
      throw await this.mapped(error)
    }
  }

  /** Closes the client now (the connection changed or was removed). */
  async close(): Promise<void> {
    if (this.idle) clearTimeout(this.idle)
    this.idle = undefined
    const client = this.client
    this.client = undefined
    if (client) await client.then((c) => c.close()).catch(() => undefined)
  }

  private async run(name: string, args: Record<string, unknown>, retry: boolean): Promise<McpToolAnswer> {
    if (this.idle) clearTimeout(this.idle)
    this.idle = undefined
    this.networkFailed = false
    try {
      const client = await this.connect()
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: this.timeoutMs })
      this.idle = setTimeout(() => void this.close(), this.idleMs)
      this.idle.unref?.()
      const content = Array.isArray(result.content) ? result.content : []
      const text = content
        .map((c) => (c && typeof c === 'object' && (c as { type?: unknown }).type === 'text' ? String((c as { text?: unknown }).text ?? '') : ''))
        .join('')
      return { isError: result.isError === true, text }
    } catch (error) {
      await this.close()
      // The server forgot the MCP session (it expired): start a new one once.
      if (retry && error instanceof StreamableHTTPError && error.code === 404) return this.run(name, args, false)
      throw await this.mapped(error)
    }
  }

  private connect(): Promise<Client> {
    if (!this.client) {
      const transport = new StreamableHTTPClientTransport(new URL(this.options.serverUrl), { authProvider: this.options.authProvider, fetch: this.tracked() })
      const client = new Client({ name: 'workhub', version: '2' }, { capabilities: {} })
      this.client = client.connect(transport, { timeout: this.timeoutMs }).then(() => client)
      this.client.catch(() => undefined)
    }
    return this.client
  }

  /** `fetch` that remembers a request that never got an answer. */
  private tracked(): typeof fetch {
    const base = this.options.fetch ?? fetch
    return (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      try {
        return await base(input, init)
      } catch (error) {
        this.networkFailed = true
        throw error
      }
    }) as typeof fetch
  }

  /** The port's error for what the SDK threw; the tokens never appear in a message. */
  private async mapped(error: unknown): Promise<Error> {
    const vendor = this.options.vendor
    const tokens = await (async () => this.options.authProvider.tokens())().catch(() => undefined)
    const hide = [tokens?.access_token, tokens?.refresh_token].filter((t): t is string => typeof t === 'string')
    const unreachable = (): MetricConnectionError => new MetricConnectionError(`Could not reach ${host(this.options.serverUrl)}`, 'unreachable')
    if (error instanceof McpSignInRequiredError || error instanceof UnauthorizedError) return this.networkFailed ? unreachable() : new MetricConnectionError(mcpSignInMessage(vendor), 'auth')
    if (error instanceof ServerError) return new MetricConnectionError(`${vendor} could not refresh the sign-in now`, 'unreachable')
    if (error instanceof OAuthError) return new MetricConnectionError(`${vendor} refused the sign-in (${safeText(error.errorCode, hide, 60)}): sign in again`, 'auth')
    if (error instanceof StreamableHTTPError) {
      const status = error.code ?? 0
      if (status === 401 || status === 403) return new MetricConnectionError(`${vendor} refused the sign-in (HTTP ${status}): sign in again`, 'auth')
      if (status === 429) return new MetricRateLimitError(`${vendor} asked to slow down (HTTP 429)`)
      if (status >= 500) return new MetricConnectionError(`${vendor} answered HTTP ${status}`, 'unreachable')
      return new MetricResponseError(`${vendor} answered: ${safeText(error.message, hide)}`)
    }
    if (error instanceof McpError) {
      if (error.code === ErrorCode.RequestTimeout) return new MetricConnectionError(`${vendor} did not answer in ${Math.round(this.timeoutMs / 1000)} s`, 'unreachable')
      if (error.code === ErrorCode.ConnectionClosed) return unreachable()
      return new MetricResponseError(`${vendor} answered: ${safeText(error.message, hide)}`)
    }
    if (this.networkFailed) return unreachable()
    if (error instanceof MetricConnectionError || error instanceof MetricResponseError) return error
    return new MetricResponseError(`${vendor} answered: ${safeText(error instanceof Error ? error.message : String(error), hide)}`)
  }
}
