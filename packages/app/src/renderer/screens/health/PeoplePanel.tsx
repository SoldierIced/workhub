import { AlertTriangle, ChevronDown, ChevronRight, Info, Search, Sparkles, UserSearch } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { findProvider, personId, USER_LOOKUP_DAYS, type UserLookupDays } from '@workhub/core'
import type { MetricsView, PersonLookup, PersonLookupEvent, PersonLookupResult, PersonLookupSource, PersonSourceInfo } from '@shared/metrics-api'
import { Button, Input, Spinner } from '../../components/atoms'
import { seriesColor } from '../../components/molecules/charts'
import { cn } from '../../lib/cn'
import { SOURCE_SLOT, sourceKindOfProvider } from '../../lib/metricsDashboard'
import { EmptyState } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { errorText } from '../../lib/errorText'
import { dayLabel, personDraft, sourceSummary, timelineGroups } from '../../lib/metricsInsight'
import { idNotesLine, labelledFields, personIdNote, sourceNote } from '../../lib/metricsViews'
import { relativeTime } from '../../lib/pullRequests'
import { useMetrics } from '../../metricsStore'
import { Switch } from './MetricsPanel'

/** A request from elsewhere (a person chip of a day) to look this id up; `nonce` makes asking twice for the same id run twice. */
export interface PersonRequest {
  id: string
  nonce: number
}

export const PEOPLE_DEFAULT_DAYS: UserLookupDays = 7

const REASON: Record<Extract<PersonLookupResult, { ok: false }>['reason'], MessageKey> = {
  invalid: 'metrics.people.reason.invalid',
  noFile: 'metrics.people.reason.noFile',
  noSources: 'metrics.people.reason.noSources'
}

/** Health → People: look one person up by id in the sources of the profile's metrics file. Nothing is stored: not the id, not the answer. */
export function PeoplePanel({ profileId, request, onConsumed, onInvestigate, onOpenSettings }: { profileId: string; request?: PersonRequest | null; onConsumed?: () => void; onInvestigate?: (draft: string) => void; onOpenSettings?: (tab?: string) => void }) {
  const { view, error } = useMetrics(profileId)
  return <PeopleScreen profileId={profileId} view={view} loadError={error} request={request} onConsumed={onConsumed} onInvestigate={onInvestigate} onOpenSettings={onOpenSettings} />
}

export interface PeopleScreenProps {
  profileId: string
  view: MetricsView | null
  loadError?: string
  request?: PersonRequest | null
  /** The request was taken: the parent drops it so coming back to the tab does not search again. */
  onConsumed?: () => void
  onInvestigate?: (draft: string) => void
  onOpenSettings?: (tab?: string) => void
}

