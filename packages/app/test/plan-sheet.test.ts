import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { InboxItem } from '@workhub/core'
import type { MilestoneView } from '@shared/planner-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { SideSheetPanel } from '../src/renderer/components/molecules'
import { byNextMeeting } from '../src/renderer/lib/plan'
import { groupInbox } from '@workhub/core'
import { doneCheck, editRequestFor, itemShare, SHEET_DIRTY_FORM, SHEET_FORM, sheetCanLeave, sheetStep, tasksInProgress, type EditRequest } from '../src/renderer/lib/planner'
import { MilestoneRow } from '../src/renderer/screens/plan/MilestonesTab'
import { InboxSheetActions, MilestoneNumbers } from '../src/renderer/screens/plan/PlanItemSheets'
import { PlanToolbar } from '../src/renderer/screens/plan/PlanToolbar'
import { clickOpensRow, TaskRow, type TaskRowProps } from '../src/renderer/screens/plan/TasksTab'

const noop = () => {}
const wrap = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(TooltipProvider, null, el))
const item = (patch: Partial<InboxItem> = {}): InboxItem => ({
  id: 'i1',
  kind: 'task',
  title: 'Send the summary',
  detail: 'Top reasons, with counts.',
  source: { type: 'manual' },
  status: 'local',
  createdAt: Date.now() - 3_600_000,
  ...patch
})
const row = (patch: Partial<TaskRowProps> = {}) =>
  wrap(createElement('ul', null, createElement(TaskRow, { item: item(), people: [], profileId: 'p', open: false, selecting: false, selected: false, onSelect: noop, busy: false, onOpen: noop, onAction: noop, ...patch })))

describe('the checkbox of a task always means done', () => {
  it('marks an open task or bug done, and reopens a done one', () => {
    expect(doneCheck({ status: 'local', kind: 'task' })).toEqual({ checked: false, action: 'done' })
    expect(doneCheck({ status: 'ticket', kind: 'bug' })).toEqual({ checked: false, action: 'done' })
    expect(doneCheck({ status: 'done', kind: 'task' })).toEqual({ checked: true, action: 'reopen' })
  })

  it('has none for a decision, an item still to review or one discarded', () => {
    expect(doneCheck({ status: 'local', kind: 'decision' })).toBeNull()
    expect(doneCheck({ status: 'pending', kind: 'task' })).toBeNull()
    expect(doneCheck({ status: 'discarded', kind: 'task' })).toBeNull()
  })

  it('labels the box with what it does, and drops the "Done" word button', () => {
    const html = row()
    expect(html).toMatch(/<input type="checkbox"[^>]*aria-label="Mark “Send the summary” done"/)
    expect(html).not.toMatch(/>Done</)
    const done = row({ item: item({ status: 'done' }) })
    expect(done).toMatch(/<input type="checkbox"[^>]*aria-label="Reopen “Send the summary”" checked=""/)
    // A decision keeps the box's place, so the titles line up.
    const decision = row({ item: item({ kind: 'decision' }) })
    expect(decision).not.toContain('<input')
    expect(decision).toContain('size-4 shrink-0')
  })

  it('picks rows for the bulk edit only while "Select" is on', () => {
    const html = row({ selecting: true, selected: true })
    expect(html).toMatch(/<input type="checkbox"[^>]*aria-label="Select Send the summary" checked=""/)
    expect(html).not.toContain('Mark “Send the summary” done')
    // An item that follows a ticket cannot be bulk edited: nothing to tick.
    expect(row({ selecting: true, item: item({ status: 'ticket' }) })).not.toContain('<input')
  })

  it('marks the row whose sheet is open and keeps its "⋯" shown', () => {
    const html = row({ open: true })
    expect(html).toContain('aria-current="true"')
    expect(html).toContain('shadow-[inset_2px_0_0_var(--color-accent)]')
    expect(html).toContain('data-plan-row="i1"')
    // The focus comes back to the title when the sheet closes.
    expect(html).toMatch(/<button type="button" aria-current="true" data-row-title=""/)
    expect(html).toContain('aria-label="More actions for Send the summary"')
    expect(html).toContain('data-row-menu="closed"')
    expect(row()).not.toContain('aria-current')
  })
})

describe('a click on a Plan row', () => {
  const at = (selector: string): EventTarget => ({ closest: (s: string) => (s.split(', ').includes(selector) ? {} : null) }) as unknown as EventTarget
  it('opens it, except on its own controls (a button, a link, the checkbox, a menu item)', () => {
    expect(clickOpensRow(null)).toBe(true)
    expect(clickOpensRow(at('p'))).toBe(true)
    expect(clickOpensRow(at('button'))).toBe(false)
    expect(clickOpensRow(at('input'))).toBe(false)
    expect(clickOpensRow(at('[role="menuitem"]'))).toBe(false)
  })
})

