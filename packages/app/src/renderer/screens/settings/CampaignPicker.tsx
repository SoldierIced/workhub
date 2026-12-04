import { AlertTriangle, Search } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import type { CampaignInfo } from '@workhub/core'
import type { MoEngageCampaignsResult } from '@shared/metrics-api'
import { Button, Input, Spinner } from '../../components/atoms'
import { CopyButton } from '../../components/molecules/CopyButton'
import { useI18n } from '../../i18n/I18nProvider'
import { errorText } from '../../lib/errorText'
import { campaignMetricSnippet, vendorWord } from '../../lib/campaignPicker'
import { METRIC_ERROR_KEY } from '../../lib/metricsUi'
import { SettingsGroup } from './SettingsLayout'

type Found = { campaigns: CampaignInfo[]; more: boolean; page: number; search: string }

/**
 * Settings → Health → MoEngage: find a campaign by name and copy its id, or a `moengage.campaign`
 * metric to paste into the metrics file. A search is one request of the connection's hourly budget
 * (three when signed in), so it runs on Search, never while typing.
 */
export function CampaignPicker({ connections }: { connections: readonly { id: string; name: string }[] }) {
  const { t, locale } = useI18n()
  const [connectionId, setConnectionId] = useState(connections[0]?.id ?? '')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<Found | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const newest = useRef(0)
  const chosen = connections.some((c) => c.id === connectionId) ? connectionId : (connections[0]?.id ?? '')
  const problemOf = (r: Extract<MoEngageCampaignsResult, { ok: false }>): string => {
    if (r.reason === 'unsupported') return t('metrics.campaigns.unsupported')
    if (r.reason === 'invalid') return t('metrics.campaigns.invalid')
    if (r.reason === 'problem' && 'error' in r && r.error) return [t(METRIC_ERROR_KEY[r.error.code] ?? METRIC_ERROR_KEY.failed), r.error.detail].filter(Boolean).join(' · ')
    return t('metrics.day.budget')
  }
  const run = async (page: number) => {
    if (!chosen) return
    const mine = ++newest.current
    setBusy(true)
    setProblem(null)
    try {
      const r = await window.hub.metrics.moengageCampaigns(chosen, search.trim() || undefined, page)
      if (mine !== newest.current) return
      if (r.ok) setFound((f) => ({ campaigns: page > 1 && f ? [...f.campaigns, ...r.campaigns] : r.campaigns, more: r.more, page, search: search.trim() }))
      else setProblem(problemOf(r))
    } catch (e) {
      if (mine === newest.current) setProblem(t('metrics.campaigns.failed', { message: errorText(e) }))
    } finally {
      if (mine === newest.current) setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(1)
  }
  const date = (ms: number) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(ms)
  return (
    <SettingsGroup title={t('metrics.campaigns.title')} footnote={t('metrics.campaigns.hint')}>
      <div className="flex flex-col gap-3 py-3" data-testid="campaign-picker">
        {connections.length === 0 ? (
          <p className="text-sm text-muted">{t('metrics.campaigns.noConnection')}</p>
        ) : (
          <form onSubmit={submit} className="flex flex-wrap items-end gap-2" noValidate>
            {connections.length > 1 && (
              <label className="flex flex-col gap-1 text-xs font-medium text-muted">
                {t('metrics.campaigns.connection')}
                <select value={chosen} onChange={(e) => setConnectionId(e.target.value)} className="h-8 rounded-md border border-border-strong bg-surface px-2 text-sm text-text" data-testid="campaign-connection">
                  {connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex min-w-[14rem] flex-1 flex-col gap-1">
              <label htmlFor="campaign-search" className="text-xs font-medium text-muted">
                {t('metrics.campaigns.searchLabel')}
              </label>
              <Input id="campaign-search" value={search} maxLength={200} placeholder={t('metrics.campaigns.placeholder')} onChange={(e) => setSearch(e.target.value)} data-testid="campaign-search" />
            </div>
            <Button type="submit" variant="primary" disabled={busy} icon={busy ? <Spinner /> : <Search className="size-3.5" aria-hidden />} data-testid="campaign-search-button">
              {t('metrics.campaigns.search')}
            </Button>
          </form>
        )}
        {problem && (
          <p role="alert" className="flex items-start gap-1.5 text-sm text-danger" data-testid="campaign-problem">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {problem}
          </p>
        )}
        {found && found.campaigns.length === 0 && <p className="text-sm text-muted">{found.search ? t('metrics.campaigns.none', { search: found.search }) : t('metrics.campaigns.noneAtAll')}</p>}
        {found && found.campaigns.length > 0 && (
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border" data-testid="campaign-list">
            {found.campaigns.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2" data-testid="campaign-row">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-text">{c.name}</p>
                  <p className="flex flex-wrap gap-x-2 text-xs text-muted">
                    <span className="font-mono text-subtle">{c.id}</span>
                    {c.channel && <span>{vendorWord(c.channel)}</span>}
                    {c.status && <span>{vendorWord(c.status)}</span>}
                    <span>{c.sentAt !== undefined ? t('metrics.campaigns.sent', { date: date(c.sentAt) }) : c.createdAt !== undefined ? t('metrics.campaigns.created', { date: date(c.createdAt) }) : t('metrics.campaigns.notSent')}</span>
                  </p>
                </div>
                <CopyButton label={t('metrics.campaigns.copyId')} text={() => c.id} />
                <CopyButton label={t('metrics.campaigns.copyJson')} text={() => campaignMetricSnippet(c, chosen)} />
              </li>
            ))}
          </ul>
        )}
        {found?.more && (
          <div>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(found.page + 1)} data-testid="campaign-more">
              {t('metrics.campaigns.more')}
            </Button>
          </div>
        )}
      </div>
    </SettingsGroup>
  )
}
