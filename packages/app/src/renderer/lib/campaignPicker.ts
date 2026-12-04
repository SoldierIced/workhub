import type { CampaignInfo } from '@workhub/core'
import type { MetricsView } from '@shared/metrics-api'

/** A metric id made of a campaign's name: lowercase letters, digits and dashes, under `campaign.`. */
export function campaignMetricId(campaign: Pick<CampaignInfo, 'id' | 'name'>): string {
  const slug = (campaign.name || campaign.id)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `campaign.${slug || 'campaign'}`
}

/**
 * A `moengage.campaign` metric for the metrics file, as JSON to paste into its `metrics` list: the
 * campaign's sends per day on this connection. The user edits the stat or the label after pasting.
 */
export function campaignMetricSnippet(campaign: Pick<CampaignInfo, 'id' | 'name'>, connectionId: string): string {
  const metric = {
    id: campaignMetricId(campaign),
    label: campaign.name || campaign.id,
    connection: connectionId,
    query: { type: 'moengage.campaign', campaignId: campaign.id, stat: 'sent', count: 'total' },
    direction: 'downIsBad'
  }
  return JSON.stringify(metric, null, 2)
}

/**
 * The MoEngage connections a campaign can be picked from: the saved ones, and in the demo (whose
 * file names connections that are not saved; its synthetic source answers any of them) the ones
 * its metrics file names.
 */
export function campaignConnections(saved: readonly { id: string; name?: string; provider: string; kind: string }[], view: Pick<MetricsView, 'demo' | 'metrics'> | null): { id: string; name: string }[] {
  const out = saved.filter((c) => c.kind === 'metrics' && c.provider === 'moengage').map((c) => ({ id: c.id, name: c.name || c.id }))
  if (view?.demo) {
    for (const m of view.metrics) if (m.type.startsWith('moengage.') && m.connectionId && !out.some((c) => c.id === m.connectionId)) out.push({ id: m.connectionId, name: m.connectionName || m.connectionId })
  }
  return out
}

/** A vendor's word (`PUSH`, `EVENT_TRIGGERED`) as a reader writes it: "Push", "Event triggered". */
export function vendorWord(word: string): string {
  const text = word.replace(/_+/g, ' ').trim().toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}
