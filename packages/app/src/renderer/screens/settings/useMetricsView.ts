import { useCallback, useEffect, useState } from 'react'
import type { MetricsView } from '@shared/metrics-api'
import { errorText } from '../../lib/errorText'

/**
 * What is stored of a profile's metrics (never asks a source), read again when its file changes.
 * `view` is null until the first answer; `error` holds the text of a failed read.
 */
export function useMetricsView(profileId: string): { view: MetricsView | null; error: string | undefined; reload: () => void } {
  const [view, setView] = useState<MetricsView | null>(null)
  const [error, setError] = useState<string>()
  const reload = useCallback(() => {
    window.hub.metrics.view(profileId).then(
      (v) => {
        setView(v)
        setError(undefined)
      },
      (e: unknown) => setError(errorText(e))
    )
  }, [profileId])
  useEffect(() => {
    setView(null)
    reload()
    return window.hub.metrics.onChanged((id) => id === profileId && reload())
  }, [profileId, reload])
  return { view, error, reload }
}
