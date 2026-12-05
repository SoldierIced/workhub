import { useEffect, useState } from 'react'
import { historyInProfile, type AutomationDefinition, type Profile, type PullRequestItem, type Ticket } from '@workhub/core'
import type { HistoryItem } from '@shared/api'
import type { FlowMapSummary } from '@shared/health-api'
import type { PlannerView } from '@shared/planner-api'
import { plannerOf } from '../plannerStore'
import { cachedPullRequestLists } from '../pullRequestsStore'
import { cachedTickets } from '../ticketsStore'
import type { Route } from './nav'

/** What the command palette lists besides screens, sessions and Settings: what the screens hold. */
export interface PaletteData {
  pullRequests: PullRequestItem[]
  tickets: Ticket[]
  flowMaps: FlowMapSummary[]
  planner: PlannerView | null
  automations: AutomationDefinition[]
  pastSessions: HistoryItem[]
}

const EMPTY: PaletteData = { pullRequests: [], tickets: [], flowMaps: [], planner: null, automations: [], pastSessions: [] }

/**
 * Read each time the palette opens, never while typing: the pull requests and tickets the screens
 * last loaded (no new read of the code host or the tracker), and the local lists of flow maps, Plan,
 * automations and past sessions (one read each, from this computer). Only the screens the profile
 * has are read.
 */
export function usePaletteData(open: boolean, profile: Profile | undefined, profiles: readonly Profile[], routes: ReadonlySet<Route>, home: string | undefined): PaletteData {
  const [data, setData] = useState<PaletteData>(EMPTY)
  const profileId = profile?.id ?? null
  const routeKey = [...routes].sort().join(',')
  useEffect(() => {
    if (!open) return
    let alive = true
    const set = (patch: Partial<PaletteData>) => alive && setData((d) => ({ ...d, ...patch }))
    const lists = routes.has('pullRequests') || routes.has('home') ? cachedPullRequestLists(profileId) : null
    setData({
      ...EMPTY,
      pullRequests: lists ? [...lists.mine, ...lists.toReview] : [],
      tickets: profileId && routes.has('tickets') ? cachedTickets(profileId) : [],
      planner: profileId && routes.has('plan') ? plannerOf(profileId).view : null
    })
    if (routes.has('flowMaps')) void window.hub.health.flowMaps(profileId).then((flowMaps) => set({ flowMaps }), () => undefined)
    if (profileId && routes.has('plan') && !plannerOf(profileId).view) void window.hub.planner.get(profileId).then((planner) => set({ planner }), () => undefined)
    if (routes.has('automations')) void window.hub.automations.get().then((s) => set({ automations: s.automations.map((a) => a.definition) }), () => undefined)
    if (routes.has('history'))
      void window.hub.history.list().then(
        // As History lists them: the active profile's when there are several profiles, else all.
        (r) => set({ pastSessions: profile && profiles.length > 1 ? r.entries.filter((e) => historyInProfile(e, profile, { profiles, home })) : r.entries }),
        () => undefined
      )
    return () => {
      alive = false
    }
  }, [open, profileId, routeKey]) // eslint-disable-line react-hooks/exhaustive-deps
  return data
}
