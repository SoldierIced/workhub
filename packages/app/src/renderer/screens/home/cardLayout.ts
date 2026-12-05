import type { HomeCardsLayout } from '../../lib/prefs'

/** The cards of Home's two columns. */
export type HomeCardId = 'reviewPrs' | 'myPrs' | 'tickets' | 'meetings' | 'alerts' | 'milestones' | 'inbox'

/**
 * Every Home card in its default order, what needs the owner first: the PRs that wait for his
 * review, the meeting that is on next, the open alerts, his own PRs, the milestones at risk, his
 * tickets, the inbox. `column` is the card's column when the page is wide enough for two; it never
 * changes, so pinning a card only moves it up in its own column.
 */
export const HOME_CARDS: ReadonlyArray<{ id: HomeCardId; column: 0 | 1 }> = [
  { id: 'reviewPrs', column: 0 },
  { id: 'meetings', column: 1 },
  { id: 'alerts', column: 1 },
  { id: 'myPrs', column: 0 },
  { id: 'milestones', column: 1 },
  { id: 'tickets', column: 0 },
  { id: 'inbox', column: 1 }
]

export const DEFAULT_HOME_LAYOUT: HomeCardsLayout = { order: [], pinned: [], hidden: [] }

export interface ArrangedHomeCards {
  /** The shown cards per column, top to bottom: one list for a narrow page, two for a wide one. */
  columns: HomeCardId[][]
  /** The hidden cards, in the order they were hidden. */
  hidden: HomeCardId[]
  pinned: ReadonlySet<HomeCardId>
}

/**
 * Where each available card goes. Pinned cards come first (in the order they were pinned), then the
 * others in the person's `order`, then in the default order. Hidden cards leave the columns (a
 * pinned card is never hidden). Ids of cards that are not available (a module turned off, a card
 * that no longer exists) are skipped.
 */
export function arrangeHomeCards(available: readonly HomeCardId[], layout: HomeCardsLayout | undefined, columnCount: 1 | 2): ArrangedHomeCards {
  const { order, pinned, hidden } = layout ?? DEFAULT_HOME_LAYOUT
  const has = new Set(available)
  const pinnedSet = new Set(pinned.filter((id): id is HomeCardId => has.has(id as HomeCardId)))
  const hiddenIds = hidden.filter((id): id is HomeCardId => has.has(id as HomeCardId) && !pinnedSet.has(id as HomeCardId))
  const rank = (id: HomeCardId): number => {
    if (pinnedSet.has(id)) return pinned.indexOf(id)
    const own = order.indexOf(id)
    const base = 1000
    return own >= 0 ? base + own : base + order.length + HOME_CARDS.findIndex((c) => c.id === id)
  }
  const shown = HOME_CARDS.filter((c) => has.has(c.id) && !hiddenIds.includes(c.id)).sort((a, b) => rank(a.id) - rank(b.id))
  const columns: HomeCardId[][] = columnCount === 1 ? [shown.map((c) => c.id)] : [0, 1].map((col) => shown.filter((c) => c.column === col).map((c) => c.id))
  return { columns, hidden: hiddenIds, pinned: pinnedSet }
}

const without = (list: readonly string[], id: string) => list.filter((x) => x !== id)

/** Pins a card (it goes first in its column, after the cards pinned before it), or unpins a pinned one. */
export function togglePin(layout: HomeCardsLayout, id: HomeCardId): HomeCardsLayout {
  if (layout.pinned.includes(id)) return { ...layout, pinned: without(layout.pinned, id) }
  return { ...layout, pinned: [...layout.pinned, id], hidden: without(layout.hidden, id) }
}

/** Hides a card from Home (unpinning it first). */
export function hideCard(layout: HomeCardsLayout, id: HomeCardId): HomeCardsLayout {
  return { ...layout, pinned: without(layout.pinned, id), hidden: [...without(layout.hidden, id), id] }
}

/** Shows hidden cards again, back in their place. */
export function showCards(layout: HomeCardsLayout, ids: readonly HomeCardId[]): HomeCardsLayout {
  return { ...layout, hidden: layout.hidden.filter((x) => !ids.includes(x as HomeCardId)) }
}

/** A layout with nothing set is the default: stored as no entry at all. */
export function storedLayout(layout: HomeCardsLayout): HomeCardsLayout | null {
  return layout.order.length + layout.pinned.length + layout.hidden.length === 0 ? null : layout
}

/** Width of the cards' area (px) from which they sit in two columns. */
export const TWO_COLUMNS_FROM = 840
