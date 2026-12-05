import { describe, expect, it } from 'vitest'
import { findMatches, itemSearchText, stepMatch, targetMatch } from '../src/renderer/lib/chatFind'
import { chatItemElement, onFindRequest, requestFind, revealItem, setRevealItem, takeFindRequest } from '../src/renderer/lib/chatReveal'
import type { ChatItem } from '../src/renderer/store'

const items: ChatItem[] = [
  { id: 1, kind: 'user', text: 'Fix the Login bug' },
  { id: 2, kind: 'thought', text: 'login is hidden thinking' },
  { id: 3, kind: 'agent', text: 'The login form calls LOGIN twice; login again.' },
  { id: 4, kind: 'tool', toolCallId: 't', title: 'Edit login.ts', status: 'completed', detail: 'login in the output' },
  { id: 5, kind: 'turnEnd', stopReason: 'end_turn' }
]

describe('find in conversation', () => {
  it('matches case-insensitively and counts every occurrence, in chat order', () => {
    const found = findMatches(items, 'LOGIN')
    expect(found).toEqual([
      { itemId: 1, occurrence: 0 },
      { itemId: 3, occurrence: 0 },
      { itemId: 3, occurrence: 1 },
      { itemId: 3, occurrence: 2 },
      { itemId: 4, occurrence: 0 }
    ])
  })

  it('searches what the chat shows, not collapsed thinking, tool output or turn markers', () => {
    expect(itemSearchText(items[1]!)).toBe('')
    expect(findMatches(items, 'hidden')).toEqual([])
    expect(findMatches(items, 'output')).toEqual([])
    expect(findMatches(items, 'end_turn')).toEqual([])
  })

  it('finds nothing for an empty query or a missing word and does not overlap occurrences', () => {
    expect(findMatches(items, '')).toEqual([])
    expect(findMatches(items, 'zebra')).toEqual([])
    expect(findMatches([{ id: 1, kind: 'agent', text: 'aaaa' }], 'aa')).toHaveLength(2)
  })

  it('steps through the matches and wraps around at both ends', () => {
    expect(stepMatch(0, 3, 1)).toBe(1)
    expect(stepMatch(2, 3, 1)).toBe(0)
    expect(stepMatch(0, 3, -1)).toBe(2)
    expect(stepMatch(1, 3, -1)).toBe(0)
    expect(stepMatch(0, 1, 1)).toBe(0)
  })

  it('has no position without matches, and starts from an end when there is none yet', () => {
    expect(stepMatch(0, 0, 1)).toBe(-1)
    expect(stepMatch(-1, 4, 1)).toBe(0)
    expect(stepMatch(-1, 4, -1)).toBe(3)
  })
})

describe('reveal item hook', () => {
  it('calls the replacement and goes back to the default when it is removed', () => {
    const seen: [string, number][] = []
    const off = setRevealItem((s, i) => void seen.push([s, i]))
    revealItem('s1', 7)
    expect(seen).toEqual([['s1', 7]])
    off()
    // Without a DOM the default does nothing and does not throw in the node test environment.
    expect(() => chatItemElement({ querySelector: () => null } as unknown as ParentNode, 7)).not.toThrow()
    expect(chatItemElement({ querySelector: (q: string) => ({ q }) } as unknown as ParentNode, 7)).toEqual({ q: '[data-chat-item="7"]' })
  })

  it('tells the listening chat which session asked for find', () => {
    const asked: string[] = []
    const off = onFindRequest((id) => void asked.push(id))
    requestFind('s1')
    off()
    requestFind('s2')
    expect(asked).toEqual(['s1'])
  })
})

describe('a find request that names its match (a message picked in the command palette)', () => {
  const matches = findMatches(items, 'login')

  it('makes that item\'s match current, at its occurrence', () => {
    expect(matches[targetMatch(items, matches, { itemId: 3 })]).toEqual({ itemId: 3, occurrence: 0 })
    expect(matches[targetMatch(items, matches, { itemId: 3, occurrence: 2 })]).toEqual({ itemId: 3, occurrence: 2 })
    // Past its last occurrence: the last one.
    expect(matches[targetMatch(items, matches, { itemId: 3, occurrence: 9 })]).toEqual({ itemId: 3, occurrence: 2 })
  })

  it('finds the item by its text when its id is gone (a reopened session replays under new ids)', () => {
    const replay: ChatItem[] = items.map((i) => ({ ...i, id: i.id + 100 }) as ChatItem)
    const again = findMatches(replay, 'login')
    expect(again[targetMatch(replay, again, { itemId: 3, itemText: 'The login form calls LOGIN twice; login again.' })]).toEqual({ itemId: 103, occurrence: 0 })
  })

  it('is -1 while the item is not there (the replay may still be arriving)', () => {
    expect(targetMatch(items, matches, { itemId: 42, itemText: 'not in this chat' })).toBe(-1)
    expect(targetMatch(items, [], { itemId: 3 })).toBe(-1)
  })

  it('waits for the session\'s chat when no chat on screen takes it, by id or by identity, once', () => {
    requestFind('s1', { query: 'login' }, 'claude:abc')
    expect(takeFindRequest('s2', 'claude:other')).toBeNull()
    expect(takeFindRequest('s9', 'claude:abc')?.search).toEqual({ query: 'login' })
    expect(takeFindRequest('s9', 'claude:abc')).toBeNull()
    requestFind('s1')
    expect(takeFindRequest('s1', undefined)?.search).toBeUndefined()
  })

  it('goes straight to the chat on screen, which then has nothing waiting', () => {
    const off = onFindRequest((id, search) => id === 's1' && search?.query === 'login')
    requestFind('s1', { query: 'login' })
    off()
    expect(takeFindRequest('s1', undefined)).toBeNull()
  })
})
