import { useEffect, useId, useState } from 'react'
import type { SaveSkillResult } from '@shared/api'
import { Button } from '../../components/atoms'
import { Dialog, useToast } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'

/** Why a save was refused. */
export type SaveFailure = Extract<SaveSkillResult, { ok: false }>['reason']

/** The textarea of the editor with its label and the one line of help under it. */
export function EditSkillBody({ skill, text, loading, onText }: { skill: string; text: string; loading: boolean; onText: (text: string) => void }) {
  const { t } = useI18n()
  const id = useId()
  if (loading) return <p className="text-sm text-muted">{t('agentTools.edit.loading')}</p>
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm">
        {t('agentTools.edit.label', { skill })}
      </label>
      <textarea
        id={id}
        value={text}
        onChange={(e) => onText(e.target.value)}
        spellCheck={false}
        rows={16}
        className="w-full resize-y rounded-md border border-border bg-surface p-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        data-testid="edit-skill-text"
      />
      <p className="text-xs text-subtle">{t('agentTools.edit.help')}</p>
    </div>
  )
}

/** The buttons of the editor; a refused save is said next to them. */
export function EditSkillFooter(props: {
  edited: boolean
  changed: boolean
  busy: boolean
  failure: SaveFailure | null
  onSave: () => void
  onRestore: () => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  return (
    <>
      {props.failure && (
        <p role="alert" className="mr-auto self-center text-xs text-danger" data-testid="edit-skill-error">
          {t(`agentTools.edit.error.${props.failure}`)}
        </p>
      )}
      {props.edited && (
        <Button variant="ghost" disabled={props.busy} onClick={props.onRestore} data-testid="edit-skill-restore">
          {t('agentTools.edit.restore')}
        </Button>
      )}
      <Button variant="ghost" disabled={props.busy} onClick={props.onCancel}>
        {t('agentTools.edit.cancel')}
      </Button>
      <Button disabled={props.busy || !props.changed} onClick={props.onSave} data-testid="edit-skill-save">
        {t('agentTools.edit.save')}
      </Button>
    </>
  )
}

/**
 * Settings → Agents → Workhub tools › Edit: the user's version of a shipped skill. Saving installs
 * it in the copies Workhub made; Restore brings Workhub's text back and the skill can be edited again.
 */
export function EditSkillDialog({ skill, onClose, onChanged }: { skill: string | null; onClose: () => void; onChanged: () => void }) {
  const { t } = useI18n()
  const toast = useToast()
  const [loaded, setLoaded] = useState<{ text: string; edited: boolean } | null>(null)
  const [text, setText] = useState('')
  const [failure, setFailure] = useState<SaveFailure | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!skill) return
    // An answer for a skill that is no longer the one open is dropped: it must not land under another title.
    let alive = true
    setLoaded(null)
    setFailure(null)
    window.hub.agentTools.skillText(skill).then(
      (r) => {
        if (!alive) return
        setLoaded({ text: r.text, edited: r.edited })
        setText(r.text)
      },
      () => alive && onClose()
    )
    return () => {
      alive = false
    }
    // `onClose` is a fresh function at every render of the parent; the skill alone starts a load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skill])
  const fail = (e: unknown) => toast(t('agentTools.failed', { error: e instanceof Error ? e.message : String(e) }), 'danger')
  const save = async () => {
    if (!skill) return
    setBusy(true)
    setFailure(null)
    try {
      const r = await window.hub.agentTools.saveSkill(skill, text)
      if (!r.ok) return setFailure(r.reason)
      toast(t('agentTools.edit.saved', { count: r.updated.length }))
      onChanged()
      onClose()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const restore = async () => {
    if (!skill) return
    setBusy(true)
    setFailure(null)
    try {
      const r = await window.hub.agentTools.restoreSkill(skill)
      if (!r.ok) return setFailure(r.reason)
      toast(t('agentTools.edit.restored', { count: r.updated.length }))
      onChanged()
      onClose()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={skill !== null}
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t('agentTools.edit.title', { skill: skill ?? '' })}
      description={t('agentTools.edit.description')}
      className="w-[min(720px,calc(100vw-48px))]"
      footer={
        <EditSkillFooter
          edited={loaded?.edited ?? false}
          changed={loaded !== null && text !== loaded.text}
          busy={busy || loaded === null}
          failure={failure}
          onSave={() => void save()}
          onRestore={() => void restore()}
          onCancel={onClose}
        />
      }
    >
      <EditSkillBody skill={skill ?? ''} text={text} loading={loaded === null} onText={setText} />
    </Dialog>
  )
}
