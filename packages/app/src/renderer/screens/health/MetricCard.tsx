import { useState, type KeyboardEvent, type Ref } from 'react'
import { Check, ExternalLink, Pencil, X } from 'lucide-react'
import type { MetricRow, MetricsRenameResult } from '@shared/metrics-api'
import { Spinner } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { cn } from '../../lib/cn'

const LABEL_MAX = 80

const RENAME_FAILED: Record<Exclude<MetricsRenameResult, { ok: true }>['reason'], MessageKey> = {
  invalid: 'metrics.card.renameInvalid',
  noFile: 'metrics.card.renameNoFile',
  unknown: 'metrics.card.renameUnknown'
}

/**
 * A metric's name with a pencil that edits it in place: Enter or the check saves it in the
 * profile's metrics file, Escape or the cross leaves it as it was. The id never changes, so alert
 * rules and flow maps that name the metric keep working.
 */
export function MetricLabel({ row, profileId, className, labelClassName = 'font-medium', as: Name = 'span', nameRef }: { row: Pick<MetricRow, 'id' | 'label' | 'link'>; profileId: string; className?: string; /** The name's weight (and size, when it differs from the parent's). */ labelClassName?: string; /** The name's element: a heading where the name titles a panel (the metric sheet). */ as?: 'span' | 'h2'; /** The heading, so the panel it titles can move the focus to it (it can take focus, not a Tab stop). */ nameRef?: Ref<HTMLHeadingElement> }) {
  const { t } = useI18n()
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const cancel = () => {
    setDraft(null)
    setProblem(null)
  }
  const save = async () => {
    if (draft === null) return
    const label = draft.trim()
    if (label === row.label) return cancel()
    if (label.length === 0 || label.length > LABEL_MAX) return setProblem(t('metrics.card.renameInvalid'))
    setSaving(true)
    try {
      const result = await window.hub.metrics.rename(profileId, row.id, label)
      if (result.ok) cancel()
      else setProblem(t(RENAME_FAILED[result.reason]))
    } catch (err) {
      setProblem(t('metrics.card.renameFailed', { message: err instanceof Error ? err.message : String(err) }))
    } finally {
      setSaving(false)
    }
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      void save()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
  }
  if (draft !== null) {
    return (
      <div className={cn('min-w-0', className)}>
        <div className="flex items-center gap-1">
          <input
            autoFocus
            value={draft}
            maxLength={LABEL_MAX}
            disabled={saving}
            aria-label={t('metrics.card.renameLabel')}
            aria-invalid={problem !== null}
            onChange={(e) => {
              setDraft(e.target.value)
              setProblem(null)
            }}
            onKeyDown={onKey}
            className="h-7 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-2 text-sm font-medium text-text outline-none focus:border-accent"
            data-testid="metric-rename-input"
          />
          <button type="button" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-hover hover:text-text" aria-label={t('metrics.card.renameSave')} title={t('metrics.card.renameSave')} disabled={saving} onClick={() => void save()}>
            {saving ? <Spinner /> : <Check className="size-3.5" aria-hidden />}
          </button>
          <button type="button" className="grid size-7 place-items-center rounded-md text-muted hover:bg-surface-hover hover:text-text" aria-label={t('metrics.card.renameCancel')} title={t('metrics.card.renameCancel')} disabled={saving} onClick={cancel}>
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
        {problem && (
          <p role="alert" className="mt-1 text-xs text-danger" data-testid="metric-rename-error">
            {problem}
          </p>
        )}
      </div>
    )
  }
  return (
    <span className={cn('group/label flex min-w-0 items-center gap-1.5', className)}>
      <Name
        ref={Name === 'h2' ? nameRef : undefined}
        {...(Name === 'h2' && nameRef ? { tabIndex: -1 } : {})}
        className={cn('truncate text-text', Name === 'h2' && nameRef && 'rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40', labelClassName)}
        title={row.label}
        data-testid="metric-label"
      >
        {row.label}
      </Name>
      <button
        type="button"
        className="shrink-0 rounded text-subtle opacity-60 hover:text-text hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 group-hover/label:opacity-100"
        title={t('metrics.card.rename', { name: row.label })}
        aria-label={t('metrics.card.rename', { name: row.label })}
        onClick={() => setDraft(row.label)}
        data-testid="metric-rename"
      >
        <Pencil className="size-3.5" aria-hidden />
      </button>
      {row.link && (
        <button
          type="button"
          className="shrink-0 text-muted hover:text-text focus-visible:text-text focus-visible:outline-none"
          title={t('metrics.panel.openLink', { name: row.label })}
          aria-label={t('metrics.panel.openLink', { name: row.label })}
          onClick={() => window.hub.openExternal(row.link!, profileId)}
        >
          <ExternalLink className="size-3.5" aria-hidden />
        </button>
      )}
    </span>
  )
}
