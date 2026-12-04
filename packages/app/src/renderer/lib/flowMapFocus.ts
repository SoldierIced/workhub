/** A flow map another screen asked to open (a metrics view's button): kept until the Flow maps screen takes it. */
let pending: string | null = null

export function requestFlowMap(id: string): void {
  pending = id
}

/** The requested map id, once; null when none was asked for. */
export function takeFlowMapRequest(): string | null {
  const id = pending
  pending = null
  return id
}
