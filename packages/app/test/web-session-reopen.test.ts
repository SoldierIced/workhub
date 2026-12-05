// A stopped session on the phone starts again when opened or written to, like on the desktop.
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_SESSION_GROUPS, sessionIdentity } from '@workhub/core'
import { memberToReopen, reopenMember } from '../src/web/session-reopen'
import type { SessionData } from '../src/renderer/store'

const session = (state: string): SessionData =>
  ({
    view: { id: 's1', identity: 's1', agentId: 'claude', accountId: null, profileId: 'acme', cwd: '/work/api', state, startedAt: 1, agentName: 'Claude Code', adapter: 'native' },
    items: []
  }) as unknown as SessionData

describe('a stopped session on the phone', () => {
  it('is reopened, with the member made from the session when no group holds it', () => {
    const stopped = session('stopped')
    expect(memberToReopen(stopped, EMPTY_SESSION_GROUPS)).toMatchObject({ key: sessionIdentity(stopped.view), agentId: 'claude' })
  })

  it('is only shown while it runs', () => {
    expect(memberToReopen(session('ready'), EMPTY_SESSION_GROUPS)).toBeNull()
    expect(memberToReopen(undefined, EMPTY_SESSION_GROUPS)).toBeNull()
  })

  it('starts again in the app view and gives back the new session id', async () => {
    const member = memberToReopen(session('stopped'), EMPTY_SESSION_GROUPS)!
    const agentsOf = vi.fn(async () => [{ key: 'claude', agent: { id: 'claude', name: 'Claude Code', adapter: 'native', command: 'claude' } }] as never)
    const reopen = vi.fn(async () => ({ id: 's2' }) as never)
    await expect(reopenMember(member, 'acme', { agentsOf, reopen })).resolves.toBe('s2')
    expect(reopen).toHaveBeenCalledWith(member.key, expect.objectContaining({ mode: 'app' }))
  })
})
