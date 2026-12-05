// A changed file picked in a session's changes sheet: the Changes screen opens on its diff. The
// route names only the session, so the file waits here until that screen takes it (once).
import type { RemoteChangedFile } from '../shared/remote-changes-api'

const pending = new Map<string, RemoteChangedFile>()

export function handOffChangedFile(sessionId: string, file: RemoteChangedFile): void {
  pending.set(sessionId, file)
}

export function takeChangedFile(sessionId: string): RemoteChangedFile | null {
  const file = pending.get(sessionId) ?? null
  pending.delete(sessionId)
  return file
}

/** The file waiting for the Changes screen, left in place (a render may run twice; the screen takes it once mounted). */
export function peekChangedFile(sessionId: string): RemoteChangedFile | null {
  return pending.get(sessionId) ?? null
}
