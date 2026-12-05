import { CalendarRange, ChevronLeft, ChevronRight, CircleAlert, GitPullRequest, Ticket } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { ReportSession, WeeklyReport } from '../../../shared/analytics-api'
import { Badge, Button, IconButton, Spinner, Tooltip } from '../../components/atoms'
import { Card, CardBody, CardHeader, CopyButton, EmptyState, StatTile } from '../../components/molecules'
import { CHART_INK, HBar, seriesColor } from '../../components/molecules/charts'
import { PAGE_SIZE } from '../../components/molecules/Pager'
import { useI18n } from '../../i18n/I18nProvider'
import { errorText } from '../../lib/errorText'
import { folderName } from '../../lib/home'
import { pullRequestLabel } from '../../lib/monitorView'
import {
  foldSmallProjects,
  formatActive,
  formatUsd,
  projectNames,
  SessionPager,
  WEEKLY_OTHER_MIN_USD,
  weekBounds,
  weeklyMarkdown,
  weekProjectSlots,
  type Names,
  type Series,
  type SessionsPageView
} from '../../lib/usageReports'
import { ReportSessions } from './ReportParts'

export interface WeekData {
  week: WeeklyReport | null
  /** The week, or its sessions, is being read. */
  loading: boolean
  /** The week could not be read (or a page of its sessions). */
  error: string
  sessions: SessionsPageView
  /** Previous (-1) or next (1) page of the week's sessions. */
  onSessionsPage: (delta: 1 | -1) => void
}

/**
 * The Week tab's data: the weekly summary and a page of the sessions with agent work in that week,
 * read together. Nothing is read until the tab is first shown (`enabled`); after that it is read
 * again only when the week, the profile, today's week or `reloads` (Refresh, a tag saved) change.
 * The same week read again keeps the page of sessions on screen; another week starts on its first.
 */
export function useWeekData({ weekStart, profileId, thisWeek, reloads, enabled }: { weekStart: number; profileId: string | null; thisWeek: number; reloads: number; enabled: boolean }): WeekData {
  const [week, setWeek] = useState<WeeklyReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sessions, setSessions] = useState<SessionsPageView>({ rows: [], page: 0, nextCursor: null, loading: false })
  const pager = useRef<SessionPager | null>(null)
  pager.current ??= new SessionPager(setSessions)
  const seq = useRef(0)
  const readKey = useRef('')
  const readScope = useRef('')
  const scope = `${weekStart}|${profileId ?? ''}`
  const key = `${scope}|${thisWeek}|${reloads}`
  const fetchSessions = useCallback(
    (cursor: string | null) => window.hub.analytics.sessions({ ...(profileId ? { profileId } : {}), ...weekBounds(weekStart), limit: PAGE_SIZE, turnsOnly: true, ...(cursor ? { cursor } : {}) }),
    [weekStart, profileId]
  )
  useEffect(() => {
    if (!enabled || readKey.current === key) return
    readKey.current = key
    const id = ++seq.current
    const p = pager.current!
    p.cancel()
    const same = readScope.current === scope
    if (!same) setWeek(null)
    const page = same ? p.view.page : 0
    setLoading(true)
    setError('')
    Promise.all([window.hub.analytics.weekly({ weekStart, ...(profileId ? { profileId } : {}) }), fetchSessions(page > 0 ? p.cursor : null)])
      .then(
        ([w, first]) => {
          if (id !== seq.current) return
          readScope.current = scope
          setWeek(w)
          p.reset(first, page)
        },
        (e) => {
          if (id !== seq.current) return
          // A failed read is read again on Retry, which changes `reloads`.
          setError(errorText(e))
        }
      )
      .finally(() => {
        if (id === seq.current) setLoading(false)
      })
  }, [enabled, key])
  const onSessionsPage = (delta: 1 | -1) => {
    if (loading) return
    const id = seq.current
    const go = delta > 0 ? pager.current!.next(fetchSessions) : pager.current!.prev(fetchSessions)
    go.catch((e) => {
      if (id === seq.current) setError(errorText(e))
    })
  }
  return { week, loading, error, sessions, onSessionsPage }
}

