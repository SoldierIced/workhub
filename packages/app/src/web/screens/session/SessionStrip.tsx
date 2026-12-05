// The strip over a session's prompt box (q5 B): one pill per thing the session has going on (the
// live board's stage, its changes, the sub-agents at work, the tasks left in the background), each
// opening a bottom sheet. Nothing shows while the session has none of them.
import { Bot, Check, ChevronRight, FileDiff, LayoutDashboard, Timer } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { boardLiveness, sessionIdentity, type Board, type BoardStep, type StoredBoard } from '@workhub/core'
import { StateDot } from '../../../renderer/components/atoms/StateDot'
import { useI18n, type I18n } from '../../../renderer/i18n/I18nProvider'
import type { MessageKey } from '../../../renderer/i18n/translate'
import { boardTimeOptions } from '../../../renderer/lib/boards'
import { cn } from '../../../renderer/lib/cn'
import type { SessionData } from '../../../renderer/store'
import { REMOTE_FEATURES } from '../../../shared/remote-api'
import type { RemoteChangedFile, RemoteChangesPage } from '../../../shared/remote-changes-api'
import { navigate, useClient, useClientStatus } from '../../app-context'
import { fileKey, fileParts } from '../../changes-pages'
import { Chip, type ChipTone } from '../../chip'
import { PathText } from '../../path-text'
import { handOffChangedFile } from '../../session-handoff'
import { boardAgents, boardStage, boardSteps, changesPreview, chatBoardKey, stripPills, type StripPill, type StripPillKind } from '../../session-strip'
import { BottomSheet } from '../../sheet'
import { ACTION_BUTTON } from '../../ui'
import { BackgroundTasksList, sessionActivity, SubagentList } from '../SessionActivity'

/**
 * What a desktop names in `ready.features` once it lets a device read live boards (`boards:list`,
 * `boards:get`, event `boards:changed`). Until then the board pill never asks and never shows.
 */
export const BOARDS_FEATURE = 'boards'

/** Rows the changes sheet lists; the Changes screen has every one. */
const CHANGES_PREVIEW = 20

/** The newest live board of this chat, read again when a board of its profile changes. Null while there is none. */
function useChatBoard(profileId: string | null, chat: string): StoredBoard | null {
  const client = useClient()
  const online = useClientStatus().state === 'online'
  const on = online && Boolean(profileId) && client.supports(BOARDS_FEATURE)
  const [board, setBoard] = useState<StoredBoard | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!on || !profileId) return
    return window.hub.boards.onChanged((pid) => pid === profileId && setTick((n) => n + 1))
  }, [on, profileId])
  useEffect(() => {
    if (!on || !profileId) return
    let alive = true
    void (async () => {
      try {
        const key = chatBoardKey(await window.hub.boards.list(profileId), chat)
        const stored = key ? await window.hub.boards.get(profileId, key) : null
        if (alive) setBoard(stored)
      } catch {
        // Refused or offline: the last board read stays.
      }
    })()
    return () => {
      alive = false
    }
  }, [on, profileId, chat, tick])
  return on ? board : null
}

/** The first page of what the session changed, read on open, when the link comes back and when a turn ends. */
function useChangesPage(sessionId: string, state: string): RemoteChangesPage | null {
  const client = useClient()
  const online = useClientStatus().state === 'online'
  const on = online && client.supports(REMOTE_FEATURES.changes)
  const [page, setPage] = useState<RemoteChangesPage | null>(null)
  const reading = useRef(0)
  // Read once on open, then each time the session settles: while it works its files move under it,
  // and each read runs git on the desktop.
  const settled = state !== 'busy' && state !== 'starting'
  useEffect(() => {
    if (!on || (!settled && reading.current > 0)) return
    const mine = ++reading.current
    ;(client.transport.invoke('remote:changes', sessionId, { scope: 'branch', limit: CHANGES_PREVIEW }) as Promise<RemoteChangesPage>).then(
      (p) => reading.current === mine && setPage(p),
      () => {}
    )
  }, [client, on, sessionId, settled])
  return on ? page : null
}

const PILL_ICON: Record<StripPillKind, typeof Bot> = { board: LayoutDashboard, changes: FileDiff, agents: Bot, tasks: Timer }

function pillTone(pill: StripPill): ChipTone {
  if (pill.kind === 'board') return pill.status === 'failed' ? 'danger' : pill.status === 'finished' ? 'success' : 'info'
  if (pill.kind === 'agents') return 'info'
  return 'neutral'
}

