import { addDays, localDay, METRIC_HISTORY_DAYS, type MetricDay, type MetricHistory, type MetricHistoryRows, type MetricSetRows } from '@workhub/core'
import type { WorkhubDb } from './db'

/** The `metric_sets` table: the metrics file of each profile, its JSON as saved (the app validates it on read). */
export class SqliteMetricSets implements MetricSetRows {
  constructor(
    private readonly db: WorkhubDb,
    private readonly now: () => number = Date.now
  ) {}

  list(): string[] {
    return (this.db.raw.prepare('SELECT profile_id FROM metric_sets ORDER BY profile_id').all() as { profile_id: string }[]).map((r) => r.profile_id)
  }

  get(profileId: string): string | null {
    const row = this.db.raw.prepare('SELECT json FROM metric_sets WHERE profile_id = ?').get(profileId) as { json: string } | undefined
    return row?.json ?? null
  }

  put(profileId: string, json: string): void {
    this.db.write('metrics file', () =>
      this.db.raw.prepare('INSERT INTO metric_sets (profile_id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(profile_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').run(profileId, json, this.now())
    )
  }

  remove(profileId: string): boolean {
    return (this.db.write('metrics file removal', () => Number(this.db.raw.prepare('DELETE FROM metric_sets WHERE profile_id = ?').run(profileId).changes)) ?? 0) > 0
  }
}

/**
 * The metric history tables: per metric what was read (`metric_history_heads`) and its days
 * (`metric_history_days`). A write replaces the stored days of that metric with the days given.
 */
export class SqliteMetricHistory implements MetricHistoryRows {
  constructor(
    private readonly db: WorkhubDb,
    private readonly now: () => number = Date.now
  ) {}

  read(scope: string, metric: string): MetricHistory | undefined {
    const head = this.db.raw.prepare('SELECT read_from, settled_until, fetched_at FROM metric_history_heads WHERE scope = ? AND metric = ?').get(scope, metric) as
      | { read_from: string; settled_until: string | null; fetched_at: number }
      | undefined
    if (!head) return undefined
    const rows = this.db.raw.prepare('SELECT day, value, base FROM metric_history_days WHERE scope = ? AND metric = ? ORDER BY day').all(scope, metric) as { day: string; value: number; base: number | null }[]
    const days: MetricDay[] = rows.map((r) => ({ day: r.day, value: Number(r.value), ...(r.base === null ? {} : { base: Number(r.base) }) }))
    return { days, readFrom: head.read_from, settledUntil: head.settled_until, fetchedAt: Number(head.fetched_at) }
  }

  write(scope: string, metric: string, history: MetricHistory): void {
    this.db.write('metric history', () =>
      this.db.transaction(() => {
        this.db.raw
          .prepare(
            'INSERT INTO metric_history_heads (scope, metric, read_from, settled_until, fetched_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(scope, metric) DO UPDATE SET read_from = excluded.read_from, settled_until = excluded.settled_until, fetched_at = excluded.fetched_at'
          )
          .run(scope, metric, history.readFrom, history.settledUntil, history.fetchedAt)
        this.db.raw.prepare('DELETE FROM metric_history_days WHERE scope = ? AND metric = ?').run(scope, metric)
        const insert = this.db.raw.prepare('INSERT OR REPLACE INTO metric_history_days (scope, metric, day, value, base) VALUES (?, ?, ?, ?, ?)')
        for (const d of history.days) insert.run(scope, metric, d.day, d.value, d.base ?? null)
      })
    )
  }

  /** Deletes days older than `days` and histories not read in that long; returns the rows removed. */
  prune(days = METRIC_HISTORY_DAYS): number {
    const now = this.now()
    const cutoffDay = addDays(localDay(now), -days)
    const cutoffAt = now - days * 86_400_000
    return (
      this.db.write('metric history prune', () =>
        this.db.transaction(() => {
          const stale = this.db.raw.prepare('SELECT scope, metric FROM metric_history_heads WHERE fetched_at < ?').all(cutoffAt) as { scope: string; metric: string }[]
          let removed = 0
          const dropDays = this.db.raw.prepare('DELETE FROM metric_history_days WHERE scope = ? AND metric = ?')
          for (const s of stale) removed += Number(dropDays.run(s.scope, s.metric).changes)
          removed += Number(this.db.raw.prepare('DELETE FROM metric_history_heads WHERE fetched_at < ?').run(cutoffAt).changes)
          removed += Number(this.db.raw.prepare('DELETE FROM metric_history_days WHERE day < ?').run(cutoffDay).changes)
          return removed
        })
      ) ?? 0
    )
  }
}