export interface WeekViewProps {
  week: WeeklyReport | null
  loading: boolean
  error?: string
  onRetry: () => void
  /** Local midnight of the week's Monday. */
  weekStart: number
  /** The week shown is this week: no next week, and its days run to today. */
  isCurrent: boolean
  /** -1 the week before, 1 the week after, 0 back to this week. */
  onWeek: (delta: -1 | 0 | 1) => void
  /** Whose work it is: a profile's name, or "All profiles". */
  scope: string
  /** The page of the week's sessions on screen. */
  sessions: SessionsPageView
  onSessionsPage: (delta: 1 | -1) => void
  onOpenSession: (s: ReportSession) => void
  onTagsChanged?: () => void
  names: Names
  /** The report's series when it is grouped by project, so a project keeps its color on both tabs. */
  reportSeries?: readonly Series[] | null
}

/**
 * The Week tab: a week picker in the place of the report's filters (with whose week it is and Copy
 * summary), the week's numbers, the sessions with agent work in it, agent time and cost per project
 * in the report's colors, and the pull requests and tickets the sessions were linked to.
 */
export function WeekView({ week, loading, error = '', onRetry, weekStart, isCurrent, onWeek, scope, sessions, onSessionsPage, onOpenSession, onTagsChanged, names, reportSeries = null }: WeekViewProps) {
  const { t, tn, locale, formatDate, formatNumber } = useI18n()
  // The week's Sunday: the last moment before the next Monday.
  const lastDay = weekBounds(weekStart).until - 1
  const range = `${formatDate(weekStart, { day: 'numeric', month: 'short' })} – ${formatDate(lastDay, { day: 'numeric', month: 'short', year: 'numeric' })}`
  const hasWork = week !== null && week.sessions > 0 && !error
  // "This week" goes away and the next arrow turns off on this week: when a key press got here
  // (a click from the keyboard has no pointer, `detail` 0), the focus would drop to the page, so it
  // moves to the previous arrow instead. A mouse click leaves it, so no tooltip pops up.
  const prevRef = useRef<HTMLButtonElement>(null)
  const refocus = useRef(false)
  const go = (delta: -1 | 0 | 1, e: MouseEvent) => {
    refocus.current = delta !== -1 && e.detail === 0
    onWeek(delta)
  }
  useEffect(() => {
    if (!isCurrent || !refocus.current) return
    refocus.current = false
    const active = document.activeElement
    if (active === null || active === document.body || (active instanceof HTMLButtonElement && active.disabled)) prevRef.current?.focus()
  }, [isCurrent])
  const copy = hasWork ? (
    <Tooltip content={<span className="block max-w-64 leading-snug">{t('reports.weekly.copyHint')}</span>}>
      <span className="ml-auto inline-flex">
        <CopyButton text={() => weeklyMarkdown(week, { t, tn, locale })} label={t('reports.weekly.copy')} />
      </span>
    </Tooltip>
  ) : null

  let body: ReactNode
  if (week === null && error) {
    body = (
      <Card data-testid="week-error">
        <EmptyState
          icon={<CircleAlert className="size-6" aria-hidden />}
          title={t('reports.week.errorTitle')}
          description={error}
          action={
            <Button size="sm" variant="secondary" onClick={onRetry} disabled={loading}>
              {t('reports.retry')}
            </Button>
          }
          className="py-12"
        />
      </Card>
    )
  } else if (week === null) {
    body = (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted" data-testid="week-loading">
        <Spinner className="size-4" />
        {t('reports.loading')}
      </div>
    )
  } else if (week.sessions === 0) {
    body = (
      <Card data-testid="week-empty">
        <EmptyState icon={<CalendarRange className="size-6" aria-hidden />} title={t('reports.weekly.empty')} description={t('reports.week.emptyDescription')} className="py-12" />
      </Card>
    )
  } else {
    body = (
      <>
        {error && (
          <p role="alert" className="flex items-center gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
            <CircleAlert className="size-4 shrink-0" aria-hidden />
            {t('reports.weekly.error', { error })}
          </p>
        )}
        <WeekTiles week={week} weekStart={weekStart} isCurrent={isCurrent} />
        <div className="grid grid-cols-1 items-start gap-3 @min-[1000px]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          {/* The summary first, so it leads when the columns stack; at the right when they fit. */}
          <div className="flex min-w-0 flex-col gap-3 @min-[1000px]:order-last">
            <WeekProjects week={week} reportSeries={reportSeries} />
            <WeekLinks week={week} />
          </div>
          <Card aria-label={t('reports.week.sessions')} data-testid="week-sessions">
            <CardHeader title={t('reports.week.sessions')} meta={formatNumber(week.sessions)} actions={loading ? <Spinner className="size-3.5" /> : undefined} />
            <CardBody>
              <ReportSessions
                sessions={sessions.rows}
                names={names}
                loading={loading}
                page={sessions.page}
                total={week.sessions}
                hasNext={sessions.nextCursor !== null}
                pageLoading={sessions.loading}
                onPage={onSessionsPage}
                onTagsChanged={onTagsChanged ? () => onTagsChanged() : undefined}
                onOpen={onOpenSession}
              />
            </CardBody>
          </Card>
        </div>
      </>
    )
  }

  return (
    <div className="flex flex-col gap-4" data-testid="usage-week">
      <section aria-label={t('reports.week.label')} className="flex flex-wrap items-end gap-x-4 gap-y-2" data-testid="week-bar">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted" aria-hidden>
            {t('reports.week.label')}
          </span>
          <div role="group" aria-label={t('reports.week.label')} className="inline-flex h-8 items-center rounded-md border border-border bg-surface p-0.5 shadow-sm">
            <IconButton ref={prevRef} size="sm" className="size-6" label={t('reports.weekly.prev')} icon={<ChevronLeft className="size-4" />} onClick={(e) => go(-1, e)} data-testid="week-prev" />
            <span className="w-44 px-2 text-center text-sm font-medium whitespace-nowrap tabular-nums" aria-live="polite" data-testid="week-range">
              {range}
            </span>
            <IconButton size="sm" className="size-6" label={t('reports.weekly.next')} icon={<ChevronRight className="size-4" />} disabled={isCurrent} onClick={(e) => go(1, e)} data-testid="week-next" />
          </div>
        </div>
        {!isCurrent && (
          <Button size="md" variant="ghost" onClick={(e) => go(0, e)} data-testid="week-this">
            {t('reports.weekly.thisWeek')}
          </Button>
        )}
        <span className="flex h-8 min-w-0 items-center truncate text-sm text-muted" data-testid="weekly-scope">
          {t('reports.weekly.scope', { scope })}
        </span>
        {copy}
      </section>
      {body}
    </div>
  )
}

