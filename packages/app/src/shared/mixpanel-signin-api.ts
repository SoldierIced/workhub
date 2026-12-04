// Types of the "Sign in with Mixpanel" bridge (window.hub.mixpanelSignIn): a Mixpanel metric
// connection that reads as the user's own Mixpanel account (OAuth through Mixpanel's MCP server)
// instead of a service account. Shared by main, preload and renderer. Never offered to paired devices.

/** How a sign-in ended. `detail` is a short message, never a token. */
export type MixpanelSignInResult =
  | { ok: true }
  | { ok: false; reason: 'timeout' | 'denied' | 'cancelled' | 'failed' | 'noConnection' | 'notSignInMode' | 'region'; detail?: string }

export interface MixpanelSignInStatus {
  signedIn: boolean
  /** When the user signed in (ms). */
  signedInAt?: number
}

export interface MixpanelSignInApi {
  /** Opens Mixpanel's sign-in in the browser for a saved connection and waits (up to 5 minutes) for it. */
  start(connectionId: string): Promise<MixpanelSignInResult>
  /** Stops a sign-in that is waiting for the browser. */
  cancel(connectionId: string): Promise<void>
  /** Forgets the connection's sign-in (its tokens). */
  signOut(connectionId: string): Promise<void>
  status(connectionId: string): Promise<MixpanelSignInStatus>
}
