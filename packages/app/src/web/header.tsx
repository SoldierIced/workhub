// The header every phone screen starts with (q7 C): a short bar with a back button when given, a
// title that names the part on screen and opens a menu of the parts with their counts
// («Plan · Hoy ▾»), the screen's own controls and a «⋯» with its less frequent actions. Under it,
// the line that says the desktop is not reachable.
import { ChevronDown, ChevronLeft } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Spinner } from '../renderer/components/atoms'
import { useI18n } from '../renderer/i18n/I18nProvider'
import { cn } from '../renderer/lib/cn'
import { goBack, navigate, useClientStatus } from './app-context'
import { Menu, MoreMenuButton, type MenuItem } from './menu'
import type { Route } from './routes'

/** One part of a screen the title switches between (Plan: Hoy, Bandeja, Tareas, Hitos). */
export interface HeaderPart {
  id: string
  label: string
  /** How much it holds, in words («5 reuniones», «2 en riesgo»); shown under the label in the menu. */
  detail?: string
  icon?: ReactNode
}

export interface HeaderProps {
  /** The screen's name («Plan»). */
  title: ReactNode
  /** A line under the title (the computer, when it was read). Leave it out on screens with parts: the part is in the title. */
  subtitle?: ReactNode
  /** A back button: `true` goes back in history, a route goes there, a function runs. */
  back?: boolean | Route | (() => void)
  /** The parts the title switches between; with two or more the title opens their menu. */
  parts?: readonly HeaderPart[]
  /** The id of the part on screen (one of `parts`). */
  part?: string
  onPart?: (id: string) => void
  /** The screen's own controls (44 x 44 each), before the «⋯». */
  right?: ReactNode
  /** The «⋯» menu's choices (Close session, Refresh...); no «⋯» without them. */
  menu?: readonly MenuItem[]
  testId?: string
}

/** The parts as menu choices, the one on screen checked. */
export function partMenuItems(parts: readonly HeaderPart[], current: string | undefined, onPart: (id: string) => void): MenuItem[] {
  return parts.map((p) => ({ id: p.id, label: p.label, ...(p.detail ? { detail: p.detail } : {}), ...(p.icon ? { icon: p.icon } : {}), checked: p.id === current, onSelect: () => onPart(p.id) }))
}

/** 44 x 44, as every target a finger taps. */
const ICON_BUTTON = 'flex size-11 shrink-0 items-center justify-center rounded-lg text-muted active:bg-surface-hover disabled:opacity-45'

export function Header({ title, subtitle, back, parts, part, onPart, right, menu, testId }: HeaderProps) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const switchable = parts && parts.length > 1 && onPart
  const current = parts?.find((p) => p.id === part)
  return (
    <header className="safe-top relative flex shrink-0 items-center gap-2 border-b border-border bg-sidebar px-2 pb-2" data-testid={testId}>
      <div className="flex min-h-12 w-full items-center gap-1">
        {back ? (
          <button type="button" aria-label={t('web.back')} onClick={() => (back === true ? goBack() : typeof back === 'function' ? back() : navigate(back))} className={ICON_BUTTON}>
            <ChevronLeft className="size-6" aria-hidden />
          </button>
        ) : (
          <span className="w-2" />
        )}
        <div className="relative flex min-w-0 flex-1 flex-col">
          {switchable ? (
            <>
              <h1 className="min-w-0 text-lg leading-tight">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={open}
                  aria-label={t('web.header.parts', { title: typeof title === 'string' ? title : '', part: current?.label ?? '' })}
                  onClick={() => setOpen(true)}
                  data-testid="header-parts"
                  className="-ml-1 flex min-h-11 max-w-full items-center gap-1 rounded-lg px-1 text-left active:bg-surface-hover"
                >
                  <span className="truncate font-semibold">{title}</span>
                  {current && (
                    <span className="truncate font-normal text-muted">
                      <span aria-hidden> · </span>
                      {current.label}
                    </span>
                  )}
                  <ChevronDown className="size-4 shrink-0 text-muted" aria-hidden />
                </button>
              </h1>
              <Menu open={open} onClose={() => setOpen(false)} items={partMenuItems(parts, part, onPart)} label={typeof title === 'string' ? title : t('web.header.partsMenu')} testId="header-parts-menu" />
            </>
          ) : (
            <h1 className="line-clamp-2 text-lg leading-tight font-semibold break-words">{title}</h1>
          )}
          {subtitle && <div className="truncate text-xs text-muted">{subtitle}</div>}
        </div>
        {right}
        {menu && menu.length > 0 && <MoreMenuButton items={menu} testId="header-more" />}
      </div>
      <ConnectionBanner />
    </header>
  )
}

/** How long a lost connection waits before the banner shows: coming back from the background reconnects within it. */
export const BANNER_DELAY_MS = 1500

/**
 * One line hanging under the header while the desktop is not reachable. It floats over the
 * content instead of pushing it down, and it lives in the header so it never lands under the
 * phone's status bar or notch.
 */
export function ConnectionBanner() {
  const { t } = useI18n()
  const status = useClientStatus()
  const desktop = status.desktop?.name ?? ''
  const hidden = status.state === 'online' || status.state === 'unpaired' || status.state === 'pairing'
  const revoked = status.state === 'revoked'
  const [due, setDue] = useState(false)
  // Keyed on being away, not on the state: a connection flapping between connecting and offline
  // faster than the delay must still show the banner.
  useEffect(() => {
    setDue(false)
    if (hidden) return
    const timer = setTimeout(() => setDue(true), revoked ? 0 : BANNER_DELAY_MS)
    return () => clearTimeout(timer)
  }, [hidden, revoked])
  if (hidden || !due) return null
  const text =
    status.state === 'connecting'
      ? t('web.state.connecting')
      : status.state === 'revoked'
        ? t('web.state.revoked')
        : status.error && status.error !== 'disconnected'
          ? t('web.state.error', { error: status.error })
          : t('web.state.desktopOffline', { desktop })
  return (
    // The tints are translucent: an opaque layer under them keeps the content beneath from showing through.
    <div role="status" className="pointer-events-none absolute inset-x-0 top-full z-20 border-b border-border bg-sidebar shadow-sm">
      <div className={cn('flex items-center gap-2 px-4 py-1.5 text-xs', status.state === 'revoked' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning')}>
        {status.state === 'connecting' && <Spinner className="size-3" />}
        <span className="min-w-0 flex-1 truncate">{text}</span>
      </div>
    </div>
  )
}
