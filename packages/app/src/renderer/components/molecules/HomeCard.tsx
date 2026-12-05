import { ArrowRight, EyeOff, Pin } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, type HTMLAttributes, type ReactNode } from 'react'
import { Button, IconButton } from '../atoms'
import { cn } from '../../lib/cn'
import { useI18n } from '../../i18n/I18nProvider'
import { HelpTip } from './HelpTip'

/** What Home gives each of its cards: its name, whether it is pinned, and the pin and hide actions. */
export interface HomeCardControls {
  /** The card's name, for the controls' accessible names. */
  name: string
  pinned: boolean
  onTogglePin: () => void
  onHide: () => void
  /** Focus the card's pin control once it renders: pinning moves the card, and the control with it. */
  focusPin?: boolean
  onFocusDone?: () => void
}

/** Set by Home's card grid around each card; a card outside it has no pin or hide control. */
export const HomeCardControlsContext = createContext<HomeCardControls | null>(null)

/**
 * A Home card: 12px padding, a hairline border, its title row (pin when pinned, title, a muted
 * count, then the pin and hide controls, shown on hover or focus, and one trailing link) 10px over
 * the content.
 */
export function HomeCard({
  title,
  detail,
  help,
  trailing,
  className,
  children,
  ...rest
}: { title: ReactNode; detail?: ReactNode; help?: ReactNode; trailing?: ReactNode; children: ReactNode } & Omit<HTMLAttributes<HTMLElement>, 'title'>) {
  const controls = useContext(HomeCardControlsContext)
  return (
    <section className={cn('group/card flex flex-col gap-2.5 rounded-lg border border-border bg-surface p-3 shadow-sm', className)} {...rest}>
      <header className="flex min-h-7 items-center gap-2">
        {controls?.pinned && <PinControl controls={controls} className="-ml-1 size-6" />}
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h2 className="shrink-0 text-md font-semibold text-text">{title}</h2>
          {help && <HelpTip text={help} label={typeof title === 'string' ? title : undefined} />}
          {detail && <span className="min-w-0 truncate text-sm text-muted">{detail}</span>}
        </div>
        {(controls || trailing) && (
          <div className="flex shrink-0 items-center gap-1.5">
            {controls && (
              // Opacity only, so nothing moves when they show; they stay in the tab order and show on focus.
              <span className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/card:opacity-100 focus-within:opacity-100" data-home-card-controls>
                {!controls.pinned && <PinControl controls={controls} />}
                <HideControl controls={controls} />
              </span>
            )}
            {trailing}
          </div>
        )}
      </header>
      {children}
    </section>
  )
}

function PinControl({ controls, className }: { controls: HomeCardControls; className?: string }) {
  const { t } = useI18n()
  const ref = useRef<HTMLButtonElement>(null)
  const { focusPin, onFocusDone, pinned } = controls
  useEffect(() => {
    if (!focusPin) return
    ref.current?.focus()
    onFocusDone?.()
  }, [focusPin, onFocusDone])
  return (
    <IconButton
      ref={ref}
      size="sm"
      label={pinned ? t('home.cards.unpin') : t('home.cards.pin')}
      aria-label={pinned ? t('home.cards.unpinNamed', { title: controls.name }) : t('home.cards.pinNamed', { title: controls.name })}
      aria-pressed={pinned}
      // The colour sits on the icon: the button's own muted colour would win over a class added here.
      icon={<Pin className={cn('size-3.5', pinned && 'text-accent')} fill={pinned ? 'currentColor' : 'none'} aria-hidden />}
      className={className}
      data-testid="home-card-pin"
      onClick={controls.onTogglePin}
    />
  )
}

function HideControl({ controls }: { controls: HomeCardControls }) {
  const { t } = useI18n()
  return (
    <IconButton
      size="sm"
      label={t('home.cards.hide')}
      aria-label={t('home.cards.hideNamed', { title: controls.name })}
      icon={<EyeOff className="size-3.5" aria-hidden />}
      data-testid="home-card-hide"
      onClick={controls.onHide}
    />
  )
}

/** A Home card's one trailing link to the screen behind it ("View all →"). */
export function HomeCardLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick}>
      {label}
      <ArrowRight className="size-3.5" aria-hidden />
    </Button>
  )
}

/** What a Home card shows when its source is not set up: the reason and, optionally, a way to fix it. */
export function HomeNote({ text, actionLabel, onAction }: { text: ReactNode; actionLabel?: string; onAction?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted">{text}</span>
      {actionLabel && onAction && <HomeCardLink label={actionLabel} onClick={onAction} />}
    </div>
  )
}

/** A row inside a Home card: a slightly lighter inset (Workhub 1's `homeInsetRow`). */
export const HOME_INSET_ROW = 'rounded-lg bg-surface-hover/60 p-2'
