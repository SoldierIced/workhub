// What a session has going on besides its reply: the sub-agents at work and the tasks the agent left
// running in the background. The strip over the prompt box counts them; these are its sheets' lists.
import { Bot, ChevronRight } from 'lucide-react'
import type { BackgroundTaskSummary, SessionMonitorSnapshot, SubagentSummary } from '@workhub/core'
import { StateDot } from '../../renderer/components/atoms/StateDot'
import { useI18n } from '../../renderer/i18n/I18nProvider'
import { waitingTasks } from '../../renderer/lib/backgroundTasks'
import { isLive } from '../../renderer/lib/subagentView'
import { BackgroundTasksNotice } from '../../renderer/screens/sessions/BackgroundTasksNotice'
import { navigate } from '../app-context'

/** A sub-agent with no status that has done nothing for this long is not shown as at work: its end was missed. */
export const SUBAGENT_STALE_MS = 10 * 60_000

/** The sub-agents at work now, oldest first (the order they were started in). */
export function runningSubagents(subagents: readonly SubagentSummary[] | undefined, now: number): SubagentSummary[] {
  return (subagents ?? [])
    .filter((s) => {
      if (!isLive(s.status)) return false
      const last = s.lastActivityAt ?? s.startedAt
      return s.status !== undefined || last === undefined || now - last < SUBAGENT_STALE_MS
    })
    .sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0))
}

/** What the strip counts from a session's monitor: the sub-agents at work and the background tasks still running. */
export function sessionActivity(monitor: SessionMonitorSnapshot, now: number): { subagents: SubagentSummary[]; tasks: BackgroundTaskSummary[] } {
  return { subagents: runningSubagents(monitor.subagents, now), tasks: waitingTasks(monitor.backgroundTasks) }
}

export const subagentName = (s: SubagentSummary): string => s.description ?? s.name ?? s.type ?? s.id

/** The sub-agents at work, one row each; a row opens that sub-agent's conversation. */
export function SubagentList({ sessionId, subagents, onOpen }: { sessionId: string; subagents: readonly SubagentSummary[]; onOpen?: () => void }) {
  const { t } = useI18n()
  return (
    <ul data-testid="subagents-running" aria-label={t('web.session.subagentsLabel')} className="flex flex-col">
      {subagents.map((s) => (
        <li key={s.id} className="border-b border-border last:border-b-0">
          <button
            type="button"
            data-testid="subagent-chip"
            onClick={() => {
              onOpen?.()
              navigate({ screen: 'subagent', sessionId, id: s.id })
            }}
            aria-label={t('subagent.open', { name: subagentName(s) })}
            className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left active:bg-surface-hover"
          >
            <Bot className="size-4 shrink-0 text-muted" aria-hidden />
            <StateDot tone="info" pulse />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-semibold [overflow-wrap:anywhere]">{subagentName(s)}</span>
              {s.type && s.type !== subagentName(s) && <span className="truncate text-xs text-muted">{s.type}</span>}
            </span>
            <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The tasks the agent left running, with the desktop's own notice. */
export function BackgroundTasksList({ tasks, now }: { tasks: readonly BackgroundTaskSummary[]; now: number }) {
  return (
    <div data-testid="background-tasks" className="px-1 pb-3">
      <BackgroundTasksNotice tasks={tasks} now={now} />
    </div>
  )
}
