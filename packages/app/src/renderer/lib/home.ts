import { accountAgentId, BUILTIN_AGENTS, liveWindows, usageAccountKey, type ConnectionKind, type PlanUsageWindow, type Profile, type SessionMonitorSnapshot, type SessionState } from '@workhub/core'
import type { AccountUsage } from '@shared/api'
import type { ChatItem } from '../store'

/** What a session needs from the user, as the Home "Needs you" tiles group it (Workhub 1's four tiles). */
export type Attention = 'needsReply' | 'ready' | 'working' | 'error'
export const ATTENTION_ORDER: readonly Attention[] = ['needsReply', 'ready', 'working', 'error']

/** The parts of a session the Home screen reads. */
export interface SessionSummary {
  view: { id: string; state: SessionState; cwd: string; startedAt: number; agentId?: string; accountId?: string | null; accountName?: string }
  items: ChatItem[]
  monitor: SessionMonitorSnapshot
}

/**
 * - needsReply: a permission request is waiting for an answer.
 * - error: the session failed.
 * - working: starting or running a prompt.
 * - ready: idle after the agent answered (the turn is there to read).
 * A stopped session, or an idle one nobody prompted yet, needs nothing.
 */
export function attentionOf(s: SessionSummary): Attention | null {
  if (s.items.some((i) => i.kind === 'permission' && i.answer === undefined)) return 'needsReply'
  switch (s.view.state) {
    case 'error':
      return 'error'
    case 'starting':
    case 'busy':
      return 'working'
    case 'ready': {
      const last = [...s.items].reverse().find((i) => i.kind !== 'turnEnd')
      return last && (last.kind === 'agent' || last.kind === 'tool' || last.kind === 'thought') ? 'ready' : null
    }
    default:
      return null
  }
}

export function groupByAttention<T extends SessionSummary>(sessions: T[]): Record<Attention, T[]> {
  const out: Record<Attention, T[]> = { needsReply: [], ready: [], working: [], error: [] }
  for (const s of sessions) {
    const a = attentionOf(s)
    if (a) out[a].push(s)
  }
  for (const list of Object.values(out)) list.sort((a, b) => b.view.startedAt - a.view.startedAt)
  return out
}

/** The groups Home's "Needs you" lists, most urgent first. A working session needs nothing: it is only counted. */
export const NEEDS_ORDER: readonly Attention[] = ['needsReply', 'error', 'ready']

/**
 * Home's "Needs you": the sessions that wait for the user as one list (an answer first, then a
 * failure, then a turn to read; newest first inside each), and how many sessions are working.
 */
export function needsYou<T extends SessionSummary>(sessions: T[]): { rows: Array<{ session: T; attention: Attention }>; working: number } {
  const groups = groupByAttention(sessions)
  return {
    rows: NEEDS_ORDER.flatMap((attention) => groups[attention].map((session) => ({ session, attention }))),
    working: groups.working.length
  }
}

/** Whether the active profile has a connection of a kind; screens for that kind say "connect it" otherwise. */
export function hasConnection(profile: Profile | undefined, kind: ConnectionKind): boolean {
  return Boolean(profile?.connections[kind])
}

/** Last segment of a path, for either separator (paths come from macOS, Windows or Linux). */
export function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

/**
 * Plan usage windows reported by any session, keeping the highest percent per window. A window
 * that has reset since it was reported is left out: its percent belongs to the period before.
 */
export function planUsage(sessions: SessionSummary[], now = Date.now()): PlanUsageWindow[] {
  const byWindow = new Map<string, PlanUsageWindow>()
  for (const s of sessions) {
    for (const w of liveWindows(s.monitor.planUsage ?? [], now)) {
      const prev = byWindow.get(w.window)
      if (!prev || w.percent > prev.percent) byWindow.set(w.window, w)
    }
  }
  return [...byWindow.values()]
}

