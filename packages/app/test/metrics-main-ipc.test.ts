import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { registerMetricsIpc, METRICS_FILE_MAX_BYTES } from '../src/main/metrics-ipc'
import { MetricsInsight } from '../src/main/metrics-insight'
import { doc, event, mixpanel, rig } from './metrics-main-fixtures'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function setup(over: { pick?: string | null; save?: string | null | Error; saveImage?: string | null } = {}) {
  const r = rig({ text: doc(event('a')) })
  const handlers = new Map<string, (...args: any[]) => unknown>()
  const saved: { name: string; text: string }[] = []
  const images: { name: string; png: Buffer }[] = []
  registerMetricsIpc(
    { handle: (channel, listener) => void handlers.set(channel, listener), on: () => undefined },
    {
      service: r.service,
      insight: new MetricsInsight(r.service.insightAccess()),
      pickFile: async () => over.pick ?? null,
      saveFile: async (name, text) => {
        saved.push({ name, text })
        if (over.save instanceof Error) throw over.save
        return over.save === undefined ? '/tmp/out.json' : over.save
      },
      saveImage: async (name, png) => {
        images.push({ name, png })
        return over.saveImage === undefined ? `/picked/${name}` : over.saveImage
      }
    }
  )
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({} as never, ...args)
  return { r, call, handlers, saved, images }
}
const tmpFile = (text: string | Buffer) => {
  const d = mkdtempSync(join(tmpdir(), 'wh-metrics-ipc-'))
  dirs.push(d)
  const f = join(d, 'metrics.json')
  writeFileSync(f, text)
  return f
}

describe('metrics:saveImage', () => {
  const sender = (over: { empty?: boolean; fail?: boolean } = {}) => {
    const asked: unknown[] = []
    return {
      asked,
      event: {
        sender: {
          capturePage: async (rect: unknown) => {
            asked.push(rect)
            if (over.fail) throw new Error('the window is gone')
            return { isEmpty: () => over.empty === true, toPNG: () => Buffer.from('png') }
          }
        }
      }
    }
  }

  it('takes the picture of the rectangle asked for (rounded) and saves it under a clean name', async () => {
    const { handlers, images } = setup()
    const s = sender()
    expect(await handlers.get('metrics:saveImage')!(s.event, { x: 10.4, y: 20, width: 300.6, height: 120 }, 'Onboarding / summary')).toEqual({ ok: true, file: '/picked/Onboarding - summary.png' })
    expect(s.asked).toEqual([{ x: 10, y: 20, width: 301, height: 120 }])
    expect(images).toEqual([{ name: 'Onboarding - summary.png', png: Buffer.from('png') }])
  })

  it('refuses a bad rectangle or name before taking anything, and says when the user cancels or the capture fails', async () => {
    const { handlers } = setup({ saveImage: null })
    const s = sender()
    const call = (rect: unknown, name: unknown, ev = s.event) => handlers.get('metrics:saveImage')!(ev, rect, name)
    for (const bad of [null, [], { x: 0, y: 0, width: 0, height: 10 }, { x: -1, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 5000, height: 10 }, { x: 0, y: 0, width: Number.NaN, height: 10 }]) expect(await call(bad, 'a')).toEqual({ ok: false, reason: 'invalid' })
    for (const bad of [undefined, 5, '', '...', '/']) expect(await call({ x: 0, y: 0, width: 10, height: 10 }, bad)).toEqual({ ok: false, reason: 'invalid' })
    expect(s.asked).toHaveLength(0)
    expect(await call({ x: 0, y: 0, width: 10, height: 10 }, 'a')).toEqual({ ok: false, reason: 'canceled' })
    expect(await call({ x: 0, y: 0, width: 10, height: 10 }, 'a', sender({ empty: true }).event)).toEqual({ ok: false, reason: 'failed' })
    expect(await call({ x: 0, y: 0, width: 10, height: 10 }, 'a', sender({ fail: true }).event)).toEqual({ ok: false, reason: 'failed', detail: 'the window is gone' })
  })
})

