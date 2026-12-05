import type { HealthTab } from './metricsPrefs'

/** What the Health header knows of each tab's data. */
export interface HealthHeaderSources {
  tab: HealthTab
  /** The environments' read is the demo scenario. */
  healthDemo: boolean
  /** When the environments were last read. */
  healthUpdatedAt?: number
  /** The profile has environments to read (a refresh means something). */
  hasEnvironments: boolean
  /** The metrics file is the demo one (known while Metrics is open). */
  metricsDemo?: boolean
  /** When the metrics were last read (known while Metrics is open). */
  metricsUpdatedAt?: number
  /** When the alert rules last ran. */
  alertsUpdatedAt?: number
}

/** Which tab's data the header's one Refresh reads again; `none` keeps its room empty. */
export type HealthRefreshTarget = 'health' | 'alerts' | 'metrics' | 'none'

export interface HealthHeaderStatus {
  demo: boolean
  /** "Updated …" (a read) or "Checked …" (the alert rules ran), about the open tab's data. */
  updated?: { kind: 'updated' | 'checked'; at: number }
  refresh: HealthRefreshTarget
}

/**
 * The one status-and-refresh cluster at the right of Health's tabs speaks of the open tab: its
 * data's age and a refresh of that data. People has nothing stored to refresh (each search reads
 * live), so its button keeps its room empty and the cluster does not move.
 */
export function healthHeaderStatus(s: HealthHeaderSources): HealthHeaderStatus {
  const demo = s.healthDemo || s.metricsDemo === true
  const at = (kind: 'updated' | 'checked', time: number | undefined) => (time === undefined ? {} : { updated: { kind, at: time } })
  switch (s.tab) {
    case 'environments':
      return { demo, ...at('updated', s.healthUpdatedAt), refresh: s.hasEnvironments ? 'health' : 'none' }
    case 'alerts':
      return { demo, ...at('checked', s.alertsUpdatedAt), refresh: 'alerts' }
    case 'metrics':
      return { demo, ...at('updated', s.metricsUpdatedAt), refresh: 'metrics' }
    case 'people':
      return { demo, refresh: 'none' }
  }
}
