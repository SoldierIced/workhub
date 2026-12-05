import { describe, expect, it } from 'vitest'
import type { IpcRegistrar } from '../src/main/ipc-guard'
import { recordIpc, RemoteHub, type RemoteDevice } from '../src/main/remote'
import { REMOTE_EVENTS, REMOTE_INVOKES } from '../src/main/remote/allowlist'
import { REMOTE_FEATURES, type RemoteCapability } from '../src/shared/remote-api'

function setup(caps: RemoteCapability[]) {
  const inner: IpcRegistrar = { handle: () => undefined, on: () => undefined }
  const { ipc, handlers } = recordIpc(inner)
  const calls: unknown[][] = []
  ipc.handle('boards:list', (_e, ...args) => (calls.push(['boards:list', ...args]), [{ key: 'chat-1:b1', chat: 'chat-1' }]))
  ipc.handle('boards:get', (_e, ...args) => (calls.push(['boards:get', ...args]), { board: { title: 'Acme job' } }))
  ipc.handle('boards:remove', (_e, ...args) => (calls.push(['boards:remove', ...args]), true))
  const hub = new RemoteHub({ handlers, profileFolders: async () => [], startMode: async () => null })
  const events: [string, unknown[]][] = []
  const phone: RemoteDevice = { id: 'phone', capabilities: new Set(caps), emit: (channel, args) => void events.push([channel, args]) }
  hub.attach(phone)
  return { hub, calls, events }
}

describe('live boards for a paired device', () => {
  it('names the feature the phone waits for, and lists the two reads and the change event under sessions', () => {
    expect(REMOTE_FEATURES.boards).toBe('boards')
    expect(REMOTE_INVOKES['boards:list']).toBe('sessions')
    expect(REMOTE_INVOKES['boards:get']).toBe('sessions')
    expect(REMOTE_EVENTS['boards:changed']).toBe('sessions')
  })

  it('never lists a write: a device cannot remove or send a board', () => {
    for (const channel of Object.keys(REMOTE_INVOKES).filter((c) => c.startsWith('boards:'))) expect(['boards:list', 'boards:get']).toContain(channel)
  })

  it('reads a profile\'s boards and one board, and passes nothing else to the handler', async () => {
    const { hub, calls } = setup(['sessions'])
    await expect(hub.invoke('phone', 'boards:list', ['work', 'extra'])).resolves.toEqual([{ key: 'chat-1:b1', chat: 'chat-1' }])
    await hub.invoke('phone', 'boards:get', ['work', 'chat-1:b1', 'extra'])
    expect(calls).toEqual([['boards:list', 'work'], ['boards:get', 'work', 'chat-1:b1']])
  })

  it('refuses a profile or key that is not text, and the active-profile shortcut', async () => {
    const { hub, calls } = setup(['sessions'])
    await expect(hub.invoke('phone', 'boards:list', [null])).rejects.toThrow(/profile is not valid/)
    await expect(hub.invoke('phone', 'boards:list', [{ id: 'work' }])).rejects.toThrow(/profile is not valid/)
    await expect(hub.invoke('phone', 'boards:get', ['work', 7])).rejects.toThrow(/not valid/)
    expect(calls).toEqual([])
  })

  it('refuses boards:remove even when the desktop has a handler for it', async () => {
    const { hub, calls } = setup(['sessions'])
    await expect(hub.invoke('phone', 'boards:remove', ['work', 'chat-1:b1'])).rejects.toThrow(/not available remotely/)
    await expect(hub.invoke('phone', 'boards:save', ['work', {}])).rejects.toThrow(/not available remotely/)
    expect(calls).toEqual([])
  })

  it('refuses a device without the sessions capability, and sends it no board change', async () => {
    const { hub, events } = setup(['health'])
    await expect(hub.invoke('phone', 'boards:list', ['work'])).rejects.toThrow(/not available remotely/)
    hub.tap('boards:changed', ['work', 'chat-1:b1'])
    expect(events).toEqual([])
    const allowed = setup(['sessions'])
    allowed.hub.tap('boards:changed', ['work', 'chat-1:b1'])
    expect(allowed.events).toEqual([['boards:changed', ['work', 'chat-1:b1']]])
  })
})
