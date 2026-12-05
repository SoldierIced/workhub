// The metrics file over the control endpoint: GET and POST /v1/metrics, the merge by id, the checks,
// the session token, and the journal's Keep or Revert of what an agent changed. Synthetic names only.
import { METRICS_MAX, type StateStore } from '@workhub/core'
import { describe, expect, it } from 'vitest'
import { AgentChangeJournal, journalControl, revertAgentChange, type AgentChangeState, type AgentChangeTargets } from '../src/main/agent-changes'
import { serveControl, type ControlDeps } from '../src/main/control-server'
import { createMetricsControl, metricsFileFields, metricsFileFromFields, type MetricsControlDeps } from '../src/main/metrics-control'
import { METRIC_BUDGETS } from '../src/main/metrics-service'
import { doc, event, rig, type Rig } from './metrics-main-fixtures'

function memoryStore(): StateStore<AgentChangeState> {
  let saved: AgentChangeState | null = null
  return { load: (fallback) => saved ?? fallback, save: (v) => void (saved = JSON.parse(JSON.stringify(v)) as AgentChangeState), flush: () => undefined }
}

const funnel = { id: 'checkout-conversion', label: 'Checkout conversion', connection: 'analytics', query: { type: 'mixpanel.funnel', funnelId: '123' } }
const errors = { id: 'checkout-errors', label: 'Checkout errors', connection: 'es', direction: 'upIsBad', query: { type: 'elastic.count', index: 'logs-shop-*', query: 'service.name:shop-api AND log.level:error' } }
const logSource = { id: 'shop-api', label: 'shop-api logs', connection: 'es', index: 'logs-shop-*', query: 'service.name:shop-api', levelField: 'log.level', groupField: 'error.type', userField: 'user.id' }
const view = { id: 'checkout', label: 'Checkout', metrics: ['Checkout', 'checkout-errors'], logs: ['shop-api'] }

