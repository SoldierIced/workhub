import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECTION_PROVIDERS, emptyConfig, NO_MODULES, type Connection, type Result, type SecretChange, type WorkhubConfig } from '@workhub/core'
import type { ConfigSnapshot } from '../src/shared/api'

/** As in metrics-ui-connections.test.ts: the controls are stand-ins that record their props. */
type Recorded = Record<string, unknown> & { 'aria-label'?: string; 'data-testid'?: string }
const controls: Recorded[] = []
vi.mock('../src/renderer/components/atoms', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/renderer/components/atoms')>()
  const record = (tag: string) =>
    function Recording(props: Recorded & { children?: ReactNode }) {
      controls.push(props)
      return createElement(tag, { 'aria-label': props['aria-label'], 'data-testid': props['data-testid'] }, props.children as ReactNode)
    }
  return { ...actual, Switch: record('button'), Button: record('button'), Input: record('input'), Select: record('select'), Textarea: record('textarea') }
})
vi.mock('../src/renderer/screens/SlackSettings', () => ({ SlackSettings: () => createElement('div') }))

import { TooltipProvider } from '../src/renderer/components/atoms'
import { ConnectionEditor } from '../src/renderer/screens/settings/ConnectionsSection'
import { connectionProblem, connectionToSave, mixpanelAuthMode, moengageAuthMode, withMixpanelAuthMode } from '../src/renderer/screens/settings/connections-model'
import { MixpanelSignInField, signInFailureKey } from '../src/renderer/screens/settings/MixpanelSignInField'
import { translate } from '../src/renderer/i18n/translate'

