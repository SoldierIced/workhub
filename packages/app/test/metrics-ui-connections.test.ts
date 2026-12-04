import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONNECTION_PROVIDERS, emptyConfig, METRIC_REFRESH_CHOICES, NO_MODULES, type Connection, type ConnectionTest, type Result, type SecretChange, type WorkhubConfig } from '@workhub/core'
import type { ConfigSnapshot } from '../src/shared/api'

/** As in connections-settings.test.ts: the controls are stand-ins that record their props, so a test calls their handlers. */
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
import { ConnectionEditor, ConnectionsSection } from '../src/renderer/screens/settings/ConnectionsSection'
import { CONNECTIONS_INDEX } from '../src/renderer/screens/settings/connections-index'

const mixpanel: Connection = { id: 'acme-analytics', kind: 'metrics', provider: 'mixpanel', name: 'Acme analytics', settings: { username: 'reader.abc.mp-service-account', projectId: '1234567', refreshMinutes: '30' } }
const moengage: Connection = { id: 'acme-campaigns', kind: 'metrics', provider: 'moengage', name: 'Acme campaigns', endpoint: 'https://api-02.moengage.com', settings: { workspaceId: 'ABC123' } }

const snapshot = (connections: Connection[] = [mixpanel, moengage]): ConfigSnapshot => {
  const config: WorkhubConfig = { ...emptyConfig(), connections, profiles: [{ id: 'acme', name: 'Acme web', connections: {}, accountIds: [], modules: { ...NO_MODULES } }] }
  return { config, issues: [], agents: [], providers: [...CONNECTION_PROVIDERS], connectionsWithSecret: ['acme-analytics'], dataDir: '/tmp/example' }
}
const saveConnection = vi.fn(async (_c: Connection, _s: SecretChange): Promise<Result<WorkhubConfig>> => ({ ok: true, value: emptyConfig() }) as never)
const run = vi.fn(async (op: () => Promise<Result<WorkhubConfig>>) => (await op()).ok)
const test = vi.fn(async (_c: Connection, _s: SecretChange): Promise<ConnectionTest> => ({ ok: true, account: 'Acme project' }))

beforeEach(() => {
  controls.length = 0
  saveConnection.mockClear()
  test.mockClear()
  vi.stubGlobal('window', { hub: { config: { saveConnection, deleteConnection: async () => ({ ok: true }) }, metrics: { test, usage: async () => [], onChanged: () => () => {} } } })
})
afterEach(() => vi.unstubAllGlobals())

const control = (name: string) => {
  const found = controls.find((c) => c['aria-label'] === name || c['data-testid'] === name)
  if (!found) throw new Error(`no control "${name}"; have: ${controls.map((c) => c['aria-label'] ?? c['data-testid']).join(' | ')}`)
  return found
}
const testButton = () => controls.find((c) => c.children === 'Test')!
const editor = (connection: Connection | null, provider: string) =>
  renderToStaticMarkup(createElement(TooltipProvider, null, createElement(ConnectionEditor, { snap: snapshot(), run, connection, kind: 'metrics', provider, onClose: () => {} })))

