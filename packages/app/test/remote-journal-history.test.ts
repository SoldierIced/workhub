import { describe, expect, it } from 'vitest'
import type { AgentEvent, HistoryMessage } from '@workhub/core'
import type { IpcRegistrar } from '../src/main/ipc-guard'
import { ChatJournals } from '../src/main/chat-journal'
import { registerRemoteAccessIpc } from '../src/main/ipc/remote'
import { journalMessages } from '../src/main/remote'
import type { RemoteHistoryPage } from '../src/shared/remote-api'

const S = 's1'
const say = (text: string, role: 'agent' | 'thought' = 'agent'): AgentEvent => ({ sessionId: S, type: 'message', role, text })

/** A journal filled the way main fills it: every chat message goes through `tap`. */
function journalOf(steps: [string, ...unknown[]][]): ChatJournals {
  let now = 1000
  const journal = new ChatJournals(undefined, () => now++)
  for (const [channel, ...args] of steps) journal.tap(channel, args)
  return journal
}

describe('journalMessages', () => {
  it('turns prompts into user messages and the chunks of a reply into one agent message', () => {
    const journal = journalOf([
      ['automations:prompted', S, 'fix the build'],
      ['session:event', say('Looking ')],
      ['session:event', say('at it.')],
      ['session:event', say('hmm', 'thought')]
    ])
    expect(journalMessages(journal.get(S))).toEqual([
      { kind: 'user', text: 'fix the build', at: 1000 },
      { kind: 'agent', text: 'Looking at it.', at: 1001 }
    ])
  })

  it('keeps one tool message per call and lets later events fill it in', () => {
    const journal = journalOf([
      ['session:event', { sessionId: S, type: 'tool', toolCallId: 't1', title: 'Run tests', status: 'in_progress' } satisfies AgentEvent],
      ['session:event', say('checking')],
      ['session:event', { sessionId: S, type: 'tool', toolCallId: 't1', status: 'failed', detail: 'npm test' } satisfies AgentEvent]
    ])
    expect(journalMessages(journal.get(S))).toEqual([
      { kind: 'tool', id: 't1', title: 'Run tests', detail: 'npm test', failed: true, at: 1000 },
      { kind: 'agent', text: 'checking', at: 1001 }
    ])
  })

  it('turns a cancelled turn end into an interrupted message and ignores a normal one', () => {
    const journal = journalOf([
      ['automations:prompted', S, 'go'],
      ['automations:turnEnded', S, 'end_turn'],
      ['automations:prompted', S, 'again'],
      ['automations:turnEnded', S, 'cancelled']
    ])
    expect(journalMessages(journal.get(S)).map((m) => m.kind)).toEqual(['user', 'user', 'interrupted'])
  })

  it('lets a replay replace what came before it', () => {
    const earlier: HistoryMessage[] = [{ kind: 'user', text: 'old question' }, { kind: 'agent', text: 'old answer' }]
    const journal = journalOf([
      ['automations:prompted', S, 'dropped'],
      ['session:replay', S, earlier],
      ['automations:prompted', S, 'new question']
    ])
    expect(journalMessages(journal.get(S))).toEqual([...earlier, { kind: 'user', text: 'new question', at: 1002 }])
  })

  it('is empty for a session the journal does not know', () => {
    expect(journalMessages(new ChatJournals().get('nobody'))).toEqual([])
  })
})

describe('remote:history', () => {
  function setup(stored: HistoryMessage[], journal: ChatJournals, open = true) {
    const handlers = new Map<string, (...args: unknown[]) => unknown>()
    const ipc: IpcRegistrar = { handle: (channel, fn) => void handlers.set(channel, fn as never), on: () => undefined }
    registerRemoteAccessIpc(ipc, {
      remoteService: { status: () => ({}) } as never,
      sessions: { list: () => (open ? [{ id: S, cwd: '/work/acme' }] : []), history: async () => stored } as never,
      remoteActivity: {} as never,
      localReview: {} as never,
      aiReview: {} as never,
      agentReview: {} as never,
      journal
    })
    return (before?: unknown) => handlers.get('remote:history')!({}, S, before) as Promise<RemoteHistoryPage>
  }

  const chat = () => journalOf([['automations:prompted', S, 'hello'], ['session:event', say('hi there')]])

  it('reads the desktop\'s chat when the agent stores nothing', async () => {
    const page = await setup([], chat())()
    expect(page).toMatchObject({ start: 0, total: 2 })
    expect(page.messages.map((m) => m.kind)).toEqual(['user', 'agent'])
  })

  it('keeps the stored conversation when there is one', async () => {
    const stored: HistoryMessage[] = [{ kind: 'user', text: 'from the transcript' }]
    expect((await setup(stored, chat())()).messages).toEqual(stored)
  })

  it('pages the fallback like the stored history', async () => {
    const page = await setup([], chat())(1)
    expect(page).toMatchObject({ start: 0, total: 2 })
    expect(page.messages).toHaveLength(1)
    expect(page.messages[0]!.kind).toBe('user')
  })

  it('still refuses a session that is not open', async () => {
    await expect(setup([], chat(), false)()).rejects.toThrow(/not open/)
  })
})