const serviceAccount: Connection = { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', settings: { username: 'reader.abc.mp-service-account', projectId: '1234567' } }
const signIn: Connection = { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', settings: { auth: 'signIn', projectId: '1234567' } }

describe('the Mixpanel sign-in mode in the connection model', () => {
  it('reads and switches the mode, keeping what was typed', () => {
    expect(mixpanelAuthMode(serviceAccount)).toBe('serviceAccount')
    expect(mixpanelAuthMode(signIn)).toBe('signIn')
    const switched = withMixpanelAuthMode(serviceAccount, 'signIn')
    expect(mixpanelAuthMode(switched)).toBe('signIn')
    expect(switched.settings['username']).toBe('reader.abc.mp-service-account')
    expect(mixpanelAuthMode(withMixpanelAuthMode(switched, 'serviceAccount'))).toBe('serviceAccount')
  })

  it('needs no user name or secret when signing in, only the project id and a region that has a sign-in', () => {
    expect(connectionProblem(signIn, '', false)).toBeNull()
    expect(connectionProblem({ ...signIn, settings: { auth: 'signIn' } }, '', false)).toBe('metrics.conn.missing.projectId')
    expect(connectionProblem({ ...signIn, settings: { auth: 'signIn', projectId: 'abc' } }, '', false)).toBe('metrics.conn.bad.projectId')
    expect(connectionProblem({ ...signIn, endpoint: 'https://eu.mixpanel.com' }, '', false)).toBeNull()
    expect(connectionProblem({ ...signIn, endpoint: 'https://proxy.example.com' }, '', false)).toBe('settingsConnections.mixpanel.failed.region')
    // A service account still needs its user name and secret.
    expect(connectionProblem(serviceAccount, '', false)).toBe('metrics.conn.missing.secret')
    expect(connectionProblem({ ...serviceAccount, settings: { projectId: '1234567' } }, 'secret', false)).toBe('metrics.conn.missing.username')
  })

  it('saves a sign-in without the service account user, and a service account without the mode', () => {
    expect(connectionToSave(withMixpanelAuthMode(serviceAccount, 'signIn'), ['acme-analytics']).settings).toEqual({ auth: 'signIn', projectId: '1234567' })
    expect(connectionToSave(withMixpanelAuthMode(serviceAccount, 'serviceAccount'), ['acme-analytics']).settings).toEqual({ username: 'reader.abc.mp-service-account', projectId: '1234567' })
  })

  it('names every way a sign-in can end, in both languages', () => {
    for (const reason of ['timeout', 'denied', 'cancelled', 'failed', 'noConnection', 'notSignInMode', 'region'] as const) {
      const key = signInFailureKey({ ok: false, reason })
      expect(translate('en', key, { detail: 'x' })).not.toBe(key)
      expect(translate('es', key, { detail: 'x' })).not.toBe(key)
    }
  })
})

describe('the Mixpanel connection form', () => {
  const saveConnection = vi.fn(async (_c: Connection, _s: SecretChange): Promise<Result<WorkhubConfig>> => ({ ok: true, value: emptyConfig() }) as never)
  const run = vi.fn(async (op: () => Promise<Result<WorkhubConfig>>) => (await op()).ok)
  const snapshot = (connections: Connection[]): ConfigSnapshot => {
    const config: WorkhubConfig = { ...emptyConfig(), connections, profiles: [{ id: 'acme', name: 'Acme web', connections: {}, accountIds: [], modules: { ...NO_MODULES } }] }
    return { config, issues: [], agents: [], providers: [...CONNECTION_PROVIDERS], connectionsWithSecret: [], dataDir: '/tmp/example' }
  }
  const editor = (connection: Connection | null) =>
    renderToStaticMarkup(createElement(TooltipProvider, null, createElement(ConnectionEditor, { snap: snapshot(connection ? [connection] : []), run, connection, kind: 'metrics', provider: 'mixpanel', onClose: () => {} })))
  const control = (name: string) => controls.find((c) => c['aria-label'] === name || c['data-testid'] === name)

  beforeEach(() => {
    controls.length = 0
    vi.stubGlobal('window', { hub: { config: { saveConnection, deleteConnection: async () => ({ ok: true }) }, metrics: { usage: async () => [], onChanged: () => () => {} }, mixpanelSignIn: { status: async () => ({ signedIn: false }) } } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('offers the two ways to sign in, with the service account by default and help for each field', () => {
    const html = editor(serviceAccount)
    const mode = control('Sign in with')!
    expect(mode.value).toBe('serviceAccount')
    expect((mode.options as { value: string }[]).map((o) => o.value)).toEqual(['serviceAccount', 'signIn'])
    expect(control('Service account user name')).toBeDefined()
    expect(control('Service account secret')).toBeDefined()
    expect(control('mixpanel-sign-in-button')).toBeUndefined()
    expect(html).toContain('mixpanel.com/project/&lt;id&gt;/…')
    expect(html).toContain('eu.mixpanel.com Europe')
    expect(html).toContain('role Consumer (read-only)')
    expect(html).toContain('Only an Owner or Admin can create one')
    expect(html).toContain('needs no admin')
  })

  it('in sign-in mode hides the user name and secret and shows the sign-in button', () => {
    const html = editor(signIn)
    expect(control('Sign in with')!.value).toBe('signIn')
    expect(control('Service account user name')).toBeUndefined()
    expect(control('Service account secret')).toBeUndefined()
    expect(control('Project id')!.value).toBe('1234567')
    expect(control('mixpanel-sign-in-button')!.disabled).toBe(false)
    expect(html).toContain('Mixpanel account')
  })

  it('asks to save a new connection before signing in', () => {
    const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(MixpanelSignInField, { connectionId: null, saveFirst: async () => true })))
    expect(html).toContain('Save the connection first, then open it again to sign in.')
    expect(control('mixpanel-sign-in-button')!.disabled).toBe(true)
  })

  it('offers MoEngage a sign-in too: the host, workspace id and key hide, the sign-in button shows', () => {
    const moengage: Connection = { id: 'acme-campaigns', kind: 'metrics', provider: 'moengage', settings: { auth: 'signIn' } }
    const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(ConnectionEditor, { snap: snapshot([moengage]), run, connection: moengage, kind: 'metrics', provider: 'moengage', onClose: () => {} })))
    const mode = control('Sign in with')!
    expect(mode.value).toBe('signIn')
    expect((mode.options as { value: string }[]).map((o) => o.value)).toEqual(['key', 'signIn'])
    expect(control('Workspace ID')).toBeUndefined()
    expect(control('mixpanel-sign-in-button')).toBeDefined()
    expect(html).toContain('MoEngage account')
  })
})

describe('the MoEngage sign-in mode in the connection model', () => {
  const keyed: Connection = { id: 'acme-campaigns', kind: 'metrics', provider: 'moengage', endpoint: 'https://api-01.example.test', settings: { workspaceId: 'ws' } }
  it('needs no host, workspace id or key when signing in, and saves the mode only then', () => {
    const signedIn = withMixpanelAuthMode(keyed, 'signIn')
    expect(moengageAuthMode(signedIn)).toBe('signIn')
    expect(moengageAuthMode(keyed)).toBe('key')
    expect(connectionProblem({ ...signedIn, endpoint: undefined, settings: { auth: 'signIn' } }, '', false)).toBeNull()
    expect(connectionProblem(keyed, '', false)).toBe('metrics.conn.missing.secret')
    expect(connectionToSave(signedIn, ['acme-campaigns']).settings).toEqual({ auth: 'signIn', workspaceId: 'ws' })
    expect(connectionToSave(withMixpanelAuthMode(keyed, 'key'), ['acme-campaigns']).settings).toEqual({ workspaceId: 'ws' })
  })
})
