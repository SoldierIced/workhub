import { Pause, Play, Square, Volume2 } from 'lucide-react'
import { useState } from 'react'
import { Spinner } from '../../../renderer/components/atoms'
import { useI18n } from '../../../renderer/i18n/I18nProvider'
import { fallbackNoticeKeys } from '../../../renderer/lib/listen'
import { useClient, useClientStatus } from '../../app-context'
import { phoneListen, usePhoneListenPhase, type PhoneListenPhase } from '../../listen'

const BUTTON = 'inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted active:bg-surface-hover disabled:opacity-45'

export function ListenButtons({ phase, disabled, onMain, onStop }: { phase: PhoneListenPhase; disabled: boolean; onMain: () => void; onStop: () => void }) {
  const { t } = useI18n()
  const label = { idle: t('chat.listen'), preparing: t('web.listen.preparing'), ready: t('web.listen.play'), playing: t('chat.listenPause'), paused: t('chat.listenResume') }[phase]
  const Icon = phase === 'playing' ? Pause : phase === 'idle' ? Volume2 : Play
  return (
    <div className="flex items-center">
      <button type="button" className={BUTTON} onClick={onMain} disabled={phase === 'preparing' || (phase === 'idle' && disabled)} data-testid="web-listen" data-phase={phase}>
        {phase === 'preparing' ? <Spinner className="size-4" /> : <Icon className="size-4" aria-hidden />}
        {label}
      </button>
      {phase !== 'idle' && (
        <button type="button" className={BUTTON} aria-label={t('chat.listenStop')} onClick={onStop} data-testid="web-listen-stop">
          <Square className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  )
}

/** Listen under a reply: the computer summarizes it and makes the sound, the phone plays it. */
export function ListenRow({ sessionId, itemId, text }: { sessionId: string; itemId: number; text: string }) {
  const { t, locale } = useI18n()
  const client = useClient()
  const online = useClientStatus().state === 'online'
  const player = phoneListen((channel, ...args) => client.transport.invoke(channel, ...args))
  const key = `${sessionId}:${itemId}`
  const phase = usePhoneListenPhase(player, key)
  const [notice, setNotice] = useState<string | null>(null)
  const start = () => {
    setNotice(null)
    // The computer reads a shorter part anyway; a very long message would not fit one frame.
    void player.start(key, sessionId, text.slice(0, 40_000), locale).then((outcome) => {
      if (outcome.kind === 'played' && outcome.notice) setNotice(fallbackNoticeKeys({ kind: 'fallback', ...outcome.notice }).map((k) => t(k)).join(' '))
      else if (outcome.kind === 'silent') setNotice(t('web.listen.silent'))
      else if (outcome.kind === 'failed') setNotice(t('web.listen.failed'))
    })
  }
  return (
    <div className="-mt-1">
      <ListenButtons phase={phase} disabled={!online} onMain={() => (phase === 'idle' ? start() : phase === 'playing' ? player.pause() : player.resume())} onStop={() => player.stop()} />
      {notice && (
        <p role="status" className="px-2 pb-1 text-xs text-warning">
          {notice}
        </p>
      )}
    </div>
  )
}
