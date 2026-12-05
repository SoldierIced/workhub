import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Spinner } from '../../../renderer/components/atoms'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import { cn } from '../../../renderer/lib/cn'

/** A card of Inicio: its name and what it counts, the link to its screen («Sesiones ›»), and its rows. */
export function HomeBlock({ id, title, detail, link, onLink, children }: { id: string; title: string; detail?: string | undefined; link: string; onLink: () => void; children: ReactNode }) {
  const { t } = useI18n()
  return (
    <section aria-labelledby={`home-${id}`} className="mx-4 mt-3 overflow-hidden rounded-xl border border-border bg-surface" data-testid={`home-${id}`}>
      <div className="flex min-h-11 items-center justify-between gap-2 pl-4">
        <h2 id={`home-${id}`} className="min-w-0 truncate text-md font-semibold">
          {title}
          {detail && <span className="font-normal text-muted"> · {detail}</span>}
        </h2>
        <button type="button" onClick={onLink} aria-label={t('web.homeView.openScreen', { screen: link })} data-testid={`home-${id}-link`} className="inline-flex min-h-11 shrink-0 items-center gap-0.5 pr-3 pl-2 text-sm text-muted active:bg-surface-hover">
          {link}
          <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
      <div className="border-t border-border">{children}</div>
    </section>
  )
}

/** A row of a block: 44 px tall at least, the whole row taps. */
export function HomeRow({ onClick, label, children, className, testId }: { onClick: () => void; label: string; children: ReactNode; className?: string; testId?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} data-testid={testId} className={cn('flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-surface-hover', className)}>
      {children}
    </button>
  )
}

/** The one muted line of a block with nothing to show, still loading, or that failed. */
export function HomeNote({ children, tone, testId }: { children: ReactNode; tone?: 'danger'; testId?: string }) {
  return (
    <p className={cn('px-4 py-3 text-sm', tone === 'danger' ? 'text-danger' : 'text-muted')} data-testid={testId}>
      {children}
    </p>
  )
}

export function HomeLoading() {
  const { t } = useI18n()
  return (
    <div className="flex items-center gap-2 px-4 py-3 text-sm text-muted" role="status">
      <Spinner className="size-4" />
      {t('web.homeView.loading')}
    </div>
  )
}
