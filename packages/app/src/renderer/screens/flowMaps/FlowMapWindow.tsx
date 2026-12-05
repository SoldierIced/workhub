import { PanelLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FlowMapSummary, HealthEnvironmentView } from '@shared/health-api'
import { Spinner, TooltipProvider } from '../../components/atoms'
import { EmptyState, ToastProvider, useCloseOnEscape, WindowHeader } from '../../components/molecules'
import { I18nProvider, useI18n } from '../../i18n/I18nProvider'
import { errorText } from '../../lib/errorText'
import { HEALTH_TONE } from '../../lib/health'
import { FlowMapView, type FlowMenuItem } from './FlowMapView'

export interface FlowMapWindowTarget {
  profileId: string | null
  environmentId: string
  mapId: string
}

/** `#flow-map?profile=…&env=…&id=…` → the map a window shows; null for any other hash. */
export function parseFlowMapHash(hash: string): FlowMapWindowTarget | null {
  const m = /^#flow-map\?(.*)$/.exec(hash)
  if (!m) return null
  const q = new URLSearchParams(m[1])
  const environmentId = q.get('env')
  const mapId = q.get('id')
  if (!environmentId || !mapId) return null
  return { profileId: q.get('profile') || null, environmentId, mapId }
}

/**
 * A flow map in a window of its own: the Flow maps screen's layout without the list. The bar names
 * the map and the environment its numbers come from; the map's controls sit in the bar.
 */
export function FlowMapWindow(target: FlowMapWindowTarget) {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Frame target={target} />
      </TooltipProvider>
    </I18nProvider>
  )
}

function Frame({ target }: { target: FlowMapWindowTarget }) {
  const { t } = useI18n()
  useCloseOnEscape(() => window.close())
  return (
    <ToastProvider label={t('common.notifications')}>
      <div className="flex h-full flex-col bg-bg">
        <Body target={target} />
      </div>
    </ToastProvider>
  )
}

/** Brings the main window up on Flow maps (the tray's "navigate" action, the one way a window can ask for a screen today). */
const showFlowMaps = () => window.hub.tray.popover.perform({ kind: 'navigate', route: 'flowMaps' })

function Body({ target }: { target: FlowMapWindowTarget }) {
  const { t } = useI18n()
  const [env, setEnv] = useState<HealthEnvironmentView | null>(null)
  const [summary, setSummary] = useState<FlowMapSummary | null>(null)
  const [error, setError] = useState<string>()
  // The bar's slot the map's row is drawn into (description, standing, Map/Sequence, the window, refresh and "More").
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    let alive = true
    Promise.all([window.hub.health.get(target.profileId), window.hub.health.flowMaps(target.profileId)])
      .then(([view, maps]) => {
        if (!alive) return
        const found = view.environments.find((e) => e.id === target.environmentId)
        if (!found) return setError(t('flowMaps.status.needsHealth.hint'))
        setEnv(found)
        setSummary(maps.find((m) => m.id === target.mapId) ?? null)
      })
      .catch((e: unknown) => alive && setError(errorText(e)))
    return () => {
      alive = false
    }
  }, [target.profileId, target.environmentId, target.mapId, t])
  useEffect(() => {
    document.title = summary ? `${summary.name} · ${env?.name ?? ''}` : t('nav.flowMaps')
  }, [summary, env, t])
  const menuExtra: FlowMenuItem[] = [{ key: 'show', label: t('windows.header.showInWorkhub'), icon: <PanelLeft className="size-3.5" aria-hidden />, onSelect: showFlowMaps }]
  return (
    <>
      <WindowHeader title={summary?.name ?? t('nav.flowMaps')} context={env?.name} contextTone={env ? HEALTH_TONE[env.snapshot.state] : undefined} testId="flow-map-window-header">
        <div ref={setToolbar} className="flex min-w-0 flex-1 items-center gap-2" data-testid="flow-map-window-controls" />
      </WindowHeader>
      <main className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-6">
        {error ? (
          <EmptyState compact title={t('flowMaps.status.needsHealth.title')} description={error} />
        ) : !env ? (
          <p className="flex items-center gap-2 py-10 text-sm text-muted">
            <Spinner /> {t('flowMaps.loading')}
          </p>
        ) : (
          // The same layout the Flow maps screen passes, so a map looks the same in both places.
          <FlowMapView env={env} profileId={target.profileId} mapId={target.mapId} file={summary?.file} canOpenWindow={false} layout="split" toolbar={toolbar} headerInToolbar menuExtra={menuExtra} />
        )}
      </main>
    </>
  )
}