/** A pill's words: «Stage 2 of 3», «3 changes», «2 agents», «1 in the background». */
export function pillLabel(pill: StripPill, t: I18n['t'], tn: I18n['tn']): string {
  switch (pill.kind) {
    case 'board':
      return pill.stage ? t('web.sessionView.stage', { current: pill.stage.current, total: pill.stage.total }) : pill.title
    case 'changes':
      return tn('web.sessionView.changes', pill.count)
    case 'agents':
      return tn('web.sessionView.agents', pill.count)
    case 'tasks':
      return tn('web.sessionView.tasks', pill.count)
  }
}

/** The row of pills; only the pills that have something show, and nothing at all when none does. */
export function StripPills({ pills, onOpen }: { pills: readonly StripPill[]; onOpen: (kind: StripPillKind) => void }) {
  const { t, tn } = useI18n()
  if (pills.length === 0) return null
  return (
    <nav aria-label={t('web.sessionView.strip')} data-testid="session-strip" className="flex shrink-0 gap-2 overflow-x-auto border-t border-border bg-sidebar px-3 py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {pills.map((pill) => {
        const Icon = PILL_ICON[pill.kind]
        const tone = pillTone(pill)
        return (
          <Chip
            key={pill.kind}
            variant="outline"
            onClick={() => onOpen(pill.kind)}
            testId={`strip-${pill.kind}`}
            icon={<Icon className={cn(tone === 'info' ? 'text-info' : tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : 'text-muted')} aria-hidden />}
          >
            {pillLabel(pill, t, tn)}
          </Chip>
        )
      })}
    </nav>
  )
}

const STEP_LABEL: Partial<Record<BoardStep['state'], MessageKey>> = { current: 'web.sessionView.stepCurrent', done: 'web.sessionView.stepDone' }

