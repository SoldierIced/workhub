import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Board, BoardBlock } from '@workhub/core'
import { translate, translatePlural } from '../src/renderer/i18n/translate'
import type { RemoteChangedFile, RemoteChangesPage } from '../src/shared/remote-changes-api'
import { boardAgents, boardStage, boardSteps, changesPreview, chatBoardKey, stripPills } from '../src/web/session-strip'
import { BoardSheetBody, ChangesSheetBody, pillLabel, StripPills } from '../src/web/screens/session/SessionStrip'

const board = (blocks: BoardBlock[], extra: Partial<Board> = {}): Board => ({ format: 'workhub.board', version: 1, id: 'signups', title: 'Signups review', status: 'live', blocks, ...extra })
const steps = (...states: ('done' | 'current' | 'skipped' | 'upcoming')[]): BoardBlock => ({ type: 'steps', steps: states.map((state, i) => ({ label: `Step ${i + 1}`, state })) })
const file = (path: string, extra: Partial<RemoteChangedFile> = {}): RemoteChangedFile => ({ repo: 'acme-web', path, status: 'modified', additions: 3, deletions: 1, binary: false, untracked: false, hiddenLines: 0, ...extra })
const changesPage = (files: RemoteChangedFile[], total = files.length): RemoteChangesPage => ({ ok: true, scope: 'branch', repos: [{ key: 'acme-web', name: 'acme-web', branch: 'feat/signups', files: total }], files: { items: files, total, nextCursor: null } })

const en = { t: (k: Parameters<typeof translate>[1], p?: Record<string, string | number>) => translate('en', k, p), tn: (k: Parameters<typeof translatePlural>[1], n: number, p?: Record<string, string | number>) => translatePlural('en', k, n, p) }
const es = { t: (k: Parameters<typeof translate>[1], p?: Record<string, string | number>) => translate('es', k, p), tn: (k: Parameters<typeof translatePlural>[1], n: number, p?: Record<string, string | number>) => translatePlural('es', k, n, p) }

describe('the strip of pills over a session prompt box', () => {
  it('shows only the pills that have something, in a fixed order', () => {
    expect(stripPills({ board: null, changes: null, agents: 0, tasks: 0, state: 'ready' })).toEqual([])
    expect(stripPills({ board: null, changes: 0, agents: 0, tasks: 0, state: 'ready' })).toEqual([])
    const all = stripPills({ board: board([steps('done', 'current', 'upcoming')]), changes: 3, agents: 2, tasks: 1, state: 'busy' })
    expect(all.map((p) => p.kind)).toEqual(['board', 'changes', 'agents', 'tasks'])
    expect(all[0]).toEqual({ kind: 'board', title: 'Signups review', status: 'live', stage: { current: 2, total: 3 } })
  })

  it('drops the sub-agents and background tasks of a session that stopped, but keeps its changes and board', () => {
    for (const state of ['stopped', 'error'] as const) {
      expect(stripPills({ board: board([]), changes: 2, agents: 2, tasks: 1, state }).map((p) => p.kind)).toEqual(['board', 'changes'])
    }
  })

  it('says each pill in words, in English and Spanish', () => {
    const [b, c, a, t] = stripPills({ board: board([steps('done', 'current', 'upcoming')]), changes: 3, agents: 2, tasks: 1, state: 'busy' })
    expect([b, c, a, t].map((p) => pillLabel(p!, en.t, en.tn))).toEqual(['Stage 2 of 3', '3 changes', '2 agents', '1 in the background'])
    expect([b, c, a, t].map((p) => pillLabel(p!, es.t, es.tn))).toEqual(['Etapa 2 de 3', '3 cambios', '2 agentes', '1 en segundo plano'])
    // A board without steps is named by its title.
    expect(pillLabel(stripPills({ board: board([]), changes: null, agents: 0, tasks: 0, state: 'ready' })[0]!, en.t, en.tn)).toBe('Signups review')
  })

  it('draws nothing without pills, and each pill as a 44 px target that names what it opens', () => {
    expect(renderToStaticMarkup(createElement(StripPills, { pills: [], onOpen: () => {} }))).toBe('')
    const html = renderToStaticMarkup(createElement(StripPills, { pills: stripPills({ board: null, changes: 3, agents: 2, tasks: 0, state: 'busy' }), onOpen: () => {} }))
    expect(html).toContain('data-testid="session-strip"')
    expect(html).toContain('data-testid="strip-changes"')
    expect(html).toContain('data-testid="strip-agents"')
    expect(html).not.toContain('strip-board')
    expect(html.match(/<button[^>]*min-h-11/g)).toHaveLength(2)
    expect(html).toContain('3 changes')
  })
})