export function PeopleScreen({ profileId, view, loadError, request, onConsumed, onInvestigate, onOpenSettings }: PeopleScreenProps) {
  const { t, tn, locale } = useI18n()
  const [id, setId] = useState(request?.id ?? '')
  const [days, setDays] = useState<UserLookupDays>(PEOPLE_DEFAULT_DAYS)
  const [invalid, setInvalid] = useState(false)
  const [busy, setBusy] = useState(false)
  // The last answer stays on screen while the next one loads.
  const [lookup, setLookup] = useState<PersonLookup | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [only, setOnly] = useState<string | null>(null)
  const newest = useRef(0)
  useEffect(
    () => () => {
      newest.current++
    },
    [profileId]
  )
  const run = useCallback(
    async (raw: string, range: UserLookupDays) => {
      const clean = personId(raw)
      if (!clean) return setInvalid(true)
      setInvalid(false)
      const mine = ++newest.current
      setBusy(true)
      try {
        const r = await window.hub.metrics.lookupPerson(profileId, clean, range)
        if (mine !== newest.current) return
        if (r.ok) {
          setLookup(r.lookup)
          setProblem(null)
          setOnly(null)
        } else setProblem(t(REASON[r.reason]))
      } catch (e) {
        if (mine === newest.current) setProblem(t('metrics.people.failed', { message: errorText(e) }))
      } finally {
        if (mine === newest.current) setBusy(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profileId]
  )
  const handled = useRef<number | null>(null)
  useEffect(() => {
    if (!request || handled.current === request.nonce) return
    handled.current = request.nonce
    setId(request.id)
    void run(request.id, days)
    onConsumed?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, run])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(id, days)
  }
  const sources = view?.personSources ?? []
  const ready = Boolean(view?.hasDocument && sources.length > 0)
  return (
    <div className="flex flex-col gap-4" data-testid="people-panel">
      <p className="max-w-3xl text-sm text-muted">{t('metrics.people.intro')}</p>
      {loadError && (
        <p role="alert" className="text-sm text-danger">
          {t('metrics.panel.loadFailed', { message: loadError })}
        </p>
      )}
      {!view && !loadError ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted" role="status">
          <Spinner /> {t('metrics.panel.loading')}
        </p>
      ) : view && !view.hasDocument ? (
        <EmptyState
          compact
          icon={<UserSearch className="size-5" aria-hidden />}
          title={t('metrics.people.noFile.title')}
          description={t('metrics.people.noFile.hint')}
          action={onOpenSettings && <Button variant="primary" onClick={() => onOpenSettings('healthFile')}>{t('metrics.panel.openSettings')}</Button>}
        />
      ) : view && sources.length === 0 ? (
        <EmptyState compact icon={<UserSearch className="size-5" aria-hidden />} title={t('metrics.people.noSources.title')} description={t('metrics.people.noSources.hint')} />
      ) : null}
      {ready && (
        <>
          <form onSubmit={submit} className="flex flex-wrap items-end gap-3" data-testid="people-form" noValidate>
            <div className="flex min-w-[16rem] flex-1 flex-col gap-1">
              <label htmlFor="people-id" className="text-xs font-medium text-muted">
                {t('metrics.people.idLabel')}
              </label>
              <Input
                id="people-id"
                value={id}
                maxLength={200}
                spellCheck={false}
                autoComplete="off"
                placeholder={t('metrics.people.idPlaceholder')}
                aria-invalid={invalid}
                aria-describedby={invalid ? 'people-id-error' : undefined}
                className="font-mono"
                onChange={(e) => {
                  setId(e.target.value)
                  setInvalid(false)
                }}
              />
            </div>
            <Switch
              label={t('metrics.people.range')}
              value={days}
              options={USER_LOOKUP_DAYS.map((d) => ({ value: d as UserLookupDays, text: tn('metrics.people.rangeDays', d) }))}
              onChange={setDays}
              testId="people-range"
            />
            <Button type="submit" variant="primary" disabled={busy} icon={busy ? <Spinner /> : <Search className="size-3.5" aria-hidden />} data-testid="people-search">
              {busy ? t('metrics.people.searching') : t('metrics.people.search')}
            </Button>
          </form>
          {invalid && (
            <p id="people-id-error" role="alert" className="-mt-2 text-xs text-danger" data-testid="people-invalid">
              {t('metrics.people.invalid')}
            </p>
          )}
          {problem && (
            <p role="alert" className="flex items-start gap-1.5 text-sm text-danger" data-testid="people-problem">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {problem}
            </p>
          )}
          {!lookup && !busy && (
            <p className="text-sm text-muted" data-testid="people-idle">
              {t('metrics.people.idle', { sources: sources.map((s) => s.label).join(', ') })}
            </p>
          )}
          {!lookup && busy && (
            <p className="flex items-center gap-2 py-6 text-sm text-muted" role="status" data-testid="people-loading">
              <Spinner /> {t('metrics.people.loading')}
            </p>
          )}
          {lookup && (
            <div className={busy ? 'opacity-60 transition-opacity' : undefined} aria-busy={busy} data-testid="people-result">
              <PeopleResults
                lookup={lookup}
                only={only}
                onOnly={setOnly}
                onInvestigate={onInvestigate && (() => onInvestigate(personDraft({ locale, lookup })))}
              />
            </div>
          )}
        </>
      )}
    </div>
  )
}

const providerName = (id: string) => findProvider(id)?.name ?? id

