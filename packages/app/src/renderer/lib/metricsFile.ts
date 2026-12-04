import type { MetricsExportResult, MetricsImportResult } from '@shared/metrics-api'

/** A small metrics file the user can copy: one Mixpanel event. Every name is made up. */
export const METRICS_EXAMPLE = JSON.stringify(
  {
    format: 'workhub.metrics',
    version: 1,
    metrics: [
      {
        id: 'checkout.completed',
        label: 'Checkout completed',
        connection: 'acme-analytics',
        query: { type: 'mixpanel.event', event: 'Checkout Completed' },
        direction: 'downIsBad'
      }
    ]
  },
  null,
  2
)

/** What the screen does with the answer of an import: a toast, the errors to list, or nothing (the picker was canceled). */
export type MetricsImportOutcome =
  | { kind: 'imported'; metrics: number; replaced: boolean }
  | { kind: 'invalid'; errors: string[] }
  | { kind: 'refused'; key: 'metrics.settings.tooBig' | 'metrics.settings.demoRefuses' }
  | { kind: 'canceled' }

export function metricsImportOutcome(result: MetricsImportResult): MetricsImportOutcome {
  if (result.ok) return { kind: 'imported', metrics: result.metrics, replaced: result.replaced }
  if (result.reason === 'invalid') return { kind: 'invalid', errors: result.errors }
  if (result.reason === 'tooBig') return { kind: 'refused', key: 'metrics.settings.tooBig' }
  if (result.reason === 'demo') return { kind: 'refused', key: 'metrics.settings.demoRefuses' }
  return { kind: 'canceled' }
}

export type MetricsExportOutcome = { kind: 'saved'; file: string } | { kind: 'empty' } | { kind: 'failed'; detail: string } | { kind: 'canceled' }

export function metricsExportOutcome(result: MetricsExportResult): MetricsExportOutcome {
  if (result.ok) return { kind: 'saved', file: result.file.split(/[\\/]/).pop() ?? result.file }
  if (result.reason === 'empty') return { kind: 'empty' }
  if (result.reason === 'failed') return { kind: 'failed', detail: result.detail ?? '' }
  return { kind: 'canceled' }
}

/** The dropped file to import: the first `.json` one, and how many others were skipped. */
export function pickDroppedMetricsFile<T extends { name: string }>(files: readonly T[]): { file: T | null; skipped: number } {
  const file = files.find((f) => f.name.toLowerCase().endsWith('.json')) ?? null
  return { file, skipped: files.length - (file ? 1 : 0) }
}