/** Plan usage of one account, as the sidebar card shows it. `name` is empty for the default folder. */
export interface UsageGroup {
  /** `usageAccountKey`: `claude:work`, `codex`, `kiro`. */
  key: string
  /** The agent the account belongs to (`claude`, `codex`, `kiro`). */
  agentId: string
  name: string
  windows: PlanUsageWindow[]
  /** The account's own read failed (why). Shown in place of the bars only when no window is left. */
  error?: string
  /** The newest read failed (why): `windows` are the last good reading's, taken at `staleAt`. */
  staleError?: string
  staleAt?: number
}

/** Agent id -> the agent whose accounts it uses (Claude Code over ACP -> Claude Code). */
const BUILTIN_OWNER = (agentId: string): string => {
  const agent = BUILTIN_AGENTS.find((a) => a.id === agentId)
  return agent ? accountAgentId(agent) : agentId
}

/**
 * Plan usage per account of every agent that reports it (Claude, Codex, Kiro): what running
 * sessions reported, replaced by the account's own read when the user turned that read on
 * (Settings → Usage). Windows that reset before `now` are left out, so a session that reported
 * last week, or a read that keeps failing, never shows the previous period's numbers. Accounts
 * without data are left out. Sorted by agent: Claude, Codex, Kiro, others.
 */
export function usageGroups(
  sessions: SessionSummary[],
  reads: AccountUsage[],
  accountsOf: (agentId: string) => string = BUILTIN_OWNER,
  now = Date.now()
): UsageGroup[] {
  const groups = new Map<string, UsageGroup>()
  for (const s of sessions) {
    if (!s.monitor.planUsage?.length) continue
    // Sessions that do not name their agent are Claude's (the only agent that reported plan usage before).
    const agentId = accountsOf(s.view.agentId ?? 'claude')
    const key = usageAccountKey(agentId, s.view.accountId ?? null)
    const g = groups.get(key) ?? { key, agentId, name: s.view.accountName ?? '', windows: [] }
    g.windows = planUsage([{ ...s, monitor: { planUsage: [...g.windows, ...s.monitor.planUsage] } }], now)
    if (g.windows.length) groups.set(key, g)
  }
  for (const r of reads) {
    const windows = liveWindows(r.windows, now)
    if (windows.length) groups.set(r.key, { key: r.key, agentId: r.agentId, name: r.name, windows, ...(r.staleError ? { staleError: r.staleError, staleAt: r.at } : {}) })
    else if (r.error || r.staleError) {
      // The read failed: what sessions reported (still current) stays, with the reason on hover.
      const error = (r.error ?? r.staleError)!
      const g = groups.get(r.key)
      groups.set(r.key, g ? { ...g, error } : { key: r.key, agentId: r.agentId, name: r.name, windows: [], error })
    }
  }
  const order = (agentId: string) => {
    const i = ['claude', 'codex', 'kiro'].indexOf(agentId)
    return i < 0 ? 99 : i
  }
  return [...groups.values()].sort((a, b) => order(a.agentId) - order(b.agentId))
}

/** Distinct folders: the profile's own first (in its order), then session folders, most recently used first. */
export function recentFolders(sessions: SessionSummary[], profileFolders: string[] = []): string[] {
  const seen = new Set<string>(profileFolders)
  for (const s of [...sessions].sort((a, b) => b.view.startedAt - a.view.startedAt)) seen.add(s.view.cwd)
  return [...seen]
}

const compactFormats = new Map<string, Intl.NumberFormat>()

/** Compact token counts in the app's language: 950, 1.2K, 646K, 5.5M (English); 1,2 mil, 5,5 M (Spanish). */
export function formatTokens(n: number, locale = 'en'): string {
  let format = compactFormats.get(locale)
  if (!format) {
    format = new Intl.NumberFormat(locale, { notation: 'compact' })
    compactFormats.set(locale, format)
  }
  return format.format(n)
}
