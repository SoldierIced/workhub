/**
 * The metrics bridge: the profile's metrics file (import, export, remove), what is stored of each
 * metric, a forced read and the connection test. Every argument is checked here, like the flow
 * maps bridge does, before the service sees it.
 */
import { open } from 'node:fs/promises'
import type { Connection, ConnectionTest, SecretChange } from '@workhub/core'
import type { CaptureRect, MetricBreakdownDaysResult, MetricsImageResult, MetricDayDetailResult, MetricsConnectionUse, MetricsExportResult, MetricsImportResult, MetricsRenameResult, MetricsView, CampaignDetailResult, MoEngageCampaignsResult, PeopleFunnelResult, PersonLookupResult } from '../shared/metrics-api'
import type { IpcRegistrar } from './ipc-guard'

/** The biggest metrics file the bridge reads or accepts (1 MB). */
export const METRICS_FILE_MAX_BYTES = 1_000_000

/** What the bridge needs of the service. */
export interface MetricsIpcService {
  view(profileId: string): Promise<MetricsView>
  refresh(profileId: string): Promise<MetricsView>
  importDocument(profileId: string, text: string): Promise<MetricsImportResult>
  exportDocument(profileId: string): string | null
  removeDocument(profileId: string): Promise<boolean>
  rename(profileId: string, metricId: string, label: string): Promise<MetricsRenameResult>
  test(probe: Connection, secret: SecretChange): Promise<ConnectionTest>
  usage(): MetricsConnectionUse[]
}

/** What the bridge needs to look into a day or a person (`MetricsInsight`). */
export interface MetricsIpcInsight {
  dayDetail(profileId: string, metricId: string, day: string): Promise<MetricDayDetailResult>
  lookupPerson(profileId: string, personId: unknown, days: unknown): Promise<PersonLookupResult>
  breakdownDays(profileId: string, metricId: string, by: unknown, days: unknown): Promise<MetricBreakdownDaysResult>
  moengageCampaigns(connectionId: unknown, search: unknown, page: unknown): Promise<MoEngageCampaignsResult>
  campaignDetail(profileId: string, metricId: string, fresh?: boolean): Promise<CampaignDetailResult>
  peopleFunnel(profileId: string, viewId: string, source: unknown, days: unknown, reportId?: unknown): Promise<PeopleFunnelResult>
}

export interface MetricsIpcDeps {
  service: MetricsIpcService
  insight: MetricsIpcInsight
  /** Asks for a JSON file; null when cancelled. */
  pickFile(): Promise<string | null>
  /** Asks where to save `text` (suggesting `defaultName`) and writes it; the path written, or null when cancelled. */
  saveFile(defaultName: string, text: string): Promise<string | null>
  /** Asks where to save a PNG (suggesting `defaultName`) and writes it; the path written, or null when cancelled. */
  saveImage(defaultName: string, png: Buffer): Promise<string | null>
}

/** The biggest picture "Save as image" takes, per side, in CSS pixels. */
export const CAPTURE_MAX_SIDE = 4000

/** A capture rectangle with finite, whole, positive sides inside the limit; null otherwise. */
export function captureRectOf(value: unknown): CaptureRect | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  const n = (k: string) => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? Math.round(r[k] as number) : null)
  const x = n('x'), y = n('y'), width = n('width'), height = n('height')
  if (x === null || y === null || width === null || height === null) return null
  if (x < 0 || y < 0 || width < 1 || height < 1 || width > CAPTURE_MAX_SIDE || height > CAPTURE_MAX_SIDE) return null
  return { x, y, width, height }
}

/** A file name for a picture: letters, digits, spaces, dots, dashes and underscores, ending in .png. */
export function imageNameOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const base = value.replace(/\.png$/i, '').replace(/[^\p{L}\p{N} ._-]+/gu, '-').replace(/^[.\s-]+/, '').trim().slice(0, 80)
  return base ? `${base}.png` : null
}

const profileOf = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 && value.length <= 200 ? value : null)