describe('the sheet of a task', () => {
  it('ends with Mark as done and Discard, and how to go to the next one', () => {
    const html = wrap(createElement(InboxSheetActions, { item: { status: 'local', kind: 'bug' }, busy: false, onAction: noop }))
    expect(html).toContain('Mark as done')
    expect(html).toContain('Discard')
    expect(html).toContain('next')
    // None of them is filled: the sheet's job is reading.
    expect(html).not.toContain('bg-accent text-accent-fg')
    const done = wrap(createElement(InboxSheetActions, { item: { status: 'done', kind: 'task' }, busy: false, onAction: noop }))
    expect(done).toContain('Reopen')
    expect(done).not.toContain('Mark as done')
  })

  it('says how much of its milestone a task weighs', () => {
    const view = { pieces: [{ piece: { kind: 'task', itemId: 'i1', weight: 5 }, state: 'todo', title: 'x', share: 29 }, { piece: { kind: 'ticket', key: 'DEMO-7', weight: 5 }, state: 'todo', title: 'y', share: 40 }] } as unknown as MilestoneView
    expect(itemShare(view, { id: 'i1' })).toBe(29)
    expect(itemShare(view, { id: 'i2', ticket: { key: 'DEMO-7' } } as InboxItem)).toBe(40)
    expect(itemShare(view, { id: 'i3' })).toBeUndefined()
    expect(itemShare({}, { id: 'i1' })).toBeUndefined()
  })

  it('is a side sheet with the region name, widen and close', () => {
    const html = wrap(createElement(SideSheetPanel, { label: 'Details of Send the summary', title: createElement('span', null, 'Task'), width: 520, onWidth: noop, min: 380, max: 900, defaultWidth: 520, onClose: noop, top: 48, testId: 'plan-sheet', children: 'body' }))
    expect(html).toContain('aria-label="Details of Send the summary"')
    expect(html).toContain('data-testid="side-sheet-close"')
    expect(html).toContain('width:520px')
  })
})

describe('the ↑ and ↓ of an open sheet', () => {
  const key = (k: string, patch = {}) => ({ key: k, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, ...patch })
  const doc = (active: string | null = null, overlay = false) => ({
    activeElement: active ? ({ closest: (s: string) => (s.split(', ').some((part) => part === active) ? {} : null) } as unknown as Element) : null,
    querySelector: () => (overlay ? ({} as Element) : null)
  })

  it('steps down and up', () => {
    expect(sheetStep(key('ArrowDown'), doc())).toBe(1)
    expect(sheetStep(key('ArrowUp'), doc())).toBe(-1)
    expect(sheetStep(key('Enter'), doc())).toBeNull()
  })

  it('leaves the arrows to a field, a select, a group of radios or tabs, a dialog or a menu, and to shortcuts', () => {
    expect(sheetStep(key('ArrowDown'), doc('input'))).toBeNull()
    expect(sheetStep(key('ArrowDown'), doc('[role="combobox"]'))).toBeNull()
    expect(sheetStep(key('ArrowDown'), doc('[role="radiogroup"]'))).toBeNull()
    expect(sheetStep(key('ArrowDown'), doc('[role="tab"]'))).toBeNull()
    expect(sheetStep(key('ArrowDown'), doc(null, true))).toBeNull()
    expect(sheetStep(key('ArrowDown', { metaKey: true }), doc())).toBeNull()
    expect(sheetStep(key('ArrowDown', { defaultPrevented: true }), doc())).toBeNull()
    // A milestone chip's menu button opens its menu with ↓.
    expect(sheetStep(key('ArrowDown'), doc('[aria-haspopup="menu"]'))).toBeNull()
  })

  it('stays put while the sheet holds an edit form, changed or not', () => {
    const withForm = { activeElement: null, querySelector: (s: string) => (s === SHEET_FORM ? ({} as Element) : null) }
    expect(sheetStep(key('ArrowDown'), withForm)).toBeNull()
    expect(sheetStep(key('ArrowUp'), withForm)).toBeNull()
  })
})

describe('leaving a sheet that holds an edit form', () => {
  const doc = (dirty: boolean) => ({ querySelector: (s: string) => (dirty && s === SHEET_DIRTY_FORM ? ({} as Element) : null) })

  it('goes to another row, or closes, only when the form holds no changes', () => {
    expect(sheetCanLeave(doc(false))).toBe(true)
    expect(sheetCanLeave(doc(true))).toBe(false)
  })

  it('looks for a changed form of either kind, inside a side sheet only', () => {
    expect(SHEET_DIRTY_FORM).toBe('[data-side-sheet] [data-testid="plan-item-editor"][data-dirty], [data-side-sheet] [data-testid="milestone-editor"][data-dirty]')
  })
})

