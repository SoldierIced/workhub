export * from './provider'
export * from './session'
export * from './urls'
// The OAuth client of the MCP SDK, for the sign-in flow in the main process (the app reaches the SDK through this package).
export { auth as mcpAuth, UnauthorizedError as McpUnauthorizedError, type OAuthClientProvider, type OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js'
export type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
