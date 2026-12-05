import type { ReactNode } from 'react'
import { StateDot, type Tone } from '../../components/atoms'
import { ListRow } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import type { MessageKey } from '../../i18n/translate'
import { folderName, needsYou, type Attention } from '../../lib/home'
import { sessionName } from '../../lib/sessionGroups'
import type { SessionData } from '../../store'

const ATTENTION: Record<Attention, { tone: Tone; action: MessageKey }> = {
  needsReply: { tone: 'warning', action: 'home.action.answer' },
  error: { tone: 'danger', action: 'home.action.open' },
  ready: { tone: 'success', action: 'home.action.review' },
  working: { tone: 'info', action: 'home.action.open' }
}

/** Rows "Needs you" shows before "N more". */
const SHOWN = 6

/**
 * Home's "Needs you": one heading line ("sessions · all quiet", and how many are working), and under
 * it, only when some session waits for the user, one list of them: an answer first, then a failure,
 * then a turn to read. A session is named as the sidebar names it; its agent goes to the second line.
 */
export function NeedsYou({ sessions, onOpenSession, children }: { sessions: SessionData[]; onOpenSession: (id: string) => void; children?: ReactNode }) {
  const { t, tn } = useI18n()
  const { rows, working } = needsYou(sessions)
  const summary = [rows.length ? t('home.needsYouCount', { count: rows.length }) : t('home.needsYouQuiet'), working ? tn('home.needs.working', working) : null].filter(Boolean).join(' · ')
  return (
    <section aria-labelledby="needs-you" className="flex flex-col gap-2.5" data-testid="home-needs-you">
      <div className="flex items-baseline gap-2">
        <h2 id="needs-you" className="text-md font-semibold">
          {t('home.needsYou')}
        </h2>
        <span className="truncate text-sm text-muted" data-testid="home-needs-you-summary">
          {summary}
        </span>
      </div>
      {rows.length > 0 && (
        // Two columns only when there are two rows to fill them: one row alone takes the card's width.
        <ul aria-label={t('home.needs.list')} className={cn('grid grid-cols-1 gap-1.5 rounded-lg border border-border bg-surface p-3 shadow-sm', rows.length > 1 && '@min-[760px]:grid-cols-2')} data-testid="home-needs-you-list">
          {rows.slice(0, SHOWN).map(({ session: s, attention }) => {
            const meta = ATTENTION[attention]
            const second = [s.view.agentName, folderName(s.view.cwd), t(`state.${s.view.state}`)].filter(Boolean).join(' · ')
            return (
              <li key={s.view.id} className="min-w-0">
                <ListRow
                  className="bg-surface-hover/60"
                  leading={<StateDot tone={meta.tone} />}
                  title={<span className="font-semibold">{sessionName(s)}</span>}
                  subtitle={second}
                  trailing={<span className="font-medium text-accent">{t(meta.action)}</span>}
                  onClick={() => onOpenSession(s.view.id)}
                />
              </li>
            )
          })}
          {rows.length > SHOWN && <li className="px-2 text-xs text-subtle">{tn('home.more', rows.length - SHOWN)}</li>}
        </ul>
      )}
      {children}
    </section>
  )
}
