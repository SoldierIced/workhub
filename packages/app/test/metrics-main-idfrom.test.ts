// A person looked up by a property of their Mixpanel profile in the other sources (`idFrom`), and
// the file's views reaching the Metrics snapshot. Synthetic names only.
import type { LogSourceSpec, PersonActivity, UserSourceSpec } from '@workhub/core'
import { describe, expect, it } from 'vitest'
import { MetricsInsight } from '../src/main/metrics-insight'
import { event, FakeProvider, MIN, rig, type Rig } from './metrics-main-fixtures'

const HOUR = 60 * MIN
const logs: LogSourceSpec = { id: 'backend', label: 'Backend errors', connection: 'es', index: 'logs-*', query: '*', timeField: '@timestamp', messageField: 'message', userField: 'user.id', idFrom: 'customer_id' }
const plainLogs: LogSourceSpec = { ...logs, id: 'gateway', label: 'Gateway', idFrom: undefined }
const userEvents: UserSourceSpec = { type: 'mixpanel.user', connection: 'analytics' }
const userProfile: UserSourceSpec = { type: 'moengage.user', connection: 'engage', idFrom: '$distinct_id' }
const file = (extra: object = { users: [userEvents, userProfile], logs: [logs, plainLogs] }) => JSON.stringify({ format: 'workhub.metrics', version: 1, metrics: [event('a'), event('b')], ...extra })

const provider = (r: Rig, id: string): FakeProvider => {
  let p = r.providers.get(id)
  if (!p) r.providers.set(id, (p = new FakeProvider(id, r.clock)))
  return p
}

function setup(profile: (keep: readonly string[] | undefined) => Promise<PersonActivity>, text = file()) {
  const r = rig({ text })
  const insight = new MetricsInsight(r.service.insightAccess())
  const asked: string[] = []
  r.provider.person = async (source, id, _from, _to, keep) => {
    asked.push(`${source.type}|${id}|${(keep ?? []).join(',')}`)
    return profile(keep)
  }
  provider(r, 'moengage').person = async (source, id) => {
    asked.push(`${source.type}|${id}`)
    return { events: [], profile: { push_opt_in: 'true' }, truncated: false }
  }
  provider(r, 'elastic-apm').logPerson = async (source, id) => {
    asked.push(`${source.id}|${id}`)
    return { events: [{ at: r.clock.now - HOUR, title: `Payment failed for ${id}`, level: 'error' }], truncated: false }
  }
  return { r, insight, asked }
}

const fromProfile = (value: string) => ({ value, from: 'profile' as const })
const fromEvent = (value: string, event: string) => ({ value, from: 'event' as const, event })

