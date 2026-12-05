import { useEffect, useId, useState, type ReactNode } from 'react'
import { AUTOMATION_EFFORTS, CLAUDE_PERMISSION_MODES, fillFromPreset, supportsClearContext, type AutomationDefinition, type EffectiveAgent, type WatchedChannel } from '@workhub/core'
import type { AgentOptionsView } from '@shared/api'
import { Button, Input, Kbd, Select, Switch, Textarea } from '../../components/atoms'
import { Dialog, Field, SwitchRow } from '../../components/molecules'
import { UnsavedPrompt, SAVE_SHORTCUT } from '../../components/organisms/UnsavedChanges'
import { useI18n } from '../../i18n/I18nProvider'
import { matchesShortcut } from '../../lib/shortcuts'
import { isDirty } from '../../lib/unsavedChanges'
import { useAgentOptions, withCurrent } from '../../lib/agentOptions'
import { LimitsSection } from './LimitsSection'
import { TriggerSection } from './TriggerSection'
import { automationForSave, showTriggerValues, triggerKindsOf, TRIGGER_KINDS, type TriggerKind } from './triggers'

/** "Fill from preset": builds a fresh automation whose content replaces the form (the id stays). */
export interface AutomationPreset {
  id: string
  label: string
  build: () => AutomationDefinition
  /** The triggers it is about, picked even while their values are empty (a Slack preset with no channel watched yet). */
  kinds?: TriggerKind[]
}

export interface AutomationEditorProps {
  automation: AutomationDefinition | null
  /** Triggers to pick on open besides those the automation already has (the preset it came from). */
  startKinds?: TriggerKind[]
  agents: EffectiveAgent[]
  channels: WatchedChannel[]
  presets?: AutomationPreset[]
  onClose: () => void
  onSave: (a: AutomationDefinition) => Promise<boolean>
}

const kindsOn = (a: AutomationDefinition, extra: readonly TriggerKind[] = []): TriggerKind[] => {
  const set = new Set([...triggerKindsOf(a.triggers), ...extra])
  return TRIGGER_KINDS.filter((k) => set.has(k))
}

/**
 * The automation's form (q15 C): name and "On" first, then how it starts (three cards, only the
 * picked trigger's fields), what it does, where it runs, and its limits folded into one line.
 */
export function AutomationEditor({ automation, startKinds, agents, channels, presets = [], onClose, onSave }: AutomationEditorProps) {
  const { t } = useI18n()
  const [form, setForm] = useState<AutomationDefinition | null>(automation)
  const [shown, setShown] = useState<TriggerKind[]>(() => (automation ? kindsOn(automation, startKinds) : []))
  const [otherChannel, setOtherChannel] = useState('')
  // Closing with changes asks first: save, discard or keep editing.
  const [asking, setAsking] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setForm(automation)
    setShown(automation ? kindsOn(automation, startKinds) : [])
    setOtherChannel('')
    // startKinds comes with the automation it opens, so the automation alone says when to reset.
  }, [automation])
  // Every hook runs before the early return below: the editor mounts with no automation and gets one later.
  const { options } = useAgentOptions(form?.agentKey)
  if (!form || !automation) return null
  const draft = automationForSave(form, shown)
  const dirty = isDirty(automation, draft) || otherChannel.trim() !== ''
  const save = async () => {
    if (saving) return false
    setSaving(true)
    const ok = await onSave(automationForSave(form, shown)).finally(() => setSaving(false))
    if (ok) onClose()
    return ok
  }
  const close = () => (dirty ? setAsking(true) : onClose())

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title={t('automations.editor.title')}
      className="w-[min(720px,calc(100vw-48px))]"
      footer={
        <>
          {dirty && (
            <span role="status" className="mr-auto self-center text-sm font-medium text-text" data-testid="automation-unsaved">
              {t('unsaved.changes')}
            </span>
          )}
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={saving} onClick={() => void save()} data-testid="automation-save">
            {t('automations.editor.save')}
            <Kbd shortcut={SAVE_SHORTCUT} className="text-accent-fg/75" />
          </Button>
        </>
      }
    >
      <div
        className="-mr-2 flex max-h-[65vh] flex-col gap-4 overflow-y-auto pr-2"
        data-testid="automation-editor"
        onKeyDown={(e) => {
          if (!matchesShortcut(e, SAVE_SHORTCUT, window.hub.platform)) return
          e.preventDefault()
          void save()
        }}
      >
        <AutomationForm
          form={form}
          setForm={setForm}
          shown={shown}
          onShown={(kinds) => {
            setShown(kinds)
            setForm(showTriggerValues(form, kinds))
          }}
          agents={agents}
          channels={channels}
          presets={presets}
          onPreset={(p) => {
            const next = fillFromPreset(form, p.build())
            const kinds = kindsOn(next, p.kinds)
            setShown(kinds)
            setForm(showTriggerValues(next, kinds))
          }}
          options={options}
          otherChannel={otherChannel}
          onOtherChannel={setOtherChannel}
          onOpenChannels={() => window.hub.setup.openSettings('slack')}
        />
      </div>
      <UnsavedPrompt
        open={asking}
        saving={saving}
        onAnswer={(choice) => {
          setAsking(false)
          if (choice === 'discard') onClose()
          else if (choice === 'save') void save()
        }}
      />
    </Dialog>
  )
}

