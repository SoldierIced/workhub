import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  appOptions,
  HEALTH_FLOOR_CHOICES,
  HEALTH_REFRESH_CHOICES,
  HEALTH_THRESHOLD_RANGES,
  DEFAULT_HEALTH_REFRESH_MINUTES,
  type HealthThresholds,
  type Profile,
  type SecretChange
} from '@workhub/core'
import type { ConfigSnapshot } from '@shared/api'
import { Button, Input, Select, Switch } from '../components/atoms'
import { Card, CardBody, CardHeader, EmptyState, Field, SwitchRow } from '../components/molecules'
import { useI18n } from '../i18n/I18nProvider'
import type { MessageKey } from '../i18n/translate'
import {
  connectionToForm,
  emptyEnvironment,
  environmentIdProblems,
  environmentToForm,
  formToConnection,
  formToEnvironment,
  renameEnvironment,
  retypeEnvironmentId,
  withStockIndices,
  type ConnectionForm,
  type EnvironmentForm
} from '../lib/healthForm'
import { uniqueConnectionId } from '../lib/tickets'
import { isDirty, type SaveOutcome } from '../lib/unsavedChanges'
import { useUnsavedForm } from '../components/organisms/UnsavedChanges'
import { AlertRulesSettings } from './health/AlertRulesSettings'
import type { Run } from './settings/run'
import { ModuleOffNote } from './settings/shared'

const THRESHOLD_KEYS = Object.keys(HEALTH_THRESHOLD_RANGES) as (keyof typeof HEALTH_THRESHOLD_RANGES)[]

/**
 * Settings → Health: the Elasticsearch connection of a profile (the active one unless given), its
 * refresh interval and the environments to watch. `part` shows one half: the connection (the
 * Elastic page) or the environments and alert rules (the General page); each half saves on its own
 * and reports a draft only for what it shows.
 */
