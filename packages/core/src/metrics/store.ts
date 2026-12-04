import type { MetricHistory } from './history'

/** Where the metrics files are kept, one per profile: a database table in the app, any in-memory map in tests. */
export interface MetricSetRows {
  /** The profile ids that have a file. */
  list(): string[]
  /** The file's JSON text as it was saved, or null. */
  get(profileId: string): string | null
  put(profileId: string, json: string): void
  /** False when the profile had none. */
  remove(profileId: string): boolean
}

/**
 * Where the metric histories are kept. `scope` and `metric` are opaque hashes (see the metrics
 * service): neither a connection detail nor a query text is stored with the numbers.
 */
export interface MetricHistoryRows {
  read(scope: string, metric: string): MetricHistory | undefined
  write(scope: string, metric: string, history: MetricHistory): void
  /** Deletes days older than `days` and histories not read for that long; returns how many rows went. */
  prune(days?: number): number
}
