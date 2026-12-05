// Discarding is the one swipe that is easy to do by mistake, so it waits: the row leaves the list
// at once, a bar offers "Undo" for a few seconds, and only then is the action sent to the computer.
// One action waits at a time; starting another sends the first right away.

/** How long "Undo" is offered. */
export const UNDO_MS = 5000

export interface Deferred {
  /** What the action is about (an item id): the list hides it while it waits. */
  id: string
  /** What the bar says ("Discarded «Title»"). */
  label: string
  run: () => void
}

export interface DeferredActions {
  push(action: Deferred): void
  /** Takes the waiting action back; false when none waits. */
  undo(): boolean
  /** Sends the waiting action now (leaving the screen, or another action started). */
  flush(): void
  current(): Pick<Deferred, 'id' | 'label'> | null
  subscribe(listener: () => void): () => void
}

export interface Timers {
  set(fn: () => void, ms: number): unknown
  clear(handle: unknown): void
}

const REAL_TIMERS: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) }

export function createDeferredActions(delayMs = UNDO_MS, timers: Timers = REAL_TIMERS): DeferredActions {
  let waiting: { action: Deferred; handle: unknown } | null = null
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((l) => l())
  const send = () => {
    const w = waiting
    if (!w) return
    waiting = null
    timers.clear(w.handle)
    emit()
    w.action.run()
  }
  return {
    push(action) {
      send()
      waiting = { action, handle: timers.set(send, delayMs) }
      emit()
    },
    undo() {
      const w = waiting
      if (!w) return false
      timers.clear(w.handle)
      waiting = null
      emit()
      return true
    },
    flush: send,
    current: () => (waiting ? { id: waiting.action.id, label: waiting.action.label } : null),
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    }
  }
}
