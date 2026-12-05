/**
 * "Reveal item": makes a chat item visible, whether or not it is rendered. The default scrolls to
 * its element when it exists; a chat list that renders only part of its items replaces it with a
 * function that first renders the part holding the item (`setRevealItem`).
 */
export type RevealItem = (sessionId: string, itemId: number) => void

/** The element a chat item renders into (`data-chat-item` on its wrapper in the chat list). */
export function chatItemElement(root: ParentNode, itemId: number): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-chat-item="${itemId}"]`)
}

/** The default: scroll to the item's element in that session's chat log, when it is rendered (item ids repeat across sessions). */
export const scrollToItem: RevealItem = (sessionId, itemId) => {
  const log = document.querySelector(`[data-chat-log="${CSS.escape(sessionId)}"]`)
  if (log) chatItemElement(log, itemId)?.scrollIntoView({ block: 'center' })
}

let reveal: RevealItem = scrollToItem

/** Replaces the hook (returns a function that puts the previous one back). */
export function setRevealItem(fn: RevealItem): () => void {
  const previous = reveal
  reveal = fn
  return () => {
    if (reveal === fn) reveal = previous
  }
}

export function revealItem(sessionId: string, itemId: number): void {
  reveal(sessionId, itemId)
}

/** What a find request searches: the text, and the match to make current (an item and its occurrence, or the item's text when its id changed, as in a reopened session's replay). */
export interface FindSearch {
  query: string
  itemId?: number
  occurrence?: number
  /** The item's whole text, to find it again when its id is not in the chat (a stopped session reopened replays its history under new ids). */
  itemText?: string
}

/** A find request: the session (by id, or by its identity once reopened under a new id) and what to search, if anything. */
export interface FindRequest {
  sessionId: string
  identity?: string
  search?: FindSearch
  at: number
}

/** A request no chat on screen took yet (the session is opening, or reopening): its chat takes it once it shows. */
let pendingFind: FindRequest | null = null
/** A reopened session can take a while to start and replay its history. */
const PENDING_FIND_MS = 60_000

const findListeners = new Set<(sessionId: string, search?: FindSearch) => boolean>()

/**
 * Opens a session's find bar: the menu's Find (⌘F), the session bar's search button, or a message
 * picked in the command palette (with the text to search and the match to show). When no chat on
 * screen takes it (the session is still opening), it waits for that session's chat.
 */
export function requestFind(sessionId: string, search?: FindSearch, identity?: string): void {
  let taken = false
  for (const l of findListeners) taken = l(sessionId, search) || taken
  pendingFind = taken ? null : { sessionId, at: Date.now(), ...(identity ? { identity } : {}), ...(search ? { search } : {}) }
}

/** A chat on screen listens; it returns true when the request was its own and it opened. */
export function onFindRequest(cb: (sessionId: string, search?: FindSearch) => boolean | void): () => void {
  const listener = (sessionId: string, search?: FindSearch) => cb(sessionId, search) === true
  findListeners.add(listener)
  return () => findListeners.delete(listener)
}

/** The waiting request for this session (by its id or identity), once; null when there is none or it is too old. */
export function takeFindRequest(sessionId: string, identity: string | undefined, now = Date.now()): FindRequest | null {
  const r = pendingFind
  if (!r) return null
  if (now - r.at > PENDING_FIND_MS) {
    pendingFind = null
    return null
  }
  if (r.sessionId !== sessionId && !(identity && r.identity === identity)) return null
  pendingFind = null
  return r
}