describe('a live board on the phone', () => {
  it('tells the stage from its first steps block, skipped steps left out', () => {
    expect(boardStage(board([]))).toBeNull()
    expect(boardStage(board([steps('done', 'skipped', 'current', 'upcoming')]))).toEqual({ current: 2, total: 3 })
    // No step marked current: the first one not done, or the last when all are done.
    expect(boardStage(board([steps('done', 'upcoming', 'upcoming')]))).toEqual({ current: 2, total: 3 })
    expect(boardStage(board([steps('done', 'done')]))).toEqual({ current: 2, total: 2 })
    expect(boardSteps(board([{ type: 'text', text: 'hello' }, steps('current')])).map((s) => s.label)).toEqual(['Step 1'])
  })

  it('lists the agents its graph draws, working ones first, placeholders left out', () => {
    const graph: BoardBlock = {
      type: 'graph',
      nodes: [
        { id: 'lead', label: 'lead', col: 0, row: 0, state: 'done' },
        { id: 'data', label: 'data', detail: 'Reads signups per platform', col: 1, row: 0, state: 'active' },
        { id: 'later', label: 'later', col: 2, row: 0, state: 'placeholder' }
      ]
    }
    expect(boardAgents(board([graph]))).toEqual([
      { id: 'data', label: 'data', detail: 'Reads signups per platform', working: true },
      { id: 'lead', label: 'lead', working: false }
    ])
    const html = renderToStaticMarkup(createElement(BoardSheetBody, { board: board([steps('done', 'current', 'upcoming'), graph]) }))
    expect(html.match(/data-testid="board-step"/g)).toHaveLength(3)
    expect(html).toContain('data-state="current"')
    expect(html).toContain('In progress')
    expect(html).toContain('1 working')
    expect(html.match(/data-testid="board-agent"/g)).toHaveLength(2)
  })

  it('picks the newest board the desktop lists for this chat', () => {
    const list = [{ key: 'other:a', chat: 'other' }, { key: 'chat-1:new', chat: 'chat-1' }, { key: 'chat-1:old', chat: 'chat-1' }, { key: 'demo' }]
    expect(chatBoardKey(list, 'chat-1')).toBe('chat-1:new')
    expect(chatBoardKey(list, 'none')).toBeNull()
  })
})

describe('the changes pill and its sheet', () => {
  it('counts every changed file of the first page, and shows nothing for a failed read', () => {
    expect(changesPreview(null)).toBeNull()
    expect(changesPreview({ ok: false, reason: 'failed' })).toBeNull()
    const preview = changesPreview(changesPage([file('src/signup.ts'), file('README.md')], 24))
    expect(preview?.count).toBe(24)
    expect(preview?.files).toHaveLength(2)
  })

  it('lists the files with their counts and says how many more the Changes screen has', () => {
    const html = renderToStaticMarkup(createElement(ChangesSheetBody, { sessionId: 's1', files: [file('src/signup.ts', { status: 'added', additions: 12, deletions: 0 }), file('README.md')], count: 5 }))
    expect(html.match(/data-testid="changes-sheet-file"/g)).toHaveLength(2)
    expect(html).toContain('signup.ts')
    expect(html).toContain('+12')
    expect(html).toContain('3 more files on the Changes screen')
    expect(renderToStaticMarkup(createElement(ChangesSheetBody, { sessionId: 's1', files: [file('a.ts')], count: 1 }))).not.toContain('more file')
  })
})
