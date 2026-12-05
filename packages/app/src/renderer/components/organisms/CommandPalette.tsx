import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react'
import { Input } from '../atoms'
import { Dialog } from '../molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { matchingLine, paletteSections, rankPalette, type PaletteItem } from '../../lib/commandPalette'

export interface PaletteEntry extends PaletteItem {
  /** Carries the result out; `query` is what was typed (a message opens its session's find bar on it). */
  run: (query: string) => void
  /** The screen's (or action's) icon, before the label. */
  icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  /** At the right: the screen's key (a `Kbd`). Once something is typed, the kind shows before it. */
  hint?: ReactNode
  /** Run once the palette has closed and given the focus back, for an entry that opens something that takes the focus (a panel). */
  afterClose?: boolean
}

const optionId = (i: number) => `palette-option-${i}`

/**
 * ⌘K, and the top bar's "Search or go to…": one list of screens, sessions, actions and Settings
 * while nothing is typed; once typing, one ranked list across every kind (messages, pull requests,
 * tickets, flow maps, Plan, automations, past sessions too), each row naming its kind. Keyboard
 * first: the arrows move through the results, Return runs one, Esc closes. The input is a combobox
 * that points at the highlighted option, so a screen reader follows the arrows.
 */
export function CommandPalette({ open, onOpenChange, items }: { open: boolean; onOpenChange: (open: boolean) => void; items: readonly PaletteEntry[] }) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const pending = useRef<{ entry: PaletteEntry; query: string } | null>(null)
  const results = useMemo(() => rankPalette(items, query), [items, query])
  const sections = useMemo(() => paletteSections(results, query), [results, query])
  const index = Math.min(active, Math.max(0, results.length - 1))

  // Every opening starts from an empty query.
  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
    }
  }, [open])
  useEffect(() => setActive(0), [query])
  useEffect(() => {
    list.current?.querySelector(`#${optionId(index)}`)?.scrollIntoView({ block: 'nearest' })
  }, [index, results])

  const run = (entry: PaletteEntry | undefined) => {
    if (!entry) return
    if (entry.afterClose) pending.current = { entry, query }
    onOpenChange(false)
    if (!entry.afterClose) entry.run(query)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (step && results.length) {
      e.preventDefault()
      setActive((index + step + results.length) % results.length)
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      setActive(e.key === 'Home' ? 0 : Math.max(0, results.length - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(results[index])
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('palette.title')}
      className="w-[min(600px,calc(100vw-48px))]"
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        input.current?.focus()
      }}
      onCloseAutoFocus={(e) => {
        const waiting = pending.current
        if (!waiting) return
        // What it opens takes the focus; giving it back to the old element first would close that again.
        pending.current = null
        e.preventDefault()
        waiting.entry.run(waiting.query)
      }}
    >
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />
        <Input
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('palette.placeholder')}
          aria-label={t('palette.placeholder')}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={results.length > 0}
          aria-controls="palette-results"
          aria-activedescendant={results.length ? optionId(index) : undefined}
          data-testid="palette-input"
          className="h-9 pl-8.5"
        />
      </div>
      {results.length ? (
        <div ref={list} id="palette-results" role="listbox" aria-label={t('palette.results')} className="mt-2 max-h-96 overflow-y-auto" data-testid="palette-results">
          {sections.map((section) => (
            <div key={`${section.kind ?? 'all'}-${section.start}`} role="group" aria-labelledby={section.kind ? `palette-group-${section.start}` : undefined} aria-label={section.kind ? undefined : t('palette.results')}>
              {section.kind && (
                <div id={`palette-group-${section.start}`} role="presentation" className="px-2 pt-2 pb-1 text-xs font-medium text-subtle">
                  {t(`palette.group.${section.kind}`)}
                </div>
              )}
              {section.items.map((r, j) => {
                const i = section.start + j
                const Icon = r.icon
                // A message shows the line that matched; its session's name is the detail.
                const label = r.body !== undefined ? matchingLine(r.body, query) : r.label
                return (
                  <div
                    key={r.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === index}
                    // Picking keeps the focus in the input.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => run(r)}
                    onMouseMove={() => i !== index && setActive(i)}
                    data-palette-kind={r.kind}
                    className={cn('flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-base', i === index && 'bg-accent-soft')}
                  >
                    {Icon && <Icon className="size-4 shrink-0 text-subtle" aria-hidden />}
                    <span className="max-w-[60%] min-w-0 truncate text-text">{label}</span>
                    {r.detail && <span className="min-w-0 flex-1 truncate text-xs text-muted">{r.detail}</span>}
                    <span className="ml-auto flex shrink-0 items-center gap-2">
                      {!section.kind && (
                        <span className="text-2xs text-subtle" data-testid="palette-kind">
                          {t(`palette.kind.${r.kind}`)}
                        </span>
                      )}
                      {r.hint}
                    </span>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      ) : (
        <p role="status" className="mt-3 text-sm text-muted" data-testid="palette-empty">
          {t('palette.empty', { query: query.trim() })}
        </p>
      )}
    </Dialog>
  )
}
