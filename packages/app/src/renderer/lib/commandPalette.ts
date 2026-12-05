/**
 * The command palette's list: screens, sessions, actions, Settings, the messages of the open
 * sessions and what the screens hold (pull requests, tickets, flow maps, Plan, automations, past
 * sessions), found by their names in both languages and by a few plain words, ranked across kinds.
 */
import { foldText } from '../screens/settings/settings-index'

export type PaletteKind =
  | 'screen'
  | 'action'
  | 'setting'
  | 'session'
  | 'pullRequest'
  | 'ticket'
  | 'flowMap'
  | 'planItem'
  | 'milestone'
  | 'automation'
  | 'pastSession'
  | 'prompt'
  | 'reply'

/** Every kind, in the order a tie between kinds is broken (the first wins). */
export const PALETTE_KINDS: readonly PaletteKind[] = ['screen', 'action', 'setting', 'session', 'pullRequest', 'ticket', 'flowMap', 'planItem', 'milestone', 'automation', 'pastSession', 'prompt', 'reply']

/** At most this many results of one kind once something is typed: one kind never pushes the others out. */
export const KIND_LIMIT: Readonly<Record<PaletteKind, number>> = {
  screen: 20,
  action: 10,
  setting: 8,
  session: 8,
  pullRequest: 6,
  ticket: 6,
  flowMap: 6,
  planItem: 6,
  milestone: 6,
  automation: 6,
  pastSession: 6,
  prompt: 6,
  reply: 4
}

export interface PaletteItem {
  id: string
  kind: PaletteKind
  label: string
  /** What else finds the item and is shown beside it (a folder, a state, where a setting is). */
  detail?: string
  /**
   * Names that find the item without being shown: its name in the other language, its id, a key or
   * number. They rank just below the same match on the label.
   */
  terms?: readonly string[]
  /** Plain words about the item ("alerts", "métricas", "pr"): below its names, so a thing named so ranks above one only about it. */
  keywords?: readonly string[]
  /** A message's text: matched only as text inside it (never fuzzy), and the row shows the line that matched. */
  body?: string
  /** Listed only once something is typed. */
  searchOnly?: boolean
  /** Within the same match and kind, a small push up (a Settings section above one of its rows). */
  boost?: number
}

interface Folded {
  label: string
  terms: string[]
  keywords: string[]
  detail: string
  body: string | null
}
const folded = new WeakMap<PaletteItem, Folded>()
function foldItem(item: PaletteItem): Folded {
  let f = folded.get(item)
  if (!f) {
    f = { label: foldText(item.label), terms: (item.terms ?? []).map(foldText), keywords: (item.keywords ?? []).map(foldText), detail: item.detail ? foldText(item.detail) : '', body: item.body !== undefined ? foldText(item.body) : null }
    folded.set(item, f)
  }
  return f
}

const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch)

/** Whether `q` starts a word of `text` (at its start, or after a space, a dash, a dot…). */
function startsWord(text: string, q: string): boolean {
  for (let at = text.indexOf(q); at >= 0; at = text.indexOf(q, at + 1)) if (at === 0 || !isWordChar(text[at - 1])) return true
  return false
}

/** How `q` (folded) matches `text` (folded): 4 the whole text, 3 its start, 2 the start of a word, 1 inside it, 0 not at all. */
function tier(text: string, q: string): number {
  if (!text) return 0
  if (text === q) return 4
  if (text.startsWith(q)) return 3
  if (startsWord(text, q)) return 2
  return text.includes(q) ? 1 : 0
}

