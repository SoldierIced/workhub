import { MetricConnectionError, MetricRateLimitError, MetricResponseError } from '@workhub/core'

/** One request may take this long, and an answer may be this large (a metric answer is a few kilobytes). */
export const METRIC_TIMEOUT_MS = 20_000
export const METRIC_MAX_BYTES = 5 * 1024 * 1024

export interface MetricHttpOptions {
  /** Replaces the platform `fetch` (tests). */
  fetch?: typeof fetch
  timeoutMs?: number
  maxBytes?: number
}

export interface MetricRequest {
  /** The name used in messages ("Mixpanel"). */
  vendor: string
  method: 'GET' | 'POST'
  url: string
  headers: Record<string, string>
  body?: string
  /** Every value that must never appear in a message (the secret, the Authorization header). */
  hide: string[]
}

/** `Basic base64(user:secret)`. */
export const basicAuth = (user: string, secret: string): string => `Basic ${Buffer.from(`${user}:${secret}`).toString('base64')}`

/** Seconds or an HTTP date, as milliseconds; undefined when absent or unreadable. */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | undefined {
  const text = value?.trim()
  if (!text) return undefined
  if (/^\d+(\.\d+)?$/.test(text)) return Math.round(Number(text) * 1000)
  const at = Date.parse(text)
  return Number.isNaN(at) ? undefined : Math.max(0, at - now)
}

/** A short piece of a vendor message, with any hidden value removed. */
export function safeText(text: string, hide: readonly string[], limit = 200): string {
  let out = text
  for (const h of hide) if (h.length >= 3) out = out.split(h).join('***')
  const line = out.split(/\s+/).filter(Boolean).join(' ')
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line
}

class TooLarge extends Error {}

async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined)
    throw new TooLarge()
  }
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined)
      throw new TooLarge()
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

/**
 * One JSON request to a metric source. Maps the answer to the errors of the `MetricProvider` port:
 * 401/403 `auth`, 429 rate limit, network, timeout and 5xx `unreachable`, anything that does not fit
 * a `MetricResponseError`. No message carries the secret or the Authorization header.
 */
export async function metricRequest(req: MetricRequest, options: MetricHttpOptions = {}): Promise<unknown> {
  const timeoutMs = options.timeoutMs ?? METRIC_TIMEOUT_MS
  const maxBytes = options.maxBytes ?? METRIC_MAX_BYTES
  const doFetch = options.fetch ?? fetch
  const host = (() => {
    try {
      return new URL(req.url).host
    } catch {
      return req.vendor
    }
  })()
  let status: number
  let retryAfter: string | null
  let text: string
  try {
    const response = await doFetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' })
    status = response.status
    retryAfter = response.headers.get('retry-after')
    // An error body is not needed except for a short vendor message; the cap applies to both.
    text = await readCapped(response, maxBytes)
  } catch (error) {
    if (error instanceof TooLarge) throw new MetricResponseError(`${req.vendor} answered with more than ${Math.round(maxBytes / (1024 * 1024))} MB`)
    const name = error instanceof Error ? error.name : ''
    if (name === 'TimeoutError' || name === 'AbortError') throw new MetricConnectionError(`${req.vendor} did not answer in ${Math.round(timeoutMs / 1000)} s`, 'unreachable')
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : undefined
    const code = String((cause as { code?: string } | undefined)?.code ?? (error as { code?: string } | undefined)?.code ?? '')
    throw new MetricConnectionError(`Could not reach ${host}${code ? ` (${code})` : ''}`, 'unreachable')
  }
  if (status === 401 || status === 403) throw new MetricConnectionError(`${req.vendor} refused the credentials (HTTP ${status})`, 'auth')
  if (status === 429) throw new MetricRateLimitError(`${req.vendor} asked to slow down (HTTP 429)`, parseRetryAfter(retryAfter))
  if (status >= 500) throw new MetricConnectionError(`${req.vendor} answered HTTP ${status}`, 'unreachable')
  let parsed: unknown
  try {
    parsed = text ? JSON.parse(text) : undefined
  } catch {
    parsed = undefined
  }
  if (status < 200 || status >= 300) {
    const detail = vendorMessage(parsed)
    throw new MetricResponseError(`${req.vendor} answered HTTP ${status}${detail ? `: ${safeText(detail, req.hide)}` : ''}`)
  }
  if (parsed === undefined || parsed === null || typeof parsed !== 'object') throw new MetricResponseError(`${req.vendor} did not answer with JSON`)
  return parsed
}

/** The short message of a vendor error body (`error`, `message`, `detail` or `title`, as text). */
function vendorMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  const o = body as Record<string, unknown>
  for (const key of ['error', 'message', 'detail', 'title']) {
    const v = o[key]
    if (typeof v === 'string' && v) return v
    if (v && typeof v === 'object') {
      const inner = (v as Record<string, unknown>)['message']
      if (typeof inner === 'string' && inner) return inner
    }
  }
  return undefined
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * `url` without the slashes it ends with. A loop rather than `/\/+$/`, whose backtracking is
 * quadratic on a long run of slashes in an address the user typed or a server sent.
 */
export function trimTrailingSlashes(url: string): string {
  let end = url.length
  while (end > 0 && url.charCodeAt(end - 1) === 47) end--
  return url.slice(0, end)
}
