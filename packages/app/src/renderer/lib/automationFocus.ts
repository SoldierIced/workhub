/**
 * An automation another screen asked to open in its editor (the command palette): kept until the
 * Automations screen, with its list read, takes it.
 */
let pending: string | null = null
const listeners = new Set<(id: string) => boolean>()

/** Asks for an automation's editor: a screen on view that knows it opens it at once, else it waits for the screen. */
export function requestAutomation(id: string): void {
  pending = id
  for (const l of listeners) if (pending && l(pending)) pending = null
}

/** The waiting request (tests). */
export const pendingAutomation = (): string | null => pending

/**
 * The Automations screen listens while it has its list: `open` returns true when it knows the
 * automation and opened its editor. A request that came before the list did is taken here.
 */
export function onAutomationRequest(open: (id: string) => boolean): () => void {
  if (pending && open(pending)) pending = null
  listeners.add(open)
  return () => void listeners.delete(open)
}