describe('"Edit" from a milestone row\'s menu', () => {
  it('opens the form of that milestone only: the next one opened shows its details', () => {
    const asked: EditRequest = { id: 'm1', n: 1 }
    expect(editRequestFor(asked, 'm1')).toBe(1)
    // ↓ or a click on another row: the sheet of m2 gets no request.
    expect(editRequestFor(asked, 'm2')).toBe(0)
    // Opening a row drops the request, so going back to m1 shows its details too.
    expect(editRequestFor(null, 'm1')).toBe(0)
  })
})

describe('the tasks in progress', () => {
  const today = '2026-11-20'
  const items: InboxItem[] = [
    item({ id: 'a' }),
    item({ id: 'b', kind: 'bug', due: '2026-11-19' }),
    item({ id: 'c', status: 'ticket', ticket: { key: 'DEMO-1' } }),
    item({ id: 'd', kind: 'decision' }),
    item({ id: 'e', status: 'pending' }),
    item({ id: 'f', status: 'done', closedAt: Date.now() })
  ]

  it('are the local tasks and bugs and those that follow a ticket, not decisions, items to review or closed ones', () => {
    expect(tasksInProgress(groupInbox(items, today, []))
      .map((i) => i.id)
      .sort()).toEqual(['a', 'b', 'c'])
  })

  it('are what both the Tasks toolbar and the Inbox\'s "N tasks in progress" count', () => {
    expect(tasksInProgress(groupInbox(items, today, [])).length).toBe(3)
  })
})

describe('the toolbar every Plan tab starts with', () => {
  it('names the tab, counts it, says what it holds, then its controls', () => {
    const html = wrap(createElement(PlanToolbar, { title: 'Tasks', count: 9, hint: 'grouped by the milestone they move forward' }, createElement('button', null, 'Select')))
    expect(html).toMatch(/<h2[^>]*>Tasks<\/h2>/)
    expect(html).toContain('>9</span> · grouped by the milestone they move forward')
    expect(html.indexOf('grouped by')).toBeLessThan(html.indexOf('>Select<'))
    expect(wrap(createElement(PlanToolbar, { title: 'Milestones', hint: 'progress' }))).not.toContain('tabular-nums')
  })
})

describe('the milestones list', () => {
  const milestone: MilestoneView = {
    milestone: { id: 'm1', name: 'Raise activation', start: '2026-10-14', end: '2027-01-12', source: { kind: 'tracker', query: 'project = DEMO' }, link: 'https://example.com/m1' },
    status: 'atRisk',
    progress: 25,
    elapsed: 57,
    counts: { done: 3, inProgress: 3, todo: 6, total: 12, at: Date.now() - 60_000 }
  }

  it('puts "% done" and "% of the time gone" beside the bar and keeps edit, link and delete in the "⋯"', () => {
    const html = wrap(createElement('ul', null, createElement(MilestoneRow, { row: milestone, profileId: 'p', short: (d: string) => d, open: true, onOpen: noop, onEdit: noop, onDelete: noop })))
    expect(html).toMatch(/data-testid="milestone-percent"[^>]*>.*25%.*done.*57%.*of the time gone/)
    expect(html).toContain('3 of 12 tickets done · 3 in progress')
    // No "counted … ago" on every card: the sheet says it.
    expect(html).not.toContain('counted')
    expect(html).not.toContain('aria-label="Remove Raise activation"')
    expect(html).toContain('aria-label="More actions for Raise activation"')
    expect(html).toContain('aria-current="true"')
    expect(html).toContain('data-plan-row="m1"')
  })

  it('shows the two numbers of a milestone in its sheet, with the ticket counts', () => {
    const html = wrap(createElement(MilestoneNumbers, { row: milestone }))
    expect(html).toMatch(/25%<\/b> done/)
    expect(html).toMatch(/57%<\/b> of the time gone/)
    expect(html).toContain('3 of 12 tickets done')
  })
})

describe('the people list', () => {
  it('goes by the next meeting, the soonest first, and keeps those with none in their order after', () => {
    const at: Record<string, number | undefined> = { a: undefined, b: 300, c: 100, d: undefined }
    expect(byNextMeeting(['a', 'b', 'c', 'd'], (p) => at[p])).toEqual(['c', 'b', 'a', 'd'])
  })
})
