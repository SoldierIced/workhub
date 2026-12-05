import { MoreHorizontal } from 'lucide-react'
import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { Platform } from '@shared/api'
import { IconButton } from '../atoms/IconButton'
import { StateDot } from '../atoms/StateDot'
import { Tooltip } from '../atoms/Tooltip'
import type { Tone } from '../atoms/Badge'
import { Menu } from './Menu'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { usePlatform } from '../../lib/platform'

export { useCloseOnEscape } from '../../lib/closeOnEscape'

export interface WindowHeaderProps {
  /** What the window shows, before the title: a ticket key (`identityKind="key"`) or a kind of item ("Inbox"). */
  identity?: string
  /** `key`: monospace in the accent colour (DEMO-123). `kind` (default): muted text. */
  identityKind?: 'key' | 'kind'
  /** The window's title; one line, cut with an ellipsis. The body does not repeat it. */
  title: string
  /** Where it applies, as a small pill after the title (an environment name). */
  context?: string
  /** The pill's dot (`success` for a healthy environment); no dot when absent. */
  contextTone?: Tone
  /** Between the title and the actions, taking the room left (a description, a row of controls). */
  children?: ReactNode
  /** The actions at the right: at most one with a label, the rest as icon buttons or in `menu`. */
  actions?: ReactNode
  /** The items of a "More" menu ("⋯") after the actions: `MenuItem`, `MenuSeparator`. */
  menu?: ReactNode
  /** The OS family; read from the preload bridge when absent. */
  platform?: Platform
  testId?: string
}

/** The actions' cluster is not a drag handle, gaps between its buttons included. */
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as CSSProperties

/** Room for the window buttons: macOS paints its traffic lights at the left, Windows and Linux their controls at the right. */
export function windowHeaderInset(platform: Platform): string {
  return platform === 'mac' ? 'pl-22 pr-3' : 'pl-4 pr-36'
}

/**
 * The one 48 px bar of a secondary window (a ticket, a pull request, a plan item, a flow map): the
 * whole bar drags the window, its buttons and fields do not. Identity, title and context at the
 * left, the actions at the right.
 */
export function WindowHeader({ platform, ...props }: WindowHeaderProps) {
  const detected = usePlatform()
  return <WindowHeaderBar {...props} platform={platform ?? detected} />
}

/** `WindowHeader` for a known platform (tests, and windows that already read it). */
export function WindowHeaderBar({ identity, identityKind = 'kind', title, context, contextTone, children, actions, menu, platform, testId }: WindowHeaderProps & { platform: Platform }) {
  const { t } = useI18n()
  return (
    <header className={cn('drag-region flex h-12 shrink-0 items-center gap-2 border-b border-border', windowHeaderInset(platform))} data-testid={testId}>
      {identity && <span className={cn('shrink-0 text-sm font-semibold', identityKind === 'key' ? 'font-mono text-accent' : 'text-muted')}>{identity}</span>}
      <WindowTitle title={title} />
      {context && (
        <span className="inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface-raised px-2.5 text-xs font-medium text-text">
          {contextTone && <StateDot tone={contextTone} />}
          {context}
        </span>
      )}
      {children ? <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div> : <span className="flex-1" />}
      {(actions || menu) && (
        <div role="toolbar" aria-label={t('ui.window.actions')} className="flex shrink-0 items-center gap-1" style={NO_DRAG}>
          {actions}
          {menu && (
            <Menu trigger={<IconButton size="sm" label={t('ui.more')} icon={<MoreHorizontal className="size-4" aria-hidden />} className="data-[state=open]:bg-surface-hover data-[state=open]:text-text" data-testid="window-more" />}>
              {menu}
            </Menu>
          )}
        </div>
      )}
    </header>
  )
}

/**
 * The bar's h1. Cut with an ellipsis when the window is narrow; then the whole title shows on hover,
 * and the title stops being a drag handle (inside the drag region Electron delivers no hover). A
 * title that fits keeps dragging the window.
 */
function WindowTitle({ title }: { title: string }) {
  // A callback ref: the h1 is a new element when the tooltip wraps it or lets it go.
  const [el, setEl] = useState<HTMLHeadingElement | null>(null)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    if (!el) return
    const read = () => setCut(el.scrollWidth > el.clientWidth + 1)
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [el, title])
  const h1 = (
    <h1 ref={setEl} className="min-w-0 shrink truncate text-base font-semibold" style={cut ? NO_DRAG : undefined} data-window-title data-cut={cut || undefined}>
      {title}
    </h1>
  )
  return cut ? (
    <Tooltip content={title} className="max-w-md">
      {h1}
    </Tooltip>
  ) : (
    h1
  )
}
