import { useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, ExternalLink, LogIn, RotateCcw } from 'lucide-react'
import { PEOPLE_FUNNEL_RANGE_DAYS, type MetricViewInfo, type PeopleFunnel, type PeopleFunnelRangeDays, type PeopleFunnelSource } from '@shared/metrics-api'
import { Button } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { dayLabel } from '../../lib/metricsInsight'
import { METRIC_ERROR_KEY, formatMetricValue } from '../../lib/metricsUi'
import { formatShare, nobodyEntered, peopleColumnSteps, peopleFunnelLoader, peopleHeadline, readableStepLabels, type PeopleFunnelState } from '../../lib/peopleFunnel'
import { FunnelColumns } from './FunnelCharts'
import { SegmentedControl } from '../../components/molecules'

/** The read of a people funnel for the key, only while `enabled` (the tab is shown). `retry` forgets the answer and asks again. */
export function usePeopleFunnel(profileId: string, viewId: string, source: PeopleFunnelSource, days: PeopleFunnelRangeDays | undefined, enabled: boolean, reportId?: string): { state: PeopleFunnelState; retry: () => void } {
  const loader = peopleFunnelLoader()
  const [state, setState] = useState<PeopleFunnelState>(() => (enabled ? loader.peek(profileId, viewId, source, days, reportId) : { status: 'idle' }))
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled) {
      setState({ status: 'idle' })
      return
    }
    let alive = true
    const kept = loader.peek(profileId, viewId, source, days, reportId)
    setState(kept.status === 'idle' ? { status: 'loading' } : kept)
    void loader.load(profileId, viewId, source, days, reportId).then((s) => alive && setState(s))
    return () => {
      alive = false
    }
  }, [loader, profileId, viewId, source, days, enabled, attempt, reportId])
  return {
    state,
    retry: () => {
      loader.forget(profileId, viewId, source, days, reportId)
      setAttempt((n) => n + 1)
    }
  }
}

const ANSWER_KEY = {
  invalid: 'metrics.people.answer.invalid',
  noFile: 'metrics.people.answer.noFile',
  unknown: 'metrics.people.answer.unknown',
  noFunnel: 'metrics.people.answer.noFunnel',
  unsupported: 'metrics.people.answer.unsupported'
} as const satisfies Record<string, MessageKey>

const RANGE_KEY = { 1: 'metrics.funnelTab.range.1', 7: 'metrics.funnelTab.range.7', 30: 'metrics.funnelTab.range.30' } as const satisfies Record<PeopleFunnelRangeDays, MessageKey>

export interface PeopleFunnelPanelProps {
  profileId: string
  view: MetricViewInfo
  /** `steps`: the view's steps over a range; `saved`: the saved report as it is. */
  source: PeopleFunnelSource
  /** The range of `steps`, controlled by the card so it survives a change of tab. */
  days: PeopleFunnelRangeDays
  onDays: (days: PeopleFunnelRangeDays) => void
  /** The saved report to read (`saved` only), when the view names several. */
  reportId?: string
  onOpenSettings?: (tab?: string) => void
}

/** One tab of the funnel card: the same people going through the steps in order, read from the source while the tab is shown. */
export function PeopleFunnelPanel({ profileId, view, source, days, onDays, reportId, onOpenSettings }: PeopleFunnelPanelProps) {
  const people = view.peopleFunnel
  const needsSignIn = !!people?.needsSignIn
  const { state, retry } = usePeopleFunnel(profileId, view.id, source, source === 'steps' ? days : undefined, !needsSignIn, source === 'saved' ? reportId : undefined)
  return (
    <PeopleFunnelBody
      source={source}
      state={state}
      days={days}
      onDays={onDays}
      onRetry={retry}
      windowDays={people?.windowDays ?? 0}
      skipped={people?.skipped ?? []}
      needsSignIn={needsSignIn}
      {...(onOpenSettings ? { onOpenSettings } : {})}
      onOpen={(url) => void window.hub.openExternal(url, profileId)}
    />
  )
}

export interface PeopleFunnelBodyProps {
  source: PeopleFunnelSource
  state: PeopleFunnelState
  days: PeopleFunnelRangeDays
  onDays: (days: PeopleFunnelRangeDays) => void
  onRetry: () => void
  windowDays: number
  skipped: readonly string[]
  needsSignIn: boolean
  onOpenSettings?: (tab?: string) => void
  onOpen: (url: string) => void
}

