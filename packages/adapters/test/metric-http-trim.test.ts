// The base address of a metric source loses its trailing slashes in linear time, whatever was typed.
import { describe, expect, it } from 'vitest'
import { trimTrailingSlashes } from '../src/shared/metric-http'
import { mixpanelMcpUrl } from '../src/metrics-mixpanel-mcp/urls'

describe('trimTrailingSlashes', () => {
  it('drops every slash at the end and nothing else', () => {
    expect(trimTrailingSlashes('https://api.example.com///')).toBe('https://api.example.com')
    expect(trimTrailingSlashes('https://api.example.com/v1/')).toBe('https://api.example.com/v1')
    expect(trimTrailingSlashes('https://api.example.com')).toBe('https://api.example.com')
    expect(trimTrailingSlashes('///')).toBe('')
    expect(trimTrailingSlashes('')).toBe('')
  })

  it('stays quick on a long run of slashes', () => {
    const long = `https://api.example.com${'/'.repeat(200_000)}x${'/'.repeat(200_000)}`
    const started = performance.now()
    expect(trimTrailingSlashes(long).endsWith('x')).toBe(true)
    expect(performance.now() - started).toBeLessThan(200)
  })

  it('still finds the MCP server of a host typed with a trailing slash', () => {
    expect(mixpanelMcpUrl('https://mixpanel.com//')).toBe('https://mcp.mixpanel.com/mcp')
    expect(mixpanelMcpUrl(undefined)).toBe('https://mcp.mixpanel.com/mcp')
  })
})
