import { describe, expect, it } from 'vitest'
import { addDays, insightRange, newestEvents, personId, segmentsOnDay, type SegmentDays } from '../src'

const DAY = '2026-03-10'
const days = (onDay: number | undefined, before: (number | undefined)[]): SegmentDays['days'] => [
  ...before.map((value, i) => (value === undefined ? null : { day: addDays(DAY, -(i + 1)), value })).filter((d): d is { day: string; value: number } => d !== null),
  ...(onDay === undefined ? [] : [{ day: DAY, value: onDay }])
]

describe('a segment on the day looked into', () => {
  it('compares the day with the mean of the 7 days before it, ignoring older days', () => {
    const s = segmentsOnDay([{ segment: 'iOS', days: [...days(50, [100, 100, 100, 100, 100, 100, 100]), { day: addDays(DAY, -8), value: 10_000 }] }], DAY, 'count')
    expect(s).toEqual([{ segment: 'iOS', value: 50, typical: 100 }])
  })

  it('reads a missing day of a count as 0, puts the segment that moved most first, and drops segments that never happened', () => {
    const s = segmentsOnDay(
      [
        { segment: 'Web', days: days(95, [100, 100, 100, 100, 100, 100, 100]) },
        { segment: 'Android', days: days(undefined, [70, 70, 70, 70, 70, 70, 70]) },
        { segment: 'New', days: days(30, []) },
        { segment: 'Never', days: [] }
      ],
      DAY,
      'count'
    )
    expect(s).toEqual([
      { segment: 'Android', value: 0, typical: 70 },
      { segment: 'New', value: 30, typical: 0 },
      { segment: 'Web', value: 95, typical: 100 }
    ])
  })

  it('keeps the order of a rate (a funnel step), leaves unknown days out of its typical, and skips a step without the day', () => {
    const s = segmentsOnDay(
      [
        { segment: '2. Cart', days: days(60, [80, undefined, 80]) },
        { segment: '3. Pay', days: days(undefined, [50]) },
        { segment: '4. Done', days: days(90, []) }
      ],
      DAY,
      'rate'
    )
    expect(s).toEqual([{ segment: '2. Cart', value: 60, typical: 80 }, { segment: '4. Done', value: 90 }])
  })

  it('keeps at most the limit', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ segment: `s${i}`, days: days(i + 1, [1]) }))
    expect(segmentsOnDay(many, DAY, 'count', 5)).toHaveLength(5)
  })

  it('asks for the 7 days before and the day', () => {
    expect(insightRange(DAY)).toEqual({ fromDay: '2026-03-03', toDay: DAY })
  })
})

describe('a person id and their events', () => {
  it('trims an id and refuses an empty, too long or control-character one', () => {
    expect(personId('  user-1001 ')).toBe('user-1001')
    expect(personId('a@example.com')).toBe('a@example.com')
    for (const bad of ['', '   ', 'a\nb', 'x'.repeat(201), 5, null, undefined]) expect(personId(bad)).toBeNull()
  })

  it('keeps the newest events and says when some were left out', () => {
    const events = [3, 1, 2].map((at) => ({ at, title: `e${at}` }))
    expect(newestEvents(events, 2)).toEqual({ events: [{ at: 3, title: 'e3' }, { at: 2, title: 'e2' }], truncated: true })
    expect(newestEvents(events).truncated).toBe(false)
  })
})
