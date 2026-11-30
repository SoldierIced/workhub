/** The parts of a key event the terminal key rules read. */
export interface TerminalKey {
  type: string
  key: string
  shiftKey: boolean
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  isComposing: boolean
}

/**
 * What a key in an agent's terminal sends instead of xterm's own bytes, or null to let xterm handle
 * it. xterm sends Shift+Return as a plain Return, which an agent's terminal UI reads as "send";
 * this sends it as Alt+Return (ESC, CR), which Claude Code, Codex and other terminal UIs read as a
 * new line. `send` is the text for keydown only: keypress and keyup of the same key send nothing.
 */
export function agentTerminalKey(e: TerminalKey): { send: string | null } | null {
  if (e.key !== 'Enter' || !e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return null
  return { send: e.type === 'keydown' ? '\x1b\r' : null }
}
