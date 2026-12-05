// A stopped session on the phone opens again the way the desktop does it: a tap on its row, or a
// message typed into it, starts it again (resumed by its id when its agent can) instead of showing a
// chat that never answers.
import type { EffectiveAgent, GroupMember, SessionGroups } from '@workhub/core'
import type { SessionView } from '../shared/api'
import { reopenInput } from '../renderer/lib/reopen'
import { stoppedMember } from '../renderer/lib/sessionGroups'
import type { SessionData } from '../renderer/store'

export interface ReopenDeps {
  agentsOf: (profileId: string | null) => Promise<EffectiveAgent[]>
  reopen: (identity: string, input: Awaited<ReturnType<typeof reopenInput>> & { mode: 'app' }) => Promise<SessionView>
}

/** Starts `member` again and returns the new session's id. */
export async function reopenMember(member: GroupMember, profileId: string | null, deps: ReopenDeps): Promise<string> {
  const asked = await reopenInput(member, profileId, deps.agentsOf)
  const view = await deps.reopen(member.key, { ...asked, mode: 'app' })
  return view.id
}

/** The member to start again when `data` is a stopped session; null when it runs (or is unknown). */
export function memberToReopen(data: SessionData | undefined, groups: SessionGroups): GroupMember | null {
  return stoppedMember(data, groups)
}
