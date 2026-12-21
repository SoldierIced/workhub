import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pauseMotionInBackground } from '../src/renderer/lib/motionPause'
import { StatusGlyph } from '../src/renderer/components/atoms/StatusGlyph'
import { StateDot } from '../src/renderer/components/atoms/StateDot'

/** A minimal window and document: listeners, focus and visibility the test can drive. */
function fakePage() {
  const listeners = new Map<string, Set<() => void>>()
  const target = (prefix: string) => ({
    addEventListener: (type: string, fn: () => void) => {
      const key = prefix + type
      listeners.set(key, (listeners.get(key) ?? new Set()).add(fn))
    },
    removeEventListener: (type: string, fn: () => void) => listeners.get(prefix + type)?.delete(fn)
  })
  const attributes = new Set<string>()
  const state = { focused: true, visibility: 'visible' as DocumentVisibilityState }
  const doc = {
    ...target('doc:'),
    get visibilityState() {
      return state.visibility
    },
    hasFocus: () => state.focused,
    documentElement: {
      setAttribute: (name: string) => attributes.add(name),
      removeAttribute: (name: string) => attributes.delete(name)
    }
  }
  const win = target('win:')
  const fire = (key: string) => listeners.get(key)?.forEach((fn) => fn())
  return { win: win as unknown as Window, doc: doc as unknown as Document, state, attributes, fire, listeners }
}

describe('pauseMotionInBackground', () => {
  it('pauses while another app has the focus and resumes when the window gets it back', () => {
    const page = fakePage()
    pauseMotionInBackground(page.win, page.doc)
    expect(page.attributes.has('data-motion-paused')).toBe(false)

    page.state.focused = false
    page.fire('win:blur')
    expect(page.attributes.has('data-motion-paused')).toBe(true)

    page.state.focused = true
    page.fire('win:focus')
    expect(page.attributes.has('data-motion-paused')).toBe(false)
  })

  it('pauses while the window is hidden even if it still reports the focus', () => {
    const page = fakePage()
    pauseMotionInBackground(page.win, page.doc)
    page.state.visibility = 'hidden'
    page.fire('doc:visibilitychange')
    expect(page.attributes.has('data-motion-paused')).toBe(true)
  })

  it('starts paused when the window opens in the background, and removes its listeners', () => {
    const page = fakePage()
    page.state.focused = false
    const stop = pauseMotionInBackground(page.win, page.doc)
    expect(page.attributes.has('data-motion-paused')).toBe(true)
    stop()
    expect([...page.listeners.values()].every((set) => set.size === 0)).toBe(true)
  })
})

describe('attention cues', () => {
  const css = readFileSync(resolve(import.meta.dirname, '../src/renderer/styles.css'), 'utf8')

  it('pulse a fixed number of times instead of forever', () => {
    expect(renderToStaticMarkup(createElement(StatusGlyph, { level: 'needsAnswer' }))).toContain('animate-attention')
    expect(renderToStaticMarkup(createElement(StateDot, { tone: 'info', pulse: true }))).toContain('animate-ping-brief')
    for (const name of ['animate-attention', 'animate-ping-brief']) {
      const rule = css.match(new RegExp(`\\.${name} \\{\\s*animation: ([^;]+);`))?.[1]
      expect(rule, name).toBeDefined()
      expect(rule).not.toMatch(/infinite/)
      expect(rule).toMatch(/ \d+$/)
    }
  })

  it('stay paused by the background rule', () => {
    expect(css).toMatch(/:root\[data-motion-paused\] \*[\s\S]*animation-play-state: paused !important/)
  })
})
