import { describe, expect, it } from 'vitest'
import { showMainAfterActivate, showMainOnActivate } from '../src/main/activation'

describe('activating the app (Cmd+Tab, Dock)', () => {
  it('brings the main window back when it is closed to the menu bar or minimized, even with another window open', () => {
    expect(showMainOnActivate({ hasVisibleWindows: true, mainOnScreen: false })).toBe(true)
    expect(showMainOnActivate({ hasVisibleWindows: false, mainOnScreen: false })).toBe(true)
  })

  it('leaves the windows alone while the main window is on screen, so Settings in front keeps its focus', () => {
    expect(showMainOnActivate({ hasVisibleWindows: true, mainOnScreen: true })).toBe(false)
  })
})

describe('a moment after activating', () => {
  it('brings the main window up when no Workhub window came to the front', () => {
    expect(showMainAfterActivate({ anyFocused: false, mainOnScreen: true })).toBe(true)
    expect(showMainAfterActivate({ anyFocused: true, mainOnScreen: true })).toBe(false)
  })
})
