import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { METRIC_HISTORY_DAYS, type MetricHistory } from '@workhub/core'
import { DB_FILE, MIGRATIONS, SqliteMetricHistory, SqliteMetricSets, STORAGE_ROW_TABLES, WorkhubDb } from '../src/sqlite-store'

const dirs: string[] = []
const dbs: WorkhubDb[] = []
afterEach(() => {
  for (const db of dbs.splice(0)) db.close()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'wh-metrics-'))
  dirs.push(d)
  return d
}
const open = (dir: string, options: { migrations?: typeof MIGRATIONS } = {}) => {
  const db = WorkhubDb.open(join(dir, DB_FILE), { log: () => {}, ...options })
  dbs.push(db)
  return db
}
const NOW = Date.parse('2026-12-02T12:00:00')
const DAY = 86_400_000
const history = (over: Partial<MetricHistory> = {}): MetricHistory => ({
  days: [{ day: '2026-12-01', value: 12 }, { day: '2026-12-02', value: 5.5, base: 40 }],
  readFrom: '2026-11-18',
  settledUntil: '2026-11-28',
  fetchedAt: NOW,
  ...over
})

describe('migration 6', () => {
  it('gives a database created before it the three tables, keeping its state', () => {
    const dir = tmp()
    const old = open(dir, { migrations: MIGRATIONS.filter((m) => m.version <= 5) })
    expect(old.schemaVersion()).toBe(5)
    old.raw.prepare("INSERT INTO kv_state (key, value, updated_at) VALUES ('k', '{}', 1)").run()
    old.close()
    const db = open(dir)
    expect(db.schemaVersion()).toBe(6)
    const tables = (db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name)
    expect(tables).toEqual(expect.arrayContaining(['metric_sets', 'metric_history_heads', 'metric_history_days', 'flow_maps']))
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM kv_state').get() as { n: number }).n).toBe(1)
    new SqliteMetricHistory(db).write('s', 'm', history())
    expect(new SqliteMetricHistory(db).read('s', 'm')?.days).toHaveLength(2)
  })

  it('counts the new tables in the storage stats', () => {
    expect(STORAGE_ROW_TABLES.state).toEqual(expect.arrayContaining(['metric_sets', 'metric_history_heads', 'metric_history_days']))
  })
})

describe('SqliteMetricSets', () => {
  it('lists, gets, replaces and removes the file of a profile', () => {
    const sets = new SqliteMetricSets(open(tmp()))
    expect(sets.list()).toEqual([])
    expect(sets.get('work')).toBeNull()
    sets.put('work', '{"a":1}')
    sets.put('home', '{"b":2}')
    sets.put('work', '{"a":3}')
    expect(sets.get('work')).toBe('{"a":3}')
    expect(sets.list()).toEqual(['home', 'work'])
    expect(sets.remove('work')).toBe(true)
    expect(sets.remove('work')).toBe(false)
    expect(sets.list()).toEqual(['home'])
  })
})

describe('SqliteMetricHistory', () => {
  it('reads back what it wrote, with and without a base and a settled day', () => {
    const store = new SqliteMetricHistory(open(tmp()))
    expect(store.read('s', 'm')).toBeUndefined()
    store.write('s', 'm', history())
    expect(store.read('s', 'm')).toEqual(history())
    store.write('s', 'n', history({ settledUntil: null, days: [] }))
    expect(store.read('s', 'n')).toEqual(history({ settledUntil: null, days: [] }))
    expect(store.read('other', 'm')).toBeUndefined()
  })

  it('replaces the stored days: a second write that drops a day removes it', () => {
    const db = open(tmp())
    const store = new SqliteMetricHistory(db)
    store.write('s', 'm', history())
    store.write('s', 'm', history({ days: [{ day: '2026-12-02', value: 6 }], fetchedAt: NOW + 1 }))
    expect(store.read('s', 'm')).toEqual(history({ days: [{ day: '2026-12-02', value: 6 }], fetchedAt: NOW + 1 }))
    // Another metric of the same scope is untouched.
    store.write('s', 'o', history())
    store.write('s', 'm', history({ days: [] }))
    expect(store.read('s', 'o')?.days).toHaveLength(2)
  })

  it('rolls a failed write back whole', () => {
    const db = open(tmp())
    const store = new SqliteMetricHistory(db)
    store.write('s', 'm', history())
    expect(() => store.write('s', 'm', history({ days: [{ day: '2026-12-02', value: Number.NaN }, { day: '2026-12-01', value: 1 }], fetchedAt: 1 }))).toThrow()
    // The NOT NULL column refuses NaN; the transaction rolls back and the old history stays.
    expect(store.read('s', 'm')).toEqual(history())
  })

  it('prunes days older than the retention and histories not read in that long', () => {
    const db = open(tmp())
    const store = new SqliteMetricHistory(db, () => NOW)
    const old = new Date(NOW - 100 * DAY)
    const oldDay = `${old.getFullYear()}-${String(old.getMonth() + 1).padStart(2, '0')}-${String(old.getDate()).padStart(2, '0')}`
    store.write('s', 'fresh', history({ days: [{ day: oldDay, value: 1 }, { day: '2026-12-01', value: 2 }] }))
    store.write('s', 'abandoned', history({ fetchedAt: NOW - (METRIC_HISTORY_DAYS + 5) * DAY }))
    const removed = store.prune()
    expect(removed).toBe(2 + 1 + 1)
    expect(store.read('s', 'fresh')?.days).toEqual([{ day: '2026-12-01', value: 2 }])
    expect(store.read('s', 'abandoned')).toBeUndefined()
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM metric_history_days').get() as { n: number }).n).toBe(1)
    expect(store.prune()).toBe(0)
  })
})
