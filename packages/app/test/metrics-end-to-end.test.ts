// The whole chain without the demo: a metrics file read by the real service, through the real
// provider factory and the real adapters, from a stand-in HTTP server on this machine, into a real
// database. Synthetic names only; nothing leaves 127.0.0.1.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DB_FILE, SqliteMetricHistory, SqliteMetricSets, WorkhubDb } from '@workhub/adapters/sqlite-store'
import { addDays, emptyConfig, localDay, type Connection, type SecretStore, type WorkhubConfig } from '@workhub/core'
import { buildMetricProvider } from '../src/main/metrics-providers'
import { MetricsService } from '../src/main/metrics-service'
import { profile } from './metrics-main-fixtures'

const ANALYTICS_SECRET = 'analytics-secret-0001'
const ENGAGE_SECRET = 'engage-secret-0002'
const basic = (user: string, secret: string) => `Basic ${Buffer.from(`${user}:${secret}`).toString('base64')}`

interface Seen {
  path: string
  day?: string
}

/** Answers like the two vendors do, for any day asked: 1000 events and 800 deliveries a day. */
function standIn(seen: Seen[]): Promise<Server> {
  const body = (req: IncomingMessage) =>
    new Promise<string>((resolve) => {
      let text = ''
      req.on('data', (c: Buffer) => (text += c.toString()))
      req.on('end', () => resolve(text))
    })
  const server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const send = (status: number, value: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(value))
      }
      if (url.pathname === '/api/query/segmentation') {
        if (req.headers.authorization !== basic('svc-acme', ANALYTICS_SECRET) || url.searchParams.get('project_id') !== '4242') return send(401, { error: 'unauthorized' })
        seen.push({ path: url.pathname })
        const values: Record<string, number> = {}
        for (let day = url.searchParams.get('from_date')!; day <= url.searchParams.get('to_date')!; day = addDays(day, 1)) values[day] = 1000
        return send(200, { data: { series: Object.keys(values), values: { [url.searchParams.get('event')!]: values } } })
      }
      if (url.pathname === '/core-services/v1/campaign-stats') {
        if (req.headers.authorization !== basic('ws-acme', ENGAGE_SECRET) || req.headers['moe-appkey'] !== 'ws-acme') return send(401, { error: 'unauthorized' })
        const asked = JSON.parse(await body(req)) as { start_date: string; end_date: string; campaign_ids?: string[] }
        // The connection test names no campaign.
        if (!asked.campaign_ids) return send(200, { data: {} })
        seen.push({ path: url.pathname, day: asked.start_date })
        const stats = { platforms: { android: { locales: { all_locales: { variations: { all_variations: { performance_stats: { delivered: 500, sent: 600 } } } } } }, ios: { locales: { all_locales: { variations: { all_variations: { performance_stats: { delivered: 300, sent: 350 } } } } } } } }
        return send(200, { data: { [asked.campaign_ids[0]!]: [stats] } })
      }
      send(404, { error: 'not found' })
    })()
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

const file = JSON.stringify({
  format: 'workhub.metrics',
  version: 1,
  metrics: [
    { id: 'orders', label: 'Orders placed', connection: 'analytics', query: { type: 'mixpanel.event', event: 'Order Placed' } },
    { id: 'pushes', label: 'Order push delivered', connection: 'engage', query: { type: 'moengage.campaign', campaignId: 'order-confirmed', stat: 'delivered' } },
    { id: 'reach', label: 'Pushes per order', query: { type: 'ratio', numerator: 'pushes', denominator: 'orders' } }
  ]
})