/** The board's steps and its agents, as the phone can show them; the whole board stays on the desktop. */
export function BoardSheetBody({ board }: { board: Board }) {
  const { t, tn } = useI18n()
  const steps = boardSteps(board)
  const agents = boardAgents(board)
  const working = agents.filter((a) => a.working).length
  return (
    <div className="flex flex-col pb-3" data-testid="board-sheet-body">
      {board.subtitle && <p className="px-4 pb-2 text-sm text-muted [overflow-wrap:anywhere]">{board.subtitle}</p>}
      {steps.length > 0 && (
        <ol aria-label={t('web.sessionView.steps')} className="flex flex-col border-t border-border">
          {steps.map((s, i) => (
            <li key={`${i}:${s.label}`} className="flex min-h-12 items-center gap-3 border-b border-border px-4 py-2" data-testid="board-step" data-state={s.state}>
              <span
                aria-hidden
                className={cn(
                  'flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums',
                  s.state === 'done' ? 'border-success/40 bg-success-soft text-success' : s.state === 'current' ? 'border-info text-info' : 'border-border-strong text-muted'
                )}
              >
                {s.state === 'done' ? <Check className="size-4" /> : i + 1}
              </span>
              <span className={cn('min-w-0 flex-1 text-sm [overflow-wrap:anywhere]', s.state === 'upcoming' ? 'text-muted' : 'text-text')}>{s.label}</span>
              {STEP_LABEL[s.state] && (
                <Chip tone={s.state === 'current' ? 'info' : 'success'}>{t(STEP_LABEL[s.state]!)}</Chip>
              )}
            </li>
          ))}
        </ol>
      )}
      {agents.length > 0 && (
        <section aria-label={t('web.sessionView.boardAgents')} className="pt-3">
          <div className="flex items-center justify-between px-4 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">
            <span>{t('web.sessionView.boardAgents')}</span>
            {working > 0 && <span className="font-normal normal-case">{tn('web.sessionView.working', working)}</span>}
          </div>
          <ul className="flex flex-col">
            {agents.map((a) => (
              <li key={a.id} className="flex min-h-10 items-center gap-2 px-4 py-1.5 text-sm" data-testid="board-agent">
                <Bot className="size-4 shrink-0 text-muted" aria-hidden />
                <StateDot tone={a.working ? 'info' : 'neutral'} pulse={a.working} />
                <span className="shrink-0 font-semibold">{a.label}</span>
                {a.detail && <span className="min-w-0 flex-1 truncate text-muted">{a.detail}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="px-4 pt-3 text-xs text-subtle">{t('web.sessionView.boardOnDesktop')}</p>
    </div>
  )
}

const STATUS_TONE: Record<RemoteChangedFile['status'], string> = { added: 'text-success', deleted: 'text-danger', renamed: 'text-info', modified: 'text-warning' }
const STATUS_LETTER: Record<RemoteChangedFile['status'], string> = { added: 'A', deleted: 'D', renamed: 'R', modified: 'M' }

/** The changed files of the first page; a row opens its diff on the Changes screen. */
export function ChangesSheetBody({ sessionId, files, count, onOpen }: { sessionId: string; files: readonly RemoteChangedFile[]; count: number; onOpen?: () => void }) {
  const { tn } = useI18n()
  return (
    <div className="flex flex-col pb-2" data-testid="changes-sheet-body">
      <ul className="flex flex-col border-t border-border">
        {files.map((f) => {
          const { name, dir } = fileParts(f.path)
          return (
            <li key={fileKey(f)}>
              <button
                type="button"
                onClick={() => {
                  onOpen?.()
                  handOffChangedFile(sessionId, f)
                  navigate({ screen: 'changes', sessionId })
                }}
                className="flex min-h-12 w-full items-center gap-2 border-b border-border px-4 py-2 text-left text-sm active:bg-surface-hover"
                data-testid="changes-sheet-file"
                title={f.path}
              >
                <span className={cn('w-4 shrink-0 text-center font-mono font-semibold', STATUS_TONE[f.status])}>{STATUS_LETTER[f.status]}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-mono font-semibold [overflow-wrap:anywhere]">{name}</span>
                  {dir && <PathText path={dir} className="text-xs text-muted" />}
                </span>
                <span className="shrink-0 font-mono tabular-nums text-success">+{f.additions}</span>
                <span className="shrink-0 font-mono tabular-nums text-danger">-{f.deletions}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {count > files.length && <p className="px-4 pt-2 text-xs text-subtle">{tn('web.sessionView.moreFiles', count - files.length)}</p>}
    </div>
  )
}

/** The strip and the sheet of the pill tapped. */
export function SessionStrip({ session, now }: { session: SessionData; now: number }) {
  const { t, tn, formatDate } = useI18n()
  const v = session.view
  const [open, setOpen] = useState<StripPillKind | null>(null)
  const stored = useChatBoard(v.profileId ?? null, sessionIdentity(v))
  const changes = changesPreview(useChangesPage(v.id, v.state))
  const activity = sessionActivity(session.monitor, now)
  const pills = stripPills({ board: stored?.board ?? null, changes: changes?.count ?? null, agents: activity.subagents.length, tasks: activity.tasks.length, state: v.state })
  const shown = pills.find((p) => p.kind === open)
  // A pill that went away (the sub-agents finished) closes its sheet.
  useEffect(() => {
    if (open && !shown) setOpen(null)
  }, [open, shown])
  const close = () => setOpen(null)

  const boardSubtitle = () => {
    if (!stored) return undefined
    const stage = boardStage(stored.board)
    const since = formatDate(stored.receivedAt, boardTimeOptions(stored.receivedAt, now))
    const when = boardLiveness(stored, now) === 'silent' ? t('boards.status.silent', { time: since }) : t('boards.updated', { time: since })
    return stage ? `${t('web.sessionView.stage', { current: stage.current, total: stage.total })} · ${when}` : when
  }
  const repoLine = changes?.repos.map((r) => (r.branch ? `${r.name} · ${r.branch}` : r.name)).join(', ')

  return (
    <>
      <StripPills pills={pills} onOpen={setOpen} />
      <BottomSheet open={shown?.kind === 'board' && Boolean(stored)} onClose={close} title={stored?.board.title ?? ''} subtitle={boardSubtitle()} testId="board-sheet">
        {stored && <BoardSheetBody board={stored.board} />}
      </BottomSheet>
      <BottomSheet
        open={shown?.kind === 'changes' && Boolean(changes)}
        onClose={close}
        title={changes ? tn('web.sessionView.changes', changes.count) : ''}
        subtitle={repoLine || undefined}
        testId="changes-sheet"
        footer={
          <button type="button" onClick={() => navigate({ screen: 'changes', sessionId: v.id })} className={cn(ACTION_BUTTON, 'w-full')} data-testid="changes-sheet-all">
            {t('web.sessionView.allChanges')}
            <ChevronRight className="size-4" aria-hidden />
          </button>
        }
      >
        {changes && <ChangesSheetBody sessionId={v.id} files={changes.files} count={changes.count} onOpen={close} />}
      </BottomSheet>
      <BottomSheet open={shown?.kind === 'agents'} onClose={close} title={tn('web.session.subagents', activity.subagents.length)} testId="agents-sheet">
        <SubagentList sessionId={v.id} subagents={activity.subagents} onOpen={close} />
      </BottomSheet>
      <BottomSheet open={shown?.kind === 'tasks'} onClose={close} title={tn('web.session.backgroundTasks', activity.tasks.length)} testId="tasks-sheet">
        <BackgroundTasksList tasks={activity.tasks} now={now} />
      </BottomSheet>
    </>
  )
}
