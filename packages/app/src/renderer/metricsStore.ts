import { useCallback, useEffect, useRef, useState } from 'react'
import type { MetricsView } from '@shared/metrics-api'
import { errorText } from './lib/errorText'

/** A profile's metrics as stored (`window.hub.metrics.view`), with Refresh (read what is due now) and a reload whenever main says they changed. */
export function useMetrics(profileId: string | null | undefined): { view: MetricsView | null; loading: boolean; error?: string; refresh: () => Promise<void> } {
  const [view, setView] = useState<MetricsView | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  // The newest request wins: an older answer that arrives late is dropped.
  const newest = useRef(0)
  const ask = useCallback(
    async (read: (id: string) => Promise<MetricsView>) => {
      if (!profileId) return
      const request = ++newest.current
      setLoading(true)
      try {
        const next = await read(profileId)
        if (request !== newest.current) return
        setView(next)
        setError(undefined)
      } catch (e) {
        if (request === newest.current) setError(errorText(e))
      } finally {
        if (request === newest.current) setLoading(false)
      }
    },
    [profileId]
  )
  useEffect(() => {
    setView(null)
    setError(undefined)
    void ask((id) => window.hub.metrics.view(id))
    if (!profileId) return
    return window.hub.metrics.onChanged((id) => id === profileId && void ask((p) => window.hub.metrics.view(p)))
  }, [profileId, ask])
  return { view, loading, error, refresh: () => ask((id) => window.hub.metrics.refresh(id)) }
}
