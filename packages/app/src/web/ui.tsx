// The phone's building blocks: a screen, rows, buttons. The header is header.tsx (re-exported
// here), the bottom bar tab-bar.tsx, the sheet, menu, chips and charts their own files.
import { type ButtonHTMLAttributes, type ReactNode } from 'react'
import { useI18n } from '../renderer/i18n/I18nProvider'
import { cn } from '../renderer/lib/cn'
import { useClient, useClientStatus } from './app-context'

export { BANNER_DELAY_MS, ConnectionBanner, Header, type HeaderPart, type HeaderProps } from './header'

/** Every control a finger taps is at least 44 x 44 px (the platform guidelines' minimum); these classes carry that. */
const ICON_BUTTON = 'flex size-11 shrink-0 items-center justify-center text-muted active:bg-surface-hover disabled:opacity-45'
/** A text button of a row or a card: 44 px tall, as wide as its label needs and never narrower than 44. */
export const ACTION_BUTTON = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border border-border-strong px-3 py-1 text-sm font-medium text-text active:bg-surface-hover disabled:opacity-45'
/** A native select, 44 px tall. */
export const SELECT_CLASS = 'min-h-11 rounded-lg border border-border-strong bg-surface px-3 text-sm text-text'

/** A header action that is an icon (Changes, Edit, Add, Refresh...): a 44 x 44 target. Give it an `aria-label`. */
export function IconButton({ className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={cn(ICON_BUTTON, 'rounded-lg', className)}>
      {children}
    </button>
  )
}

export function Screen({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex h-full min-h-0 flex-col bg-bg text-text', className)}>{children}</div>
}

/** Which paired desktop the phone talks to; switching reloads the app for the other one. */
export function DesktopPicker({ className }: { className?: string }) {
  const { t } = useI18n()
  const client = useClient()
  const status = useClientStatus()
  if (status.desktops.length < 2 || !status.desktop) return null
  return (
    <select
      value={status.desktop.id}
      aria-label={t('web.desktops.title')}
      onChange={(e) => {
        if (client.switchDesktop(e.target.value)) location.reload()
      }}
      className={cn(SELECT_CLASS, 'max-w-full', className)}
    >
      {status.desktops.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  )
}

export function Body({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={cn('scroll-y min-h-0 flex-1', className)}>{children}</main>
}

export function Row({ children, onClick, className, right }: { children: ReactNode; onClick?: () => void; className?: string; right?: ReactNode }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={cn('flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left', onClick && 'active:bg-surface-hover', className)}>
      <div className="min-w-0 flex-1">{children}</div>
      {right}
    </Tag>
  )
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between px-4 pt-4 pb-1.5">
      <h2 className="text-xs font-semibold tracking-wide text-muted uppercase">{children}</h2>
      {right && <span className="text-xs text-subtle">{right}</span>}
    </div>
  )
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-1 px-8 py-16 text-center">
      <div className="text-md font-medium text-text">{title}</div>
      {hint && <div className="text-sm text-muted">{hint}</div>}
    </div>
  )
}

export function BigButton({ children, onClick, variant = 'primary', disabled, type = 'button' }: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; type?: 'button' | 'submit' }) {
  const look =
    variant === 'primary' ? 'bg-accent text-accent-fg font-semibold' : variant === 'danger' ? 'border border-danger/40 bg-danger-soft text-danger font-medium' : 'border border-border-strong text-text font-medium'
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={cn('flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-center text-md transition-opacity disabled:opacity-45', look)}>
      {children}
    </button>
  )
}

/** A yes/no that replaces its trigger in place: no browser dialog, nothing that blocks the page. */
export function InlineConfirm({ question, yes, onYes, onNo, danger }: { question: string; yes: string; onYes: () => void; onNo: () => void; danger?: boolean }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-sm">
      <span className="min-w-0 flex-1">{question}</span>
      <button type="button" onClick={onNo} className={ACTION_BUTTON}>
        {t('web.cancel')}
      </button>
      <button type="button" onClick={onYes} className={cn('inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 py-1 text-sm font-semibold', danger ? 'bg-danger text-white' : 'bg-accent text-accent-fg')}>
        {yes}
      </button>
    </div>
  )
}

export function basename(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path
}
