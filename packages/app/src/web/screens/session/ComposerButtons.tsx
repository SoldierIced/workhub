import { ArrowUp, Square } from 'lucide-react'
import { useI18n } from '../../../renderer/i18n/I18nProvider'

/**
 * The buttons beside the phone's prompt box. While the agent works, Stop is there, and Send joins it
 * as soon as there is text: a message sent then goes into the running turn, or waits for the next one.
 */
export function ComposerButtons({ busy, hasText, canSend, onStop }: { busy: boolean; hasText: boolean; canSend: boolean; onStop: () => void }) {
  const { t } = useI18n()
  return (
    <>
      {busy && (
        <button type="button" aria-label={t('web.session.stop')} onClick={onStop} className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border-strong bg-surface text-text">
          <Square className="size-4" aria-hidden />
        </button>
      )}
      {(!busy || hasText) && (
        <button type="submit" aria-label={t('web.session.send')} disabled={!canSend || !hasText} className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-fg disabled:opacity-45">
          <ArrowUp className="size-5" aria-hidden />
        </button>
      )}
    </>
  )
}
