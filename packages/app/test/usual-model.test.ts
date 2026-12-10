import { describe, expect, it } from 'vitest'
import { modelDisplayName, optionOf, usualModel } from '../src/main/usual-model'

const OPTIONS = [
  { id: 'default', name: 'Default (recommended)' },
  { id: 'opus', name: 'Opus 5.5' },
  { id: 'claude-fable-5-2', name: 'Fable 5.2' },
  { id: 'sonnet', name: 'Sonnet 5.5' },
  { id: 'claude-haiku-4-5-20251001', name: 'Haiku 4.5' }
]

describe('the usual model', () => {
  it('reads a model id as the picker names it', () => {
    expect(modelDisplayName('claude-opus-5-5')).toBe('Opus 5.5')
    expect(modelDisplayName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
    expect(modelDisplayName('claude-sonnet-5')).toBe('Sonnet 5')
    expect(modelDisplayName('gpt-5')).toBeNull()
  })

  it('finds the option by id, else by name, never the default entry', () => {
    expect(optionOf('claude-fable-5-2', OPTIONS)?.id).toBe('claude-fable-5-2')
    expect(optionOf('claude-opus-5-5', OPTIONS)?.id).toBe('opus')
    expect(optionOf('claude-opus-4-1', OPTIONS)).toBeUndefined()
  })

  it('picks the option with the most turns and says its share', () => {
    const turns = [
      { model: 'claude-opus-5-5', turns: 654 },
      { model: 'claude-fable-5-2', turns: 319 },
      { model: 'claude-sonnet-5-5', turns: 14 },
      { model: 'claude-fable-5-1', turns: 11 }
    ]
    expect(usualModel(turns, OPTIONS)).toEqual({ id: 'opus', share: 66 })
  })

  it('skips a model the agent no longer offers, and needs enough turns', () => {
    expect(usualModel([{ model: 'claude-opus-4-1', turns: 90 }, { model: 'claude-fable-5-2', turns: 10 }], OPTIONS)).toEqual({ id: 'claude-fable-5-2', share: 10 })
    expect(usualModel([{ model: 'claude-opus-5-5', turns: 5 }], OPTIONS)).toBeNull()
    expect(usualModel([{ model: 'claude-opus-5-5', turns: 30 }], [])).toEqual({ id: 'claude-opus-5-5', share: 100 })
  })
})