describe('Settings → Connections: Metric sources', () => {
  it('adds a group of its own with both providers, after Health', () => {
    const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(ConnectionsSection, { snap: snapshot(), run })))
    expect([...html.matchAll(/data-group="(\w+)"/g)].map((m) => m[1]).at(-1)).toBe('metrics')
    expect(html).toContain('Metric sources')
    expect(html).toContain('Acme analytics')
    expect(html).toContain('Mixpanel')
    expect(html).toContain('MoEngage')
    expect(html).toContain('https://api-02.moengage.com')
    control('connections-add-mixpanel')
    control('connections-add-moengage')
    for (const row of CONNECTIONS_INDEX) expect(html).toContain(`data-setting-id="${row.id}"`)
  })

  it('shows the Mixpanel form: region with the EU and India hosts, user, project id, secret, refresh and Test', async () => {
    const html = editor(mixpanel, 'mixpanel')
    const region = control('Region')
    expect(region.value).toBe('https://mixpanel.com')
    expect((region.options as { value: string }[]).map((o) => o.value)).toEqual(['https://mixpanel.com', 'https://eu.mixpanel.com', 'https://in.mixpanel.com'])
    expect(control('Service account user name').value).toBe('reader.abc.mp-service-account')
    expect(control('Project id').value).toBe('1234567')
    expect(control('Service account secret').type).toBe('password')
    expect(control('Refresh every').value).toBe('30')
    expect((control('Refresh every').options as { value: string }[]).map((o) => Number(o.value))).toEqual([...METRIC_REFRESH_CHOICES])
    // Each hint says where the value is found, in plain words.
    expect(html).toContain('Organization settings, Service accounts')
    expect(html).toContain('Project settings, Overview')
    expect(html).toContain('shows it once')
    expect(controls.some((c) => c['aria-label'] === 'Settings (key=value per line)')).toBe(false)
  })

  it('says a metric source unused until a metrics file names it, and how, instead of telling to pick it in a profile', () => {
    const html = renderToStaticMarkup(createElement(TooltipProvider, null, createElement(ConnectionsSection, { snap: snapshot([mixpanel]), run })))
    expect(html).toContain(`Write &quot;connection&quot;: &quot;${mixpanel.id}&quot; in a metric`)
    expect(html).not.toContain('each profile picks it in its own settings')
  })

  it('shows the id the metrics file must name, fixed once the connection is saved', () => {
    const html = editor(mixpanel, 'mixpanel')
    expect(control('Id')).toMatchObject({ value: mixpanel.id, readOnly: true })
    expect(html).toContain('The metrics file names this connection by this id. It cannot be changed afterwards.')
  })

  it('keeps a Mixpanel host that is not one of the three selectable', () => {
    editor({ ...mixpanel, endpoint: 'https://eu.mixpanel.com' }, 'mixpanel')
    expect(control('Region').value).toBe('https://eu.mixpanel.com')
    controls.length = 0
    editor({ ...mixpanel, endpoint: 'https://proxy.example.com' }, 'mixpanel')
    expect((control('Region').options as { value: string }[]).map((o) => o.value)).toContain('https://proxy.example.com')
  })

  it('shows the MoEngage form: data centre host, workspace id, API key and the refresh interval', () => {
    const html = editor(moengage, 'moengage')
    expect(control('API host').value).toBe('https://api-02.moengage.com')
    expect(control('Workspace ID').value).toBe('ABC123')
    expect(control('Campaign report API key').type).toBe('password')
    expect(control('Refresh every').value).toBe('60')
    expect(html).toContain('https://api-01.moengage.com for DC-01')
    // The one key the campaign statistics accept, by its name in the vendor's dashboard.
    expect(html).toContain('Campaign report/Business events/Custom templates/Catalog API/Inform Report')
    expect(html).toContain('The Data key and keys made with')
    expect(controls.some((c) => c['aria-label'] === 'Region')).toBe(false)
  })

  it('tests the connection as typed, with the secret kept when it is stored', async () => {
    editor(mixpanel, 'mixpanel')
    await (testButton().onClick as () => Promise<void>)()
    expect(test).toHaveBeenCalledTimes(1)
    expect(test).toHaveBeenCalledWith(mixpanel, { action: 'keep' })
  })

  it('does not ask the source to test a form that is missing its fields', async () => {
    editor(null, 'moengage')
    await (testButton().onClick as () => Promise<void>)()
    expect(test).not.toHaveBeenCalled()
  })

  it('saves a Mixpanel connection with its secret kept', async () => {
    editor(mixpanel, 'mixpanel')
    await (control('connection-save').onClick as () => Promise<void>)()
    expect(saveConnection).toHaveBeenCalledWith(mixpanel, { action: 'keep' })
  })
})
