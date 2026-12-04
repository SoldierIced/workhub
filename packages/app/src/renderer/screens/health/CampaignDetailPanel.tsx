import { useEffect, useState } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import type { CampaignDetail, CampaignGoalCount } from '@workhub/core'
import type { CampaignDetailResult, CampaignDetailView } from '@shared/metrics-api'
import { Button } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { dayLabel } from '../../lib/metricsInsight'
import { METRIC_ERROR_KEY } from '../../lib/metricsUi'

export type CampaignDetailState =
  | { status: 'loading' }
  | { status: 'ready'; detail: CampaignDetailView }
  /** `reason` is the answer's, or `error` for a call that rejected (with its text). */
  | { status: 'failed'; reason: 'invalid' | 'noFile' | 'unknown' | 'unsupported' | 'error'; message?: string }

export function stateOfCampaignResult(result: CampaignDetailResult): CampaignDetailState {
  return result.ok ? { status: 'ready', detail: result.detail } : { status: 'failed', reason: result.reason }
}

/** The campaign of a campaign metric in full, read while its row is open. `retry` asks the source again, whatever is kept. */
export function useCampaignDetail(profileId: string, metricId: string): { state: CampaignDetailState; retry: () => void } {
  const [state, setState] = useState<CampaignDetailState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    setState({ status: 'loading' })
    Promise.resolve()
      .then(() => window.hub.metrics.campaignDetail(profileId, metricId, attempt > 0))
      .then(
        (result) => alive && setState(stateOfCampaignResult(result)),
        (error: unknown) => alive && setState({ status: 'failed', reason: 'error', message: error instanceof Error ? error.message : String(error) })
      )
    return () => {
      alive = false
    }
  }, [profileId, metricId, attempt])
  return { state, retry: () => setAttempt((n) => n + 1) }
}

/** The statistics shown, in reading order, with the one that says how many of them were distinct people. Any other the source gives is left out. */
export const CAMPAIGN_STATS: readonly { stat: string; unique?: string; rate?: boolean; label: MessageKey }[] = [
  { stat: 'attempted', label: 'metrics.campaign.stat.attempted' },
  { stat: 'sent', label: 'metrics.campaign.stat.sent' },
  { stat: 'failed', label: 'metrics.campaign.stat.failed' },
  { stat: 'delivery_rate', rate: true, label: 'metrics.campaign.stat.deliveryRate' },
  { stat: 'impression', unique: 'unique_impression', label: 'metrics.campaign.stat.impression' },
  { stat: 'open', unique: 'unique_open', label: 'metrics.campaign.stat.open' },
  { stat: 'open_rate', rate: true, label: 'metrics.campaign.stat.openRate' },
  { stat: 'click', unique: 'unique_click', label: 'metrics.campaign.stat.click' },
  { stat: 'ctr', rate: true, label: 'metrics.campaign.stat.ctr' },
  { stat: 'bounce', label: 'metrics.campaign.stat.bounce' },
  { stat: 'unsubscribe', label: 'metrics.campaign.stat.unsubscribe' }
]

/** The statistics of `totals` to show: the known ones the source gave, without the counts and rates that are 0 (a statistic the channel lacks). `sent` always shows. */
export function campaignStats(totals: Readonly<Record<string, number>>): { stat: string; label: MessageKey; value: number; rate: boolean; people?: number }[] {
  const out: { stat: string; label: MessageKey; value: number; rate: boolean; people?: number }[] = []
  for (const s of CAMPAIGN_STATS) {
    const value = totals[s.stat]
    if (value === undefined || (value === 0 && s.stat !== 'sent')) continue
    const people = s.unique !== undefined ? totals[s.unique] : undefined
    out.push({ stat: s.stat, label: s.label, value, rate: s.rate === true, ...(people !== undefined && people > 0 && people !== value ? { people } : {}) })
  }
  return out
}

const ANSWER_KEY = {
  invalid: 'metrics.campaign.answer.invalid',
  noFile: 'metrics.campaign.answer.noFile',
  unknown: 'metrics.campaign.answer.unknown',
  unsupported: 'metrics.campaign.answer.unsupported'
} as const satisfies Record<string, MessageKey>

export interface CampaignDetailPanelProps {
  profileId: string
  metricId: string
}

