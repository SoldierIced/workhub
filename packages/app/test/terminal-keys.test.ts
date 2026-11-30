import { describe, expect, it } from 'vitest'
import { agentTerminalKey, type TerminalKey } from '../src/renderer/lib/terminalKeys'

const key = (over: Partial<TerminalKey>): TerminalKey => ({ type: 'keydown', key: 'Enter', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, isComposing: false, ...over })

describe('agent terminal keys', () => {
  it('sends Shift+Return as Alt+Return, a new line for the agent', () => {
    expect(agentTerminalKey(key({ shiftKey: true }))).toEqual({ send: '\x1b\r' })
  })

  it('swallows the keypress and keyup of Shift+Return without sending again', () => {
    expect(agentTerminalKey(key({ shiftKey: true, type: 'keypress' }))).toEqual({ send: null })
    expect(agentTerminalKey(key({ shiftKey: true, type: 'keyup' }))).toEqual({ send: null })
  })

  it('leaves Return, other modifiers, other keys and composition to xterm', () => {
    expect(agentTerminalKey(key({}))).toBeNull()
    expect(agentTerminalKey(key({ shiftKey: true, metaKey: true }))).toBeNull()
    expect(agentTerminalKey(key({ shiftKey: true, ctrlKey: true }))).toBeNull()
    expect(agentTerminalKey(key({ shiftKey: true, altKey: true }))).toBeNull()
    expect(agentTerminalKey(key({ shiftKey: true, isComposing: true }))).toBeNull()
    expect(agentTerminalKey(key({ shiftKey: true, key: 'a' }))).toBeNull()
  })
})
