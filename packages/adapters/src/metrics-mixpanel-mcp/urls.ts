import { trimTrailingSlashes } from '../shared/metric-http'

/**
 * Mixpanel's hosted MCP server, one per data centre (docs.mixpanel.com, "MCP Server URLs"; read
 * 2026-12-03 through Context7). The key is the host a Mixpanel connection keeps as its endpoint.
 */
export const MIXPANEL_MCP_URLS: Readonly<Record<string, string>> = {
  'https://mixpanel.com': 'https://mcp.mixpanel.com/mcp',
  'https://eu.mixpanel.com': 'https://mcp-eu.mixpanel.com/mcp',
  'https://in.mixpanel.com': 'https://mcp-in.mixpanel.com/mcp'
}

/** The MCP server of a Mixpanel host (the US one when unset); null for a host that has none (a proxy, a stand-in). */
export function mixpanelMcpUrl(host: string | undefined): string | null {
  const key = trimTrailingSlashes(host?.trim() || 'https://mixpanel.com').toLowerCase()
  return MIXPANEL_MCP_URLS[key] ?? null
}
