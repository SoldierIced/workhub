import { describe, expect, it, vi } from 'vitest'
import type { ListenSummaryResult } from '@workhub/core'
import { fitsFrame } from '@workhub/protocol'
import { LISTEN_PART_BYTES, RemoteListen, type RemoteListenDeps } from '../src/main/remote/listen'
import { canMakeSpeechFile, parseSayVoices, pickSayVoice, speechFile } from '../src/main/speech-file'
import type { RemoteListenPart } from '../src/shared/remote-api'
import { listenableReplies, PhoneListen, type Sound } from '../src/web/listen'

const LONG = 'A sentence about the change. '.repeat(40)

function desktop(over: Partial<RemoteListenDeps> = {}) {
  const deps = {
    hasSession: (id: string) => id === 's1',
    summarize: vi.fn(async (): Promise<ListenSummaryResult> => ({ ok: true, summary: 'The short version.' })),
    synthesize: vi.fn(async (text: string) => Buffer.from(text)),
    mime: 'audio/mp4',
    waitMs: 20,
    ...over
  }
  return { listen: new RemoteListen(deps), deps }
}

describe('RemoteListen', () => {
  it('reads a short message as it is and a long one through its summary', async () => {
    const { listen, deps } = desktop()
    const short = (await listen.part(listen.start('s1', 'All **done**.', 'es'), 0)) as Extract<RemoteListenPart, { state: 'ready' }>
    expect(Buffer.from(short.data, 'base64').toString()).toBe('All done.')
    expect(deps.summarize).not.toHaveBeenCalled()
    await listen.part(listen.start('s1', LONG, 'es'), 0)
    expect(deps.synthesize).toHaveBeenLastCalledWith('The short version.', 'es', expect.any(AbortSignal))
  })

  it('reads the message itself, with a notice, when the summary fails', async () => {
    const { listen } = desktop({ summarize: async () => ({ ok: false, failure: 'timeout', error: 'x' }) })
    const part = await listen.part(listen.start('s1', LONG.repeat(3), 'es'), 0)
    expect(part).toMatchObject({ state: 'ready', notice: { failure: 'timeout', cut: true } })
  })

  it('answers "working" instead of holding the phone, and hands a large sound over in parts that fit a frame', async () => {
    let finish!: (b: Buffer) => void
    const { listen } = desktop({ synthesize: () => new Promise((done) => (finish = done)) })
    const id = listen.start('s1', 'Hi.', 'en')
    expect(await listen.part(id, 0)).toEqual({ state: 'working' })
    const sound = Buffer.alloc(LISTEN_PART_BYTES * 2 + 10, 7)
    finish(sound)
    const got: Buffer[] = []
    for (let i = 0; i < 3; i++) {
      const part = await listen.part(id, i)
      expect(fitsFrame({ t: 'result', id: 1, ok: true, value: part })).toBe(true)
      expect(part).toMatchObject({ parts: 3 })
      got.push(Buffer.from((part as { data: string }).data, 'base64'))
    }
    expect(Buffer.concat(got).equals(sound)).toBe(true)
    await expect(listen.part(id, 3)).rejects.toThrow()
  })

  it('stops the work when the phone cancels, and refuses what is not its own', async () => {
    let signal!: AbortSignal
    const { listen } = desktop({ summarize: (_s, _t, s) => ((signal = s), new Promise(() => {})) })
    const id = listen.start('s1', LONG, 'es')
    listen.cancel(id)
    expect(signal.aborted).toBe(true)
    await expect(listen.part(id, 0)).rejects.toThrow('no longer available')
    expect(() => listen.start('other', 'Hi', 'es')).toThrow('not open')
    expect(() => listen.start('s1', 'Hi', '-v x')).toThrow('language')
    expect(() => listen.start('s1', 'x'.repeat(40_001), 'es')).toThrow()
  })

  it('keeps few listens at once, stopping the oldest', () => {
    const signals: AbortSignal[] = []
    const { listen } = desktop({ summarize: (_s, _t, s) => (signals.push(s), new Promise(() => {})) })
    for (let i = 0; i < 5; i++) listen.start('s1', LONG, 'es')
    expect(signals.map((s) => s.aborted)).toEqual([true, false, false, false, false])
  })
})

describe('the voice of a sound file', () => {
  const voices = parseSayVoices('Eddy (Español (México)) es_MX    # Hola\nMónica              es_ES    # Hola\nIsabela (Enhanced)  es_AR    # Hola\nSamantha            en_US    # Hello\n')

  it('is the chosen one, else the best of the language, else the system one', () => {
    expect(voices.map((v) => v.lang)).toEqual(['es_MX', 'es_ES', 'es_AR', 'en_US'])
    expect(pickSayVoice(voices, 'Mónica', 'es')).toBe('Mónica')
    expect(pickSayVoice(voices, 'Gone', 'es')).toBe('Isabela (Enhanced)')
    expect(pickSayVoice(voices.slice(0, 2), '', 'es')).toBe('Mónica')
    expect(pickSayVoice(voices, '', 'fr')).toBeUndefined()
  })
})

