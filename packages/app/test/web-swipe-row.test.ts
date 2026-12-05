import { describe, expect, it, vi } from 'vitest'
import { ACTION_WIDTH, AXIS_LOCK_PX, dragOffset, hintKind, lockAxis, markSwipeUsed, restOffset, settle, sidesFor, splitActions, swipeUsed, SWIPE_USED_KEY } from '../src/web/lists-swipe'
import { createDeferredActions, UNDO_MS } from '../src/web/lists-undo'

const TWO_ONE = sidesFor(1, 2)

function memory() {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data }
}

describe('which way a drag goes', () => {
  it('waits until the finger moved far enough', () => {
    expect(lockAxis(AXIS_LOCK_PX - 1, 2)).toBeNull()
  })
  it('lets a mostly vertical move scroll the list and takes a mostly horizontal one as a swipe', () => {
    expect(lockAxis(3, AXIS_LOCK_PX + 4)).toBe('y')
    expect(lockAxis(-(AXIS_LOCK_PX + 4), 3)).toBe('x')
  })
})

describe('where the row is while the finger is down', () => {
  it('follows the finger from where it rested', () => {
    expect(dragOffset(0, -50, TWO_ONE)).toBe(-50)
    expect(dragOffset(-2 * ACTION_WIDTH, 60, TWO_ONE)).toBe(-2 * ACTION_WIDTH + 60)
  })
  it('gives way a little past the last action, never more than a few pixels', () => {
    const past = dragOffset(0, -600, TWO_ONE)
    expect(past).toBeLessThan(-2 * ACTION_WIDTH)
    expect(past).toBeGreaterThan(-2 * ACTION_WIDTH - 30)
    expect(dragOffset(0, 600, TWO_ONE)).toBeLessThan(ACTION_WIDTH + 30)
  })
  it('does not move toward a side that has no actions', () => {
    expect(dragOffset(0, 80, sidesFor(0, 2))).toBeLessThanOrEqual(24)
    expect(dragOffset(0, 80, sidesFor(0, 2))).toBeGreaterThanOrEqual(0)
  })
})

describe('where the row rests when the finger lifts', () => {
  it('opens the side it was dragged toward past 40% of what is behind it', () => {
    expect(settle(-2 * ACTION_WIDTH * 0.5, 0, TWO_ONE)).toBe('end')
    expect(settle(ACTION_WIDTH * 0.5, 0, TWO_ONE)).toBe('start')
  })
  it('closes a row dragged less than that', () => {
    expect(settle(-2 * ACTION_WIDTH * 0.3, 0, TWO_ONE)).toBe('closed')
    expect(settle(ACTION_WIDTH * 0.3, 0, TWO_ONE)).toBe('closed')
  })
  it('opens on a quick flick even over a short distance, and closes on a flick back', () => {
    expect(settle(-20, -1, TWO_ONE)).toBe('end')
    expect(settle(-2 * ACTION_WIDTH + 30, 1, TWO_ONE)).toBe('closed')
  })
  it('never opens a side without actions', () => {
    expect(settle(100, 2, sidesFor(0, 2))).toBe('closed')
    expect(settle(-100, -2, sidesFor(1, 0))).toBe('closed')
  })
  it('gives the offset a resting row has', () => {
    expect(restOffset('closed', TWO_ONE)).toBe(0)
    expect(restOffset('start', TWO_ONE)).toBe(ACTION_WIDTH)
    expect(restOffset('end', TWO_ONE)).toBe(-2 * ACTION_WIDTH)
  })
})

describe('which actions go behind which side', () => {
  it('puts the main one to the right and keep / discard to the left, as in the mock', () => {
    expect(splitActions(['approve', 'keep', 'discard'])).toEqual({ start: ['approve'], end: ['keep', 'discard'] })
  })
  it('works for a task (done, discard), a decision (discard only) and a closed item (reopen)', () => {
    expect(splitActions(['done', 'discard'])).toEqual({ start: ['done'], end: ['discard'] })
    expect(splitActions(['discard'])).toEqual({ start: [], end: ['discard'] })
    expect(splitActions(['reopen'])).toEqual({ start: ['reopen'], end: [] })
  })
  it('puts nothing behind an item with no actions', () => {
    expect(splitActions([])).toEqual({ start: [], end: [] })
  })
})

describe('the help line', () => {
  it('says which sides the rows have, and nothing when they have none', () => {
    expect(hintKind(1, 2)).toBe('both')
    expect(hintKind(1, 0)).toBe('start')
    expect(hintKind(0, 1)).toBe('end')
    expect(hintKind(0, 0)).toBeNull()
  })
  it('is shown until a swipe was used once, and that is remembered on the phone', () => {
    const store = memory()
    expect(swipeUsed(store)).toBe(false)
    markSwipeUsed(store)
    expect(store.data.get(SWIPE_USED_KEY)).toBe('1')
    expect(swipeUsed(store)).toBe(true)
  })
  it('survives a storage that refuses (private mode): still "not yet", no error', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {
        throw new Error('denied')
      }
    }
    expect(swipeUsed(broken)).toBe(false)
    expect(() => markSwipeUsed(broken)).not.toThrow()
    expect(swipeUsed(null)).toBe(false)
  })
})

describe('an action that can be taken back', () => {
  it('runs after the undo window and not before', () => {
    vi.useFakeTimers()
    const run = vi.fn()
    const q = createDeferredActions()
    q.push({ id: 'a', label: 'Discarded A', run })
    expect(q.current()).toEqual({ id: 'a', label: 'Discarded A' })
    vi.advanceTimersByTime(UNDO_MS - 1)
    expect(run).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(run).toHaveBeenCalledTimes(1)
    expect(q.current()).toBeNull()
    vi.useRealTimers()
  })
  it('is never sent when it is undone', () => {
    vi.useFakeTimers()
    const run = vi.fn()
    const q = createDeferredActions()
    q.push({ id: 'a', label: 'x', run })
    expect(q.undo()).toBe(true)
    vi.advanceTimersByTime(UNDO_MS * 2)
    expect(run).not.toHaveBeenCalled()
    expect(q.undo()).toBe(false)
    vi.useRealTimers()
  })
  it('sends the waiting action at once when another starts, then waits for the new one', () => {
    vi.useFakeTimers()
    const first = vi.fn()
    const second = vi.fn()
    const q = createDeferredActions()
    q.push({ id: 'a', label: 'a', run: first })
    q.push({ id: 'b', label: 'b', run: second })
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
    expect(q.current()?.id).toBe('b')
    vi.advanceTimersByTime(UNDO_MS)
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
  it('flush sends it now (the screen closes) and only once', () => {
    vi.useFakeTimers()
    const run = vi.fn()
    const q = createDeferredActions()
    q.push({ id: 'a', label: 'a', run })
    q.flush()
    q.flush()
    vi.advanceTimersByTime(UNDO_MS)
    expect(run).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
  it('tells its listeners when something waits and when it stops', () => {
    vi.useFakeTimers()
    const q = createDeferredActions()
    const seen: (string | null)[] = []
    const off = q.subscribe(() => seen.push(q.current()?.id ?? null))
    q.push({ id: 'a', label: 'a', run: () => {} })
    q.undo()
    off()
    q.push({ id: 'b', label: 'b', run: () => {} })
    expect(seen).toEqual(['a', null])
    vi.useRealTimers()
  })
})