/** The week's four numbers, in the report's tiles. */
function WeekTiles({ week, weekStart, isCurrent }: { week: WeeklyReport; weekStart: number; isCurrent: boolean }) {
  const { t, tn, locale, formatDate, formatNumber } = useI18n()
  const day = (ms: number) => formatDate(ms, { weekday: 'short', day: 'numeric', month: 'short' })
  const days = isCurrent ? t('reports.week.daysToToday', { from: day(weekStart) }) : t('reports.week.days', { from: day(weekStart), to: day(weekBounds(weekStart).until - 1) })
  return (
    <div className="grid grid-cols-2 gap-3 @min-[760px]:grid-cols-4" data-testid="week-tiles">
      <StatTile label={t('reports.tile.active')} value={formatActive(week.activeMs)} caption={tn('reports.week.projects', week.projects.length)} />
      <StatTile label={t('reports.tile.usd')} value={formatUsd(week.usd, locale)} caption={t('reports.tile.usdCaption')} />
      <StatTile label={t('reports.tile.sessions')} value={formatNumber(week.sessions)} caption={days} />
      <StatTile label={t('reports.weekly.prs')} value={formatNumber(week.prs.length)} caption={tn('reports.week.tickets', week.tickets.length)} />
    </div>
  )
}

/** Agent time and cost per project, each bar in the project's color; projects under a dollar fold into one row. */
function WeekProjects({ week, reportSeries }: { week: WeeklyReport; reportSeries: readonly Series[] | null }) {
  const { t, locale } = useI18n()
  const folded = foldSmallProjects(week.projects)
  const max = Math.max(1, ...folded.shown.map((p) => p.activeMs), folded.other?.activeMs ?? 0)
  const name = projectNames(folded.shown.map((p) => p.ref))
  const slots = weekProjectSlots(
    folded.shown.map((p) => p.ref),
    reportSeries
  )
  // One grid for every row (each row a subgrid), so the bars share one track and compare.
  const row = 'col-span-3 grid grid-cols-subgrid items-center text-sm'
  return (
    <Card aria-label={t('reports.weekly.projects')} data-testid="week-projects">
      <CardHeader title={t('reports.weekly.projects')} meta={formatActive(week.activeMs)} />
      <CardBody>
        <ul className="grid grid-cols-[minmax(0,9rem)_minmax(3rem,1fr)_auto] gap-x-3 gap-y-2">
          {folded.shown.map((p) => {
            const color = seriesColor(slots.get(p.ref) ?? 0)
            return (
              <li key={p.ref} className={row} data-testid="week-project">
                <Tooltip content={p.ref}>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-2 shrink-0 rounded-sm" style={{ background: color }} aria-hidden />
                    <span className="truncate">{name.get(p.ref) ?? folderName(p.ref)}</span>
                  </span>
                </Tooltip>
                <HBar fraction={p.activeMs / max} color={color} height={6} />
                <span className="text-right text-xs whitespace-nowrap text-muted tabular-nums">
                  {formatActive(p.activeMs)} · {formatUsd(p.usd, locale)}
                </span>
              </li>
            )
          })}
          {folded.other && (
            <li className={`${row} text-muted`} data-testid="weekly-other">
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-sm" style={{ background: CHART_INK.muted }} aria-hidden />
                <span className="truncate">{t('reports.weekly.smallProjects', { count: folded.other.count, usd: formatUsd(WEEKLY_OTHER_MIN_USD, locale) })}</span>
              </span>
              <HBar fraction={folded.other.activeMs / max} color={CHART_INK.muted} height={6} />
              <span className="text-right text-xs whitespace-nowrap tabular-nums">
                {formatActive(folded.other.activeMs)} · {formatUsd(folded.other.usd, locale)}
              </span>
            </li>
          )}
        </ul>
      </CardBody>
    </Card>
  )
}