describe('registerMetricsIpc', () => {
  it('registers its channels', () => {
    expect([...setup().handlers.keys()].sort()).toEqual(['metrics:breakdownDays', 'metrics:campaignDetail', 'metrics:dayDetail', 'metrics:export', 'metrics:import', 'metrics:importText', 'metrics:lookupPerson', 'metrics:moengageCampaigns', 'metrics:peopleFunnel', 'metrics:refresh', 'metrics:remove', 'metrics:rename', 'metrics:saveImage', 'metrics:test', 'metrics:usage', 'metrics:view'])
  })

  it('answers an empty view or false to arguments that are not a profile id, and never reaches the service', async () => {
    const { call, r } = setup()
    for (const bad of [undefined, null, 5, '', {}, 'x'.repeat(201)]) {
      expect(await call('metrics:view', bad)).toMatchObject({ enabled: false, hasDocument: false, metrics: [] })
      expect(await call('metrics:refresh', bad)).toMatchObject({ hasDocument: false })
      expect(await call('metrics:remove', bad)).toBe(false)
      expect(await call('metrics:import', bad)).toMatchObject({ ok: false, reason: 'invalid' })
      expect(await call('metrics:importText', bad, doc())).toMatchObject({ ok: false, reason: 'invalid' })
      expect(await call('metrics:export', bad)).toEqual({ ok: false, reason: 'empty' })
    }
    expect(r.provider.calls).toHaveLength(0)
    expect(r.service.document('work')).toBe(doc(event('a')))
  })

  it('serves the view, a forced refresh and the usage', async () => {
    const { call, r } = setup()
    expect(await call('metrics:view', 'work')).toMatchObject({ hasDocument: true, metrics: [{ id: 'a' }] })
    expect(await call('metrics:refresh', 'work')).toMatchObject({ metrics: [{ id: 'a', today: 10 }] })
    expect(r.provider.calls).toHaveLength(1)
    expect(await call('metrics:usage')).toEqual([{ connectionId: 'analytics', profileId: 'work' }])
  })

  it('imports pasted text, refusing what is not text or too big', async () => {
    const { call, r } = setup()
    expect(await call('metrics:importText', 'work', 42)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(await call('metrics:importText', 'work', 'x'.repeat(METRICS_FILE_MAX_BYTES + 1))).toEqual({ ok: false, reason: 'tooBig' })
    // The megabyte is counted in bytes: text of three-byte characters is over it with a third of the characters.
    expect(await call('metrics:importText', 'work', '\u20ac'.repeat(Math.ceil(METRICS_FILE_MAX_BYTES / 3) + 1))).toEqual({ ok: false, reason: 'tooBig' })
    expect(await call('metrics:importText', 'work', doc(event('a'), event('b')))).toEqual({ ok: true, metrics: 2, replaced: true })
    expect(r.service.document('work')).toBe(doc(event('a'), event('b')))
  })

  it('imports a picked file, reports a cancel, and refuses a file over 1 MB or unreadable', async () => {
    const good = setup({ pick: tmpFile(doc(event('a'), event('b'))) })
    expect(await good.call('metrics:import', 'work')).toEqual({ ok: true, metrics: 2, replaced: true })
    expect(await setup({ pick: null }).call('metrics:import', 'work')).toEqual({ ok: false, reason: 'canceled' })
    const big = setup({ pick: tmpFile(Buffer.alloc(METRICS_FILE_MAX_BYTES + 1, 32)) })
    expect(await big.call('metrics:import', 'work')).toEqual({ ok: false, reason: 'tooBig' })
    expect(big.r.service.document('work')).toBe(doc(event('a')))
    expect(await setup({ pick: join(tmpdir(), 'wh-metrics-missing', 'x.json') }).call('metrics:import', 'work')).toMatchObject({ ok: false, reason: 'invalid' })
    expect(await setup({ pick: tmpFile('{ nope') }).call('metrics:import', 'work')).toMatchObject({ ok: false, reason: 'invalid' })
  })

  it('exports the stored text through the save dialog', async () => {
    const ok = setup()
    expect(await ok.call('metrics:export', 'work')).toEqual({ ok: true, file: '/tmp/out.json' })
    expect(ok.saved).toEqual([{ name: 'workhub-metrics.json', text: doc(event('a')) }])
    expect(await setup({ save: null }).call('metrics:export', 'work')).toEqual({ ok: false, reason: 'canceled' })
    expect(await setup({ save: new Error('disk full') }).call('metrics:export', 'work')).toEqual({ ok: false, reason: 'failed', detail: 'disk full' })
    const none = setup()
    none.r.sets.remove('work')
    expect(await none.call('metrics:export', 'work')).toEqual({ ok: false, reason: 'empty' })
    expect(none.saved).toEqual([])
  })

  it('renames a metric in the stored file: only its label, and the screens hear of it', async () => {
    const { call, r } = setup()
    const metrics = doc({ ...event('a'), link: 'https://example.com/a', direction: 'upIsBad' }, event('b'))
    r.sets.put('work', metrics)
    expect(await call('metrics:rename', 'work', 'a', '  Orders placed  ')).toEqual({ ok: true })
    const stored = JSON.parse(r.sets.get('work')!)
    expect(stored).toEqual({ ...JSON.parse(metrics), metrics: [{ ...JSON.parse(metrics).metrics[0], label: 'Orders placed' }, JSON.parse(metrics).metrics[1]] })
    expect(r.changed).toContain('work')
    expect(await call('metrics:view', 'work')).toMatchObject({ metrics: [{ id: 'a', label: 'Orders placed' }, { id: 'b', label: 'b' }] })
    // Renaming does not forget the metric's alerts: its id and query stay.
    expect(r.forgotten).toEqual([])
  })

  it('refuses an empty or too long name, an unknown metric, a profile without a file, and arguments of the wrong type', async () => {
    const { call, r } = setup()
    const before = r.sets.get('work')
    expect(await call('metrics:rename', 'work', 'a', '   ')).toEqual({ ok: false, reason: 'invalid' })
    expect(await call('metrics:rename', 'work', 'a', 'x'.repeat(81))).toEqual({ ok: false, reason: 'invalid' })
    expect(await call('metrics:rename', 'work', 'nope', 'Name')).toEqual({ ok: false, reason: 'unknown' })
    expect(await call('metrics:rename', 'other', 'a', 'Name')).toEqual({ ok: false, reason: 'noFile' })
    for (const [p, m, l] of [[5, 'a', 'Name'], ['work', 3, 'Name'], ['work', '', 'Name'], ['work', 'a', null], ['work', 'a', { label: 'x' }]] as const) {
      expect(await call('metrics:rename', p, m, l)).toEqual({ ok: false, reason: 'invalid' })
    }
    expect(r.sets.get('work')).toBe(before)
  })

  it('renames a metric of the demo in memory, without touching the stored files', async () => {
    const r = rig({ demo: true })
    const first = (await r.service.view('work')).metrics[0]!
    expect(await r.service.rename('work', first.id, 'Renamed in the demo')).toEqual({ ok: true })
    expect((await r.service.view('work')).metrics[0]).toMatchObject({ id: first.id, label: 'Renamed in the demo' })
    expect(r.sets.list()).toEqual([])
  })

  it('removes the file', async () => {
    const { call, r } = setup()
    expect(await call('metrics:remove', 'work')).toBe(true)
    expect(r.forgotten).toEqual([{ profileId: 'work', ids: ['a'] }])
    expect(await call('metrics:remove', 'work')).toBe(false)
  })

  it('tests only a well-formed connection and secret change', async () => {
    const { call, r } = setup()
    const probe = mixpanel()
    expect(await call('metrics:test', probe, { action: 'set', value: 'typed' })).toEqual({ ok: true, account: 'acme' })
    expect(r.built.at(-1)).toMatchObject({ secret: 'typed' })
    const before = r.built.length
    for (const [p, s] of [
      [null, { action: 'keep' }],
      [{ ...probe, settings: undefined }, { action: 'keep' }],
      [{ ...probe, id: 3 }, { action: 'keep' }],
      [{ ...probe, endpoint: 4 }, { action: 'keep' }],
      [probe, { action: 'set' }],
      [probe, { action: 'delete' }],
      [probe, 'keep'],
      [[probe], { action: 'keep' }]
    ] as const) expect(await call('metrics:test', p, s)).toEqual({ ok: false, error: 'The connection is not valid' })
    expect(r.built).toHaveLength(before)
  })

  it('strips non-string settings of a probe before the service sees them', async () => {
    const { call, r } = setup()
    await call('metrics:test', { ...mixpanel(), settings: { username: 'svc', projectId: 7, extra: { a: 1 } } }, { action: 'keep' })
    expect(r.built.at(-1)!.connection.settings).toEqual({ username: 'svc' })
  })
})
