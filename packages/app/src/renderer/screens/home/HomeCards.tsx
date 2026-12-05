import { ChevronDown, Eye, EyeOff } from 'lucide-react'
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Button } from '../../components/atoms'
import { Menu, MenuItem, MenuSeparator } from '../../components/molecules'
import { HomeCardControlsContext, type HomeCardControls } from '../../components/molecules/HomeCard'
import { useI18n } from '../../i18n/I18nProvider'
import { rememberHomeCards, usePrefs, type HomeCardsLayout } from '../../lib/prefs'
import { arrangeHomeCards, DEFAULT_HOME_LAYOUT, hideCard, showCards, storedLayout, togglePin, TWO_COLUMNS_FROM, type HomeCardId } from './cardLayout'

/** One card Home can show. */
export interface HomeCardEntry {
  id: HomeCardId
  /** The card's title, for the pin and hide controls and the hidden cards' line. */
  name: string
  card: ReactNode
  /** The card's count ("4 to review"), shown after its name while it is hidden. */
  detail?: ReactNode
}

/** How many columns fit in the cards' area: two from `TWO_COLUMNS_FROM` px, measured as the page resizes. */
function useColumnCount(): [RefObject<HTMLDivElement | null>, 1 | 2] {
  const ref = useRef<HTMLDivElement>(null)
  const [count, setCount] = useState<1 | 2>(2)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setCount(el.clientWidth >= TWO_COLUMNS_FROM ? 2 : 1)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, count]
}

/** Home's cards with the profile's layout (`prefs.homeCards`): pinned first in their column, hidden ones in one line at the end. */
export function HomeCards({ profileId, cards }: { profileId: string | undefined; cards: HomeCardEntry[] }) {
  const prefs = usePrefs()
  const [ref, columnCount] = useColumnCount()
  const onLayout = useCallback((next: HomeCardsLayout) => profileId && rememberHomeCards(profileId, storedLayout(next)), [profileId])
  return (
    <div ref={ref} className="flex min-w-0 flex-col gap-3">
      <HomeCardsView cards={cards} layout={profileId ? prefs.homeCards[profileId] : undefined} columnCount={columnCount} onLayout={profileId ? onLayout : undefined} />
    </div>
  )
}

export interface HomeCardsViewProps {
  cards: HomeCardEntry[]
  layout: HomeCardsLayout | undefined
  columnCount: 1 | 2
  /** Saves a new layout; absent (no profile), the cards have no pin or hide control. */
  onLayout?: (layout: HomeCardsLayout) => void
}

/** What to focus after a change moved or removed the control that was pressed. */
export type FocusRequest = { kind: 'pin'; id: HomeCardId } | { kind: 'hidden' } | null

/**
 * Where the focus goes after a pin, hide or show. Only a keyboard action moves it (to the card's
 * pin, or to "Show" after a hide): after a mouse action a moved focus would open the pin's tooltip
 * and keep the card's controls showing once the pointer has left.
 */
export function focusAfter(action: 'pin' | 'hide' | 'show', id: HomeCardId | undefined, fromKeyboard: boolean): FocusRequest {
  if (!fromKeyboard) return null
  if (action === 'hide') return { kind: 'hidden' }
  return id ? { kind: 'pin', id } : null
}