/** The pull requests and tickets the week's sessions were linked to, each with its time and cost on hover (and for screen readers). */
function WeekLinks({ week }: { week: WeeklyReport }) {
  const { t, tn, locale } = useI18n()
  const meta = `${tn('reports.week.prs', week.prs.length)} · ${tn('reports.week.tickets', week.tickets.length)}`
  const numbers = (p: { activeMs: number; usd: number }) => `${formatActive(p.activeMs)} · ${formatUsd(p.usd, locale)}`
  return (
    <Card aria-label={t('reports.week.links')} data-testid="week-links">
      <CardHeader title={t('reports.week.links')} meta={meta} />
      <CardBody className="flex flex-col gap-3">
        {week.prs.length === 0 && week.tickets.length === 0 && <p className="text-sm text-muted">{t('reports.week.noLinks')}</p>}
        {week.prs.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-xs font-semibold text-muted">{t('reports.weekly.prs')}</h3>
            <ul className="flex flex-wrap gap-1">
              {week.prs.map((p) => (
                <li key={p.ref}>
                  <Tooltip content={<span className="flex flex-col">{p.ref}<span className="text-muted">{numbers(p)}</span></span>}>
                    <span className="inline-flex">
                      <Badge icon={<GitPullRequest className="size-3" aria-hidden />}>
                        {pullRequestLabel(p.ref)}
                        <span className="sr-only"> · {numbers(p)}</span>
                      </Badge>
                    </span>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </section>
        )}
        {week.tickets.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-xs font-semibold text-muted">{t('reports.weekly.tickets')}</h3>
            <ul className="flex flex-wrap gap-1">
              {week.tickets.map((p) => (
                <li key={p.ref}>
                  <Tooltip content={numbers(p)}>
                    <span className="inline-flex">
                      <Badge icon={<Ticket className="size-3" aria-hidden />}>
                        {p.ref}
                        <span className="sr-only"> · {numbers(p)}</span>
                      </Badge>
                    </span>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </section>
        )}
      </CardBody>
    </Card>
  )
}
