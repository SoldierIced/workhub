/**
 * Speech as a sound file, for a paired phone to play: the computer's own voices, never its speakers.
 * macOS only for now (`say` writes the file, `afconvert` makes it small enough to send).
 */
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)

/** Longest the voice or the conversion may take; about three minutes of speech need a few seconds. */
const TIMEOUT_MS = 60_000
/** AAC, mono, 32 kbit/s: clear speech at about 4 KB a second. */
export const SPEECH_FILE_MIME = 'audio/mp4'

export interface SystemVoice {
  name: string
  /** `es_AR`, `en_US`. */
  lang: string
}

/** The voices `say -v ?` lists: `Name   es_AR    # Sample`. */
export function parseSayVoices(listing: string): SystemVoice[] {
  return listing.split('\n').flatMap((line) => {
    const m = /^(.+?)\s+([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#/.exec(line)
    return m ? [{ name: m[1]!.trim(), lang: m[2]! }] : []
  })
}

/** macOS lists these first in every language; they are the least natural of its voices. */
const NOVELTY = /^(Eddy|Flo|Grandma|Grandpa|Reed|Rocko|Sandy|Shelley)\b/

/**
 * The voice to read with: the one chosen in Settings, else the best installed one of `lang` (a
 * downloaded Premium or Enhanced voice, then a standard one), else none (the system's).
 */
export function pickSayVoice(voices: readonly SystemVoice[], name: string, lang: string): string | undefined {
  if (name && voices.some((v) => v.name === name)) return name
  const own = voices.filter((v) => v.lang.toLowerCase().split(/[-_]/)[0] === lang.toLowerCase())
  const rank = (v: SystemVoice) => (/\(Premium\)/i.test(v.name) ? 0 : /\(Enhanced\)/i.test(v.name) ? 1 : NOVELTY.test(v.name) ? 3 : 2)
  return [...own].sort((a, b) => rank(a) - rank(b))[0]?.name
}

export const canMakeSpeechFile = (platform: NodeJS.Platform = process.platform): boolean => platform === 'darwin'

export interface SpeechFileOptions {
  voice: string
  wpm: number
  lang: string
  signal?: AbortSignal
}

/** `text` as an AAC file's bytes. */
export async function speechFile(text: string, { voice, wpm, lang, signal }: SpeechFileOptions): Promise<Buffer> {
  const options = { timeout: TIMEOUT_MS, ...(signal ? { signal } : {}) }
  const { stdout } = await run('/usr/bin/say', ['-v', '?'], options)
  const chosen = pickSayVoice(parseSayVoices(stdout), voice, lang)
  const dir = await mkdtemp(join(tmpdir(), 'workhub-speech-'))
  try {
    // The text goes in a file, never as an argument: a message may start with a dash.
    await writeFile(join(dir, 'text.txt'), text, { mode: 0o600 })
    await run('/usr/bin/say', [...(chosen ? ['-v', chosen] : []), '-r', String(Math.round(wpm)), '-o', join(dir, 'speech.aiff'), '-f', join(dir, 'text.txt')], options)
    await run('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac@22050', '-c', '1', '-b', '32000', join(dir, 'speech.aiff'), join(dir, 'speech.m4a')], options)
    return await readFile(join(dir, 'speech.m4a'))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
