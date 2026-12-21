import { PROMPT_NOT_RECEIVED } from '@workhub/core'
import { PROMPT_WITHDRAWN } from '../shared/api'

/** What the phone's own connection answers before anything leaves it (`remote-client.ts`). */
const NEVER_LEFT = ['offline', 'revoked', 'too large to send to the desktop']

/**
 * Whether a failed prompt surely never reached the agent. A prompt is answered when its turn ends, so
 * a connection lost while the agent works fails it too although the agent has the message: that says
 * nothing, and offering the text again there would send it twice.
 */
export function promptNeverSent(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return NEVER_LEFT.includes(message) || message.includes(PROMPT_NOT_RECEIVED) || message.includes(PROMPT_WITHDRAWN)
}
