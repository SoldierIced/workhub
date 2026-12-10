import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, SessionRecords, WorkhubDb } from '../src/sqlite-store'

const dirs: string[] = []
const dbs: WorkhubDb[] = []
afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const openDb = () => {
  const dir = mkdtempSync(join(tmpdir(), 'wh-model-turns-'))
  dirs.push(dir)
  const db = WorkhubDb.open(join(dir, DB_FILE), { log: () => {} })
  dbs.push(db)
  return db
}

describe('model turns per account', () => {
  it('counts main turns per model of one account since a time, most first', () => {
    const db = openDb()
    const session = db.raw.prepare("INSERT INTO sessions (id, agent, account_id, source, updated_at) VALUES (?, 'claude', ?, 'transcript', 0)")
    session.run('s-work', 'work')
    session.run('s-home', 'home')
    session.run('s-default', null)
    const turn = db.raw.prepare("INSERT INTO turns (session_id, agent, msg_key, at, model, cwd, sidechain) VALUES (?, 'claude', ?, ?, ?, '/w/acme/api', ?)")
    let n = 0
    const add = (sessionId: string, model: string | null, at: number, times: number, sidechain = 0) => {
      for (let i = 0; i < times; i++) turn.run(sessionId, `k${n++}`, at, model, sidechain)
    }
    add('s-work', 'claude-opus-5-5', 200, 3)
    add('s-work', 'claude-fable-5-2', 200, 1)
    add('s-work', 'claude-haiku-5-5', 200, 5, 1) // sub-agents
    add('s-work', '<synthetic>', 200, 4)
    add('s-work', null, 200, 2)
    add('s-work', 'claude-fable-5-2', 50, 9) // before `since`
    add('s-home', 'claude-sonnet-5-5', 200, 7)
    add('s-default', 'claude-fable-5-2', 200, 2)
    const records = new SessionRecords(db)
    expect(records.modelTurns('claude', 'work', 100)).toEqual([
      { model: 'claude-opus-5-5', turns: 3 },
      { model: 'claude-fable-5-2', turns: 1 }
    ])
    expect(records.modelTurns('claude', null, 100)).toEqual([{ model: 'claude-fable-5-2', turns: 2 }])
    expect(records.modelTurns('codex', 'work', 100)).toEqual([])
  })
})
