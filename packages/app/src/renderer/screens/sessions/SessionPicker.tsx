import { Plus } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { statusLevel, type StatusLevel } from '@workhub/core'
import { AgentIcon, Button, StateDot, STATE_TONE, StatusGlyph } from '../../components/atoms'
import { EmptyState, PageFrame, PageHeader } from '../../components/molecules'
import { BrandMark } from '../../components/organisms'
import { useI18n } from '../../i18n/I18nProvider'
import { LEVEL_LABEL, LEVEL_TONE } from '../../lib/attention'
import { cn } from '../../lib/cn'
import { sessionNameInfo } from '../../lib/sessionGroups'
import { abbreviateFolder } from '../../lib/sessionHeader'
import { awaitingAnswer, type SessionData } from '../../store'

const STATUS_TEXT: Record<StatusLevel, string> = { error: 'text-danger', needsAnswer: 'text-warning', readyToReview: 'text-success', working: 'text-info' }

/** Up, Down, Home and End move between the rows of the list, as in a menu. */
function moveFocus(e: KeyboardEvent<HTMLUListElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-session-pick]')]
  if (rows.length === 0) return
  e.preventDefault()
  const at = rows.indexOf(document.activeElement as HTMLButtonElement)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : e.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : Math.max(at - 1, 0)
  // One Tab stop for the whole list (a roving tabindex): the row the arrows reach takes it.
  rows.forEach((row, i) => (row.tabIndex = i === next ? 0 : -1))
  rows[next]?.focus()
}

/**
 * The open sessions, in the sidebar's order, on the Sessions screen when nothing is picked and the
 * sidebar is hidden: each row shows the agent, the name, the folder and the state, and opens it.
 */
export function SessionPicker({ sessions, onOpen }: { sessions: readonly SessionData[]; onOpen: (id: string) => void }) {
  const { t } = useI18n()
  return (
    <ul aria-label={t('sessions.pickList')} onKeyDown={moveFocus} className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface" data-testid="session-picker">
      {sessions.map((s, i) => {
        const v = s.view
        const level = statusLevel({ state: v.state, unseen: s.unseen, awaitingAnswer: awaitingAnswer(s) })
        const status = s.unseen && level ? t(LEVEL_LABEL[level]) : t(`state.${v.state}`)
        const title = sessionNameInfo(s).title
        return (
          <li key={v.id}>
            <button
              type="button"
              data-session-pick={v.id}
              data-testid="session-pick"
              tabIndex={i === 0 ? 0 : -1}
              onClick={() => onOpen(v.id)}
              // The list clips its rounded corners: the focus outline is drawn inside the row.
              className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors duration-150 -outline-offset-2 hover:bg-surface-hover focus-visible:bg-surface-hover', v.state === 'stopped' && 'text-muted')}
            >
              <span className="relative inline-flex shrink-0">
                <AgentIcon agentId={v.agentId} adapter={v.adapter} label={v.agentName} />
                <StateDot tone={level ? LEVEL_TONE[level] : STATE_TONE[v.state]} className="absolute -right-0.5 -bottom-0.5 rounded-full ring-2 ring-surface" />
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate text-base', s.unseen ? 'font-semibold text-text' : 'font-medium')}>{title}</span>
                <span className="block truncate font-mono text-xs text-subtle">{abbreviateFolder(v.cwd)}</span>
              </span>
              <span className={cn('shrink-0 text-sm', level ? STATUS_TEXT[level] : 'text-muted')} data-testid="session-pick-state">
                {status}
              </span>
              {level && <StatusGlyph level={level} label={t(LEVEL_LABEL[level])} />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * The Sessions screen with no session picked (`sessions` in the sidebar's order). With the sidebar on
 * screen, a pointer to it; with the sidebar hidden, the open sessions themselves, so there is always a way back into one. "New session"
 * is secondary: the top bar holds the filled one.
 */
export function NoSessionPicked({ sessions, sidebarHidden, onNewSession, onOpen }: { sessions: readonly SessionData[]; sidebarHidden: boolean; onNewSession: () => void; onOpen: (id: string) => void }) {
  const { t } = useI18n()
  const newSession = (
    <Button variant="secondary" icon={<Plus className="size-4" aria-hidden />} onClick={onNewSession} data-testid="sessions-new">
      {t('toolbar.newSession')}
    </Button>
  )
  if (sidebarHidden && sessions.length > 0)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PageFrame testId="sessions-picker-page">
          <PageHeader title={t('nav.sessions')} subtitle={t('sessions.pickHint')} actions={newSession} />
          <SessionPicker sessions={sessions} onOpen={onOpen} />
        </PageFrame>
      </div>
    )
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <EmptyState
        icon={<BrandMark className="size-8" />}
        title={sessions.length ? t('sessions.pick') : t('sessions.emptyTitle')}
        description={sessions.length ? t('sessions.emptyDescription') : t('sessions.emptyStart')}
        action={newSession}
      />
    </div>
  )
}