describe('looking up a person by a property Mixpanel holds about them', () => {
  it('reads Mixpanel first and asks each idFrom source by the value found, saying where it came from', async () => {
    const { insight, asked } = setup(async () => ({ events: [], profile: { plan: 'pro' }, truncated: false, keep: { ids: { customer_id: fromEvent('c-77', 'Payment Started'), $distinct_id: fromProfile('device-9') }, profileRead: true } }))
    const result = await insight.lookupPerson('work', 'device-9a', 7)
    if (!result.ok) throw new Error('not ok')
    expect(asked.sort()).toEqual(['backend|c-77', 'gateway|device-9a', 'mixpanel.user|device-9a|$distinct_id,customer_id', 'moengage.user|device-9'])
    expect(result.lookup.events.map((e) => e.title).sort()).toEqual(['Payment failed for c-77', 'Payment failed for device-9a'])
    expect(result.lookup.sources.map((s) => [s.id, s.idFrom, s.idFound, s.noId])).toEqual([
      ['users:mixpanel.user:analytics', undefined, undefined, undefined],
      ['users:moengage.user:engage', '$distinct_id', { property: '$distinct_id', from: 'profile' }, undefined],
      ['logs:backend', 'customer_id', { property: 'customer_id', from: 'event', event: 'Payment Started' }, undefined],
      ['logs:gateway', undefined, undefined, undefined]
    ])
    // The ids found are used, not returned.
    expect(JSON.stringify(result)).not.toContain('"keep"')
    expect(JSON.stringify(result.lookup.sources)).not.toContain('c-77')
  })

  it('asks the source with the id as typed, and notes it, when neither the profile nor the events have the property', async () => {
    const { insight, asked } = setup(async () => ({ events: [{ at: Date.now(), title: 'App Opened' }], truncated: false, keep: { ids: { $distinct_id: fromProfile('device-9') }, profileRead: true } }))
    const result = await insight.lookupPerson('work', 'device-9', 1)
    if (!result.ok) throw new Error('not ok')
    expect(asked).toContain('backend|device-9')
    const backend = result.lookup.sources.find((s) => s.id === 'logs:backend')!
    expect(backend).toMatchObject({ noId: { property: 'customer_id', reason: 'missing' } })
    expect(backend.error).toBeUndefined()
    expect(result.lookup.sources.find((s) => s.id === 'users:moengage.user:engage')!.noId).toBeUndefined()
  })

  it('notes every idFrom source when the profile could not be read and the events lack it, or the Mixpanel source failed', async () => {
    const unread = setup(async () => ({ events: [], truncated: false, keep: { ids: {}, profileRead: false } }))
    const a = await unread.insight.lookupPerson('work', 'device-9', 1)
    if (!a.ok) throw new Error('not ok')
    expect(a.lookup.sources.filter((s) => s.noId).map((s) => [s.id, s.noId!.reason])).toEqual([
      ['users:moengage.user:engage', 'profileUnread'],
      ['logs:backend', 'profileUnread']
    ])
    const failing = setup(async () => {
      throw new Error('down')
    })
    const b = await failing.insight.lookupPerson('work', 'device-9', 1)
    if (!b.ok) throw new Error('not ok')
    expect(b.lookup.sources[0]!.error).toMatchObject({ code: 'failed' })
    expect(b.lookup.sources.filter((s) => s.noId).map((s) => s.noId!.reason)).toEqual(['unread', 'unread'])
    expect(failing.asked).toEqual(expect.arrayContaining(['gateway|device-9']))
  })

  it('refuses a value that cannot be an id (control characters)', async () => {
    const { insight, asked } = setup(async () => ({ events: [], truncated: false, keep: { ids: { customer_id: fromProfile('c\u0000x'), $distinct_id: fromProfile('device-9') }, profileRead: true } }))
    const result = await insight.lookupPerson('work', 'device-9', 1)
    if (!result.ok) throw new Error('not ok')
    expect(result.lookup.sources.find((s) => s.id === 'logs:backend')!.noId).toEqual({ property: 'customer_id', reason: 'missing' })
    // The unusable value is not used: the source is asked with the id as typed.
    expect(asked.filter((a) => a.startsWith('backend|'))).toEqual(['backend|device-9'])
  })

  it('asks Mixpanel for no property when no source has idFrom', async () => {
    const { insight, asked } = setup(async () => ({ events: [], truncated: false }), file({ users: [userEvents, { ...userProfile, idFrom: undefined }], logs: [plainLogs] }))
    await insight.lookupPerson('work', 'device-9', 1)
    expect(asked.sort()).toEqual(['gateway|device-9', 'mixpanel.user|device-9|', 'moengage.user|device-9'])
  })

  it('lists idFrom with the person sources of the snapshot', async () => {
    const { r } = setup(async () => ({ events: [], truncated: false }))
    const view = await r.service.view('work')
    expect(view.personSources?.map((s) => s.idFrom)).toEqual([undefined, '$distinct_id', 'customer_id', undefined])
  })
})

describe('views in the Metrics snapshot', () => {
  it('reach the renderer with the labels of their log sources, and read nothing', async () => {
    const views = [
      { id: 'checkout', label: 'Checkout', description: 'From cart to paid order.', link: 'https://example.com/boards/checkout', metrics: ['b', 'a'], logs: ['backend'], flowMap: 'checkout-flow' },
      { id: 'sign-up', label: 'Sign-up', metrics: ['a'] }
    ]
    const r = rig({ text: file({ users: [userEvents], logs: [logs], views }) })
    const view = await r.service.view('work')
    expect(view.views).toEqual([
      { id: 'checkout', label: 'Checkout', description: 'From cart to paid order.', link: 'https://example.com/boards/checkout', metrics: ['b', 'a'], logs: [{ id: 'backend', label: 'Backend errors' }], flowMap: 'checkout-flow' },
      { id: 'sign-up', label: 'Sign-up', metrics: ['a'], logs: [] }
    ])
    expect(r.provider.calls).toEqual([])
  })

  it('are absent when the file has none, and a view of an unknown metric is refused on import', async () => {
    const r = rig({ text: file({}) })
    expect((await r.service.view('work')).views).toBeUndefined()
    const refused = await r.service.importDocument('work', file({ views: [{ id: 'v', label: 'V', metrics: ['nope'] }] }))
    expect(refused).toEqual({ ok: false, reason: 'invalid', errors: ['view "v": unknown metric "nope"'] })
  })
})