/** What a state of the read shows. Pure of reads, so the card's tests can draw each state. */
export function PeopleFunnelBody({ source, state, days, onDays, onRetry, windowDays, skipped, needsSignIn, onOpenSettings, onOpen }: PeopleFunnelBodyProps) {
  const { t } = useI18n()
  const funnel = state.status === 'ready' ? state.funnel : undefined
  const ready = funnel && !funnel.error && !funnel.stale
  const range =
    source === 'steps' && !needsSignIn ? (
      <SegmentedControl label={t('metrics.funnelTab.range')} value={days} options={PEOPLE_FUNNEL_RANGE_DAYS.map((d) => ({ value: d, label: t(RANGE_KEY[d]) }))} onChange={onDays} testId="people-funnel-range" />
    ) : null
  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="people-funnel" data-source={source} data-state={needsSignIn ? 'signIn' : state.status}>
      {needsSignIn && <SignInNote onOpenSettings={onOpenSettings} />}
      {!needsSignIn && !ready && range && <div className="flex justify-end">{range}</div>}
      {!needsSignIn && (state.status === 'idle' || state.status === 'loading') && <Skeleton />}
      {!needsSignIn && state.status === 'failed' && (
        <Problem
          text={state.reason === 'error' ? t('metrics.people.readFailed') : t(ANSWER_KEY[state.reason])}
          {...(state.reason === 'error' && state.message ? { title: state.message } : {})}
          {...(state.reason === 'error' ? { onRetry } : {})}
        />
      )}
      {!needsSignIn && funnel?.error && <Problem text={t(METRIC_ERROR_KEY[funnel.error.code] ?? METRIC_ERROR_KEY.failed)} {...(funnel.error.detail ? { title: funnel.error.detail } : {})} onRetry={onRetry} />}
      {!needsSignIn && funnel?.stale && <Problem text={t('metrics.day.budget')} onRetry={onRetry} />}
      {!needsSignIn && ready && <Answer range={range} funnel={funnel} source={source} days={days} windowDays={windowDays} skipped={skipped} onOpen={onOpen} />}
    </div>
  )
}

function Problem({ text, title, onRetry }: { text: string; title?: string; onRetry?: () => void }) {
  const { t } = useI18n()
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-xs text-warning" data-testid="people-funnel-problem" {...(title ? { title } : {})}>
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{text}</span>
      {onRetry && (
        <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" aria-hidden />} onClick={onRetry} data-testid="people-funnel-retry">
          {t('health.retry')}
        </Button>
      )}
    </p>
  )
}

function SignInNote({ onOpenSettings }: { onOpenSettings: ((tab?: string) => void) | undefined }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="people-funnel-signin">
      <p className="min-w-0 max-w-[60ch] flex-1 text-[13px] text-muted">{t('metrics.people.signIn')}</p>
      {onOpenSettings && (
        <Button size="sm" variant="secondary" icon={<LogIn className="size-3.5" aria-hidden />} onClick={() => onOpenSettings('healthMixpanel')} data-testid="people-funnel-settings">
          {t('metrics.people.openSettings')}
        </Button>
      )}
    </div>
  )
}

const SKELETON_COLUMNS = 5
/** Above this many steps the columns get too narrow to read: the steps show as rows with a bar each. */
export const PEOPLE_FUNNEL_COLUMNS_MAX = 6
/** Above this many steps the columns are too narrow for "of the step before": the line says only how many went on. */
const WIDE = 5

/** The chart's place while the read is on its way: the empty tracks of the columns. */
function Skeleton() {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-3" role="status" aria-busy="true" data-testid="people-funnel-skeleton">
      <span className="sr-only">{t('metrics.people.reading')}</span>
      <div className="flex gap-3" style={{ height: 170 }} aria-hidden>
        {Array.from({ length: SKELETON_COLUMNS }, (_, i) => (
          <div key={i} className="min-w-0 flex-1 rounded-[10px]" style={{ background: 'var(--wh-chart-track)' }} />
        ))}
      </div>
    </div>
  )
}

