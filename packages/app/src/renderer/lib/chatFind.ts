/**
 * Find in conversation: the matcher works on the session's items (not on the DOM), so it still
 * finds text in a part of the list that is not rendered. Pure; the find bar (`ChatFind.tsx`)
 * turns a match into a scroll and a highlight.
 */
import type { ChatItem } from '../store'

/** One occurrence: the item it is in and its ordinal among that item's occurrences. */
export interface ChatMatch {
  itemId: number
  occurrence: number
}

/** What a find searches in an item: the text the chat shows as such (not collapsed thinking or tool output). */
export function itemSearchText(item: ChatItem): string {
  switch (item.kind) {
    case 'user':
    case 'agent':
    case 'error':
      return item.text
    case 'tool':
      return item.title
    case 'permission':
      return item.title
    default:
      return ''
  }
}

/** Every case-insensitive occurrence of `query` in the items, in chat order. An empty query matches nothing. */
export function findMatches(items: readonly ChatItem[], query: string): ChatMatch[] {
  const needle = query.toLowerCase()
  if (!needle) return []
  const found: ChatMatch[] = []
  for (const item of items) {
    const hay = itemSearchText(item).toLowerCase()
    if (!hay) continue
    let occurrence = 0
    // Occurrences do not overlap: "aa" in "aaaa" is two, as the highlight draws them.
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) found.push({ itemId: item.id, occurrence: occurrence++ })
  }
  return found
}

/** The match after (1) or before (-1) `index`, wrapping around; -1 when there is no match. */
export function stepMatch(index: number, count: number, step: 1 | -1): number {
  if (count <= 0) return -1
  if (index < 0 || index >= count) return step === 1 ? 0 : count - 1
  return (index + step + count) % count
}

/**
 * The index of the match a find request asked for: the one in that item (by id, then by the item's
 * text when the id is gone, as in a reopened session's replay) at that occurrence; -1 when it is
 * not there (yet: a replay may still be arriving).
 */
export function targetMatch(items: readonly ChatItem[], matches: readonly ChatMatch[], target: { itemId?: number; occurrence?: number; itemText?: string }): number {
  const occurrence = target.occurrence ?? 0
  const at = (itemId: number) => {
    const ofItem = matches.filter((m) => m.itemId === itemId)
    if (!ofItem.length) return -1
    return matches.indexOf(ofItem[Math.min(occurrence, ofItem.length - 1)]!)
  }
  if (target.itemId !== undefined && items.some((i) => i.id === target.itemId)) {
    const found = at(target.itemId)
    if (found >= 0) return found
  }
  if (target.itemText !== undefined) {
    // The latest item with that text: a prompt sent twice is most likely the recent one.
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i]!
      if (itemSearchText(item) === target.itemText) {
        const found = at(item.id)
        if (found >= 0) return found
      }
    }
  }
  return -1
}
