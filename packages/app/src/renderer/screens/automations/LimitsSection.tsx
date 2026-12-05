import { ChevronRight } from 'lucide-react'
import { useId, useState } from 'react'
import type { AutomationDefinition, AutomationNotify } from '@workhub/core'
import { Input, Select } from '../../components/atoms'
import { Field } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { limitsSummary } from './triggers'

const num = (v: string, fallback: number) => (Number.isFinite(Number(v)) && v.trim() !== '' ? Number(v) : fallback)

/**
 * "Limits and notifications": closed, one line says every limit; "Change…" opens the fields under
 * it. The row stays where it is when it opens.
 */
export function LimitsSection({ form, set, defaultOpen = false }: { form: AutomationDefinition; set: (patch: Partial<AutomationDefinition>) => void; defaultOpen?: boolean }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  const limits = form.limits
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4" aria-labelledby={`${panelId}-h`} data-testid="automation-limits">
      <h3 id={`${panelId}-h`} className="text-md font-semibold text-text">
        {t('automations.section.limits')}
      </h3>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        data-testid="automation-limits-toggle"
        className="flex h-10 w-full items-center gap-2 rounded-md border border-border bg-surface px-3 text-left transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <ChevronRight className={cn('size-3.5 shrink-0 text-subtle transition-transform duration-150', open && 'rotate-90')} aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm text-muted" data-testid="automation-limits-summary">
          {limitsSummary(form, t)}
        </span>
        <span className="shrink-0 text-sm text-muted">{t(open ? 'automations.limits.hide' : 'automations.limits.change')}</span>
      </button>
      {open && (
        <div id={panelId} className="grid items-end gap-3 sm:grid-cols-3">
          <Field label={t('automations.field.maxRuns')}>
            <Input type="number" min={1} value={limits.maxRuns} onChange={(e) => set({ limits: { ...limits, maxRuns: Math.max(1, num(e.target.value, 1)) } })} />
          </Field>
          <Field label={t('automations.field.perMinutes')}>
            <Input type="number" min={1} value={limits.perMinutes} onChange={(e) => set({ limits: { ...limits, perMinutes: Math.max(1, num(e.target.value, 1)) } })} />
          </Field>
          <Field label={t('automations.field.maxPerDay')}>
            <Input type="number" min={1} placeholder={t('automations.limits.noDayMax')} value={limits.maxPerDay ?? ''} onChange={(e) => set({ limits: { ...limits, maxPerDay: e.target.value.trim() ? Math.max(1, num(e.target.value, 1)) : null } })} />
          </Field>
          <Field label={t('automations.field.usage')}>
            <Input type="number" min={1} max={100} value={form.usageThreshold} onChange={(e) => set({ usageThreshold: Math.min(100, Math.max(1, num(e.target.value, 85))) })} />
          </Field>
          <Field label={t('automations.field.timeout')}>
            <Input type="number" min={1} value={form.runTimeoutMinutes} onChange={(e) => set({ runTimeoutMinutes: Math.max(1, num(e.target.value, 30)) })} />
          </Field>
          <Field label={t('automations.field.notify')} help={t('automations.field.notifyHint')}>
            <Select
              value={form.notify ?? 'failures'}
              onChange={(notify) => set({ notify: notify as AutomationNotify })}
              options={(['failures', 'always', 'never'] as const).map((value) => ({ value, label: t(`automations.notify.${value}`) }))}
            />
          </Field>
        </div>
      )}
    </section>
  )
}