describe('metric sources end to end (stand-in vendors, real adapters, real database)', () => {
  const cleanup: (() => void)[] = []
  afterEach(() => {
    for (const c of cleanup.splice(0)) c()
  })

  it('imports the history once, serves the screens from disk, asks again only for the open days and never stores a secret', async () => {
    const seen: Seen[] = []
    const server = await standIn(seen)
    cleanup.push(() => server.close())
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    const dir = mkdtempSync(join(tmpdir(), 'wh-metrics-e2e-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const db = WorkhubDb.open(join(dir, DB_FILE), { log: () => {} })
    cleanup.push(() => db.close())

    const connections: Connection[] = [
      { id: 'analytics', kind: 'metrics', provider: 'mixpanel', name: 'Acme analytics', endpoint: base, secretRef: 'connection/analytics', settings: { username: 'svc-acme', projectId: '4242' } },
      { id: 'engage', kind: 'metrics', provider: 'moengage', name: 'Acme engage', endpoint: base, secretRef: 'connection/engage', settings: { workspaceId: 'ws-acme' } }
    ]
    const config: WorkhubConfig = { ...emptyConfig(), connections, profiles: [profile('work')], activeProfileId: 'work' }
    const stored: Record<string, string> = { 'connection/analytics': ANALYTICS_SECRET, 'connection/engage': ENGAGE_SECRET }
    const secrets: SecretStore = { get: async (ref) => stored[ref] ?? null, set: async () => {}, delete: async () => {}, has: async (ref) => ref in stored }
    let now = Date.now()
    const changed: string[] = []
    const service = () =>
      new MetricsService({
        configuration: { current: () => config },
        secrets,
        sets: new SqliteMetricSets(db),
        history: new SqliteMetricHistory(db),
        providerFor: (connection, secret) => buildMetricProvider(connection, secret),
        enabled: () => true,
        forget: () => {},
        changed: (id) => void changed.push(id),
        now: () => now
      })
    const first = service()
    const today = localDay(now)
    const requests = (path: string) => seen.filter((s) => s.path === path).length

    // The connection test signs in with the saved secret, and says so when it is refused.
    expect(await first.test(connections[1]!, { action: 'keep' })).toEqual({ ok: true, account: 'ws-acme' })
    expect(await first.test(connections[1]!, { action: 'set', value: 'wrong-secret-0003' })).toMatchObject({ ok: false })
    seen.length = 0

    expect(await first.importDocument('work', file)).toEqual({ ok: true, metrics: 3, replaced: false })
    await first.read('work')
    // One range query for the event (45 days), one request per day for the campaign (14 days).
    expect(requests('/api/query/segmentation')).toBe(1)
    expect(requests('/core-services/v1/campaign-stats')).toBe(14)
    expect(changed).toContain('work')

    const view = await first.view('work')
    const row = (id: string) => view.metrics.find((m) => m.id === id)!
    expect(row('orders')).toMatchObject({ today: 1000, yesterday: 1000, connectionName: 'Acme analytics', provider: 'mixpanel' })
    // Both platforms summed: 500 + 300.
    expect(row('pushes')).toMatchObject({ today: 800, yesterday: 800, provider: 'moengage' })
    expect(row('reach')).toMatchObject({ kind: 'rate', yesterday: 80 })
    expect(view.metrics.every((m) => !m.error && !m.stale)).toBe(true)

    // Asked again at once, and again within the hour: nothing goes to the sources.
    seen.length = 0
    await first.read('work')
    now += 30 * 60_000
    await first.read('work')
    expect(seen).toEqual([])

    // After the refresh interval only the days still open are asked: one range for the event, four days for the campaign.
    now += 31 * 60_000
    await first.read('work')
    expect(requests('/api/query/segmentation')).toBe(1)
    const reopened = localDay(now) === today ? [addDays(today, -3), addDays(today, -2), addDays(today, -1), today] : undefined
    if (reopened) expect(seen.filter((s) => s.day).map((s) => s.day)).toEqual(reopened)

    // A new start reads the screens from the database without a request, and the alert rules never get the day in course.
    seen.length = 0
    const second = service()
    expect((await second.view('work')).metrics.map((m) => [m.id, m.yesterday])).toEqual([['orders', 1000], ['pushes', 800], ['reach', 80]])
    const collected = await second.sourceFor('work').collect('work', now)
    const samples = Array.isArray(collected) ? collected : collected.samples
    expect(samples.length).toBeGreaterThan(0)
    expect(samples.some((s) => s.day >= localDay(now))).toBe(false)
    expect(seen).toEqual([])

    // Neither a secret nor an account name is in the database files (the metrics file itself is, by design).
    db.close()
    cleanup.pop()
    const bytes = readdirSync(dir).map((f) => readFileSync(join(dir, f)).toString('latin1')).join('\n')
    for (const secret of [ANALYTICS_SECRET, ENGAGE_SECRET, 'svc-acme', 'ws-acme']) expect(bytes.includes(secret)).toBe(false)
  })
})