/** What one lookup found: a chip per source (which also filters the timeline), the profiles and the timeline by day. */
export function PeopleResults({ lookup, only, onOnly, onInvestigate }: { lookup: PersonLookup; only: string | null; onOnly: (id: string | null) => void; onInvestigate?: () => void }) {
  const { t, tn, locale } = useI18n()
  const groups = useMemo(() => timelineGroups(lookup.events, only), [lookup.events, only])
  const shown = groups.reduce((n, g) => n + g.events.length, 0)
  const labels = new Map(lookup.sources.map((s) => [s.id, s]))
  const profiles = lookup.sources.filter((s) => s.profile && Object.keys(s.profile).length > 0)
  const truncated = lookup.sources.some((s) => s.truncated)
  const idLine = idNotesLine(lookup.sources, lookup.events.length > 0)
  // The line is short; each source's own note (where the id came from, why there was none) is its tooltip.
  const idDetails = lookup.sources.flatMap((source) => {
    const note = personIdNote(source)
    return note ? [`${source.label}: ${t(note.key, note.params)}`] : []
  })
  const nothing = lookup.events.length === 0 && profiles.length === 0 && lookup.sources.every((s) => !s.error && !s.stale)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2" data-testid="people-sources">
        <h3 className="sr-only">{t('metrics.people.sources')}</h3>
        <ul className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {lookup.sources.map((s) => (
            <li key={s.id}>
              <SourceChip source={s} active={only === s.id} onToggle={() => onOnly(only === s.id ? null : s.id)} />
            </li>
          ))}
        </ul>
        <span className="text-xs text-subtle">{t('metrics.people.readAt', { time: relativeTime(lookup.readAt, Date.now(), locale) })}</span>
        {onInvestigate && (
          <Button variant="primary" size="sm" icon={<Sparkles className="size-3.5" aria-hidden />} title={t('metrics.people.investigateHint')} onClick={onInvestigate} data-testid="people-investigate">
            {t('metrics.people.investigate')}
          </Button>
        )}
      </div>
      {idLine && (
        <p className="flex items-center gap-1.5 text-xs text-muted" title={idDetails.join('\n')} data-testid="people-id-notes">
          <Info className="size-3.5 shrink-0" aria-hidden />
          {t(idLine.key, idLine.params)}
        </p>
      )}
      {nothing && <EmptyState compact icon={<UserSearch className="size-5" aria-hidden />} title={t('metrics.people.nothing.title', { id: lookup.personId })} description={t('metrics.people.nothing.hint')} />}
      {profiles.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {profiles.map((s) => (
            <section key={s.id} className="flex min-w-0 flex-col gap-1.5 rounded-[10px] border border-border bg-surface px-4 py-3" data-testid="people-profile">
              <h3 className="text-sm font-semibold text-text">{t('metrics.people.profileTitle', { label: s.label })}</h3>
              <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-0.5 text-sm">
                {Object.entries(s.profile ?? {}).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted">{k}</dt>
                    <dd className="min-w-0 break-words font-mono text-xs text-text">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      )}
      {!nothing && (
        <section className="flex flex-col gap-2" data-testid="people-timeline">
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="text-sm font-semibold text-text">{t('metrics.people.timeline')}</h3>
            {truncated && (
              <span className="text-xs text-subtle" data-testid="people-truncated">
                {t('metrics.people.truncated', { count: shown })}
              </span>
            )}
          </div>
          {groups.length === 0 ? (
            <p className="text-sm text-muted">{t('metrics.people.noEvents')}</p>
          ) : (
            groups.map((g) => (
              <div key={g.day} className="flex flex-col" data-testid="people-day">
                <h4 className="sticky top-0 z-[1] flex items-baseline gap-2 bg-bg py-1.5 text-xs font-semibold text-text">
                  <span className="first-letter:uppercase">{dayLabel(g.day, (ms, o) => new Intl.DateTimeFormat(locale, o).format(ms))}</span>
                  <span className="font-normal text-subtle">{tn('metrics.people.dayCount', g.events.length)}</span>
                </h4>
                <ul className="ml-1.5 flex flex-col border-l border-border">
                  {g.events.map((e, i) => (
                    <EventRow key={`${e.at}:${e.source}:${i}`} event={e} source={labels.get(e.source)} />
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>
      )}
    </div>
  )
}

function SourceChip({ source: s, active, onToggle }: { source: PersonLookupSource; active: boolean; onToggle: () => void }) {
  const { t, tn } = useI18n()
  const state = sourceSummary(s)
  const note = sourceNote(s)
  const noteText = note ? [t(note.key), note.detail].filter(Boolean).join(' · ') : null
  const text =
    state === 'error' || state === 'budget' ? noteText
    : state === 'notFound' ? t('metrics.people.notFound')
    : state === 'profile' ? t('metrics.people.profile')
    : tn('metrics.people.events', s.count)
  const title = [noteText, s.truncated ? t('metrics.people.sourceTruncated') : null, t('metrics.people.filter', { label: s.label })].filter(Boolean).join('\n')
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onToggle}
      className={cn('inline-flex min-h-6 max-w-[34rem] items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-left text-xs text-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40', active ? 'border-accent bg-accent-soft' : 'border-border-strong hover:bg-surface-hover')}
      data-testid="people-source"
      data-source={s.id}
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: seriesColor(SOURCE_SLOT[sourceKindOfProvider(s.provider)]) }} aria-hidden />
      <span className="shrink-0 font-medium">{s.label}</span>
      <span className="shrink-0 text-muted">{providerName(s.provider)}</span>
      {(state === 'error' || state === 'budget') && <AlertTriangle className={cn('size-3 shrink-0', state === 'error' ? 'text-danger' : 'text-warning')} aria-hidden />}
      <span className={cn('min-w-0 truncate tabular-nums', state === 'error' ? 'text-danger' : state === 'budget' ? 'text-warning' : 'text-muted')} data-testid="people-source-state">
        {state === 'error' || state === 'budget' ? text : `· ${text}`}
      </span>
      {note?.tone === 'info' && (
        <span className="min-w-0 truncate text-subtle" data-testid="people-source-note">
          · {t('metrics.people.signInHourlyShort')}
        </span>
      )}
    </button>
  )
}

function EventRow({ event: e, source }: { event: PersonLookupEvent; source?: PersonSourceInfo }) {
  const { t, formatDate } = useI18n()
  const [open, setOpen] = useState(false)
  const fields = labelledFields(e.properties, source?.fieldLabels)
  const kind = sourceKindOfProvider(source?.provider ?? '')
  return (
    <li className="relative py-2 pl-4" data-testid="people-event" data-source-kind={kind}>
      <span className="absolute top-3.5 -left-[5px] size-2.5 rounded-full border-2 border-bg" style={{ background: seriesColor(SOURCE_SLOT[kind]) }} aria-hidden />
      <p className={cn('break-words text-sm font-medium', e.level === 'error' ? 'text-danger' : 'text-text')} data-testid="people-event-title">
        {e.title}
      </p>
      <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
        <time dateTime={new Date(e.at).toISOString()} className="tabular-nums">
          {formatDate(e.at, { hour: '2-digit', minute: '2-digit' })}
        </time>
        <span aria-hidden>·</span>
        <span className="inline-flex items-center gap-1" data-testid="people-event-source">
          <span className="size-1.5 rounded-full" style={{ background: seriesColor(SOURCE_SLOT[kind]) }} aria-hidden />
          {source?.label ?? e.source}
        </span>
        {e.level === 'error' && (
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-danger" data-testid="people-level">
            <AlertTriangle className="size-3.5" aria-hidden />
            {t('metrics.people.level.error')}
          </span>
        )}
        {e.level === 'warning' && (
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-warning" data-testid="people-level">
            <AlertTriangle className="size-3.5" aria-hidden />
            {t('metrics.people.level.warning')}
          </span>
        )}
        {fields.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center gap-0.5 rounded text-xs text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            data-testid="people-details"
          >
            {open ? <ChevronDown className="size-3" aria-hidden /> : <ChevronRight className="size-3" aria-hidden />}
            {open ? t('metrics.people.hideDetails') : t('metrics.people.details')}
          </button>
        )}
      </div>
      {e.detail && <p className="mt-0.5 break-words text-xs text-muted">{e.detail}</p>}
      {open && (
        <dl className="mt-1.5 grid w-fit max-w-2xl grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-md border border-border bg-surface-raised px-2.5 py-1.5 text-xs" data-testid="people-properties">
          {fields.map((f) => (
            <div key={f.key} className="contents">
              <dt className="text-muted" title={f.label === f.key ? undefined : f.key}>
                {f.label}
              </dt>
              <dd className="min-w-0 break-words font-mono text-text">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </li>
  )
}