function phone(answers: (channel: string, args: unknown[]) => unknown, play: () => Promise<void> = async () => {}) {
  const calls: string[] = []
  const sound: Sound = { src: '', play: vi.fn(play), pause: vi.fn(), onended: null }
  let clock = 0
  const player = new PhoneListen({
    invoke: async (channel, ...args) => {
      calls.push(channel)
      return answers(channel, args)
    },
    sound,
    urlOf: (parts) => `blob:${parts.map((p) => Buffer.from(p).toString()).join('')}`,
    revoke: () => {},
    sleep: async (ms) => void (clock += ms),
    now: () => (clock += 1000)
  })
  return { player, sound, calls }
}
const b64 = (s: string) => Buffer.from(s).toString('base64')

describe('PhoneListen', () => {
  it('opens the player inside the tap, waits, joins the parts and plays them; again asks nothing', async () => {
    let asked = 0
    const { player, sound, calls } = phone((channel, args) => {
      if (channel !== 'remote:listenPart') return 'job'
      if (asked++ === 0) return { state: 'working' }
      return { state: 'ready', mime: 'audio/mp4', parts: 2, data: b64(args[1] === 0 ? 'one' : 'two') }
    })
    const done = player.start('k', 's1', 'text', 'es')
    expect(sound.src).toMatch(/^data:audio\/wav/)
    expect(sound.play).toHaveBeenCalledTimes(1)
    expect(player.phaseOf('k')).toBe('preparing')
    expect(await done).toEqual({ kind: 'played' })
    expect(sound.src).toBe('blob:onetwo')
    expect(player.phaseOf('k')).toBe('playing')
    expect(calls.at(-1)).toBe('remote:listenCancel')
    player.pause()
    expect(player.phaseOf('k')).toBe('paused')
    player.resume()
    sound.onended?.()
    expect(player.phaseOf('k')).toBe('idle')
    const before = calls.length
    await player.start('k', 's1', 'text', 'es')
    expect(calls.length).toBe(before)
  })

  it('asks again after the connection drops, and fails on any other error', async () => {
    let asked = 0
    const dropped = phone((channel) => {
      if (channel !== 'remote:listenPart') return 'job'
      if (asked++ === 0) throw new Error('disconnected')
      return { state: 'ready', mime: 'audio/mp4', parts: 1, data: b64('x') }
    })
    expect(await dropped.player.start('k', 's1', 'text', 'es')).toEqual({ kind: 'played' })
    const refused = phone((channel) => {
      if (channel === 'remote:listenPart') throw new Error('this audio is no longer available')
      return 'job'
    })
    expect(await refused.player.start('k', 's1', 'text', 'es')).toEqual({ kind: 'failed' })
    expect(refused.player.phaseOf('k')).toBe('idle')
  })

  it('offers Play when the browser refuses to start the sound by itself', async () => {
    const { player } = phone((c) => (c === 'remote:listenPart' ? { state: 'ready', mime: 'audio/mp4', parts: 1, data: b64('x') } : 'job'), async () => Promise.reject(new Error('NotAllowedError')))
    await player.start('k', 's1', 'text', 'es')
    expect(player.phaseOf('k')).toBe('ready')
  })

  it('tells the computer when it is stopped before the sound is there', async () => {
    const { player, calls } = phone((c) => (c === 'remote:listenPart' ? { state: 'working' } : 'job'))
    const done = player.start('k', 's1', 'text', 'es')
    await Promise.resolve()
    player.stop()
    expect(await done).toEqual({ kind: 'cancelled' })
    expect(calls).toContain('remote:listenCancel')
  })
})

describe('listenableReplies', () => {
  const kinds = ['user', 'agent', 'tool', 'agent', 'turnEnd', 'user', 'agent'].map((kind, id) => ({ id, kind }))

  it('is the last message of each finished turn, not what is said between tools or still being written', () => {
    expect([...listenableReplies(kinds, false)].sort()).toEqual([3, 6])
    expect([...listenableReplies(kinds, true)]).toEqual([3])
  })
})

// Not on CI: its Macs may have no voice to read with.
describe.runIf(canMakeSpeechFile() && !process.env.CI)('speechFile', () => {
  it('makes an AAC file without sounding, from text that looks like an option', async () => {
    const file = await speechFile('-v Hola', { voice: '', wpm: 190, lang: 'es' })
    expect(file.subarray(4, 8).toString()).toBe('ftyp')
    expect(file.length).toBeGreaterThan(1000)
  }, 60_000)
})
