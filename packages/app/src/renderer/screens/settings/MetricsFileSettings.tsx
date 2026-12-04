import { Copy, Download, Trash2, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import { findProvider, moduleScreens, type Connection, type Profile } from '@workhub/core'
import type { MetricRow, MetricViewInfo } from '@shared/metrics-api'
import { Button, Textarea } from '../../components/atoms'
import { Dialog, useToast } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { errorText } from '../../lib/errorText'
import { METRICS_EXAMPLE, metricsExportOutcome, metricsImportOutcome, pickDroppedMetricsFile } from '../../lib/metricsFile'
import { metricRowStatus, metricSource } from '../../lib/metricsUi'
import { groupBySource } from './health-sources'
import { SettingsGroup } from './SettingsLayout'
import { useMetricsView } from './useMetricsView'

/** The note shown on every Health page that reads metrics: they are read only while the profile has the Health screen on. */
export function MetricsNeedHealth({ profile }: { profile: Profile }) {
  const { t } = useI18n()
  if (moduleScreens(profile.modules).includes('health')) return null
  return (
    <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning" data-testid="metrics-needs-health">
      {t('metrics.settings.needsHealth')}
    </p>
  )
}

/**
 * Settings → Profiles → Screens → Health → Metrics file: the profile's metrics file. Import it by the file picker, by paste or by
 * dropping a `.json`; export it; remove it. Under it, the ratios (the metrics that read no source), the file's views and the ids of
 * the connections a metric can name; at the end a small synthetic example to copy. The metrics that read a source are listed on that
 * source's page. Metrics are read only while the profile has the Health screen on.
 */
export function MetricsFileSettings({ profile, editable, connections = [] }: { profile: Profile; editable: boolean; connections?: readonly Connection[] }) {
  const { t, tn } = useI18n()
  const toast = useToast()
  const { view, error, reload: load } = useMetricsView(profile.id)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')
  const [refused, setRefused] = useState<string[] | null>(null)
  const [removing, setRemoving] = useState(false)
  useEffect(() => setRefused(null), [profile.id])

  /** Runs one import (picker, paste or drop) and tells what happened. */
  const runImport = async (run: () => Promise<Parameters<typeof metricsImportOutcome>[0]>) => {
    setBusy(true)
    try {
      const outcome = metricsImportOutcome(await run())
      if (outcome.kind === 'imported') {
        setRefused(null)
        setPasting(false)
        setPasted('')
        toast(tn(outcome.replaced ? 'metrics.settings.importedReplaced' : 'metrics.settings.imported', outcome.metrics))
      } else if (outcome.kind === 'invalid') setRefused(outcome.errors)
      else if (outcome.kind === 'refused') setRefused([t(outcome.key)])
      load()
    } catch (e) {
      toast(errorText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }
  const importFile = () => void runImport(() => window.hub.metrics.importFile(profile.id))
  const importText = (text: string) => void runImport(() => window.hub.metrics.importText(profile.id, text))
  const importDropped = async (files: File[]) => {
    const { file, skipped } = pickDroppedMetricsFile(files)
    if (skipped > 0) toast(t('metrics.settings.dropSkipped'), 'danger')
    if (file) importText(await file.text())
  }
  const exportFile = async () => {
    setBusy(true)
    try {
      const outcome = metricsExportOutcome(await window.hub.metrics.exportFile(profile.id))
      if (outcome.kind === 'saved') toast(t('metrics.settings.exported', { file: outcome.file }))
      else if (outcome.kind === 'empty') toast(t('metrics.settings.exportEmpty'), 'danger')
      else if (outcome.kind === 'failed') toast(t('metrics.settings.exportFailed', { detail: outcome.detail }), 'danger')
    } catch (e) {
      toast(errorText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setRemoving(false)
    try {
      const ok = await window.hub.metrics.remove(profile.id)
      toast(ok ? t('metrics.settings.removed') : t('metrics.settings.removeFailed'), ok ? undefined : 'danger')
      setRefused(null)
      load()
    } catch (e) {
      toast(errorText(e), 'danger')
    }
  }
  const copyExample = () => {
    navigator.clipboard.writeText(METRICS_EXAMPLE).then(
      () => toast(t('metrics.settings.copied')),
      (e: unknown) => toast(errorText(e), 'danger')
    )
  }

  const metrics = view?.metrics ?? []
  const { ratios } = groupBySource(view)
  const hasFile = view?.hasDocument ?? false
  return (
    <div className="flex flex-col gap-6" data-testid="metrics-settings">
      <MetricsNeedHealth profile={profile} />

      <SettingsGroup title={t('metrics.settings.title')} footnote={t('healthPages.file.intro')} anchor="metrics">
        <div
          className={cn('my-3 flex flex-col gap-2 rounded-md border border-dashed p-3 transition-colors duration-150', dragging ? 'border-accent bg-accent-soft' : 'border-border')}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes('Files')) return
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
            setDragging(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
          }}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            if (editable && !busy) void importDropped(Array.from(e.dataTransfer.files))
          }}
          data-testid="metrics-drop"
        >
          <p className="text-sm text-muted" data-testid="metrics-status">
            {error ? <span className="text-danger">{t('metrics.settings.loadFailed', { message: error })}</span> : !view ? t('metrics.settings.loading') : hasFile ? tn('metrics.settings.has', metrics.length) : t('metrics.settings.none')}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" icon={<Upload className="size-3.5" aria-hidden />} disabled={busy || !editable} onClick={importFile} data-testid="metrics-import">
              {t('metrics.settings.import')}
            </Button>
            <Button size="sm" aria-expanded={pasting} disabled={busy || !editable} onClick={() => setPasting(!pasting)} data-testid="metrics-paste-toggle">
              {t('metrics.settings.paste')}
            </Button>
            <Button size="sm" variant="secondary" icon={<Download className="size-3.5" aria-hidden />} disabled={busy || !hasFile} onClick={() => void exportFile()} data-testid="metrics-export">
              {t('metrics.settings.export')}
            </Button>
            <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" aria-hidden />} disabled={busy || !hasFile || !editable} onClick={() => setRemoving(true)} data-testid="metrics-remove">
              {t('metrics.settings.remove')}
            </Button>
            <span className="text-xs text-subtle">{t('metrics.settings.dropHint')}</span>
          </div>
          {pasting && (
            <div className="flex flex-col gap-2" data-testid="metrics-paste">
              <Textarea aria-label={t('metrics.settings.pasteLabel')} rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={t('metrics.settings.pastePlaceholder')} spellCheck={false} className="font-mono text-xs" />
              <div className="flex gap-2">
                <Button size="sm" variant="primary" disabled={busy || !pasted.trim()} onClick={() => importText(pasted)} data-testid="metrics-paste-import">
                  {t('metrics.settings.pasteImport')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPasting(false)}>
                  {t('metrics.settings.pasteCancel')}
                </Button>
              </div>
            </div>
          )}
        </div>
        {refused && (
          <div role="alert" className="my-3 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger" data-testid="metrics-import-errors">
            <p className="font-semibold">{t('metrics.settings.importInvalid', { count: refused.length })}</p>
            <ul className="mt-1 flex list-inside list-disc flex-col gap-0.5">
              {refused.map((message, i) => (
                <li key={`${i}:${message}`}>{message}</li>
              ))}
            </ul>
          </div>
        )}
        {view?.documentErrors && view.documentErrors.length > 0 && (
          <div role="alert" className="my-3 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning" data-testid="metrics-document-errors">
            <p className="font-semibold">{t('metrics.settings.documentErrors')}</p>
            <ul className="mt-1 flex list-inside list-disc flex-col gap-0.5">
              {view.documentErrors.map((message, i) => (
                <li key={`${i}:${message}`}>{message}</li>
              ))}
            </ul>
          </div>
        )}
      </SettingsGroup>

      {ratios.length > 0 && (
        <SettingsGroup title={t('healthPages.file.ratios')} footnote={t('healthPages.file.ratiosHint')}>
          <MetricsListTable metrics={ratios} />
        </SettingsGroup>
      )}

      {(view?.views?.length ?? 0) > 0 && (
        <SettingsGroup title={t('healthPages.file.views')} footnote={t('healthPages.file.viewsHint')}>
          <MetricViewsList views={view!.views!} />
        </SettingsGroup>
      )}

      <SettingsGroup title={t('metrics.settings.connections')} footnote={t('metrics.settings.connectionsHint')}>
        <MetricConnectionIds connections={connections} />
      </SettingsGroup>

      <SettingsGroup title={t('metrics.settings.example')} footnote={t('metrics.settings.exampleHint')}>
        <div className="flex flex-col gap-2 py-3">
          <pre className="overflow-x-auto rounded bg-surface-raised px-2 py-1.5 text-[11px] text-muted" data-testid="metrics-example">
            {METRICS_EXAMPLE}
          </pre>
          <div>
            <Button size="sm" icon={<Copy className="size-3.5" aria-hidden />} onClick={copyExample}>
              {t('metrics.settings.copyExample')}
            </Button>
          </div>
        </div>
      </SettingsGroup>

      <Dialog
        open={removing}
        onOpenChange={setRemoving}
        title={t('metrics.settings.removeTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={() => void remove()} data-testid="metrics-remove-confirm">
              {t('metrics.settings.remove')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">{t('metrics.settings.removeBody')}</p>
      </Dialog>
    </div>
  )
}

/** The metrics the file names: type, connection and the error of a row that has one (the source's own words as a tooltip). */
/** The connections a metric of the file can name, each with the id to write: metric sources and Health's Elasticsearch connections. */
export function MetricConnectionIds({ connections }: { connections: readonly Connection[] }) {
  const { t } = useI18n()
  const usable = connections.filter((c) => c.kind === 'metrics' || c.provider === 'elastic-apm')
  if (usable.length === 0) return <p className="py-3 text-sm text-muted" data-testid="metrics-connection-ids-empty">{t('metrics.settings.connectionsNone')}</p>
  return (
    <div className="overflow-x-auto py-2">
      <table className="w-full text-sm" data-testid="metrics-connection-ids">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th className="py-1.5 pr-3 font-medium">{t('metrics.settings.col.id')}</th>
            <th className="py-1.5 pr-3 font-medium">{t('metrics.settings.col.connection')}</th>
          </tr>
        </thead>
        <tbody>
          {usable.map((c) => (
            <tr key={c.id} className="border-t border-border" data-testid="metrics-connection-id-row">
              <td className="select-text py-2 pr-3 font-mono text-xs">{c.id}</td>
              <td className="py-2 pr-3 text-muted">{[c.name, findProvider(c.provider)?.name ?? c.provider].filter(Boolean).join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function MetricsListTable({ metrics }: { metrics: readonly MetricRow[] }) {
  const { t } = useI18n()
  return (
    <div className="overflow-x-auto py-2">
      <table className="w-full text-sm" data-testid="metrics-list">
        <thead className="text-left text-xs text-muted">
          <tr>
            <th className="py-1.5 pr-3 font-medium">{t('metrics.settings.col.metric')}</th>
            <th className="py-1.5 pr-3 font-medium">{t('metrics.settings.col.type')}</th>
            <th className="py-1.5 pr-3 font-medium">{t('metrics.settings.col.connection')}</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map((m) => {
            const source = metricSource(m)
            const status = metricRowStatus(m)
            return (
              <tr key={m.id} className="border-t border-border align-top" data-testid="metrics-list-row">
                <td className="py-2 pr-3">
                  <span className="block">{m.label}</span>
                  <span className="block font-mono text-xs text-subtle">{m.id}</span>
                  {status.error && (
                    <span className="mt-0.5 block text-xs text-danger" title={status.error.detail} data-testid="metrics-list-error">
                      {t(status.error.key)}
                    </span>
                  )}
                </td>
                <td className="py-2 pr-3 font-mono text-xs text-muted">{m.type}</td>
                <td className="py-2 pr-3 text-muted">{source ? [source.name, source.provider].filter(Boolean).join(' · ') : t('metrics.settings.noConnection')}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** The views of the file: what each groups (metrics, log sources, a flow map). A view reads nothing of its own. */
export function MetricViewsList({ views }: { views: readonly MetricViewInfo[] }) {
  const { t, tn } = useI18n()
  return (
    <ul className="flex flex-col divide-y divide-border py-1" data-testid="metrics-views-list">
      {views.map((v) => (
        <li key={v.id} className="py-2" data-testid="metrics-views-row">
          <span className="block text-sm">{v.label}</span>
          <span className="block font-mono text-xs text-subtle">{v.id}</span>
          <span className="block text-xs text-muted">
            {[tn('healthPages.file.viewMetrics', v.metrics.length), v.logs.length ? tn('healthPages.file.viewLogs', v.logs.length) : '', v.flowMap ? t('healthPages.file.viewFlowMap', { id: v.flowMap }) : ''].filter(Boolean).join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  )
}