/**
 * How well `query` matches `text` as a subsequence of its characters, compared without case or
 * accents; null when it does not. Higher is better: characters in a row, at the start of a word
 * and early in the text count more, so "prq" finds "Pull requests" and "home" ranks "Home" first.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = foldText(query).replace(/\s+/g, '')
  if (!q) return 0
  const t = foldText(text)
  let score = 0
  let from = 0
  let prev = -2
  for (const ch of q) {
    const at = t.indexOf(ch, from)
    if (at < 0) return null
    const wordStart = at === 0 || !isWordChar(t[at - 1])
    score += 1 + (at === prev + 1 ? 3 : 0) + (wordStart ? 2 : 0)
    prev = at
    from = at + 1
  }
  // A shorter text, and a match that starts earlier, is closer to what was typed.
  return score - t.indexOf(q[0]!) * 0.1 - t.length * 0.01
}

/**
 * The match of an item, as a number to sort by (higher first), or null when it does not match.
 * Steps, best first: the label is the query (12), a term is (11), a keyword is (10), the label
 * starts with it (10), a term does (9), a keyword does (8), a word of the label, a term or a
 * keyword starts with it (8, 7, 6), the label, a term or a keyword holds it (6, 5, 4), every word
 * of the query is in the label (4.5) or somewhere in its name, terms, keywords or detail (4), the detail holds it (3), a
 * message holds it (2; its words apart 1.5), the label holds its letters in order (fuzzy, 1; only
 * for what is listed before typing).
 * Within a step, the kind (screens first) and the item's boost break ties.
 */
export function paletteScore(item: PaletteItem, query: string): number | null {
  const q = foldText(query).trim().replace(/\s+/g, ' ')
  if (!q) return 0
  const f = foldItem(item)
  let step = 0
  let fine = 0
  if (f.body !== null) {
    // A message is found by its text only: its session's name finds the session, not each of its messages.
    // The words as typed, together, before the words apart.
    if (f.body.includes(q)) step = 2
    else if (q.split(' ').every((w) => f.body!.includes(w))) step = 1.5
  } else {
    const onLabel = tier(f.label, q)
    const onTerms = Math.max(0, ...f.terms.map((t) => tier(t, q)))
    const onKeywords = Math.max(0, ...f.keywords.map((k) => tier(k, q)))
    step = Math.max(onLabel ? 4 + onLabel * 2 : 0, onTerms ? 3 + onTerms * 2 : 0, onKeywords ? 2 + onKeywords * 2 : 0)
    if (!step) {
      const words = q.split(' ')
      const hay = [f.label, ...f.terms, ...f.keywords, f.detail]
      // Every word in its name ("plan milestones" for "Plan › Milestones") before words spread over its keywords.
      if (words.length > 1 && words.every((w) => f.label.includes(w))) step = 4.5
      else if (words.length > 1 && words.every((w) => hay.some((h) => h.includes(w)))) step = 4
      else if (f.detail && f.detail.includes(q)) step = 3
      // Scattered letters only for what is listed before typing (screens, sessions, actions, sections): on long titles they find noise.
      else if (q.length >= 2 && !item.searchOnly) {
        const fuzzy = fuzzyScore(q, item.label)
        if (fuzzy !== null) {
          step = 1
          fine = fuzzy / 100
        }
      }
    }
  }
  if (!step) return null
  const kindRank = PALETTE_KINDS.length - PALETTE_KINDS.indexOf(item.kind)
  return step * 1000 + kindRank * 10 + (item.boost ?? 0) + fine
}

export interface RankOptions {
  /** The whole list's length. */
  limit?: number
  /** At most this many of each kind (`KIND_LIMIT` by default). */
  perKind?: Partial<Record<PaletteKind, number>>
}

/**
 * The items that match, best first (see `paletteScore`), at most a few of each kind. Ties keep the
 * given order (screens in the bar's order, then sessions in sidebar order, then actions). An empty
 * query keeps all but the search-only items, in the given order.
 */
