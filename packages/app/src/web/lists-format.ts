// How the lists word what the planner stores in English: the criticality levels the profile
// names ("High", "Medium"...) and a day as a short date. Pure, so the tests need no screen.
import type { MessageKey } from '../renderer/i18n/translate'

/** The words of the starting levels (Settings → Plan → Inbox → "Start from four levels"), in the phone's language. */
const LEVEL_KEY: Record<string, MessageKey> = {
  critical: 'web.criticality.critical',
  high: 'web.criticality.high',
  medium: 'web.criticality.medium',
  low: 'web.criticality.low'
}

/**
 * The key that words a criticality, or null when the name is the person's own ("P1", "Blocker"):
 * a name they chose is shown as they wrote it.
 */
export function criticalityKey(name: string): MessageKey | null {
  return LEVEL_KEY[name.trim().toLowerCase()] ?? null
}