/** A real metrics service (the Settings import path) behind the control, the journal around it, and one session `s1` of profile `work`. */
function setup(over: { text?: string; readOnly?: boolean } = {}) {
  const r: Rig = rig(over.text ? { text: over.text } : {})
  const deps: MetricsControlDeps = {
    sessionProfile: (id) => (id === 's1' || id === 'rev' ? 'work' : undefined),
    sessionReadOnly: (id) => id === 'rev',
    profiles: async () => ({ ids: ['work'], active: 'work' }),
    store: r.service,
    connections: async () => r.config.connections,
    enabled: (id) => r.enabled.has(id),
    budgets: METRIC_BUDGETS
  }
  const journal = new AgentChangeJournal({ store: memoryStore(), now: () => 1, newId: (() => {
    let n = 0
    return () => `c${++n}`
  })() })
  const targets = { metrics: r.service, session: (id: string) => (id === 's1' ? { name: 'Checkout flow', agent: 'Claude', profileId: 'work' } : undefined) } as unknown as AgentChangeTargets
  const control = journalControl(
    {
      auth: { sessionOf: (t) => (t === 'tok-1' ? 's1' : t === 'tok-rev' ? 'rev' : undefined), readOnly: (id) => id === 'rev' },
      openReview: () => ({ ok: true }),
      metrics: createMetricsControl(deps)
    } satisfies ControlDeps,
    { journal, targets }
  )
  const call = async (method: string, body?: unknown, token = 'tok-1') => {
    const res = await serveControl(control, { method, url: '/v1/metrics', headers: token ? { 'x-workhub-token': token } : {}, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: res.status, body: JSON.parse(res.body) as Record<string, unknown> }
  }
  const stored = () => {
    const text = r.service.document('work')
    return text === null ? null : (JSON.parse(text) as Record<string, unknown>)
  }
  return { r, call, stored, journal, targets }
}

describe('GET /v1/metrics', () => {
  it('without a file: no document, the metric connections (id, provider, label only), limits and budget', async () => {
    const { call } = setup()
    const { status, body } = await call('GET')
    expect(status).toBe(200)
    expect(body).toMatchObject({ ok: true, profileId: 'work', document: null, enabled: true })
    expect(body['connections']).toEqual([
      { id: 'analytics', provider: 'mixpanel', label: 'Analytics', signsIn: false },
      { id: 'engage', provider: 'moengage', label: 'Engage', signsIn: false },
      { id: 'es', provider: 'elastic-apm', label: 'es', signsIn: false }
    ])
    // No endpoint, setting or secret reference leaves.
    expect(JSON.stringify(body)).not.toMatch(/secretRef|connection\/|example\.test|svc/)
    expect(body['limits']).toMatchObject({ metrics: METRICS_MAX, fileBytes: 1_000_000, peopleFunnelSteps: { min: 2, max: 8 }, peopleFunnelWindowDays: { min: 1, max: 90 } })
    expect(body['budget']).toEqual({ analytics: { perHour: METRIC_BUDGETS['mixpanel']!.perHour }, engage: { perHour: METRIC_BUDGETS['moengage']!.perHour }, es: { perHour: METRIC_BUDGETS['elastic-apm']!.perHour } })
  })

  it('says which connection signs in with the user\'s own account', async () => {
    const { call, r } = setup()
    r.config.connections[0] = { ...r.config.connections[0]!, settings: { projectId: '1', auth: 'signIn' } }
    const { body } = await call('GET')
    expect((body['connections'] as { id: string; signsIn: boolean }[]).map((c) => [c.id, c.signsIn])).toEqual([['analytics', true], ['engage', false], ['es', false]])
  })

  it('with a file: the document as stored, and a note when the Health screen is off', async () => {
    const { call, r } = setup({ text: doc(event('Checkout')) })
    r.enabled.clear()
    const { body } = await call('GET')
    expect(body['document']).toEqual({ format: 'workhub.metrics', version: 1, metrics: [event('Checkout')] })
    expect(body['enabled']).toBe(false)
    expect(body['note']).toMatch(/Settings → Profiles → Screens/)
  })

  it('is refused without the session token', async () => {
    const { call } = setup()
    expect((await call('GET', undefined, '')).status).toBe(401)
    expect((await call('POST', { metrics: [event('Checkout')] }, '')).status).toBe(401)
    expect((await call('GET', undefined, 'tok-unknown')).status).toBe(401)
  })

  it('lets a reviewer read but never change it', async () => {
    const { call } = setup()
    expect((await call('GET', undefined, 'tok-rev')).status).toBe(200)
    expect((await call('POST', { metrics: [event('Checkout')] }, 'tok-rev')).status).toBe(403)
  })
})

describe('POST /v1/metrics', () => {
  it('creates the file when there is none', async () => {
    const { call, stored, r } = setup()
    const { status, body } = await call('POST', { metrics: [event('Checkout')] })
    expect(status).toBe(200)
    expect(body).toEqual({ ok: true, profileId: 'work', added: ['metrics/Checkout'], replaced: [], removed: [], metrics: 1 })
    expect(stored()).toEqual({ format: 'workhub.metrics', version: 1, metrics: [event('Checkout')] })
    expect(r.changed).toEqual(['work'])
  })

  it('adds, replaces whole and removes by id, keeping the order of the stored file', async () => {
    const { call, stored } = setup({ text: doc(event('Checkout'), event('Signup'), event('Old')) })
    const renamed = { ...event('Checkout'), label: 'Checkouts' }
    const { body } = await call('POST', { metrics: [renamed, funnel], remove: { metrics: ['Old', 'Missing'] } })
    expect(body).toMatchObject({ ok: true, added: ['metrics/checkout-conversion'], replaced: ['metrics/Checkout'], removed: ['metrics/Old'], notFound: ['metrics/Missing'], metrics: 3 })
    expect((stored()!['metrics'] as { id: string }[]).map((m) => m.id)).toEqual(['Checkout', 'Signup', 'checkout-conversion'])
    expect((stored()!['metrics'] as { label: string }[])[0]!.label).toBe('Checkouts')
  })

  it('merges log sources, people sources (by type and connection) and views', async () => {
    const { call, stored } = setup({ text: doc(event('Checkout')) })
    const first = await call('POST', { metrics: [errors], logs: [logSource], users: [{ type: 'mixpanel.user', connection: 'analytics' }], views: [view] })
    expect(first.body).toMatchObject({ ok: true, added: ['metrics/checkout-errors', 'logs/shop-api', 'users/mixpanel.user|analytics', 'views/checkout'] })
    const second = await call('POST', { users: [{ type: 'mixpanel.user', connection: 'analytics', label: 'Product events' }], views: [{ ...view, description: 'From cart to paid order' }] })
    expect(second.body).toMatchObject({ ok: true, added: [], replaced: ['users/mixpanel.user|analytics', 'views/checkout'] })
    expect(stored()!['users']).toEqual([{ type: 'mixpanel.user', connection: 'analytics', label: 'Product events' }])
    expect(stored()!['views']).toEqual([{ ...view, description: 'From cart to paid order' }])
    const third = await call('POST', { remove: { views: ['checkout'], users: ['mixpanel.user|analytics'] } })
    expect(third.body).toMatchObject({ ok: true, removed: ['views/checkout', 'users/mixpanel.user|analytics'] })
    expect(stored()!['views']).toEqual([])
  })

  it('answers unchanged and writes nothing when the file stays the same', async () => {
    const { call, r, journal } = setup({ text: JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [event('Checkout')] }) })
    const { body } = await call('POST', { metrics: [event('Checkout')] })
    expect(body).toMatchObject({ ok: true, replaced: ['metrics/Checkout'], unchanged: true })
    expect(r.changed).toEqual([])
    expect(journal.unreviewed()).toEqual([])
  })

  it('refuses an unknown connection or one of another provider, naming the item', async () => {
    const { call, stored } = setup({ text: doc(event('Checkout')) })
    const unknown = await call('POST', { metrics: [event('Signup', 'nowhere')] })
    expect(unknown.status).toBe(400)
    expect(unknown.body['error']).toMatch(/metric "Signup": unknown connection "nowhere"/)
    const wrong = await call('POST', { logs: [{ ...logSource, connection: 'analytics' }] })
    expect(wrong.status).toBe(400)
    expect(wrong.body['error']).toMatch(/log source "shop-api": connection "analytics" is mixpanel/)
    expect(stored()).toEqual({ format: 'workhub.metrics', version: 1, metrics: [event('Checkout')] })
  })

  it('does not block on a connection the user broke by hand: only the items sent are checked', async () => {
    const { call } = setup({ text: doc(event('Legacy', 'gone')) })
    expect((await call('POST', { metrics: [event('Checkout')] })).status).toBe(200)
  })

  it('refuses a file that would not be valid: a bad ratio, too many metrics, an unknown section, a view of an unknown metric', async () => {
    const { call, stored } = setup({ text: doc(event('Checkout')) })
    const ratio = await call('POST', { metrics: [{ id: 'rate', label: 'Rate', query: { type: 'ratio', numerator: 'Checkout', denominator: 'Missing' } }] })
    expect(ratio.status).toBe(400)
    expect(ratio.body['errors']).toEqual(expect.arrayContaining([expect.stringMatching(/metric "rate": unknown metric "Missing"/)]))
    const many = await call('POST', { metrics: Array.from({ length: METRICS_MAX + 1 }, (_, i) => event(`e${i}`)) })
    expect(many.status).toBe(400)
    expect(many.body['error']).toMatch(/metrics/)
    const typo = await call('POST', { metric: [event('Signup')] })
    expect(typo.status).toBe(400)
    expect(typo.body['error']).toMatch(/unknown section "metric"/)
    const badView = await call('POST', { views: [{ id: 'v', label: 'V', metrics: ['Nope'] }] })
    expect(badView.status).toBe(400)
    expect(badView.body['error']).toMatch(/view "v": unknown metric "Nope"/)
    expect((await call('POST', { remove: { metrics: ['Checkout'] }, views: [{ id: 'v', label: 'V', metrics: ['Checkout'] }] })).status).toBe(400)
    expect(stored()).toEqual({ format: 'workhub.metrics', version: 1, metrics: [event('Checkout')] })
  })

  it('refuses bodies that are not a change', async () => {
    const { call } = setup()
    expect((await call('POST', {})).body['error']).toMatch(/nothing to change/)
    expect((await call('POST', { metrics: {} })).body['error']).toMatch(/must be an array/)
    expect((await call('POST', { metrics: [{ label: 'x' }] })).body['error']).toMatch(/metrics\[0\]: needs an "id"/)
    expect((await call('POST', { metrics: [event('A'), event('A')] })).body['error']).toMatch(/sent twice/)
    expect((await call('POST', { format: 'x' })).body['error']).toMatch(/set by Workhub/)
    expect((await call('POST', { remove: { metrics: 'A' } })).body['error']).toMatch(/array of ids/)
    expect((await call('PUT', {})).status).toBe(405)
    const big = await serveControl(
      { auth: { sessionOf: () => 's1', readOnly: () => false }, openReview: () => ({ ok: true }), metrics: createMetricsControl({ sessionProfile: () => 'work', profiles: async () => ({ ids: ['work'], active: 'work' }), store: rig().service, connections: async () => [] }) },
      { method: 'POST', url: '/v1/metrics', headers: { 'x-workhub-token': 't' }, bodyTooLarge: true }
    )
    expect(big.status).toBe(413)
  })
})

