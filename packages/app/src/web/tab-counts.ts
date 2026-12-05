// The numbers over the tabs of the bottom bar (decided list: a small number over Health for its
// high alerts and over Sessions for its open questions, as the desktop's top bar does). The bar,
// «Más» and the tab editor read them from here; a screen kept in «Más» shows its number on its
// row there, and «Más» shows their sum.
import { awaitingAnswer, useSessions } from '../renderer/store'
import { useConfig, useProfileId } from './app-context'
import { highAlerts, useMetricAlerts, type MetricAlertsView } from './health-data'
import type { NavScreen } from './nav-tabs'

/** How many things wait for the person, by screen; a screen left out (or 0) shows no number. */
export type TabCounts = Partial<Record<NavScreen, number>>

/**
 * The counts from what each area knows: `questions` is how many sessions wait for an answer (null
 * when the phone may not open Sessions or it has none), `alerts` the metric alerts (null when it
 * may not open Health). A count of 0 is left out, so the bar shows nothing for it.
 */
export function computeTabCounts(capabilities: readonly string[], questions: number, alerts: MetricAlertsView | null): TabCounts {
  const counts: TabCounts = {}
  if (capabilities.includes('sessions') && questions > 0) counts.sessions = questions
  if (capabilities.includes('health')) {
    const high = highAlerts(alerts).length
    if (high > 0) counts.health = high
  }
  return counts
}

/** The counts for a phone with these capabilities, read from the sessions it already holds and the alerts the desktop sends it (only for a screen the phone may open). */
export function useTabCounts(capabilities: readonly string[]): TabCounts {
  const sessions = useSessions()
  const { config } = useConfig()
  const [profileId] = useProfileId(config)
  const alerts = useMetricAlerts(capabilities.includes('health') ? profileId : null)
  const questions = Object.values(sessions).filter((s) => !s.view.readOnly && awaitingAnswer(s)).length
  return computeTabCounts(capabilities, questions, alerts.data)
}

/** What «Más» shows: the sum of the counts of the screens it lists. */
export function moreCount(counts: TabCounts, more: readonly NavScreen[]): number {
  return more.reduce((sum, s) => sum + Math.max(0, counts[s] ?? 0), 0)
}