const EMPTY_VIEW: MetricsView = { enabled: false, demo: false, hasDocument: false, metrics: [] }
const invalid = (error: string): MetricsImportResult => ({ ok: false, reason: 'invalid', errors: [error] })

/** The probe of `metrics:test`: a connection shape with string fields; the service then builds the provider from it. */
function connectionOf(value: unknown): Connection | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const c = value as Record<string, unknown>
  if (typeof c['id'] !== 'string' || typeof c['kind'] !== 'string' || typeof c['provider'] !== 'string') return null
  if (c['endpoint'] !== undefined && typeof c['endpoint'] !== 'string') return null
  if (c['name'] !== undefined && typeof c['name'] !== 'string') return null
  if (c['secretRef'] !== undefined && typeof c['secretRef'] !== 'string') return null
  const settings = c['settings']
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null
  const clean: Record<string, string> = {}
  for (const [k, v] of Object.entries(settings)) if (typeof v === 'string') clean[k] = v
  return {
    id: c['id'],
    kind: c['kind'] as Connection['kind'],
    provider: c['provider'],
    ...(typeof c['name'] === 'string' ? { name: c['name'] } : {}),
    ...(typeof c['endpoint'] === 'string' ? { endpoint: c['endpoint'] } : {}),
    ...(typeof c['secretRef'] === 'string' ? { secretRef: c['secretRef'] } : {}),
    settings: clean
  }
}

function secretOf(value: unknown): SecretChange | null {
  if (!value || typeof value !== 'object') return null
  const s = value as Record<string, unknown>
  if (s['action'] === 'keep' || s['action'] === 'clear') return { action: s['action'] }
  if (s['action'] === 'set' && typeof s['value'] === 'string' && s['value'].length <= 10_000) return { action: 'set', value: s['value'] }
  return null
}

/** Reads a file up to the cap; null when it is bigger. */
async function readCapped(file: string): Promise<string | null> {
  const handle = await open(file, 'r')
  try {
    const buffer = Buffer.alloc(METRICS_FILE_MAX_BYTES + 1)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    return bytesRead > METRICS_FILE_MAX_BYTES ? null : buffer.subarray(0, bytesRead).toString('utf8')
  } finally {
    await handle.close()
  }
}