export function rankPalette<T extends PaletteItem>(items: readonly T[], query: string, options: RankOptions | number = {}): T[] {
  const { limit = 50, perKind = {} } = typeof options === 'number' ? { limit: options } : options
  if (!query.trim()) return items.filter((i) => !i.searchOnly).slice(0, limit)
  const scored: { item: T; score: number; order: number }[] = []
  items.forEach((item, order) => {
    const score = paletteScore(item, query)
    if (score !== null) scored.push({ item, score, order })
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  const counts = new Map<PaletteKind, number>()
  const out: T[] = []
  for (const { item } of scored) {
    const n = counts.get(item.kind) ?? 0
    if (n >= (perKind[item.kind] ?? KIND_LIMIT[item.kind])) continue
    counts.set(item.kind, n + 1)
    out.push(item)
    if (out.length >= limit) break
  }
  return out
}

/** `text` folded character by character, with where each folded character came from (accents and case never move a match). */
function foldWithMap(text: string): { folded: string; from: number[] } {
  let out = ''
  const from: number[] = []
  let at = 0
  for (const ch of text) {
    const f = foldText(ch)
    for (let i = 0; i < f.length; i++) from.push(at)
    out += f
    at += ch.length
  }
  from.push(at)
  return { folded: out, from }
}

/** Where `query` (or, failing that, its first word) is in `text`, compared without case or accents: the original range, or null. */
export function findInText(text: string, query: string): { start: number; end: number } | null {
  const q = foldText(query).trim().replace(/\s+/g, ' ')
  if (!q) return null
  const { folded: f, from } = foldWithMap(text)
  let needle = q
  let at = f.indexOf(needle)
  if (at < 0) {
    needle = q.split(' ')[0]!
    at = f.indexOf(needle)
  }
  if (at < 0) return null
  return { start: from[at]!, end: from[at + needle.length]! }
}

/** The text of `text` the query matched, as written there ("Métricas" for "metricas"); the query itself when it is not there. */
export function matchedText(text: string, query: string): string {
  const range = findInText(text, query)
  return range ? text.slice(range.start, range.end) : query.trim()
}

/**
 * The line of a message that holds the match, on one line and cut to about `max` characters around
 * the match ("…as the first line said, the health of…"); the message's first line when nothing matches.
 */
export function matchingLine(text: string, query: string, max = 120): string {
  const range = findInText(text, query)
  if (!range) return firstLine(text, max)
  const lineStart = text.lastIndexOf('\n', range.start - 1) + 1
  const nextBreak = text.indexOf('\n', range.end)
  const lineEnd = nextBreak < 0 ? text.length : nextBreak
  const line = text.slice(lineStart, lineEnd).replace(/\s+/g, ' ').trim()
  if (line.length <= max) return line
  // Keep some words before the match, then as much after it as fits.
  const raw = text.slice(lineStart, lineEnd)
  const before = Math.max(0, range.start - lineStart - Math.floor(max / 3))
  const cut = raw.slice(before, before + max).replace(/\s+/g, ' ').trim()
  return `${before > 0 ? '…' : ''}${cut}${before + max < raw.length ? '…' : ''}`
}

function firstLine(text: string, max: number): string {
  const line = (text.split('\n').find((l) => l.trim()) ?? '').replace(/\s+/g, ' ').trim()
  return line.length <= max ? line : `${line.slice(0, max)}…`
}

/** A run of results of one kind, under its heading; `start` is the index of its first result in the whole list. */
export interface PaletteSection<T extends PaletteItem> {
  kind: PaletteKind | null
  start: number
  items: T[]
}

/**
 * How the results are shown: with nothing typed, in runs of one kind under a heading (Screens,
 * Sessions, Actions, Settings); once something is typed, as one ranked list (a heading per run
 * would split it), each row naming its kind.
 */
export function paletteSections<T extends PaletteItem>(results: readonly T[], query: string): PaletteSection<T>[] {
  if (query.trim()) return results.length ? [{ kind: null, start: 0, items: [...results] }] : []
  const out: PaletteSection<T>[] = []
  results.forEach((item, i) => {
    const last = out[out.length - 1]
    if (last && last.kind === item.kind) last.items.push(item)
    else out.push({ kind: item.kind, start: i, items: [item] })
  })
  return out
}
