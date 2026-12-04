import { useCallback, useEffect, useState } from 'react'
import type { MixpanelSignInResult, MixpanelSignInStatus } from '@shared/mixpanel-signin-api'
import { Button, Spinner } from '../../components/atoms'
import { Field } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'

/** The text of a sign-in that did not end signed in. */
export function signInFailureKey(result: Extract<MixpanelSignInResult, { ok: false }>): MessageKey {
  const keys: Record<typeof result.reason, MessageKey> = {
    timeout: 'settingsConnections.mixpanel.failed.timeout',
    denied: 'settingsConnections.mixpanel.failed.denied',
    cancelled: 'settingsConnections.mixpanel.failed.cancelled',
    failed: 'settingsConnections.mixpanel.failed.failed',
    noConnection: 'settingsConnections.mixpanel.failed.noConnection',
    notSignInMode: 'settingsConnections.mixpanel.failed.notSignInMode',
    region: 'settingsConnections.mixpanel.failed.region'
  }
  return keys[result.reason]
}

type Phase = { state: 'idle' } | { state: 'waiting' } | { state: 'failed'; key: MessageKey; detail: string }

/**
 * The "Sign in with Mixpanel" (or MoEngage) row of a connection in sign-in mode: whether it is signed in, and the
 * buttons to sign in (the browser opens; the connection is saved first when it has changes), to
 * stop waiting and to sign out. A new connection is saved and opened again first.
 */
export function MixpanelSignInField({ connectionId, saveFirst, vendor = 'mixpanel' }: { connectionId: string | null; saveFirst: () => Promise<boolean>; vendor?: 'mixpanel' | 'moengage' }) {
  const { t, formatDate } = useI18n()
  const [status, setStatus] = useState<MixpanelSignInStatus | null>(null)
  const [phase, setPhase] = useState<Phase>({ state: 'idle' })

  const load = useCallback(() => {
    if (!connectionId) return
    window.hub.mixpanelSignIn.status(connectionId).then(setStatus, () => setStatus(null))
  }, [connectionId])
  useEffect(load, [load])

  const signIn = async () => {
    if (!connectionId) return
    if (!(await saveFirst())) return
    setPhase({ state: 'waiting' })
    const result = await window.hub.mixpanelSignIn.start(connectionId).catch((e: unknown): MixpanelSignInResult => ({ ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) }))
    setPhase(result.ok ? { state: 'idle' } : { state: 'failed', key: signInFailureKey(result), detail: result.detail ?? '' })
    load()
  }
  const cancel = () => connectionId && void window.hub.mixpanelSignIn.cancel(connectionId)
  const signOut = async () => {
    if (!connectionId) return
    await window.hub.mixpanelSignIn.signOut(connectionId)
    setPhase({ state: 'idle' })
    load()
  }

  const waiting = phase.state === 'waiting'
  const state = !connectionId
    ? t('settingsConnections.mixpanel.saveFirst')
    : status?.signedIn
      ? status.signedInAt
        ? t('settingsConnections.mixpanel.signedIn', { date: formatDate(status.signedInAt, { dateStyle: 'medium', timeStyle: 'short' }) })
        : t('settingsConnections.mixpanel.signedInNoDate')
      : t('settingsConnections.mixpanel.notSignedIn')
  return (
    <Field label={t(vendor === 'moengage' ? 'settingsConnections.moengage.account' : 'settingsConnections.mixpanel.account')} hint={t(vendor === 'moengage' ? 'settingsConnections.moengage.accountHint' : 'settingsConnections.mixpanel.accountHint')} className="col-span-2">
      <div className="flex flex-col gap-1.5" data-testid="mixpanel-sign-in">
        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className={status?.signedIn ? 'text-sm text-success' : 'text-sm text-muted'}>
            {waiting ? t('settingsConnections.mixpanel.waiting') : state}
          </span>
          <span className="flex-1" />
          {waiting ? (
            <>
              <Spinner className="size-3.5" />
              <Button size="sm" onClick={cancel}>
                {t('settingsConnections.mixpanel.cancel')}
              </Button>
            </>
          ) : (
            <>
              {status?.signedIn && (
                <Button size="sm" onClick={() => void signOut()}>
                  {t('settingsConnections.mixpanel.signOut')}
                </Button>
              )}
              <Button size="sm" variant={status?.signedIn ? undefined : 'primary'} disabled={!connectionId} onClick={() => void signIn()} data-testid="mixpanel-sign-in-button">
                {t(status?.signedIn ? 'settingsConnections.mixpanel.signInAgain' : 'settingsConnections.mixpanel.signIn')}
              </Button>
            </>
          )}
        </div>
        {phase.state === 'failed' && (
          <p role="alert" className="text-sm text-danger">
            {t(phase.key, { detail: phase.detail })}
          </p>
        )}
      </div>
    </Field>
  )
}