/** What opens under a campaign's row: what it said, its numbers, whether it reached its goals and how each platform did. */
export function CampaignDetailPanel({ profileId, metricId }: CampaignDetailPanelProps) {
  const { state, retry } = useCampaignDetail(profileId, metricId)
  return <CampaignDetailBody state={state} onRetry={retry} />
}

/** What a state of the read shows. Pure of reads, so tests can draw each state. */
export function CampaignDetailBody({ state, onRetry }: { state: CampaignDetailState; onRetry: () => void }) {
  const { t } = useI18n()
  const detail = state.status === 'ready' ? state.detail : undefined
  return (
    <div className="flex min-w-0 flex-col gap-4 py-1" data-testid="campaign-detail" data-state={state.status}>
      {state.status === 'loading' && (
        <p className="text-xs text-muted" role="status">
          {t('metrics.campaign.loading')}
        </p>
      )}
      {state.status === 'failed' && (
        <Problem
          text={state.reason === 'error' ? t('metrics.campaign.readFailed') : t(ANSWER_KEY[state.reason])}
          {...(state.reason === 'error' && state.message ? { title: state.message } : {})}
          {...(state.reason === 'error' ? { onRetry } : {})}
        />
      )}
      {detail?.error && <Problem text={t(METRIC_ERROR_KEY[detail.error.code] ?? METRIC_ERROR_KEY.failed)} {...(detail.error.detail ? { title: detail.error.detail } : {})} onRetry={onRetry} />}
      {detail?.stale && <Problem text={t('metrics.day.budget')} onRetry={onRetry} />}
      {detail?.campaign && <Campaign campaign={detail.campaign} />}
      {detail?.campaign && detail.storedAt !== undefined && <Stored at={detail.storedAt} onRetry={onRetry} />}
    </div>
  )
}

function Problem({ text, title, onRetry }: { text: string; title?: string; onRetry?: () => void }) {
  const { t } = useI18n()
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-warning" data-testid="campaign-detail-problem" {...(title ? { title } : {})}>
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      {onRetry && (
        <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" aria-hidden />} onClick={onRetry} data-testid="campaign-detail-retry">
          {t('health.retry')}
        </Button>
      )}
    </p>
  )
}

/** Says the numbers come from the app's database (the campaign was over when read) and offers to ask the source again. */
function Stored({ at, onRetry }: { at: number; onRetry: () => void }) {
  const { t, formatDate } = useI18n()
  return (
    <p className="flex flex-wrap items-center gap-2 text-[11.5px] text-subtle" data-testid="campaign-detail-stored">
      <span className="min-w-0 flex-1">{t('metrics.campaign.stored', { date: formatDate(new Date(at), { day: 'numeric', month: 'long', year: 'numeric' }) })}</span>
      <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" aria-hidden />} onClick={onRetry} data-testid="campaign-detail-read-again">
        {t('metrics.campaign.readAgain')}
      </Button>
    </p>
  )
}

const heading = 'text-[11.5px] font-medium text-subtle'