export function HomeCardsView({ cards, layout, columnCount, onLayout }: HomeCardsViewProps) {
  const [focus, setFocus] = useState<FocusRequest>(null)
  const focusDone = useCallback(() => setFocus(null), [])
  // Whether the last press inside Home's cards (the "Show" menu included: React events cross its portal) came from the keyboard.
  const fromKeyboard = useRef(false)
  const byId = new Map(cards.map((c) => [c.id, c]))
  const arranged = arrangeHomeCards(
    cards.map((c) => c.id),
    layout,
    columnCount
  )
  const current = layout ?? DEFAULT_HOME_LAYOUT
  const controlsOf = (entry: HomeCardEntry): HomeCardControls | null =>
    onLayout
      ? {
          name: entry.name,
          pinned: arranged.pinned.has(entry.id),
          onTogglePin: () => {
            onLayout(togglePin(current, entry.id))
            setFocus(focusAfter('pin', entry.id, fromKeyboard.current))
          },
          onHide: () => {
            onLayout(hideCard(current, entry.id))
            setFocus(focusAfter('hide', entry.id, fromKeyboard.current))
          },
          focusPin: focus?.kind === 'pin' && focus.id === entry.id,
          onFocusDone: focusDone
        }
      : null
  const hidden = arranged.hidden.map((id) => byId.get(id)!)
  return (
    <div
      className="contents"
      onKeyDownCapture={() => {
        fromKeyboard.current = true
      }}
      onPointerDownCapture={() => {
        fromKeyboard.current = false
      }}
    >
      <div className={columnCount === 2 ? 'grid grid-cols-2 items-start gap-3' : 'flex flex-col gap-3'} data-testid="home-cards" data-columns={columnCount}>
        {arranged.columns.map((column, i) => (
          <div key={i} className="flex min-w-0 flex-col gap-3" data-testid={`home-column-${i}`}>
            {column.map((id) => {
              const entry = byId.get(id)!
              return (
                <HomeCardControlsContext.Provider key={id} value={controlsOf(entry)}>
                  {entry.card}
                </HomeCardControlsContext.Provider>
              )
            })}
          </div>
        ))}
      </div>
      {hidden.length > 0 && onLayout && (
        <HiddenCardsLine
          hidden={hidden}
          onShow={(ids) => {
            onLayout(showCards(current, ids))
            // The line (and its button) may go: from the keyboard, the focus goes to the card that came back.
            setFocus(focusAfter('show', ids[0], fromKeyboard.current))
          }}
          focusShow={focus?.kind === 'hidden'}
          onFocusDone={focusDone}
        />
      )}
    </div>
  )
}

/** Up to how many hidden cards the line shows each one's count. */
const COUNTS_UP_TO = 2

/** "1 hidden card: Inbox 4 to review · Show": the hidden cards in one line at the end of Home. */
export function HiddenCardsLine({ hidden, onShow, focusShow, onFocusDone }: { hidden: HomeCardEntry[]; onShow: (ids: HomeCardId[]) => void; focusShow?: boolean; onFocusDone?: () => void }) {
  const { t, tn } = useI18n()
  const showRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!focusShow) return
    // The line is at the end of the page: keep the scroll where the hidden card was.
    showRef.current?.focus({ preventScroll: true })
    onFocusDone?.()
  }, [focusShow, onFocusDone])
  const showButton = (
    <Button ref={showRef} size="sm" variant="ghost" className="ml-auto" data-testid="home-hidden-show" onClick={hidden.length === 1 ? () => onShow([hidden[0]!.id]) : undefined}>
      {t('home.cards.show')}
      {hidden.length > 1 && <ChevronDown className="size-3.5" aria-hidden />}
    </Button>
  )
  // Counts only while they fit; with more cards hidden the "Show" menu carries the full list.
  const withCounts = hidden.length <= COUNTS_UP_TO
  return (
    <section aria-label={t('home.cards.hiddenLabel')} className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm text-muted" data-testid="home-hidden-cards">
      <EyeOff className="size-3.5 shrink-0" aria-hidden />
      <span className="shrink-0">{tn('home.cards.hidden', hidden.length)}</span>
      {/* One run of text in a block, so a list too long for the line ends in an ellipsis. */}
      <span className="block min-w-0 flex-1 truncate" data-testid="home-hidden-names">
        {hidden.map((c, i) => (
          <Fragment key={c.id}>
            {i > 0 && <span aria-hidden>{' · '}</span>}
            <span className="text-text">{c.name}</span>
            {withCounts && c.detail && <span className="text-subtle"> {c.detail}</span>}
          </Fragment>
        ))}
      </span>
      {hidden.length === 1 ? (
        showButton
      ) : (
        <Menu trigger={showButton} testId="home-hidden-menu">
          {hidden.map((c) => (
            <MenuItem key={c.id} icon={<Eye />} onSelect={() => onShow([c.id])}>
              {t('home.cards.showNamed', { title: c.name })}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => onShow(hidden.map((c) => c.id))}>{t('home.cards.showAll')}</MenuItem>
        </Menu>
      )}
    </section>
  )
}
