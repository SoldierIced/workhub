// What the phone does with the page of a session's stored conversation it reads when a chat opens
// (`remote:history`). The phone also holds what it received live while it was connected; the page
// decides whether those messages are replaced, kept or partly dropped.
import type { SessionView } from '../shared/api'
import type { RemoteHistoryPage } from '../shared/remote-api'

/**
 * Whether the desktop can read this session's conversation back: its agent stores conversations
 * (`capabilities.history`) and the session has an agent session id to find this one by. An agent
 * that does not (the demo agent, a custom ACP agent) only has what the chat received live.
 */
export function desktopStoresConversation(view: Pick<SessionView, 'capabilities' | 'agentSessionId'> | undefined): boolean {
  return view?.capabilities?.history === true && typeof view.agentSessionId === 'string' && view.agentSessionId.length > 0
}

/**
 * - `load`: the stored messages replace what the chat shows.
 * - `keep`: the desktop stores nothing for this agent, so an empty page says nothing about the
 *   conversation: the messages the phone received live stay (they are all there is).
 * - `dropStale`: the desktop stores the conversation and it is empty (a new conversation): what
 *   the chat showed before the question goes; a message sent since stays.
 */
export type BacklogStep = 'load' | 'keep' | 'dropStale'

export function backlogStep(page: Pick<RemoteHistoryPage, 'messages'>, view: Pick<SessionView, 'capabilities' | 'agentSessionId'> | undefined): BacklogStep {
  if (page.messages.length > 0) return 'load'
  return desktopStoresConversation(view) ? 'dropStale' : 'keep'
}
