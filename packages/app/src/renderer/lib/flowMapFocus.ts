/**
 * A flow map another screen asked to open (a metrics view's button, the command palette): kept
 * until the Flow maps screen takes it. `environmentId` is the environment the map measures itself
 * on, whose tab the screen switches to first.
 */
export interface FlowMapRequest {
  id: string
  environmentId?: string
}

let pending: FlowMapRequest | null = null
const listeners = new Set<(request: FlowMapRequest) => boolean | void>()

/** Asks for a map; a Flow maps screen on view that takes it opens it at once, else it waits for the screen. */
export function requestFlowMap(id: string, environmentId?: string): void {
  const request: FlowMapRequest = { id, ...(environmentId ? { environmentId } : {}) }
  pending = request
  for (const l of listeners) if (l(request) === true) pending = null
}

/** The requested map id, once; null when none was asked for. */
export function takeFlowMapRequest(): string | null {
  const id = pending?.id ?? null
  pending = null
  return id
}

/** The environment of the waiting request, without taking it (the screen picks that tab before its maps mount). */
export function pendingFlowMapEnvironment(): string | null {
  return pending?.environmentId ?? null
}

/** A mounted screen listens; it returns true when it opened the map (the request is then gone). */
export function onFlowMapRequest(cb: (request: FlowMapRequest) => boolean | void): () => void {
  listeners.add(cb)
  return () => void listeners.delete(cb)
}