function Campaign({ campaign }: { campaign: CampaignDetail }) {
  const { t, locale, formatDate } = useI18n()
  const number = (n: number): string => n.toLocaleString(locale)
  const percent = (n: number): string => `${n.toLocaleString(locale, { maximumFractionDigits: 2 })} %`
  const stats = campaignStats(campaign.totals)
  const count = (c: CampaignGoalCount | undefined) =>
    c === undefined ? (
      <span className="text-subtle">{t('metrics.campaign.goal.none')}</span>
    ) : (
      <>
        <span className="font-semibold text-text">{t(c.people === 1 ? 'metrics.campaign.goal.people.one' : 'metrics.campaign.goal.people.other', { count: number(c.people) })}</span>
        {c.rate !== undefined && <span className="ml-2 text-muted">{percent(c.rate)}</span>}
      </>
    )
  return (
    <>
      {(campaign.title || campaign.message) && (
        <div className="flex min-w-0 flex-col gap-1" data-testid="campaign-detail-message">
          <span className={heading}>{t('metrics.campaign.message')}</span>
          {campaign.title && <p className="text-[13px] font-semibold text-text">{campaign.title}</p>}
          {campaign.message && <p className="text-[13px] text-muted">{campaign.message}</p>}
        </div>
      )}
      {stats.length > 0 && (
        <dl className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-5 gap-y-3" data-testid="campaign-detail-stats">
          {stats.map((s) => (
            <div key={s.stat} className="flex min-w-0 flex-col gap-0.5">
              <dt className={heading}>{t(s.label)}</dt>
              <dd className="text-[15px] font-semibold tabular-nums text-text">{s.rate ? percent(s.value) : number(s.value)}</dd>
              {s.people !== undefined && <dd className="text-[11.5px] tabular-nums text-muted">{t('metrics.campaign.stat.people', { count: number(s.people) })}</dd>}
            </div>
          ))}
        </dl>
      )}
      {campaign.goals.length > 0 && (
        <table className="w-full min-w-0 border-collapse text-[12.5px]" data-testid="campaign-detail-goals">
          <caption className="sr-only">{t('metrics.campaign.goals.caption')}</caption>
          <thead>
            <tr className="text-left">
              <th scope="col" className={`w-[40%] pb-1.5 ${heading}`}>
                {t('metrics.campaign.goals.goal')}
              </th>
              <th scope="col" className={`pb-1.5 pl-4 ${heading}`}>
                {t('metrics.campaign.goals.viewed')}
              </th>
              <th scope="col" className={`pb-1.5 pl-4 ${heading}`}>
                {t('metrics.campaign.goals.clicked')}
              </th>
            </tr>
          </thead>
          <tbody>
            {campaign.goals.map((g, i) => (
              <tr key={i} className="border-t border-border">
                <th scope="row" className="max-w-0 py-1.5 pr-3 text-left font-normal text-text">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="min-w-0 truncate" title={g.event && g.event !== g.name ? `${g.name} (${g.event})` : g.name}>
                      {g.name}
                    </span>
                    {g.primary && <span className="shrink-0 text-[11px] text-subtle">{t('metrics.campaign.goals.primary')}</span>}
                  </span>
                </th>
                <td className="whitespace-nowrap py-1.5 pl-4 tabular-nums">{count(g.viewed)}</td>
                <td className="whitespace-nowrap py-1.5 pl-4 tabular-nums">{count(g.clicked)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {campaign.platforms.length > 1 && (
        <table className="w-full min-w-0 border-collapse text-[12.5px]" data-testid="campaign-detail-platforms">
          <caption className="sr-only">{t('metrics.campaign.platforms.caption')}</caption>
          <thead>
            <tr className="text-left">
              <th scope="col" className={`w-[40%] pb-1.5 ${heading}`}>
                {t('metrics.campaign.platforms.platform')}
              </th>
              <th scope="col" className={`pb-1.5 pl-4 text-right ${heading}`}>
                {t('metrics.campaign.stat.sent')}
              </th>
              <th scope="col" className={`pb-1.5 pl-4 text-right ${heading}`}>
                {t('metrics.campaign.stat.click')}
              </th>
              <th scope="col" className={`pb-1.5 pl-4 text-right ${heading}`}>
                {t('metrics.campaign.stat.ctr')}
              </th>
            </tr>
          </thead>
          <tbody>
            {campaign.platforms.map((p) => (
              <tr key={p.platform} className="border-t border-border">
                <th scope="row" className="py-1.5 pr-3 text-left font-normal text-text">
                  {p.platform}
                </th>
                <td className="py-1.5 pl-4 text-right tabular-nums text-text">{p.totals['sent'] !== undefined ? number(p.totals['sent']) : ''}</td>
                <td className="py-1.5 pl-4 text-right tabular-nums text-text">{p.totals['click'] !== undefined ? number(p.totals['click']) : ''}</td>
                <td className="py-1.5 pl-4 text-right tabular-nums text-muted">{p.totals['ctr'] !== undefined ? percent(p.totals['ctr']) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="text-[11.5px] text-subtle" data-testid="campaign-detail-range">
        {t(campaign.attributionHours !== undefined ? 'metrics.campaign.range.window' : 'metrics.campaign.range', { from: dayLabel(campaign.fromDay, formatDate), to: dayLabel(campaign.toDay, formatDate), hours: campaign.attributionHours ?? 0 })}
      </p>
    </>
  )
}