export interface AutomationFormProps {
  form: AutomationDefinition
  setForm: (form: AutomationDefinition) => void
  shown: TriggerKind[]
  onShown: (kinds: TriggerKind[]) => void
  agents: EffectiveAgent[]
  channels: WatchedChannel[]
  presets: AutomationPreset[]
  onPreset: (preset: AutomationPreset) => void
  /** The models and modes the chosen agent offers; null while they load. */
  options: AgentOptionsView | null
  otherChannel: string
  onOtherChannel: (value: string) => void
  onOpenChannels: () => void
  /** Opens "Limits and notifications" (tests). */
  limitsOpen?: boolean
}

/** The editor's body, without the dialog: renders on its own, so tests can read it. */
export function AutomationForm({ form, setForm, shown, onShown, agents, channels, presets, onPreset, options, otherChannel, onOtherChannel, onOpenChannels, limitsOpen }: AutomationFormProps) {
  const { t } = useI18n()
  const enabledId = useId()
  const set = (patch: Partial<AutomationDefinition>) => setForm({ ...form, ...patch })
  const chosen = agents.find((a) => a.key === form.agentKey)
  const native = chosen?.agent.adapter === 'native'
  const agentOptions = agents.some((a) => a.key === form.agentKey) ? agents : [...agents, { key: form.agentKey, label: form.agentKey } as EffectiveAgent]

  return (
    <>
      {presets.length > 0 && (
        <div className="flex items-center justify-end gap-2" data-testid="automation-presets">
          <span className="text-sm text-muted">{t('automations.preset.fill')}</span>
          {presets.map((p) => (
            <Button key={p.id} size="sm" variant="secondary" onClick={() => onPreset(p)}>
              {p.label}
            </Button>
          ))}
        </div>
      )}

      {/* Whether it runs is decided next to its name, not at the bottom of the form. */}
      <div className="flex items-end gap-4">
        <Field label={t('automations.field.name')} className="min-w-0 flex-1">
          <Input value={form.name} onChange={(e) => set({ name: e.target.value })} data-testid="automation-name" />
        </Field>
        <div className="flex h-8 shrink-0 items-center gap-2">
          <label htmlFor={enabledId} className="text-base text-text">
            {t('automations.field.enabled')}
          </label>
          <Switch id={enabledId} checked={form.enabled} onChange={(enabled) => set({ enabled })} />
        </div>
      </div>

      <TriggerSection form={form} set={set} shown={shown} onShown={onShown} channels={channels} otherChannel={otherChannel} onOtherChannel={onOtherChannel} onOpenChannels={onOpenChannels} />

      <FormSection title={t('automations.section.what')} testId="automation-what">
        <Field label={t('automations.field.prompt')} hint={t('automations.field.promptHint')}>
          <Textarea rows={3} value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('automations.field.agent')}>
            <Select value={form.agentKey} onChange={(agentKey) => set({ agentKey, model: undefined, effort: undefined, permissionMode: undefined })} options={agentOptions.map((a) => ({ value: a.key, label: a.label }))} />
          </Field>
          <Field label={t('automations.field.model')}>
            <Select
              value={form.model ?? ''}
              onChange={(model) => set({ model: model || undefined })}
              options={[{ value: '', label: t('automations.option.default') }, ...withCurrent(options?.models.map((m) => ({ value: m.id, label: m.name })) ?? [], form.model)]}
            />
          </Field>
          {native && (
            <Field label={t('automations.field.effort')}>
              <Select
                value={form.effort ?? ''}
                onChange={(effort) => set({ effort: effort || undefined })}
                options={[{ value: '', label: t('automations.option.default') }, ...AUTOMATION_EFFORTS.map((e) => ({ value: e, label: t(`automations.effort.${e}` as 'automations.effort.low') }))]}
              />
            </Field>
          )}
          {(native || (options?.modes.length ?? 0) > 0) && (
            <Field label={t('automations.field.permission')} hint={t('automations.field.permissionHint')}>
              <Select
                value={form.permissionMode ?? ''}
                onChange={(permissionMode) => set({ permissionMode: permissionMode || undefined })}
                options={[
                  { value: '', label: t('automations.option.default') },
                  ...withCurrent(
                    native ? CLAUDE_PERMISSION_MODES.map((m) => ({ value: m, label: t(`automations.permission.${m}` as 'automations.permission.default') })) : (options?.modes.map((m) => ({ value: m.id, label: m.name })) ?? []),
                    form.permissionMode
                  )
                ]}
              />
            </Field>
          )}
        </div>
      </FormSection>

      <FormSection title={t('automations.section.where')} testId="automation-where">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('automations.field.folder')}>
            <Input value={form.folder} onChange={(e) => set({ folder: e.target.value })} />
          </Field>
          <Field label={t('automations.field.view')}>
            <Select
              value={form.view}
              onChange={(v) => set({ view: v === 'console' ? 'console' : 'app' })}
              options={[
                { value: 'app', label: t('automations.view.app') },
                { value: 'console', label: t('automations.view.console') }
              ]}
            />
          </Field>
          <Field label={t('automations.field.policy')} hint={t(form.sessionPolicy === 'reuse' ? 'automations.policy.reuseHint' : 'automations.policy.newEachRunHint')}>
            <Select
              value={form.sessionPolicy}
              onChange={(v) => set({ sessionPolicy: v === 'newEachRun' ? 'newEachRun' : 'reuse' })}
              options={[
                { value: 'reuse', label: t('automations.policy.reuse') },
                { value: 'newEachRun', label: t('automations.policy.newEachRun') }
              ]}
            />
          </Field>
        </div>
        <div className="flex flex-col">
          {supportsClearContext(chosen?.agent.adapter, form.view) && (
            <SwitchRow label={t('automations.field.clearContext')} hint={t('automations.field.clearContextHint')}>
              <Switch checked={form.clearContext === true} onChange={(clearContext) => set({ clearContext })} />
            </SwitchRow>
          )}
          <SwitchRow label={t('automations.field.receivesReplies')} hint={t('automations.field.receivesRepliesHint')}>
            <Switch checked={form.receivesChatReplies} onChange={(receivesChatReplies) => set({ receivesChatReplies })} />
          </SwitchRow>
        </div>
      </FormSection>

      <LimitsSection form={form} set={set} defaultOpen={limitsOpen} />
    </>
  )
}

/** A headed block of the form, under a rule. */
function FormSection({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4" aria-labelledby={id} data-testid={testId}>
      <h3 id={id} className="text-md font-semibold text-text">
        {title}
      </h3>
      {children}
    </section>
  )
}
