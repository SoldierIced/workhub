// The strip of pills over a session's prompt box (q5 B): the live board's stage, what the session
// changed, the sub-agents at work and the tasks left running in the background. Each pill opens a
// bottom sheet; a pill shows only while it has something to say. Pure: the screen feeds it.
import type { Board, BoardNodeState, BoardStatus, BoardStep, SessionState } from '@workhub/core'
import type { RemoteChangedFile, RemoteChangedRepo, RemoteChangesPage } from '../shared/remote-changes-api'

export type StripPill =
  /** `stage`: the board's step on screen («Stage 2 of 3»); null when the board has no steps (its title shows). */
  | { kind: 'board'; title: string; status: BoardStatus; stage: BoardStage | null }
  | { kind: 'changes'; count: number }
  | { kind: 'agents'; count: number }
  | { kind: 'tasks'; count: number }

export type StripPillKind = StripPill['kind']

export interface StripInput {
  /** The chat's live board (the newest the desktop has for this chat); null when it has none or does not offer boards. */
  board: Board | null
  /** Files the session changed; null while unknown or when the desktop does not offer it. */
  changes: number | null
  /** Sub-agents at work now. */
  agents: number
  /** Tasks the agent left running in the background. */
  tasks: number
  state: SessionState
}

/** The pills in their fixed order: board, changes, sub-agents, background tasks. */
export function stripPills({ board, changes, agents, tasks, state }: StripInput): StripPill[] {
  const out: StripPill[] = []
  if (board) out.push({ kind: 'board', title: board.title, status: board.status, stage: boardStage(board) })
  if (changes !== null && changes > 0) out.push({ kind: 'changes', count: changes })
  // A stopped session has nothing at work: what its monitor last said would be stale.
  const ended = state === 'stopped' || state === 'error'
  if (!ended && agents > 0) out.push({ kind: 'agents', count: agents })
  if (!ended && tasks > 0) out.push({ kind: 'tasks', count: tasks })
  return out
}

export interface BoardStage {
  /** 1-based: the step at work, or the last one when every step is done. */
  current: number
  total: number
}

/** The board's steps (its first steps block), skipped ones left out; empty when it has none. */
export function boardSteps(board: Board): BoardStep[] {
  for (const block of board.blocks) if (block.type === 'steps') return block.steps.filter((s) => s.state !== 'skipped')
  return []
}

/** Where the board's job is: the current step of its first steps block, of how many. Null without steps. */
export function boardStage(board: Board): BoardStage | null {
  const steps = boardSteps(board)
  if (steps.length === 0) return null
  const at = steps.findIndex((s) => s.state === 'current')
  if (at >= 0) return { current: at + 1, total: steps.length }
  // No step marked current: the first one not done yet, or the last when all are done.
  const next = steps.findIndex((s) => s.state !== 'done')
  return { current: next < 0 ? steps.length : next + 1, total: steps.length }
}

export interface BoardAgent {
  id: string
  label: string
  detail?: string
  working: boolean
}

const WORKING: ReadonlySet<BoardNodeState | undefined> = new Set(['active'])

/** The agents the board draws (its graph's boxes, placeholders left out), working ones first. */
export function boardAgents(board: Board): BoardAgent[] {
  const out: BoardAgent[] = []
  for (const block of board.blocks) {
    if (block.type !== 'graph') continue
    for (const n of block.nodes) {
      if (n.state === 'placeholder' || out.some((a) => a.id === n.id)) continue
      out.push({ id: n.id, label: n.label, ...(n.detail ? { detail: n.detail } : {}), working: WORKING.has(n.state) })
    }
  }
  return [...out.filter((a) => a.working), ...out.filter((a) => !a.working)]
}

/** The board a chat's pill shows: the newest the desktop lists for that chat (lists come newest first). */
export function chatBoardKey(boards: readonly { key: string; chat?: string }[], chat: string): string | null {
  return boards.find((b) => b.chat === chat)?.key ?? null
}

/** What the changes pill and its sheet show from the first page of `remote:changes`; null when there is nothing to show. */
export function changesPreview(page: RemoteChangesPage | null | undefined): { count: number; repos: RemoteChangedRepo[]; files: RemoteChangedFile[] } | null {
  if (!page || !page.ok) return null
  return { count: page.files.total, repos: page.repos, files: page.files.items }
}