function Answer({ range, funnel, source, days, windowDays, skipped, onOpen }: { range: ReactNode; funnel: PeopleFunnel; source: PeopleFunnelSource; days: PeopleFunnelRangeDays; windowDays: number; skipped: readonly string[]; onOpen: (url: string) => void }) {
  const { t, locale, formatDate } = useI18n()
  const count = (v: number) => formatMetricValue(v, 'count', locale)
  const empty = funnel.steps.length === 0 || nobodyEntered(funnel)
  const head = peopleHeadline(funnel)
  const window = funnel.windowDays ?? windowDays
  const period = funnel.fromDay && funnel.toDay ? (funnel.fromDay === funnel.toDay ? dayLabel(funnel.fromDay, formatDate) : t('metrics.people.period', { from: dayLabel(funnel.fromDay, formatDate), to: dayLabel(funnel.toDay, formatDate) })) : ''
  const sub = source === 'saved' ? t('metrics.people.subSaved') : [window > 0 ? t(window === 1 ? 'metrics.people.sub.one' : 'metrics.people.sub.other', { count: window }) : '', period].filter(Boolean).join(' · ')
  const steps = peopleColumnSteps(funnel)
  return (
    <>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {source === 'saved' && funnel.name && (
            <span className="truncate text-[12.5px] text-muted" title={funnel.name} data-testid="people-funnel-name">
              {funnel.name}
            </span>
          )}
          {!empty && (
            <span className="text-[22px] font-semibold leading-tight tracking-tight tabular-nums text-text" data-testid="people-funnel-headline">
              {t('metrics.people.headline', { finished: count(head.finished), entered: count(head.entered), pct: formatShare(head.share ?? 0, locale) })}
            </span>
          )}
          <span className="text-xs text-muted" data-testid="people-funnel-sub">
            {sub}
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {funnel.url && (
            <Button size="sm" variant="ghost" icon={<ExternalLink className="size-3.5" aria-hidden />} onClick={() => onOpen(funnel.url!)} data-testid="people-funnel-open">
              {t('metrics.people.open')}
            </Button>
          )}
          {range}
        </div>
      </div>
      {empty ? (
        <p className="text-[13px] text-muted" data-testid="people-funnel-empty">
          {t('metrics.people.empty')}
        </p>
      ) : (
        <>
          {funnel.steps.length > PEOPLE_FUNNEL_COLUMNS_MAX ? (
            <StepsTable funnel={funnel} bars />
          ) : (
            <>
              <FunnelColumns steps={steps} goals={[]} days={1} reasons={[]} showSource={false} sub={(_, i) => (i === 0 ? t('metrics.funnel.first') : funnel.steps[i]?.ofPrevious !== undefined ? t(funnel.steps.length > WIDE ? 'metrics.people.ofPreviousShort' : 'metrics.people.ofPrevious', { pct: formatShare(funnel.steps[i]!.ofPrevious!, locale) }) : undefined)} />
              <StepsTable funnel={funnel} />
            </>
          )}
        </>
      )}
      {source === 'steps' && skipped.length > 0 && (
        <p className="text-xs text-muted" data-testid="people-funnel-skipped">
          {t('metrics.people.skipped', { labels: skipped.join(', ') })}
        </p>
      )}
      {source === 'steps' && window > 0 && days < window && (
        <p className="text-xs text-muted" data-testid="people-funnel-window">
          {t(window === 1 ? 'metrics.people.window.one' : 'metrics.people.window.other', { count: window })}
        </p>
      )}
    </>
  )
}

/**
 * The steps for exact reading, in the look of the chart legends: numbers aligned, a muted header.
 * With `bars` (a funnel of many steps, drawn without columns) each step carries a bar of its share of the first.
 */
function StepsTable({ funnel, bars = false }: { funnel: PeopleFunnel; bars?: boolean }) {
  const { t, locale } = useI18n()
  const labels = readableStepLabels(funnel.steps.map((s) => s.label))
  const first = funnel.steps[0]?.count ?? 0
  const head = 'w-[16.5%] whitespace-nowrap pb-1 pl-3 text-right text-[11.5px] font-medium text-subtle'
  const cell = 'whitespace-nowrap pl-3 text-right tabular-nums text-muted'
  return (
    <table className="w-full min-w-0 table-fixed border-separate border-spacing-y-1 text-[12.5px]" aria-label={t('metrics.people.table')} data-testid="people-funnel-table">
      <thead>
        <tr>
          <th scope="col" className={`${bars ? 'w-[44%]' : 'w-[34%]'} pb-1 text-left text-[11.5px] font-medium text-subtle`}>
            {t('metrics.people.col.step')}
          </th>
          <th scope="col" className={head}>
            {t('metrics.people.col.people')}
          </th>
          <th scope="col" className={head}>
            {t('metrics.people.col.ofPrevious')}
          </th>
          <th scope="col" className={head}>
            {t('metrics.people.col.ofFirst')}
          </th>
          <th scope="col" className={head}>
            {t('metrics.people.col.lost')}
          </th>
        </tr>
      </thead>
      <tbody>
        {funnel.steps.map((s, i) => (
          <tr key={`${i}:${s.label}`} data-testid="people-funnel-row">
            <td className="min-w-0 max-w-0 pr-3 text-text" title={s.label}>
              <span className="flex min-w-0 items-baseline">
                <span className="mr-2 w-5 shrink-0 text-right tabular-nums text-subtle">{i + 1}</span>
                <span className="min-w-0 truncate">{labels[i]}</span>
              </span>
              {bars && (
                <span className="ml-7 mt-1 block h-1.5 rounded-full" style={{ background: 'var(--wh-chart-track)' }} aria-hidden data-testid="people-funnel-bar">
                  <span className="block h-full rounded-full" style={{ width: `${first > 0 ? Math.max(s.count > 0 ? 1.5 : 0, Math.min(100, (s.count / first) * 100)) : 0}%`, background: 'var(--wh-series-1)' }} />
                </span>
              )}
            </td>
            <td className="whitespace-nowrap pl-3 text-right font-semibold tabular-nums text-text">{formatMetricValue(s.count, 'count', locale)}</td>
            <td className={cell}>{i > 0 && s.ofPrevious !== undefined ? formatShare(s.ofPrevious, locale) : ''}</td>
            <td className={cell}>{i > 0 && s.ofFirst !== undefined ? formatShare(s.ofFirst, locale) : ''}</td>
            <td className={cell}>{i > 0 && s.lost !== undefined && s.lost > 0 ? formatMetricValue(s.lost, 'count', locale) : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