describe('the journal of a metrics file change', () => {
  it('records the items the agent changed, one field each, with the session', async () => {
    const { call, journal } = setup({ text: doc(event('Checkout')) })
    await call('POST', { metrics: [{ ...event('Checkout'), label: 'Checkouts' }, funnel] })
    const [entry] = journal.unreviewed()
    expect(entry).toMatchObject({ kind: 'metricsFile', action: 'update', object: { id: 'work', name: 'Metrics file' }, profileId: 'work', session: { id: 's1', name: 'Checkout flow', agent: 'Claude' } })
    expect(entry!.fields).toEqual(['metrics:Checkout', 'metrics:checkout-conversion'])
    expect(entry!.before).toEqual({ 'metrics:Checkout': event('Checkout') })
    expect(entry!.cut).toBeUndefined()
  })

  it('reverts by putting the items back through the Settings import, and leaves the user’s own later items', async () => {
    const { call, journal, targets, stored, r } = setup({ text: doc(event('Checkout'), event('Old')) })
    await call('POST', { metrics: [{ ...event('Checkout'), label: 'Checkouts' }, funnel], remove: { metrics: ['Old'] } })
    // The user adds a metric of their own afterwards.
    const mine = JSON.parse(r.service.document('work')!) as { metrics: unknown[] }
    mine.metrics.push(event('Mine'))
    expect((await r.service.importDocument('work', JSON.stringify(mine))).ok).toBe(true)
    const [entry] = journal.unreviewed()
    expect(await revertAgentChange(journal, targets, entry!.id)).toEqual({ ok: true })
    expect((stored()!['metrics'] as { id: string }[]).map((m) => m.id)).toEqual(['Checkout', 'Mine', 'Old'])
    expect((stored()!['metrics'] as { label: string }[])[0]!.label).toBe('Checkout')
    expect(journal.unreviewed()).toEqual([])
  })

  it('refuses to revert when an item the agent changed changed again since', async () => {
    const { call, journal, targets, r, stored } = setup({ text: doc(event('Checkout')) })
    await call('POST', { metrics: [{ ...event('Checkout'), label: 'Checkouts' }] })
    expect(await r.service.rename('work', 'Checkout', 'Renamed by hand')).toEqual({ ok: true })
    const [entry] = journal.unreviewed()
    expect(await revertAgentChange(journal, targets, entry!.id)).toEqual({ ok: false, error: 'changed' })
    expect((stored()!['metrics'] as { label: string }[])[0]!.label).toBe('Renamed by hand')
  })

  it('removes a file the agent created, unless the user added to it since', async () => {
    const a = setup()
    await a.call('POST', { metrics: [event('Checkout')] })
    expect(a.journal.unreviewed()[0]).toMatchObject({ action: 'create' })
    expect(await revertAgentChange(a.journal, a.targets, a.journal.unreviewed()[0]!.id)).toEqual({ ok: true })
    expect(a.stored()).toBeNull()

    const b = setup()
    await b.call('POST', { metrics: [event('Checkout')] })
    const file = JSON.parse(b.r.service.document('work')!) as { metrics: unknown[] }
    file.metrics.push(event('Mine'))
    await b.r.service.importDocument('work', JSON.stringify(file))
    expect(await revertAgentChange(b.journal, b.targets, b.journal.unreviewed()[0]!.id)).toEqual({ ok: true })
    expect(b.stored()).toEqual({ format: 'workhub.metrics', version: 1, metrics: [event('Mine')] })
  })
})

