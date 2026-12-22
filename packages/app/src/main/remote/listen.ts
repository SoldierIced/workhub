/**
 * Listen on a paired phone: the computer summarizes the message (as the chat's Listen button does),
 * reads it into a sound file and the phone plays it. A summary can take longer than the phone waits
 * for an answer and a file can be larger than one relay frame, so the phone starts the work, asks
 * for it until it is ready and takes it in parts. Nothing sounds on the computer.
 */
import { randomUUID } from 'node:crypto'
import { fallbackIsCut, fallbackSpeech, listenPlan, type ListenSummaryResult } from '@workhub/core'
import type { RemoteListenPart } from '../../shared/remote-api'
import type { IpcRegistrar } from '../ipc-guard'
import { RemoteRefused } from './dispatcher'

/** Longest message taken from a phone; the summary reads a shorter part of it anyway. */
const MAX_TEXT = 40_000
/** Bytes of sound in one answer: base64 and encrypted, it stays well inside a relay frame. */
export const LISTEN_PART_BYTES = 180 * 1024
/** How long one question waits for the sound before it answers "working" (the phone gives up at 30 s). */
const WAIT_MS = 15_000
/** Listens kept at once; the oldest goes, and is stopped when it still works. */
const MAX_JOBS = 4
/** How long a finished sound can still be fetched. */
const KEEP_MS = 10 * 60_000

type Outcome = { state: 'ready'; sound: Buffer; notice?: Extract<RemoteListenPart, { state: 'ready' }>['notice'] } | { state: 'silent' } | { state: 'failed' }

interface Job {
  controller: AbortController
  done: Promise<Outcome>
  at: number
}

export interface RemoteListenDeps {
  hasSession: (id: string) => boolean
  summarize: (sessionId: string, text: string, signal: AbortSignal) => Promise<ListenSummaryResult>
  synthesize: (text: string, lang: string, signal: AbortSignal) => Promise<Buffer>
  mime: string
  log?: (message: string) => void
  now?: () => number
  waitMs?: number
}

export class RemoteListen {
  private readonly jobs = new Map<string, Job>()

  constructor(private readonly deps: RemoteListenDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  start(sessionId: unknown, text: unknown, lang: unknown): string {
    if (typeof sessionId !== 'string' || !this.deps.hasSession(sessionId)) throw new RemoteRefused('the session is not open')
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw new RemoteRefused('a message is required')
    if (typeof lang !== 'string' || !/^[a-z]{2}$/.test(lang)) throw new RemoteRefused('a language is required')
    for (const [id, job] of this.jobs) if (this.now() - job.at > KEEP_MS) this.cancel(id)
    while (this.jobs.size >= MAX_JOBS) this.cancel(this.jobs.keys().next().value!)
    const controller = new AbortController()
    const done = this.work(sessionId, text, lang, controller.signal).catch((err: unknown): Outcome => {
      if (!controller.signal.aborted) this.deps.log?.(`remote listen failed: ${err instanceof Error ? err.message : String(err)}`)
      return { state: 'failed' }
    })
    const id = randomUUID()
    this.jobs.set(id, { controller, done, at: this.now() })
    return id
  }

  private async work(sessionId: string, markdown: string, lang: string, signal: AbortSignal): Promise<Outcome> {
    const plan = listenPlan(markdown)
    if (plan.kind === 'empty') return { state: 'silent' }
    let text = plan.kind === 'direct' ? plan.text : ''
    let notice: Extract<Outcome, { state: 'ready' }>['notice']
    if (plan.kind === 'summarize') {
      const result = await this.deps.summarize(sessionId, markdown, signal)
      signal.throwIfAborted()
      if (result.ok) text = result.summary
      else {
        // As on the desktop: the message itself is read when it could not be summarized.
        text = fallbackSpeech(markdown)
        notice = { failure: result.failure, cut: fallbackIsCut(markdown) }
      }
    }
    if (!text.trim()) return { state: 'silent' }
    const sound = await this.deps.synthesize(text, lang, signal)
    return { state: 'ready', sound, ...(notice ? { notice } : {}) }
  }

  async part(id: unknown, index: unknown): Promise<RemoteListenPart> {
    const job = typeof id === 'string' ? this.jobs.get(id) : undefined
    if (!job) throw new RemoteRefused('this audio is no longer available')
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) throw new RemoteRefused('a part is required')
    let timer: NodeJS.Timeout | undefined
    const waited = new Promise<null>((done) => (timer = setTimeout(() => done(null), this.deps.waitMs ?? WAIT_MS)))
    const outcome = await Promise.race([job.done, waited])
    clearTimeout(timer)
    if (!outcome) return { state: 'working' }
    if (outcome.state !== 'ready') return outcome
    const parts = Math.max(1, Math.ceil(outcome.sound.length / LISTEN_PART_BYTES))
    if (index >= parts) throw new RemoteRefused('a part is required')
    const data = outcome.sound.subarray(index * LISTEN_PART_BYTES, (index + 1) * LISTEN_PART_BYTES).toString('base64')
    return { state: 'ready', mime: this.deps.mime, parts, data, ...(outcome.notice ? { notice: outcome.notice } : {}) }
  }

  /** The phone stopped it, or has it all: the query is killed and the sound forgotten. */
  cancel(id: unknown): void {
    if (typeof id !== 'string') return
    this.jobs.get(id)?.controller.abort()
    this.jobs.delete(id)
  }
}

export function registerRemoteListenIpc(ipc: Pick<IpcRegistrar, 'handle'>, listen: RemoteListen): void {
  ipc.handle('remote:listen', (_e, sessionId: unknown, text: unknown, lang: unknown) => listen.start(sessionId, text, lang))
  ipc.handle('remote:listenPart', (_e, id: unknown, part: unknown) => listen.part(id, part))
  ipc.handle('remote:listenCancel', (_e, id: unknown) => listen.cancel(id))
}
