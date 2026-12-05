import { ExternalLink, GitPullRequest, Link, MessageSquarePlus, PanelLeft, RefreshCw, SquareTerminal, Sparkles, UserCheck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { historyForTicket, listedPullRequests, pullRequestsForTicket, sessionsForTicket, type PullRequest, type SessionRef, type TicketDetail, type TicketRef, type TicketTransition } from '@workhub/core'
import type { SessionView } from '@shared/api'
import { Badge, Button, Select, Spinner, StateDot, STATE_TONE, Textarea, Tooltip, TooltipProvider } from '../components/atoms'
import { Markdown, MenuItem, MenuSeparator, PastSessions, ToastProvider, useCloseOnEscape, useToast, WindowHeader } from '../components/molecules'
import { I18nProvider, useI18n } from '../i18n/I18nProvider'
import { errorText } from '../lib/errorText'
import { CATEGORY_TONE, keyProviders, relativeTime, splitLinks } from '../lib/tickets'
import type { TicketsStatus } from '@shared/tickets-api'
import { usePullRequestLists } from '../pullRequestsStore'
import { usePastSessions } from '../lib/usePastSessions'

/** `#/ticket?profile=<id>&key=<KEY>` -> the two ids, or null for any other hash. */
export function parseTicketHash(hash: string): { profileId: string; key: string } | null {
  if (!hash.startsWith('#/ticket')) return null
  const params = new URLSearchParams(hash.split('?')[1] ?? '')
  const profileId = params.get('profile')
  const key = params.get('key')
  return profileId && key ? { profileId, key } : null
}

/** The root of a ticket window: the same providers as the main window, no navigation. */
export function TicketWindowRoot({ profileId, ticketKey }: { profileId: string; ticketKey: string }) {
  return (
    <I18nProvider>
      <TooltipProvider>
        <ThemedToasts>
          <TicketWindow profileId={profileId} ticketKey={ticketKey} />
        </ThemedToasts>
      </TooltipProvider>
    </I18nProvider>
  )
}

// The theme is painted by main.tsx's `Themed` wrapper, as in every secondary window.
function ThemedToasts({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  return <ToastProvider label={t('common.notifications')}>{children}</ToastProvider>
}

/** Brings the main window up on Tickets (the tray's "navigate" action, the one way a window can ask for a screen today). */
const showTickets = () => window.hub.tray.popover.perform({ kind: 'navigate', route: 'tickets' })

/** Whether Esc may close the ticket window: never while a comment is half written, even with the focus elsewhere. */
export function ticketEscapeCloses(comment: string): boolean {
  return comment.trim() === ''
}

/** An entry of the ticket bar's "More" menu. */
export type TicketMoreItem = 'openSession' | 'newSession' | 'separator' | 'copyLink' | 'openInBrowser' | 'showInWorkhub' | 'refresh'

/**
 * What the ticket bar's "More" holds, in order: the session work (the live session on the ticket
 * only when there is one), then the ticket's link and the screen it comes from.
 */
export function ticketMoreItems({ liveSession, hasUrl }: { liveSession: boolean; hasUrl: boolean }): TicketMoreItem[] {
  return [...(liveSession ? (['openSession'] as const) : []), 'newSession', 'separator', ...(hasUrl ? (['copyLink', 'openInBrowser'] as const) : []), 'showInWorkhub', 'refresh']
}

export interface TicketBarProps {
  ticketKey: string
  title: string
  /** A live session works on the ticket ("Open the session on this ticket"). */
  liveSession: boolean
  browseUrl?: string
  onTalk: () => void
  onOpenSession: () => void
  onNewSession: () => void
  onCopyLink: (url: string) => void
  onOpenExternal: (url: string) => void
  onShowInWorkhub: () => void
  onReload: () => void
}

/** The ticket window's bar: its key and title, one labelled action, the rest in "More" (decision q12 B). */
export function TicketBar({ ticketKey, title, liveSession, browseUrl, onTalk, onOpenSession, onNewSession, onCopyLink, onOpenExternal, onShowInWorkhub, onReload }: TicketBarProps) {
  const { t } = useI18n()
  const item = (kind: TicketMoreItem): ReactNode => {
    switch (kind) {
      case 'separator':
        return <MenuSeparator key={kind} />
      case 'openSession':
        return (
          <MenuItem key={kind} icon={<SquareTerminal />} onSelect={onOpenSession} testId="ticket-open-session">
            {t('windows.ticket.openSession')}
          </MenuItem>
        )
      case 'newSession':
        return (
          <MenuItem key={kind} icon={<MessageSquarePlus />} onSelect={onNewSession} testId="ticket-new-session">
            {t('ticket.newSession')}
          </MenuItem>
        )
      case 'copyLink':
        return (
          <MenuItem key={kind} icon={<Link />} onSelect={() => browseUrl && onCopyLink(browseUrl)}>
            {t('ticket.copyLink')}
          </MenuItem>
        )
      case 'openInBrowser':
        return (
          <MenuItem key={kind} icon={<ExternalLink />} onSelect={() => browseUrl && onOpenExternal(browseUrl)}>
            {t('tickets.openInBrowser')}
          </MenuItem>
        )
      case 'showInWorkhub':
        return (
          <MenuItem key={kind} icon={<PanelLeft />} onSelect={onShowInWorkhub}>
            {t('windows.header.showInWorkhub')}
          </MenuItem>
        )
      case 'refresh':
        return (
          <MenuItem key={kind} icon={<RefreshCw />} onSelect={onReload} testId="ticket-reload">
            {t('windows.ticket.refresh')}
          </MenuItem>
        )
    }
  }
  return (
    <WindowHeader
      identity={ticketKey}
      identityKind="key"
      title={title}
      testId="ticket-window-header"
      actions={
        <Tooltip content={t('ticket.talkWithClaudeHint')}>
          <Button size="sm" variant="primary" icon={<Sparkles className="size-3.5" aria-hidden />} data-testid="ticket-talk-claude" onClick={onTalk}>
            {t('ticket.talkWithClaude')}
          </Button>
        </Tooltip>
      }
      menu={<>{ticketMoreItems({ liveSession, hasUrl: Boolean(browseUrl) }).map(item)}</>}
    />
  )
}

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'missing' } | { state: 'ready'; detail: TicketDetail }

function TicketWindow({ profileId, ticketKey }: { profileId: string; ticketKey: string }) {
  const { t, locale, formatDate } = useI18n()
  const notify = useToast()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [transitions, setTransitions] = useState<TicketTransition[]>([])
  const [status, setStatus] = useState<TicketsStatus>()
  const [sessions, setSessions] = useState<SessionView[]>([])
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  // Esc closes the window, unless a menu, a list or the comment box has it, or a comment is half written.
  useCloseOnEscape(() => window.close(), { enabled: ticketEscapeCloses(comment) })

  // reload is an effect dependency: it reads the toast and the language through a ref.
  const say = useRef({ notify, t })
  say.current = { notify, t }
  const reload = useCallback(async () => {
    try {
      const [detail, moves, st] = await Promise.all([
        window.hub.tickets.get(profileId, ticketKey),
        window.hub.tickets.transitions(profileId, ticketKey),
        window.hub.tickets.status(profileId)
      ])
      setStatus(st)
      if (!detail.ok) setLoad({ state: 'error', message: detail.error })
      else if (!detail.value) setLoad({ state: 'missing' })
      else setLoad({ state: 'ready', detail: detail.value })
      setTransitions(moves.ok ? moves.value : [])
    } catch (e) {
      // A ticket on screen stays; the first read failing shows the error in its place.
      const message = errorText(e)
      setLoad((prev) => (prev.state === 'ready' ? prev : { state: 'error', message }))
      say.current.notify(`${say.current.t('ticket.loadError', { key: ticketKey })}: ${message}`, 'danger')
    }
  }, [profileId, ticketKey])

  useEffect(() => {
    document.title = ticketKey
    void reload()
    const off = window.hub.tickets.onChanged(() => void reload())
    return off
  }, [reload, ticketKey])

  useEffect(() => {
    void window.hub.sessions.list().then(setSessions)
    return window.hub.sessions.onChanged((s) => setSessions((list) => (list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [...list, s])))
  }, [])

  const providers = useMemo(() => keyProviders(status), [status])
  const sessionRefs: (SessionRef & { view: SessionView })[] = useMemo(() => sessions.map((s) => ({ id: s.id, title: s.label, cwd: s.cwd, view: s })), [sessions])
  const linkedSessions = sessionsForTicket(ticketKey, sessionRefs, providers)
  // Sessions from the History that mention the ticket (title, first prompt, folder or branch), minus the open ones above.
  const past = usePastSessions()
  const pastItems = useMemo(() => historyForTicket(ticketKey, past.entries, providers, past.open).map((entry) => ({ entry })), [ticketKey, past.entries, past.open, providers])
  // The code host's PRs (mine and to review) that name this ticket in their title or branch.
  const { lists: prLists } = usePullRequestLists(profileId)
  const hostPrs = useMemo(() => {
    const byUrl = new Map<string, PullRequest>()
    for (const item of [...(prLists?.mine ?? []), ...(prLists?.toReview ?? [])]) byUrl.set(item.pr.url.toLowerCase(), item.pr)
    return [...byUrl.values()]
  }, [prLists])

  const act = async (op: () => Promise<{ ok: true } | { ok: false; error: string }>, done?: string) => {
    setBusy(true)
    try {
      const r = await op()
      if (!r.ok) notify(`${t('ticket.actionError')}: ${r.error}`, 'danger')
      else if (done) notify(done)
      return r.ok
    } catch (e) {
      notify(`${t('ticket.actionError')}: ${errorText(e)}`, 'danger')
      return false
    } finally {
      setBusy(false)
    }
  }

  // The latest live session that works on this ticket: "Open session" goes there (Workhub 1's toolbar).
  const liveLinked = linkedSessions.filter((s) => s.view.state !== 'stopped' && s.view.state !== 'error').sort((a, b) => b.view.startedAt - a.view.startedAt)[0]
  const ready = load.state === 'ready' ? load.detail : null
  const ticketTarget = { key: ticketKey, title: ready?.title ?? ticketKey, url: ready?.url }
  const browseUrl = ready?.url
  const copyLink = (url: string) => void navigator.clipboard.writeText(url).then(() => notify(t('ticket.linkCopied')))
  const header = (
    <TicketBar
      ticketKey={ticketKey}
      title={ready?.title ?? ''}
      liveSession={Boolean(liveLinked)}
      browseUrl={browseUrl}
      onTalk={() => window.hub.links.request({ kind: 'ticketSession', profileId, ticket: ticketTarget, agent: 'claude' })}
      onOpenSession={() => liveLinked && window.hub.tickets.openSession(liveLinked.id)}
      onNewSession={() => window.hub.links.request({ kind: 'ticketSession', profileId, ticket: ticketTarget })}
      onCopyLink={copyLink}
      onOpenExternal={(url) => void window.hub.tickets.openExternal(url)}
      onShowInWorkhub={showTickets}
      onReload={() => void reload()}
    />
  )

  if (load.state !== 'ready') {
    return (
      <div className="flex h-full flex-col bg-bg">
        {header}
        <div className="flex flex-1 items-center justify-center p-8 text-base text-muted" role={load.state === 'loading' ? 'status' : 'alert'}>
          {load.state === 'loading' && <Spinner className="size-5" label={t('ticket.loading')} />}
          {load.state === 'missing' && t('ticket.notFound', { key: ticketKey })}
          {load.state === 'error' && `${t('ticket.loadError', { key: ticketKey })}: ${load.message}`}
        </div>
      </div>
    )
  }

  const d = load.detail
  const listed = listedPullRequests(d)
  // Linear and GitHub write Markdown; Jira's rich text arrives as plain text with hard line breaks.
  const markdown = status?.provider === 'linear' || status?.provider === 'github-issues'
  // PRs the code host knows open in their own window; other listed URLs open in the browser.
  const matched = pullRequestsForTicket(ticketKey, hostPrs, providers, listed)
  const matchedUrls = new Set(matched.map((pr) => pr.url.toLowerCase()))
  const prs: { url: string; label: string; pr?: PullRequest }[] = [
    ...matched.map((pr) => ({ url: pr.url, label: `${pr.repo}#${pr.number} ${pr.title}`, pr })),
    ...listed.filter((u) => !matchedUrls.has(u.toLowerCase())).map((url) => ({ url, label: url.replace(/^https:\/\/(github\.com|gitlab\.com)\//, '') }))
  ]
  const date = (ms?: number) => (ms ? `${formatDate(ms, { dateStyle: 'medium' })} · ${relativeTime(ms, Date.now(), locale)}` : '—')
  const send = async () => {
    if (await act(() => window.hub.tickets.comment(profileId, ticketKey, comment), t('ticket.commentAdded'))) setComment('')
  }

  return (
    <div className="flex h-full flex-col bg-bg">
      {header}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_17rem]">
        <main className="min-h-0 overflow-y-auto px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={CATEGORY_TONE[d.category]}>{d.status}</Badge>
            {d.type && <Badge>{d.type}</Badge>}
            {d.labels.map((l) => (
              <Badge key={l} tone="accent">
                {l}
              </Badge>
            ))}
          </div>
          <Section title={t('ticket.description')}>
            {d.description ? <RichText text={d.description} markdown={markdown} /> : <p className="text-sm text-subtle">{t('ticket.noDescription')}</p>}
          </Section>

          {d.parent && (
            <Section title={t('ticket.parent')}>
              <ul className="flex flex-col gap-1">
                <RefRow ticketRef={d.parent} onOpen={() => void window.hub.tickets.openWindow(profileId, d.parent!.key)} />
              </ul>
            </Section>
          )}
          {d.children.length > 0 && (
            <Section title={t('ticket.subtasks')}>
              <ul className="flex flex-col gap-1">
                {d.children.map((r) => (
                  <RefRow key={r.key} ticketRef={r} onOpen={() => void window.hub.tickets.openWindow(profileId, r.key)} />
                ))}
              </ul>
            </Section>
          )}

          <Section title={`${t('ticket.comments')} (${d.comments.length})`}>
            {d.comments.length === 0 ? (
              <p className="text-sm text-subtle">{t('ticket.noComments')}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {d.comments.map((c) => (
                  <li key={c.id} className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
                    <div className="mb-1 flex items-baseline gap-2 text-sm">
                      <span className="font-medium">{c.author}</span>
                      <span className="text-subtle">{date(c.createdAt)}</span>
                    </div>
                    <RichText text={c.body} markdown={markdown} />
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-col gap-2">
              <Textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('ticket.commentPlaceholder')} aria-label={t('ticket.commentPlaceholder')} className="font-sans text-base" />
              <div>
                <Button disabled={busy || !comment.trim()} onClick={() => void send()}>
                  {t('ticket.addComment')}
                </Button>
              </div>
            </div>
          </Section>
        </main>

        <aside className="min-h-0 overflow-y-auto border-l border-border bg-sidebar px-4 py-5">
          <Side title={t('ticket.status')}>
            <Select
              value=""
              aria-label={t('ticket.moveTo')}
              disabled={busy || transitions.length === 0}
              onChange={(id) => id && void act(() => window.hub.tickets.transition(profileId, ticketKey, id))}
              options={[{ value: '', label: t('ticket.moveTo') }, ...transitions.map((m) => ({ value: m.id, label: m.status }))]}
            />
          </Side>
          <Side title={t('ticket.assignee')}>
            <div className="flex items-center justify-between gap-2 text-base">
              <span className="truncate">{d.assignee ?? t('ticket.unassigned')}</span>
              <Button size="sm" variant="ghost" disabled={busy} icon={<UserCheck className="size-3.5" aria-hidden />} onClick={() => void act(() => window.hub.tickets.assignToMe(profileId, ticketKey))}>
                {t('ticket.assignToMe')}
              </Button>
            </div>
          </Side>
          <Side title={t('ticket.details')}>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
              <Detail label={t('ticket.sprint')} value={d.sprint?.name} />
              <Detail label={t('ticket.priority')} value={d.priority} />
              <Detail label={t('ticket.reporter')} value={d.reporter} />
              <Detail label={t('ticket.created')} value={d.createdAt ? relativeTime(d.createdAt, Date.now(), locale) : undefined} />
              <Detail label={t('ticket.updated')} value={d.updatedAt ? relativeTime(d.updatedAt, Date.now(), locale) : undefined} />
            </dl>
          </Side>
          <Side title={t('ticket.pullRequestsTitle')}>
            {prs.length === 0 ? (
              <p className="text-sm text-subtle">{t('ticket.pullRequestsEmpty')}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {prs.map(({ url, label, pr }) => (
                  <li key={url}>
                    <button
                      type="button"
                      title={url}
                      onClick={() => void (pr ? window.hub.codeHost.openWindow(profileId, url) : window.hub.tickets.openExternal(url))}
                      className="flex w-full items-center gap-1.5 text-left text-sm text-accent hover:underline"
                    >
                      <GitPullRequest className="size-3.5 shrink-0" aria-hidden />
                      <span className="truncate">{label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Side>
          <Side title={t('ticket.sessionsTitle')}>
            {linkedSessions.length === 0 ? (
              <p className="text-sm text-subtle">{t('ticket.sessionsEmpty')}</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {linkedSessions.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => window.hub.tickets.openSession(s.id)} title={t('ticket.openSession')} className="flex w-full items-center gap-2 text-left text-sm hover:text-accent">
                      <StateDot tone={STATE_TONE[s.view.state]} />
                      <SquareTerminal className="size-3.5 shrink-0 text-muted" aria-hidden />
                      <span className="truncate">{s.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Side>
          <Side title={t('links.pastSessions')}>
            <PastSessions
              items={pastItems}
              loading={past.loading}
              error={past.error}
              className="flex flex-col divide-y divide-border"
              onResume={(entry) => window.hub.links.request({ kind: 'resume', profileId, entry, mode: 'app' })}
            />
          </Side>
        </aside>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-md font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Side({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h2 className="mb-1.5 text-xs font-semibold tracking-wide text-subtle uppercase">{title}</h2>
      {children}
    </section>
  )
}

function Detail({ label, value }: { label: string; value?: string }) {
  if (!value) return null
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="truncate text-right">{value}</dd>
    </>
  )
}

function RefRow({ ticketRef, onOpen }: { ticketRef: TicketRef; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 rounded-md px-2 py-1 text-left text-base hover:bg-surface-hover">
        <span className="w-24 shrink-0 truncate font-mono text-sm text-accent">{ticketRef.key}</span>
        <span className="min-w-0 flex-1 truncate">{ticketRef.title}</span>
        <Badge tone={CATEGORY_TONE[ticketRef.category]}>{ticketRef.status}</Badge>
      </button>
    </li>
  )
}

/** Plain text with its http(s) links made clickable; tracker text is never rendered as HTML. */
function RichText({ text, markdown }: { text: string; markdown: boolean }) {
  return markdown ? <Markdown text={text} className="text-base leading-relaxed" /> : <Linkified text={text} />
}

function Linkified({ text }: { text: string }) {
  return (
    <p className="text-base leading-relaxed whitespace-pre-wrap break-words">
      {splitLinks(text).map((part, i) =>
        part.kind === 'text' ? (
          part.text
        ) : (
          <button key={i} type="button" onClick={() => void window.hub.tickets.openExternal(part.url)} className="text-accent break-all hover:underline">
            {part.url}
          </button>
        )
      )}
    </p>
  )
}