export function HealthSettings({ snap, run, focusSecret, profileId, onOpenModules, part = 'all' }: { snap: ConfigSnapshot; run: Run; focusSecret?: boolean; profileId?: string | null; onOpenModules?: () => void; part?: 'all' | 'connection' | 'general' }) {
  const showConnection = part !== 'general'
  const showGeneral = part !== 'connection'
  const { t } = useI18n()
  const profile = snap.config.profiles.find((p) => p.id === (profileId ?? snap.config.activeProfileId))
  const connection = snap.config.connections.find((c) => c.id === profile?.connections.health)
  const [demo, setDemo] = useState(false)
  const [form, setForm] = useState<ConnectionForm>(() => connectionToForm(connection))
  const [refresh, setRefresh] = useState<number>(profile?.health?.refreshMinutes ?? DEFAULT_HEALTH_REFRESH_MINUTES)
  const [envs, setEnvs] = useState<EnvironmentForm[]>(() => (profile?.health?.environments ?? []).map(environmentToForm))
  const [test, setTest] = useState<{ state: 'idle' | 'running' } | { state: 'ok' | 'failed'; text: string }>({ state: 'idle' })
  const [formError, setFormError] = useState<MessageKey | null>(null)
  // What each form held when it was loaded or last saved: the save bar shows while one differs.
  const [connBaseline, setConnBaseline] = useState<ConnectionForm>(form)
  const [envBaseline, setEnvBaseline] = useState(() => ({ refresh, envs }))

  // The form follows the profile: switching profile (or saving) loads what is stored.
  useEffect(() => {
    const nextForm = connectionToForm(connection)
    const nextRefresh = profile?.health?.refreshMinutes ?? DEFAULT_HEALTH_REFRESH_MINUTES
    const nextEnvs = (profile?.health?.environments ?? []).map(environmentToForm)
    setForm(nextForm)
    setConnBaseline(nextForm)
    setRefresh(nextRefresh)
    setEnvs(nextEnvs)
    setEnvBaseline({ refresh: nextRefresh, envs: nextEnvs })
    setTest({ state: 'idle' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id, connection?.id])

  useEffect(() => {
    void window.hub.health.get(profile?.id ?? null).then((v) => setDemo(v.state === 'demo'))
  }, [profile?.id])

  const connectionSave = useRef<() => Promise<SaveOutcome>>(async () => ({ ok: true }))
  const environmentsSave = useRef<() => Promise<SaveOutcome>>(async () => ({ ok: true }))
  useUnsavedForm({ dirty: showConnection && profile !== undefined && isDirty(connBaseline, form), draft: form, save: () => connectionSave.current(), discard: () => setForm(connBaseline) })
  useUnsavedForm({
    dirty: showGeneral && profile !== undefined && isDirty(envBaseline, { refresh, envs }),
    draft: { refresh, envs },
    save: () => environmentsSave.current(),
    discard: () => {
      setRefresh(envBaseline.refresh)
      setEnvs(envBaseline.envs)
    }
  })

  if (!profile) return <EmptyState compact title={t('health.settings.noProfile')} />

  const editable = !snap.loadError
  const stored = form.id !== null && snap.connectionsWithSecret.includes(form.id)
  const setConn = (patch: Partial<ConnectionForm>) => {
    setForm((f) => ({ ...f, ...patch }))
    setTest({ state: 'idle' })
  }
  const secretChange = (): SecretChange => (form.secret ? { action: 'set', value: form.secret } : { action: 'keep' })
  const connectionId = () => form.id ?? uniqueConnectionId('elasticsearch', snap.config.connections.map((c) => c.id))

  const missing = (): MessageKey | null => {
    if (!form.url.trim()) return 'health.settings.missing.url'
    if (form.auth === 'basic' && (!form.username.trim() || form.username.includes(':'))) return 'health.settings.missing.user'
    if (!form.secret && !stored) return 'health.settings.missing.secret'
    if (form.tls === 'pinned' && form.fingerprint.replace(/[^0-9a-fA-F]/g, '').length !== 64) return 'health.settings.missing.fingerprint'
    return null
  }

  const runTest = async () => {
    const gap = missing()
    if (gap) return setTest({ state: 'failed', text: t(gap) })
    setTest({ state: 'running' })
    const first = envs[0]
    const r = await window.hub.health.test(formToConnection(form, connectionId()), secretChange(), first?.errors || first?.traces || first?.metrics || undefined)
    setTest(r.ok ? { state: 'ok', text: t('health.settings.testOk', { account: r.account }) } : { state: 'failed', text: t('health.settings.testFailed', { error: r.error }) })
  }

  /** Saves the profile with what changed; the profile is read again because saving the connection may have changed the config. */
  const saveProfile = (patch: (p: Profile) => Profile) =>
    run(async () => {
      // Fresh, so two forms saved by one save bar (environments, alert rules) never undo each other.
      const latest = (await window.hub.config.get()).config.profiles.find((p) => p.id === profile.id) ?? profile
      return window.hub.config.saveProfile(patch(latest))
    })

  connectionSave.current = async () => {
    const gap = missing()
    if (gap) {
      setFormError(gap)
      return { ok: false, problem: t(gap) }
    }
    setFormError(null)
    const c = formToConnection(form, connectionId())
    if (!(await run(() => window.hub.config.saveConnection(c, secretChange())))) return { ok: false }
    if (!(await saveProfile((p) => ({ ...p, connections: { ...p.connections, health: c.id } })))) return { ok: false }
    const saved = { ...form, id: c.id, secret: '' }
    setForm(saved)
    setConnBaseline(saved)
    return { ok: true }
  }

  environmentsSave.current = async () => {
    if (envs.some((e) => !e.name.trim())) {
      setFormError('health.settings.invalidEnvironment')
      return { ok: false, problem: t('health.settings.invalidEnvironment') }
    }
    if (Object.keys(environmentIdProblems(envs)).length > 0) {
      setFormError('health.settings.invalidEnvironmentId')
      return { ok: false, problem: t('health.settings.invalidEnvironmentId') }
    }
    setFormError(null)
    if (!(await saveProfile((p) => ({ ...p, health: { ...p.health, refreshMinutes: refresh, environments: envs.map(formToEnvironment) } })))) return { ok: false }
    // Stored now: their ids no longer follow the names.
    const saved = envs.map((e) => (e.autoId ? { ...e, autoId: false } : e))
    setEnvs(saved)
    setEnvBaseline({ refresh, envs: saved })
    return { ok: true }
  }
  const fieldError = (key: MessageKey) => (formError === key ? t(key) : undefined)

  const idProblems = environmentIdProblems(envs)
  /** The id an environment had when it was loaded or last saved; none for a new one. */
  const storedId = (e: EnvironmentForm) => envBaseline.envs.find((b) => b.key === e.key && !b.autoId)?.id
  const updateEnv = (index: number, patch: Partial<EnvironmentForm>) => setEnvs((all) => all.map((e, i) => (i === index ? { ...e, ...patch } : e)))
  const addEnv = () => setEnvs((all) => [...all, emptyEnvironment(all.map((e) => e.id))])
  const setThreshold = (index: number, key: keyof HealthThresholds, value: number | boolean) =>
    setEnvs((all) => all.map((e, i) => (i === index ? { ...e, thresholds: { ...e.thresholds, [key]: value } } : e)))

  return (
    <div className="flex flex-col gap-4">
      {showConnection && <p className="text-base text-muted">{t('health.settings.intro')}</p>}
      {demo && showConnection && <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">{t('health.settings.demoNote')}</p>}
      {formError && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
          {t(formError)}
        </p>
      )}

      {/* The module switch lives in Settings → Modules and screens. */}
      {!profile.modules.health && onOpenModules && <ModuleOffNote module="health" onOpenModules={onOpenModules} />}

      {showConnection && (
        <Card>
          <CardHeader title={t('health.settings.connection')} help={t('help.health.connection')} />
          <CardBody className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('health.settings.url')} hint={t('health.settings.urlHint')} className="col-span-2" error={fieldError('health.settings.missing.url')}>
                <Input value={form.url} onChange={(e) => setConn({ url: e.target.value })} placeholder="https://elastic.example.com:9200" spellCheck={false} autoComplete="off" />
              </Field>
              <Field label={t('health.settings.auth')}>
                <Select
                  value={form.auth}
                  onChange={(v) => setConn({ auth: v === 'basic' ? 'basic' : 'apiKey' })}
                  options={[
                    { value: 'apiKey', label: t('health.settings.auth.apiKey') },
                    { value: 'basic', label: t('health.settings.auth.basic') }
                  ]}
                />
              </Field>
              {form.auth === 'basic' && (
                <Field label={t('health.settings.username')} error={fieldError('health.settings.missing.user')}>
                  <Input value={form.username} onChange={(e) => setConn({ username: e.target.value })} spellCheck={false} autoComplete="off" />
                </Field>
            )}
            <Field label={form.auth === 'basic' ? t('health.settings.secret.basic') : t('health.settings.secret.apiKey')} className={form.auth === 'basic' ? 'col-span-2' : ''} error={fieldError('health.settings.missing.secret')}>
              <Input type="password" autoFocus={focusSecret} value={form.secret} onChange={(e) => setConn({ secret: e.target.value })} placeholder={stored ? t('health.settings.secretStored') : ''} autoComplete="off" />
            </Field>
            <Field label={t('health.settings.tls')} help={t('help.health.tls')}>
              <Select
                value={form.tls}
                onChange={(v) => setConn({ tls: v === 'pinned' || v === 'insecure' ? v : 'system' })}
                options={[
                  { value: 'system', label: t('health.settings.tls.system') },
                  { value: 'pinned', label: t('health.settings.tls.pinned') },
                  { value: 'insecure', label: t('health.settings.tls.insecure') }
                ]}
              />
            </Field>
            {form.tls === 'pinned' && (
              <Field label={t('health.settings.fingerprint')} hint={t('health.settings.fingerprintHint')} error={fieldError('health.settings.missing.fingerprint')}>
                <Input value={form.fingerprint} onChange={(e) => setConn({ fingerprint: e.target.value })} spellCheck={false} className="font-mono" />
              </Field>
            )}
          </div>
          {form.tls === 'insecure' && <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">{t('health.settings.insecureWarning')}</p>}
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Button onClick={() => void runTest()} disabled={test.state === 'running'}>
              {test.state === 'running' ? t('health.settings.testing') : t('health.settings.test')}
            </Button>
            {(test.state === 'ok' || test.state === 'failed') && (
              <span role="status" className={test.state === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}>
                {test.text}
              </span>
            )}
          </div>
        </CardBody>
      </Card>
      )}

      {showGeneral && (
      <>
        <Card>
          <CardHeader
            title={t('health.settings.environments')}
            help={t('help.health.environments')}
            actions={
              <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" aria-hidden />} onClick={addEnv} disabled={!editable}>
                {t('health.settings.addEnvironment')}
              </Button>
            }
          />
          <CardBody className="flex flex-col gap-4">
            <p className="text-xs text-subtle">{t('health.settings.environmentsNote')}</p>
            <Field label={t('health.settings.refresh')} className="max-w-48">
              <Select
                value={String(refresh)}
                onChange={(v) => setRefresh(Number(v))}
                options={HEALTH_REFRESH_CHOICES.map((m) => ({ value: String(m), label: t('health.settings.refreshMinutes', { count: m }) }))}
              />
            </Field>
            <Field label={t('health.settings.floor')} hint={t('health.settings.floorHint')} className="max-w-96">
              <Select
                value={String(appOptions(snap.config).healthRefreshFloorMinutes)}
                onChange={(v) => void run(() => window.hub.config.saveOptions({ healthRefreshFloorMinutes: Number(v) }))}
                disabled={!editable}
                options={HEALTH_FLOOR_CHOICES.map((m) => ({ value: String(m), label: t('health.settings.refreshMinutes', { count: m }) }))}
              />
            </Field>
            {envs.length === 0 && <EmptyState compact title={t('health.settings.noEnvironments')} />}
            {envs.map((e, i) => (
              <details key={e.key} open={envs.length === 1 || !e.name || storedId(e) === undefined} className="rounded-md border border-border">
                <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-base font-medium">
                  <span className="flex-1">{e.name || t('health.settings.envName')}</span>
                  <button
                    type="button"
                    aria-label={t('health.settings.removeEnvironment', { name: e.name || e.id })}
                    className="inline-flex size-6 items-center justify-center rounded-sm text-subtle hover:bg-danger-soft hover:text-danger"
                    onClick={(ev) => {
                      ev.preventDefault()
                      setEnvs((all) => all.filter((_, j) => j !== i))
                    }}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                </summary>
                <div className="grid grid-cols-2 gap-4 border-t border-border p-3">
                  <Field label={t('health.settings.envName')} error={formError === 'health.settings.invalidEnvironment' && !e.name.trim() ? t('health.settings.invalidEnvironment') : undefined}>
                    <Input value={e.name} onChange={(ev) => setEnvs((all) => renameEnvironment(all, i, ev.target.value))} />
                  </Field>
                  <Field
                    label={t('health.settings.envId')}
                    hint={t('health.settings.envIdHint')}
                    error={idProblems[i] === 'invalid' ? t('health.settings.envIdInvalid') : idProblems[i] === 'duplicate' ? t('health.settings.envIdDuplicate') : undefined}
                  >
                    <Input value={e.id} onChange={(ev) => setEnvs((all) => retypeEnvironmentId(all, i, ev.target.value))} spellCheck={false} autoComplete="off" className="font-mono" />
                  </Field>
                  {storedId(e) !== undefined && storedId(e) !== e.id && !idProblems[i] && (
                    <p className="col-span-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">{t('health.settings.envIdChanged', { from: storedId(e) ?? '', to: e.id })}</p>
                  )}
                  <Field label={t('health.settings.envValues')} hint={t('health.settings.envValuesHint')}>
                    <Input value={e.values} onChange={(ev) => updateEnv(i, { values: ev.target.value })} placeholder="prod, production" spellCheck={false} />
                  </Field>
                  <Field label={t('health.settings.indexErrors')}>
                    <Input value={e.errors} onChange={(ev) => updateEnv(i, { errors: ev.target.value })} placeholder="logs-apm.error-*" spellCheck={false} className="font-mono" />
                  </Field>
                  <Field label={t('health.settings.indexTraces')}>
                    <Input value={e.traces} onChange={(ev) => updateEnv(i, { traces: ev.target.value })} placeholder="traces-apm-*" spellCheck={false} className="font-mono" />
                  </Field>
                  <Field label={t('health.settings.indexMetrics')}>
                    <Input value={e.metrics} onChange={(ev) => updateEnv(i, { metrics: ev.target.value })} placeholder="metrics-apm.internal-*" spellCheck={false} className="font-mono" />
                  </Field>
                  <div className="flex items-end">
                    <Button size="sm" variant="ghost" onClick={() => setEnvs((all) => all.map((x, j) => (j === i ? withStockIndices(x) : x)))}>
                      {t('health.settings.useStock')}
                    </Button>
                  </div>
                  <Field label={t('health.settings.k8sSuffix')} hint={t('health.settings.k8sSuffixHint')}>
                    <Input value={e.k8sSuffix} onChange={(ev) => updateEnv(i, { k8sSuffix: ev.target.value })} spellCheck={false} className="font-mono" />
                  </Field>
                  <Field label={t('health.settings.kibana')} hint={t('health.settings.kibanaHint')}>
                    <Input value={e.kibana} onChange={(ev) => updateEnv(i, { kibana: ev.target.value })} placeholder="https://kibana.example.com" spellCheck={false} />
                  </Field>
                  <div className="col-span-2">
                    <SwitchRow label={t('health.settings.kubeState')} hint={t('health.settings.kubeStateHint')}>
                      <Switch checked={e.kubeState} onChange={(on) => updateEnv(i, { kubeState: on })} />
                    </SwitchRow>
                  </div>
                  <details className="col-span-2">
                    <summary className="cursor-pointer text-sm font-medium text-muted">{t('health.settings.thresholds')}</summary>
                    <div className="mt-3 grid grid-cols-2 gap-4">
                      {THRESHOLD_KEYS.map((key) => (
                        <Field key={key} label={t(`health.settings.threshold.${key}` as MessageKey)}>
                          <Input
                            type="number"
                            min={HEALTH_THRESHOLD_RANGES[key][0]}
                            max={HEALTH_THRESHOLD_RANGES[key][1]}
                            value={e.thresholds[key]}
                            onChange={(ev) => setThreshold(i, key, Number(ev.target.value))}
                          />
                        </Field>
                      ))}
                      <div className="col-span-2">
                        <SwitchRow label={t('health.settings.threshold.silentServicesDegrade')}>
                          <Switch checked={e.thresholds.silentServicesDegrade} onChange={(on) => setThreshold(i, 'silentServicesDegrade', on)} />
                        </SwitchRow>
                      </div>
                    </div>
                  </details>
                </div>
              </details>
            ))}
          </CardBody>
        </Card>

        <AlertRulesSettings profile={profile} editable={editable} run={run} />
      </>
      )}
    </div>
  )
}
