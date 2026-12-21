/**
 * Listen on the phone: the computer makes the sound of a message (main/remote/listen.ts), the phone
 * fetches it and plays it. One message at a time; the last one stays, so hearing it again asks nothing.
 */
import { useSyncExternalStore } from 'react'
import type { RemoteListenPart } from '../shared/remote-api'

export type PhoneListenPhase = 'idle' | 'preparing' | 'ready' | 'playing' | 'paused'
export type ListenNotice = NonNullable<Extract<RemoteListenPart, { state: 'ready' }>['notice']>
export type PhoneListenOutcome = { kind: 'played'; notice?: ListenNotice } | { kind: 'cancelled' } | { kind: 'silent' } | { kind: 'failed' }

/** What the player needs of an `<audio>` element. */
export interface Sound {
  src: string
  play(): Promise<void>
  pause(): void
  onended: (() => void) | null
}

export interface PhoneListenDeps {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
  sound: Sound
  urlOf: (parts: Uint8Array<ArrayBuffer>[], mime: string) => string
  revoke: (url: string) => void
  sleep: (ms: number) => Promise<void>
  now: () => number
}

/** A blink of silence: playing it inside the tap is what lets iOS play the real sound seconds later. */
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA=='
/** Longest a message is waited for; the summary gives up at about 45 s. */
const DEADLINE_MS = 120_000
const RETRY_MS = 1_500
/** The connection's own errors: the computer still has the work, so asking again is right. */
const CONNECTION = ['disconnected', 'offline', 'the desktop did not answer']

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64)
  const out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i)
  return out
}

export class PhoneListen {
  private state: { key: string | null; phase: PhoneListenPhase } = { key: null, phase: 'idle' }
  private kept: { key: string; url: string } | null = null
  private run = 0
  private job: string | null = null
  private readonly listeners = new Set<() => void>()

  constructor(private readonly deps: PhoneListenDeps) {}

  readonly subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  phaseOf(key: string): PhoneListenPhase {
    return this.state.key === key ? this.state.phase : 'idle'
  }

  private set(key: string | null, phase: PhoneListenPhase): void {
    this.state = { key, phase }
    this.listeners.forEach((l) => l())
  }

  /** Must be called from a tap. */
  async start(key: string, sessionId: string, text: string, lang: string): Promise<PhoneListenOutcome> {
    this.stop()
    const run = this.run
    if (this.kept?.key === key) return this.play(key, run)
    this.deps.sound.onended = null
    this.deps.sound.src = SILENCE
    void this.deps.sound.play().catch(() => {})
    this.set(key, 'preparing')
    try {
      const until = this.deps.now() + DEADLINE_MS
      const job = (await this.deps.invoke('remote:listen', sessionId, text, lang)) as string
      if (run !== this.run) {
        this.forget(job)
        return { kind: 'cancelled' }
      }
      this.job = job
      const chunks: Uint8Array<ArrayBuffer>[] = []
      let first: Extract<RemoteListenPart, { state: 'ready' }> | null = null
      while (!first || chunks.length < first.parts) {
        const part = await this.ask(job, chunks.length, until)
        if (run !== this.run) return { kind: 'cancelled' }
        if (part.state === 'working') continue
        if (part.state !== 'ready') {
          this.end()
          return { kind: part.state }
        }
        first ??= part
        chunks.push(bytesOf(part.data))
      }
      this.end()
      if (this.kept) this.deps.revoke(this.kept.url)
      this.kept = { key, url: this.deps.urlOf(chunks, first.mime) }
      const outcome = await this.play(key, run)
      return outcome.kind === 'played' && first.notice ? { ...outcome, notice: first.notice } : outcome
    } catch {
      if (run !== this.run) return { kind: 'cancelled' }
      this.end()
      return { kind: 'failed' }
    }
  }

  private async ask(job: string, part: number, until: number): Promise<RemoteListenPart> {
    for (;;) {
      if (this.deps.now() > until) throw new Error('too long')
      try {
        return (await this.deps.invoke('remote:listenPart', job, part)) as RemoteListenPart
      } catch (err) {
        if (!CONNECTION.includes(err instanceof Error ? err.message : String(err))) throw err
        await this.deps.sleep(RETRY_MS)
      }
    }
  }

  private async play(key: string, run: number): Promise<PhoneListenOutcome> {
    const { sound } = this.deps
    sound.onended = () => {
      if (run === this.run) this.set(null, 'idle')
    }
    sound.src = this.kept!.url
    this.set(key, 'playing')
    try {
      await sound.play()
    } catch {
      // The browser wants a tap of its own: the button turns into Play.
      if (run === this.run) this.set(key, 'ready')
    }
    return run === this.run ? { kind: 'played' } : { kind: 'cancelled' }
  }

  pause(): void {
    if (this.state.phase !== 'playing') return
    this.deps.sound.pause()
    this.set(this.state.key, 'paused')
  }

  /** Must be called from a tap. */
  resume(): void {
    const { key, phase } = this.state
    if (phase !== 'paused' && phase !== 'ready') return
    const run = this.run
    this.set(key, 'playing')
    void this.deps.sound.play().catch(() => {
      if (run === this.run) this.set(key, 'ready')
    })
  }

  stop(): void {
    this.run++
    this.deps.sound.pause()
    this.end()
  }

  /** The computer's side of it is done with, and the button is idle again. */
  private end(): void {
    if (this.job) this.forget(this.job)
    this.job = null
    if (this.state.phase !== 'idle') this.set(null, 'idle')
  }

  private forget(job: string): void {
    void this.deps.invoke('remote:listenCancel', job).catch(() => {})
  }
}

let shared: PhoneListen | null = null

/** The phone's one player. */
export function phoneListen(invoke: PhoneListenDeps['invoke']): PhoneListen {
  return (shared ??= new PhoneListen({
    invoke,
    sound: new Audio() as Sound,
    urlOf: (parts, mime) => URL.createObjectURL(new Blob(parts, { type: mime })),
    revoke: (url) => URL.revokeObjectURL(url),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    now: () => Date.now()
  }))
}

export function usePhoneListenPhase(player: PhoneListen, key: string): PhoneListenPhase {
  return useSyncExternalStore(player.subscribe, () => player.phaseOf(key))
}

/**
 * The replies that offer Listen: the last agent message before the person's next one or a turn's end.
 * What the agent says between tool calls, or is still writing, does not.
 */
export function listenableReplies(items: readonly { id: number; kind: string }[], busy: boolean): Set<number> {
  const out = new Set<number>()
  let ended = !busy
  for (let i = items.length - 1; i >= 0; i--) {
    const { id, kind } = items[i]!
    if (kind === 'turnEnd' || kind === 'user') ended = true
    else if (kind === 'agent' && ended) {
      out.add(id)
      ended = false
    }
  }
  return out
}
