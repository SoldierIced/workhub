// A log document told as a sentence, and the traffic light of a metric. Synthetic values only.
import { describe, expect, it } from 'vitest'
import { documentTitle, fieldLabel, labelValue, messageFields, metricStatus, renderStory, storyFields, STORY_MISSING } from '../src'
import { addDays } from '../src/alerts/days'

describe('story templates', () => {
  const source = { story: 'Asked {request.amount} → {result.reason}', valueLabels: { 'result.reason': { LOW_SCORE: 'Score too low' } }, fieldLabels: { 'trace.id': 'Trace' } }
  const doc = (values: Record<string, string>) => (field: string) => values[field]

  it('lists the fields a story names, each once', () => {
    expect(storyFields('{a} and {b.c} and {a}')).toEqual(['a', 'b.c'])
    expect(storyFields('no fields')).toEqual([])
  })

  it('fills placeholders, with the labels of their values', () => {
    expect(renderStory(source.story, doc({ 'request.amount': '5000', 'result.reason': 'LOW_SCORE' }), source)).toBe('Asked 5000 → Score too low')
    expect(renderStory(source.story, doc({ 'request.amount': '5000', 'result.reason': 'OTHER' }), source)).toBe('Asked 5000 → OTHER')
  })

  it('shows a dash for a missing field, and nothing when every field is missing', () => {
    expect(renderStory(source.story, doc({ 'result.reason': 'LOW_SCORE' }), source)).toBe(`Asked ${STORY_MISSING} → Score too low`)
    expect(renderStory(source.story, doc({}), source)).toBeUndefined()
    expect(renderStory(source.story, doc({ 'request.amount': '' }), source)).toBeUndefined()
  })

  it('titles a document by its story, else its first message field present, else the fallback', () => {
    const withStory = { ...source, messageField: ['error.message', 'message'] }
    expect(documentTitle(withStory, doc({ 'result.reason': 'LOW_SCORE', message: 'raw line' }))).toEqual({ title: `Asked ${STORY_MISSING} → Score too low`, fromStory: true, message: 'raw line' })
    expect(documentTitle(withStory, doc({ message: 'raw line' }))).toEqual({ title: 'raw line', fromStory: false, message: 'raw line' })
    expect(documentTitle(withStory, doc({ 'error.message': 'boom', message: 'raw line' })).title).toBe('boom')
    expect(documentTitle({ messageField: 'message' }, doc({}), 'TimeoutError').title).toBe('TimeoutError')
    expect(documentTitle({}, doc({})).title).toBeUndefined()
  })

  it('names fields and values by their labels, and leaves the rest as they are', () => {
    expect(messageFields({})).toEqual(['message'])
    expect(messageFields({ messageField: 'm' })).toEqual(['m'])
    expect(fieldLabel(source, 'trace.id')).toBe('Trace')
    expect(fieldLabel(source, 'user.id')).toBe('user.id')
    expect(labelValue(source, 'result.reason', 'LOW_SCORE')).toBe('Score too low')
    expect(labelValue(source, 'result.reason', 'toString')).toBe('toString')
  })
})

describe('metricStatus', () => {
  const DAY = '2026-11-10'
  /** A week at `typical` and the day at `value`. */
  const week = (typical: number, value: number | undefined) => [...Array.from({ length: 7 }, (_, i) => ({ day: addDays(DAY, -(i + 1)), value: typical })), ...(value === undefined ? [] : [{ day: DAY, value }])]
  const count = (typical: number, value: number | undefined, over: object = {}) => metricStatus({ days: week(typical, value), kind: 'count', direction: 'downIsBad', day: DAY, ...over })

  it('judges a count against its typical day, the bad way by its direction', () => {
    expect(count(100, 100)).toEqual({ status: 'good', day: DAY, value: 100, typical: 100, change: 0, changeUnit: 'percent', reasons: ['asTypical'] })
    expect(count(100, 80)).toMatchObject({ status: 'watch', change: -20, reasons: ['slightlyWorse'] })
    expect(count(100, 60)).toMatchObject({ status: 'bad', change: -40, reasons: ['worseThanTypical'] })
    expect(count(100, 140)).toMatchObject({ status: 'good', reasons: ['betterThanTypical'] })
    expect(count(100, 140, { direction: 'upIsBad' })).toMatchObject({ status: 'bad', reasons: ['worseThanTypical'] })
  })

  it('judges a rate in points', () => {
    const rate = (value: number) => metricStatus({ days: week(40, value), kind: 'rate', direction: 'downIsBad', day: DAY })
    expect(rate(39)).toMatchObject({ status: 'good', change: -1, changeUnit: 'points' })
    expect(rate(37)).toMatchObject({ status: 'watch', change: -3 })
    expect(rate(34)).toMatchObject({ status: 'bad', change: -6 })
  })

  it('puts the goal first: outside is bad, close to an end is watch, inside with a drop is only watch', () => {
    expect(count(100, 90, { goal: { min: 95 } })).toMatchObject({ status: 'bad', reasons: ['belowGoal', 'asTypical'], goal: { min: 95 } })
    expect(count(100, 120, { goal: { max: 110 } })).toMatchObject({ status: 'bad', reasons: ['aboveGoal', 'betterThanTypical'] })
    expect(count(100, 104, { goal: { min: 100 } })).toMatchObject({ status: 'watch', reasons: ['nearGoal', 'asTypical'] })
    expect(count(200, 100, { goal: { min: 50 } })).toMatchObject({ status: 'watch', reasons: ['meetsGoal', 'worseThanTypical'] })
    expect(count(100, 100, { goal: { min: 50, max: 200 } })).toMatchObject({ status: 'good', reasons: ['meetsGoal', 'asTypical'] })
  })

  it('does not compare small counts, says when there is nothing before, and when the day has no value', () => {
    expect(count(5, 2)).toMatchObject({ status: 'unknown', reasons: ['lowVolume'] })
    expect(count(5, 2, { goal: { min: 1 } })).toMatchObject({ status: 'good', reasons: ['meetsGoal', 'lowVolume'] })
    expect(metricStatus({ days: [{ day: DAY, value: 10 }], kind: 'rate', direction: 'downIsBad', day: DAY })).toMatchObject({ status: 'unknown', reasons: ['noBaseline'] })
    expect(count(100, undefined)).toEqual({ status: 'unknown', day: DAY, reasons: ['noData'] })
  })

  it('reads a day without a value as 0 for a count that was read, and judges the drop', () => {
    expect(count(100, undefined, { absentIsZero: true })).toMatchObject({ status: 'bad', value: 0, change: -100 })
    // A rate is never 0 for lack of a value.
    expect(metricStatus({ days: week(40, undefined), kind: 'rate', direction: 'downIsBad', day: DAY, absentIsZero: true })).toMatchObject({ status: 'unknown', reasons: ['noData'] })
  })

  it('judges a count that went from nothing to something by its direction', () => {
    expect(count(0, 50, { direction: 'upIsBad' })).toMatchObject({ status: 'bad', typical: 0, reasons: ['worseThanTypical'] })
    expect(count(0, 50)).toMatchObject({ status: 'good', reasons: ['betterThanTypical'] })
  })
})