export function registerMetricsIpc(ipc: IpcRegistrar, deps: MetricsIpcDeps): void {
  const { service } = deps
  ipc.handle('metrics:view', async (_e, profileId: unknown): Promise<MetricsView> => {
    const id = profileOf(profileId)
    return id ? service.view(id) : EMPTY_VIEW
  })
  ipc.handle('metrics:refresh', async (_e, profileId: unknown): Promise<MetricsView> => {
    const id = profileOf(profileId)
    return id ? service.refresh(id) : EMPTY_VIEW
  })
  ipc.handle('metrics:import', async (_e, profileId: unknown): Promise<MetricsImportResult> => {
    const id = profileOf(profileId)
    if (!id) return invalid('profile: not a profile id')
    const file = await deps.pickFile()
    if (!file) return { ok: false, reason: 'canceled' }
    try {
      const text = await readCapped(file)
      return text === null ? { ok: false, reason: 'tooBig' } : await service.importDocument(id, text)
    } catch (e) {
      return invalid(`The file could not be read: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300))
    }
  })
  ipc.handle('metrics:importText', async (_e, profileId: unknown, text: unknown): Promise<MetricsImportResult> => {
    const id = profileOf(profileId)
    if (!id) return invalid('profile: not a profile id')
    if (typeof text !== 'string') return invalid('The text is not a string')
    if (Buffer.byteLength(text, 'utf8') > METRICS_FILE_MAX_BYTES) return { ok: false, reason: 'tooBig' }
    return service.importDocument(id, text)
  })
  ipc.handle('metrics:export', async (_e, profileId: unknown): Promise<MetricsExportResult> => {
    const id = profileOf(profileId)
    const text = id ? service.exportDocument(id) : null
    if (text === null) return { ok: false, reason: 'empty' }
    try {
      const file = await deps.saveFile('workhub-metrics.json', text)
      return file ? { ok: true, file } : { ok: false, reason: 'canceled' }
    } catch (e) {
      return { ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) }
    }
  })
  ipc.handle('metrics:rename', async (_e, profileId: unknown, metricId: unknown, label: unknown): Promise<MetricsRenameResult> => {
    const id = profileOf(profileId)
    if (!id || typeof metricId !== 'string' || metricId.length === 0 || metricId.length > 200 || typeof label !== 'string' || label.length > 1000) return { ok: false, reason: 'invalid' }
    return service.rename(id, metricId, label)
  })
  ipc.handle('metrics:dayDetail', async (_e, profileId: unknown, metricId: unknown, day: unknown): Promise<MetricDayDetailResult> => {
    const id = profileOf(profileId)
    if (!id || typeof metricId !== 'string' || metricId.length === 0 || metricId.length > 200 || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, reason: 'invalid' }
    return deps.insight.dayDetail(id, metricId, day)
  })
  ipc.handle('metrics:lookupPerson', async (_e, profileId: unknown, personId: unknown, days: unknown): Promise<PersonLookupResult> => {
    const id = profileOf(profileId)
    if (!id) return { ok: false, reason: 'invalid' }
    return deps.insight.lookupPerson(id, personId, days)
  })
  ipc.handle('metrics:breakdownDays', async (_e, profileId: unknown, metricId: unknown, by: unknown, days: unknown): Promise<MetricBreakdownDaysResult> => {
    const id = profileOf(profileId)
    if (!id || typeof metricId !== 'string' || metricId.length === 0 || metricId.length > 200) return { ok: false, reason: 'invalid' }
    return deps.insight.breakdownDays(id, metricId, by, days)
  })
  ipc.handle('metrics:campaignDetail', async (_e, profileId: unknown, metricId: unknown, fresh: unknown): Promise<CampaignDetailResult> => {
    const id = profileOf(profileId)
    if (!id || typeof metricId !== 'string' || metricId.length === 0 || metricId.length > 200) return { ok: false, reason: 'invalid' }
    return deps.insight.campaignDetail(id, metricId, fresh === true)
  })
  ipc.handle('metrics:peopleFunnel', async (_e, profileId: unknown, viewId: unknown, source: unknown, days: unknown, reportId: unknown): Promise<PeopleFunnelResult> => {
    const id = profileOf(profileId)
    if (!id || typeof viewId !== 'string' || viewId.length === 0 || viewId.length > 200) return { ok: false, reason: 'invalid' }
    return deps.insight.peopleFunnel(id, viewId, source, days, reportId)
  })
  ipc.handle('metrics:saveImage', async (e, rect: unknown, name: unknown): Promise<MetricsImageResult> => {
    const area = captureRectOf(rect)
    const file = imageNameOf(name)
    if (!area || !file) return { ok: false, reason: 'invalid' }
    try {
      const image = await e.sender.capturePage(area)
      if (image.isEmpty()) return { ok: false, reason: 'failed' }
      const saved = await deps.saveImage(file, image.toPNG())
      return saved ? { ok: true, file: saved } : { ok: false, reason: 'canceled' }
    } catch (err) {
      return { ok: false, reason: 'failed', detail: (err instanceof Error ? err.message : String(err)).slice(0, 300) }
    }
  })
  ipc.handle('metrics:moengageCampaigns', async (_e, connectionId: unknown, search: unknown, page: unknown): Promise<MoEngageCampaignsResult> => deps.insight.moengageCampaigns(connectionId, search, page))
  ipc.handle('metrics:remove', async (_e, profileId: unknown): Promise<boolean> => {
    const id = profileOf(profileId)
    return id ? service.removeDocument(id) : false
  })
  ipc.handle('metrics:test', async (_e, probe: unknown, secret: unknown): Promise<ConnectionTest> => {
    const connection = connectionOf(probe)
    const change = secretOf(secret)
    if (!connection || !change) return { ok: false, error: 'The connection is not valid' }
    return service.test(connection, change)
  })
  ipc.handle('metrics:usage', (): MetricsConnectionUse[] => service.usage())
}