describe('the metrics file as journal fields', () => {
  it('flattens sections by item key and rebuilds them in the stored order', () => {
    const file = { format: 'workhub.metrics', version: 1, metrics: [event('A'), event('B')], users: [{ type: 'mixpanel.user', connection: 'analytics' }], views: [] }
    const fields = metricsFileFields(file)!
    expect(Object.keys(fields)).toEqual(['format', 'version', 'metrics:A', 'metrics:B', 'users:mixpanel.user|analytics', 'views'])
    expect(metricsFileFromFields(fields, file)).toEqual(file)
    const { ['metrics:A']: _gone, ...rest } = fields
    expect(metricsFileFromFields({ ...rest, 'metrics:C': event('C') }, file)).toEqual({ ...file, metrics: [event('B'), event('C')] })
  })
})

describe('the workhub-metrics skill', () => {
  it('its example is a valid change of an empty file', async () => {
    const { readFileSync } = await import('node:fs')
    // A Windows checkout may have CRLF line ends.
    const text = readFileSync(new URL('../../../skills/workhub-metrics/SKILL.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    expect(text).toMatch(/^---\nname: workhub-metrics\ndescription: .+Trigger: /)
    const example = /## Example\n\n```json\n([\s\S]+?)\n```/.exec(text)![1]!
    const { call, stored } = setup()
    // The rig's Elasticsearch connection is `es`.
    const r = await call('POST', JSON.parse(example.replace(/"connection": "elastic"/g, '"connection": "es"')))
    expect(r.body).toMatchObject({ ok: true, metrics: 3 })
    expect((stored()!['views'] as unknown[]).length).toBe(1)
  })
})
