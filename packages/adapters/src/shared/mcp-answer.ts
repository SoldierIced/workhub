import { MetricConnectionError, MetricRateLimitError, MetricResponseError } from '@workhub/core'
import { isRecord, safeText } from './metric-http'

/** What one MCP tool answered: its text content (joined) and whether the tool said it failed. */
export interface McpToolAnswer {
  isError: boolean
  text: string
}

/** A tool that said it failed, as the `MetricProvider` port's error. */
export function mcpToolError(text: string, vendor: string): Error {
  const line = safeText(text, [])
  if (/\b429\b|rate.?limit|too many requests/i.test(text)) return new MetricRateLimitError(`${vendor} asked to slow down: ${line}`)
  if (/\b401\b|\bunauthori[sz]ed\b|\bnot authenticated\b|\binvalid.?token\b/i.test(text)) return new MetricConnectionError(`${vendor} refused the sign-in: ${line}`, 'auth')
  if (/\b403\b|\bforbidden\b|\bpermission\b|\bnot have access\b/i.test(text)) return new MetricConnectionError(`Your ${vendor} user cannot read this: ${line}`, 'auth')
  return new MetricResponseError(`${vendor} answered: ${line}`)
}

/** How many `{` (or `[`) of an answer are tried as the start of its JSON. */
const JSON_STARTS_TRIED = 50

/**
 * The JSON of a tool's text answer. A server may put a notice in plain text before (or after) the
 * JSON (the answer is untrusted data, and so on): the JSON is then the object (or, with `arrays`,
 * the list) that starts at one of the first `{` and ends at the last `}`.
 */
export function mcpJson(answer: McpToolAnswer, vendor: string, options: { arrays?: boolean } = {}): unknown {
  if (answer.isError) throw mcpToolError(answer.text, vendor)
  const text = answer.text
  try {
    return JSON.parse(text)
  } catch {
    // Not JSON as a whole: look for the object inside.
  }
  const pairs: [string, string][] = options.arrays ? [['{', '}'], ['[', ']']] : [['{', '}']]
  for (const [open, close] of pairs) {
    const end = text.lastIndexOf(close)
    for (let start = text.indexOf(open), tried = 0; start >= 0 && start < end && tried < JSON_STARTS_TRIED; start = text.indexOf(open, start + 1), tried++) {
      try {
        const value: unknown = JSON.parse(text.slice(start, end + 1))
        if (isRecord(value) || (open === '[' && Array.isArray(value))) return value
      } catch {
        // Not the start of the JSON: try the next one.
      }
    }
  }
  throw new MetricResponseError(`${vendor} did not answer with JSON: ${safeText(text, [], 120)}`)
}
