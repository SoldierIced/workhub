import { AppWindow, Check, ExternalLink, FileText, FolderGit2, GitPullRequest, MessageSquare, Search, Undo2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  branchLine,
  commentCounts,
  fileKey,
  filterFiles,
  looksGoodMessage,
  appOptions,
  removeComment,
  reviewMessage,
  upsertComment,
  type LocalReview,
  type LocalReviewFile,
  type LocalReviewFiles,
  type LocalReviewOther,
  type LocalReviewRepo,
  type LocalReviewScope,
  type LocalRevertAnswer,
  type LocalRevertTarget,
  type ReviewComment
} from '@workhub/core'
import type { LocalReviewElsewhere, LocalReviewLoad, LocalReviewSession } from '@shared/local-review-api'
import { Badge, Button, Input, Select, Spinner, Tooltip, TooltipProvider } from '../components/atoms'
import { refreshConfig, useConfig } from '../configStore'
import { Dialog, EmptyState, MenuItem, RefreshButton, SegmentedControl, useCloseOnEscape, WindowHeader } from '../components/molecules'
import { I18nProvider, useI18n } from '../i18n/I18nProvider'
import { cn } from '../lib/cn'
import { errorText } from '../lib/errorText'
import { canRevertFile, canRevertHunks, fileName, newCommentId, sendOutcome } from '../lib/localReview'
import { usePlatform } from '../lib/platform'
import { setPrefs, usePrefs } from '../lib/prefs'
import { matchesShortcut, shortcutLabel } from '../lib/shortcuts'
import { reviewEscape, reviewHeaderActions } from './localReview/headerActions'
import { LocalDiff, type Composer } from './localReview/LocalDiff'

const SEND_SHORTCUT = { key: 'Enter' }
const ALL = '__all__'

function Counts({ additions, deletions }: { additions: number; deletions: number }) {
  const { formatNumber } = useI18n()
  return (
    <span className="tabular-nums">
      <span className="text-success">+{formatNumber(additions)}</span> <span className="text-danger">−{formatNumber(deletions)}</span>
    </span>
  )
}

const sum = (files: LocalReviewFile[], k: 'additions' | 'deletions') => files.reduce((n, f) => n + f[k], 0)

/**
 * The repos the session changed that this review does not show (worktrees or clones outside its
 * folder): the session bar counts them, so the window says how much more there is and offers to
 * review them here too.
 */
export function ElsewhereBar({ repos, busy, onInclude }: { repos: readonly LocalReviewElsewhere[]; busy: boolean; onInclude: () => void }) {
  const { t, tn } = useI18n()
  const files = repos.reduce((n, r) => n + r.files, 0)
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface px-5 py-2 text-sm" role="status" data-testid="review-elsewhere">
      <FolderGit2 className="size-4 shrink-0 text-muted" aria-hidden />
      <span className="text-muted">
        {tn('localReview.elsewhere', repos.length)} · {tn('localReview.fileCount', files)} ·{' '}
        <Counts additions={repos.reduce((n, r) => n + r.additions, 0)} deletions={repos.reduce((n, r) => n + r.deletions, 0)} />
      </span>
      <span className="min-w-0 flex-1 truncate font-mono text-xs text-subtle" title={repos.map((r) => r.root).join('\n')}>
        {repos.map((r) => r.name).join(', ')}
      </span>
      <Button size="sm" variant="secondary" disabled={busy} onClick={onInclude} title={t('localReview.elsewhereHint')} data-testid="review-elsewhere-include">
        {t('localReview.elsewhereInclude')}
      </Button>
    </div>
  )
}

/**
 * The folder's other repos with changes the session was not traced to (`untouched`), with a button
 * to show them; once shown (`wholeFolder`), a line saying so and a button to go back.
 */
export function UntouchedBar({
  untouched,
  wholeFolder,
  busy,
  onShow,
  onHide
}: {
  untouched: readonly LocalReviewOther[]
  wholeFolder: boolean
  busy: boolean
  onShow: () => void
  onHide: () => void
}) {
  const { t, tn } = useI18n()
  const files = untouched.reduce((n, r) => n + r.files, 0)
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface px-5 py-2 text-sm" role="status" data-testid="review-untouched">
      <FolderGit2 className="size-4 shrink-0 text-muted" aria-hidden />
      {wholeFolder ? (
        <>
          <span className="min-w-0 flex-1 text-muted">{t('localReview.wholeFolder')}</span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={onHide} aria-label={t('localReview.wholeFolderHideLabel')} data-testid="review-untouched-hide">
            {t('localReview.wholeFolderHide')}
          </Button>
        </>
      ) : (
        <>
          <span className="text-muted">
            {tn('localReview.untouched', untouched.length)} · {tn('localReview.fileCount', files)} ·{' '}
            <Counts additions={untouched.reduce((n, r) => n + r.additions, 0)} deletions={untouched.reduce((n, r) => n + r.deletions, 0)} />
          </span>
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-subtle" title={untouched.map((r) => r.root).join('\n')}>
            {untouched.map((r) => r.name).join(', ')}
          </span>
          <Button size="sm" variant="secondary" disabled={busy} onClick={onShow} title={t('localReview.untouchedHint')} aria-label={t('localReview.untouchedShowLabel')} data-testid="review-untouched-show">
            {t('localReview.untouchedShow')}
          </Button>
        </>
      )}
    </div>
  )
}

function Review({ sessionId }: { sessionId: string }) {
  const { t, tn } = useI18n()
  const platform = usePlatform()
  const sendShortcut = shortcutLabel(SEND_SHORTCUT, platform)
  const [scope, setScope] = useState<LocalReviewScope>('branch')
  const savedShown = usePrefs().reviewFiles
  // Until the switch is used the saved default is only a wish: main shows a review a tool asked for whole.
  const [chosen, setChosen] = useState(false)
  // The window's own switch (off on open, never saved): every repo of the folder, not only the session's.
  const [wholeFolder, setWholeFolder] = useState(false)
  const setShown = (f: LocalReviewFiles) => {
    setChosen(true)
    if (f === 'session') setWholeFolder(false)
    setPrefs({ reviewFiles: f })
  }
  // The user's own message texts (Settings → Prompts), as the config last said.
  const snap = useConfig()
  useEffect(() => {
    void refreshConfig().catch(() => undefined)
    return window.hub.config.onChanged(() => void refreshConfig().catch(() => undefined))
  }, [])
  const prompts = snap ? appOptions(snap.config).prompts : undefined
  const lookGood = looksGoodMessage(prompts)
  const [reloads, setReloads] = useState(0)
  const reload = () => setReloads((n) => n + 1)
  const [result, setResult] = useState<LocalReviewLoad | null>(null)
  const [session, setSession] = useState<LocalReviewSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [comments, setCommentsState] = useState<ReviewComment[]>([])
  const [repoFilter, setRepoFilter] = useState(ALL)
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [composer, setComposer] = useState<Composer | null>(null)
  const [draft, setDraft] = useState('')
  const [confirming, setConfirming] = useState(false)
  // One send at a time; what went wrong with the last one (the comments stay).
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  // The revert waiting for the user's confirmation, one at a time, and why the last one failed.
  const [revert, setRevert] = useState<{ repo: LocalReviewRepo; file: LocalReviewFile; target: LocalRevertTarget } | null>(null)
  const [reverting, setReverting] = useState(false)
  const [revertError, setRevertError] = useState<string | null>(null)

  useEffect(() => {
    void window.hub.localReview.comments(sessionId).then(setCommentsState)
  }, [sessionId])

  useEffect(() => {
    let alive = true
    setLoading(true)
    void window.hub.localReview.load(sessionId, scope, wholeFolder ? 'repo' : savedShown, wholeFolder || chosen, wholeFolder).then(
      (r) => {
        if (!alive) return
        setResult(r)
        if (r.ok) setSession(r.session)
        setLoading(false)
      },
      (e: unknown) => {
        if (!alive) return
        setResult({ ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) })
        setLoading(false)
      }
    )
    return () => {
      alive = false
    }
  }, [sessionId, scope, savedShown, chosen, wholeFolder, reloads])

  // The session's state (closed, renamed) follows the main window's list.
  useEffect(
    () =>
      window.hub.sessions.onChanged((v) => {
        if (v.id !== sessionId) return
        const live = v.state === 'ready' || v.state === 'busy' || v.state === 'starting'
        setSession((s) => (s ? { ...s, label: v.label, agentName: v.agentName, blocker: v.readOnly ? 'readOnly' : live ? undefined : 'closed' } : s))
      }),
    [sessionId]
  )

  // The chat's name (a rename, the agent's title, what was first asked) is read again whenever the window comes to the front.
  useEffect(() => {
    const refresh = () => void window.hub.localReview.chatName(sessionId).then((name) => name && setSession((s) => (s && s.name !== name ? { ...s, name } : s)))
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [sessionId])

  useEffect(() => {
    document.title = session ? `${t('localReview.title')} · ${session.name}` : t('localReview.title')
  }, [session, t])

  const review: LocalReview | null = result?.ok ? result.review : null
  /** Changed files the session's agent did not edit, left out while `shown` is 'session'. */
  const hiddenFiles = result?.ok ? (result.hiddenFiles ?? 0) : 0
  const elsewhere = result?.ok ? (result.elsewhere ?? []) : []
  const untouched = result?.ok ? (result.untouched ?? []) : []
  const showUntouchedBar = result?.ok === true && (untouched.length > 0 || result.wholeFolder === true)
  const includeElsewhere = () => void window.hub.localReview.includeElsewhere(sessionId).then(reload)
  /** What the switch shows: what main actually loaded, else the saved default. */
  const shown: LocalReviewFiles = result?.ok && result.files ? result.files : wholeFolder ? 'repo' : savedShown
  const setComments = useCallback(
    (next: ReviewComment[]) => {
      setCommentsState(next)
      void window.hub.localReview.setComments(sessionId, next)
    },
    [sessionId]
  )

  const repos = review?.repos ?? []
  const visibleRepos = repoFilter === ALL ? repos : repos.filter((r) => r.root === repoFilter)
  const allFiles = useMemo(() => repos.flatMap((r) => r.files.map((f) => ({ repo: r, file: f, key: fileKey(r.root, f.path) }))), [repos])
  const current = allFiles.find((x) => x.key === selected) ?? null
  const counts = useMemo(() => commentCounts(comments), [comments])

  // Keep a selection: the first file once loaded, and again when the selected one goes away.
  useEffect(() => {
    if (!review) return
    if (repoFilter !== ALL && !repos.some((r) => r.root === repoFilter)) setRepoFilter(ALL)
    if (!selected || !allFiles.some((x) => x.key === selected)) setSelected(allFiles[0]?.key ?? null)
  }, [review, allFiles, selected, repoFilter, repos])

  const closeComposer = () => {
    setComposer(null)
    setDraft('')
  }

  const commitDraft = (): ReviewComment[] => {
    if (!composer || !current) return comments
    const existing = composer.editing ? comments.find((c) => c.id === composer.editing) : undefined
    const next = upsertComment(
      comments,
      existing
        ? { ...existing, text: draft }
        : { id: newCommentId(), repoRoot: current.repo.root, repoName: current.repo.name, path: current.file.path, side: composer.side, line: composer.line, text: draft, createdAt: Date.now() }
    )
    setComments(next)
    closeComposer()
    return next
  }

  /** What a revert that was refused or failed says; `changed` also reads the changes again. */
  const revertErrorText = (answer: Exclude<LocalRevertAnswer, { ok: true }>) => t(`localReview.revert.error.${answer.error}`, { detail: answer.detail ?? '' })

  const confirmRevert = () => {
    if (!revert || reverting || !review) return
    const { repo, file, target } = revert
    setReverting(true)
    void window.hub.localReview.revert(sessionId, { repoRoot: repo.root, path: file.path, scope: review.scope, target, digest: file.digest ?? '' }).then(
      (answer) => {
        setReverting(false)
        setRevert(null)
        document.getSelection()?.removeAllRanges()
        setRevertError(answer.ok ? null : revertErrorText(answer))
        if (answer.ok || answer.error === 'changed') reload()
      },
      (e: unknown) => {
        setReverting(false)
        setRevert(null)
        setRevertError(t('localReview.revert.error.failed', { detail: errorText(e) }))
      }
    )
  }

  const blocker = session?.blocker
  // Delivered or queued: the comments are the session's now. Dropped or failed: they stay, with the reason.
  const deliver = (text: string) => {
    if (sending) return
    setSending(true)
    setSendError(null)
    void window.hub.localReview.send(sessionId, text).then(
      (delivery) => {
        const outcome = sendOutcome(delivery)
        if (outcome.done) {
          setComments([])
          window.close()
          return
        }
        setSendError(t(outcome.message))
        setSending(false)
      },
      (e: unknown) => {
        setSendError(t('localReview.sendFailed', { message: errorText(e) }))
        setSending(false)
      }
    )
  }

  const sendAll = () => {
    if (blocker || sending) return
    const all = composer && draft.trim() ? commitDraft() : comments
    if (!all.length) return
    deliver(reviewMessage(all, prompts))
  }

  const looksGood = (tell: boolean) => {
    setConfirming(false)
    if (!tell || blocker) return window.close()
    deliver(lookGood)
  }

  const escape = reviewEscape({ composerOpen: Boolean(composer), dialogOpen: confirming || Boolean(revert), comments: comments.length })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, SEND_SHORTCUT, platform)) {
        e.preventDefault()
        sendAll()
      } else if (e.key === 'Escape' && escape === 'composer') {
        // An open comment box takes Esc first, wherever the focus is.
        e.preventDefault()
        closeComposer()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  // Then Esc closes the window, unless a dialog, a list or a field has it, or comments wait to be sent.
  useCloseOnEscape(() => window.close(), { enabled: escape === 'window' })

  const agent = session?.agentName ?? ''
  const files = allFiles.length
  const prs = repos.filter((r) => r.pullRequest).length

  // Nothing to review (no repo, no change, a failed read): no verdict to give, and the empty state has its own refresh.
  const hasChanges = repos.length > 0
  const bar = reviewHeaderActions({ comments: comments.length, writing: Boolean(composer && draft.trim()), hasChanges })
  const sendButton = (
    <Tooltip content={blocker ? t(`localReview.blocker.${blocker}`) : t('localReview.sendHint', { shortcut: sendShortcut })}>
      <Button size="sm" variant="primary" disabled={!!blocker || sending} onClick={sendAll} data-testid="review-send">
        {comments.length ? tn('localReview.send', comments.length, { agent }) : t('localReview.sendEmpty', { agent })}
      </Button>
    </Tooltip>
  )
  const looksGoodButton = (
    <Tooltip content={t('localReview.looksGoodHint')}>
      <Button size="sm" variant="primary" disabled={sending} onClick={() => setConfirming(true)} data-testid="review-looks-good">
        {t('localReview.looksGood')}
      </Button>
    </Tooltip>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* One labelled action: send the comments when there are some, else "Looks good"; the other waits in "More". */}
      <WindowHeader
        identity={t('localReview.title')}
        title={session?.name ?? t('localReview.reading')}
        context={session ? t('localReview.sessionHint', { agent: session.label, folder: session.cwd }) : undefined}
        testId="review-window-header"
        actions={
          bar.primary || bar.refresh ? (
            <>
              {bar.refresh && <RefreshButton size="sm" iconClassName="size-4" label={t('localReview.reload')} loading={loading} onRefresh={reload} />}
              {bar.primary === 'send' ? sendButton : bar.primary === 'looksGood' ? looksGoodButton : null}
            </>
          ) : undefined
        }
        menu={
          session || bar.looksGoodInMenu ? (
            <>
              {/* Brings the chat this review belongs to up: its own window when it has one, else the main window on it. */}
              {session && (
                <MenuItem icon={<MessageSquare />} onSelect={() => void window.hub.localReview.showSession(session.id)} testId="review-go-to-chat">
                  {t('localReview.goToChat')}
                </MenuItem>
              )}
              {bar.looksGoodInMenu && (
                <MenuItem icon={<Check />} disabled={sending} onSelect={() => setConfirming(true)} testId="review-looks-good-menu">
                  {t('localReview.looksGoodMenu')}
                </MenuItem>
              )}
            </>
          ) : undefined
        }
      >
        {/* The counts, once there is something to count; an empty review says why in its body. */}
        {hasChanges && (
          <span className="min-w-0 truncate text-sm text-muted" data-testid="review-summary">
            {[tn('localReview.repoCount', repos.length), tn('localReview.prCount', prs), tn('localReview.fileCount', files), ...(hiddenFiles > 0 ? [tn('localReview.hiddenFiles', hiddenFiles)] : [])].join(' · ')} ·{' '}
            <Counts additions={sum(allFiles.map((x) => x.file), 'additions')} deletions={sum(allFiles.map((x) => x.file), 'deletions')} />
          </span>
        )}
      </WindowHeader>
      {(sendError || revertError) && (
        <div className="flex shrink-0 flex-col gap-0.5 border-b border-border bg-danger-soft px-5 py-1.5 text-sm text-danger">
          {sendError && (
            <p role="alert" data-testid="review-send-error">
              {sendError}
            </p>
          )}
          {revertError && (
            <p role="alert" data-testid="review-revert-error">
              {revertError}
            </p>
          )}
        </div>
      )}
      {elsewhere.length > 0 && <ElsewhereBar repos={elsewhere} busy={loading} onInclude={includeElsewhere} />}
      {showUntouchedBar && (
        <UntouchedBar untouched={untouched} wholeFolder={result?.ok === true && result.wholeFolder === true} busy={loading} onShow={() => setWholeFolder(true)} onHide={() => setWholeFolder(false)} />
      )}

      {!result ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-muted">
          <Spinner className="size-4" /> {t('localReview.reading')}
        </div>
      ) : !result.ok ? (
        <EmptyState
          title={result.reason === 'unknownSession' ? t('localReview.unknownSession') : t('localReview.failed', { detail: result.detail ?? '' })}
          action={<RefreshButton variant="button" size="md" iconClassName="size-4" label={t('localReview.reload')} loading={loading} onRefresh={reload} />}
        />
      ) : repos.length === 0 ? (
        result.review.scannedRepos === 0 ? (
          <EmptyState
            icon={<FolderGit2 className="size-6" aria-hidden />}
            title={t('localReview.noRepo')}
            description={t('localReview.noRepoBody', { folder: fileName(result.review.folder) })}
            action={<RefreshButton variant="button" size="md" iconClassName="size-4" label={t('localReview.reload')} loading={loading} onRefresh={reload} />}
          />
        ) : (
          <EmptyState
            icon={<FolderGit2 className="size-6" aria-hidden />}
            title={t('localReview.noChanges')}
            description={
              hiddenFiles > 0
                ? tn('localReview.noSessionFiles', hiddenFiles)
                : scope === 'uncommitted'
                  ? t('localReview.noChangesUncommitted')
                  : t('localReview.noChangesBranch')
            }
            action={
              hiddenFiles > 0 ? (
                <Button onClick={() => setShown('repo')}>{t('localReview.showRepo')}</Button>
              ) : scope === 'uncommitted' ? (
                <Button onClick={() => setScope('branch')}>{t('localReview.compareBase')}</Button>
              ) : (
                <RefreshButton variant="button" size="md" iconClassName="size-4" label={t('localReview.reload')} loading={loading} onRefresh={reload} />
              )
            }
          />
        )
      ) : (
        <>
          <RepoCards repos={repos} selected={repoFilter} onSelect={setRepoFilter} counts={comments} />
          <div className="flex min-h-0 flex-1">
            <aside className="flex w-72 shrink-0 flex-col border-r border-border">
              <div className="flex flex-col gap-2 border-b border-border p-2">
                {/* What the list holds: the session's files or the whole repo, and against what. */}
                <SegmentedControl<LocalReviewFiles>
                  label={t('localReview.shown')}
                  size="sm"
                  fill
                  value={shown}
                  onChange={setShown}
                  testId="review-files"
                  options={(['session', 'repo'] as const).map((f) => ({ value: f, label: t(`localReview.shown.${f}`), tooltip: t('localReview.shownHint'), testId: `review-files-${f}` }))}
                />
                <SegmentedControl<LocalReviewScope>
                  label={t('localReview.scope')}
                  size="sm"
                  fill
                  value={scope}
                  onChange={setScope}
                  testId="review-scope"
                  options={(['branch', 'uncommitted'] as const).map((sc) => ({ value: sc, label: t(`localReview.scope.${sc}`), tooltip: t('localReview.scopeHint'), testId: `review-scope-${sc}` }))}
                />
                {repos.length > 1 && (
                  <Select
                    aria-label={t('localReview.repos')}
                    value={repoFilter}
                    onChange={setRepoFilter}
                    options={[{ value: ALL, label: t('localReview.allRepos') }, ...repos.map((r) => ({ value: r.root, label: r.name }))]}
                    className="h-8 text-sm"
                  />
                )}
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2 left-2 size-4 text-subtle" aria-hidden />
                  <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('localReview.filter')} aria-label={t('localReview.filter')} className="pl-7 pr-7 text-sm" />
                  {filter && (
                    <button type="button" aria-label={t('localReview.filterClear')} onClick={() => setFilter('')} className="absolute top-2 right-2 text-subtle hover:text-text">
                      <X className="size-4" aria-hidden />
                    </button>
                  )}
                </div>
              </div>
              <nav aria-label={t('localReview.files')} className="min-h-0 flex-1 overflow-y-auto p-1">
                {visibleRepos.map((repo) => {
                  const shown = filterFiles(repo.files, filter)
                  if (!shown.length) return null
                  return (
                    <div key={repo.root} className="mb-2">
                      {repos.length > 1 && <div className="truncate px-2 py-1 text-xs font-semibold text-subtle">{repo.name}</div>}
                      <ul className="flex flex-col gap-0.5">
                        {shown.map((f) => {
                          const key = fileKey(repo.root, f.path)
                          const n = counts.get(key) ?? 0
                          return (
                            <li key={key}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelected(key)
                                  closeComposer()
                                }}
                                aria-current={key === selected ? 'true' : undefined}
                                title={f.oldPath ? `${f.path}\n${t('localReview.renamedFrom', { path: f.oldPath })}` : f.path}
                                className={cn('flex w-full flex-col rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-150 hover:bg-surface-hover', key === selected && 'bg-accent-soft hover:bg-accent-soft')}
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate font-medium">{fileName(f.path)}</span>
                                  {f.untracked && <Badge tone="success">{t('localReview.untracked')}</Badge>}
                                  {n > 0 && (
                                    <Badge tone="accent" className="ml-auto" title={tn('localReview.commentCount', n)}>
                                      {n}
                                    </Badge>
                                  )}
                                </span>
                                <span className="truncate text-xs text-subtle">{f.path}</span>
                                <span className="mt-0.5 text-xs">
                                  <Counts additions={f.additions} deletions={f.deletions} />
                                </span>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )
                })}
                {filter && visibleRepos.every((r) => filterFiles(r.files, filter).length === 0) && <p className="px-2 py-4 text-sm text-muted">{t('localReview.noMatch', { filter })}</p>}
              </nav>
              {comments.length > 0 && (
                <div className="max-h-56 shrink-0 overflow-y-auto border-t border-border p-2">
                  <div className="mb-1 px-1 text-xs font-semibold text-subtle">{t('localReview.toSend', { count: comments.length })}</div>
                  <ul className="flex flex-col gap-0.5">
                    {comments.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setRepoFilter(ALL)
                            setFilter('')
                            setSelected(fileKey(c.repoRoot, c.path))
                            setFocusId(c.id)
                          }}
                          className="w-full rounded-md px-2 py-1 text-left text-xs hover:bg-surface-hover"
                        >
                          <span className="block truncate font-mono text-subtle">
                            {c.repoName} · {c.path}:{c.line}
                          </span>
                          <span className="block truncate text-muted">{c.text}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </aside>
            <section className="min-w-0 flex-1 overflow-y-auto" aria-label={current?.file.path}>
              {current ? (
                <FilePane
                  sessionId={sessionId}
                  repo={current.repo}
                  file={current.file}
                  comments={comments.filter((c) => c.repoRoot === current.repo.root && c.path === current.file.path)}
                  composer={composer}
                  draft={draft}
                  onDraft={setDraft}
                  onOpenComposer={(c, text) => {
                    setComposer(c)
                    setDraft(text)
                  }}
                  onCloseComposer={closeComposer}
                  onCommit={() => void commitDraft()}
                  onRemove={(id) => setComments(removeComment(comments, id))}
                  sendShortcut={sendShortcut}
                  focusId={focusId}
                  onRevertFile={canRevertFile(result.review.scope, current.file) ? () => setRevert({ repo: current.repo, file: current.file, target: { kind: 'file' } }) : undefined}
                  onRevert={canRevertHunks(result.review.scope, current.file) ? (target) => setRevert({ repo: current.repo, file: current.file, target }) : undefined}
                />
              ) : (
                <EmptyState compact icon={<FileText className="size-5" aria-hidden />} title={t('localReview.pickFile')} />
              )}
            </section>
          </div>
        </>
      )}

      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('localReview.looksGoodTitle', { agent })}
        description={comments.length ? tn('localReview.looksGoodDrops', comments.length, { message: lookGood }) : t('localReview.looksGoodBody', { message: lookGood })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </Button>
            <Button onClick={() => looksGood(false)}>{t('localReview.closeWithoutSending')}</Button>
            <Button variant="primary" disabled={!!blocker} title={blocker ? t(`localReview.blocker.${blocker}`) : undefined} onClick={() => looksGood(true)}>
              {t('localReview.looksGoodSend')}
            </Button>
          </>
        }
      >
        {blocker && <p className="text-sm text-warning">{t(`localReview.blocker.${blocker}`)}</p>}
      </Dialog>

      <Dialog
        open={revert !== null}
        onOpenChange={(open) => {
          if (!open && !reverting) setRevert(null)
        }}
        title={
          !revert
            ? ''
            : revert.target.kind === 'file'
              ? t('localReview.revert.titleFile', { path: revert.file.path })
              : revert.target.kind === 'hunk'
                ? t('localReview.revert.titleHunk', { path: revert.file.path })
                : tn('localReview.revert.titleLines', revert.target.lines.length, { path: revert.file.path })
        }
        description={t('localReview.revert.body')}
        footer={
          <>
            <Button variant="ghost" disabled={reverting} onClick={() => setRevert(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" disabled={reverting} onClick={confirmRevert} data-testid="review-revert-confirm">
              {t('localReview.revert.confirm')}
            </Button>
          </>
        }
      >
        {revert?.target.kind === 'file' && revert.file.status === 'renamed' && revert.file.oldPath ? (
          <p className="text-sm text-muted">{t('localReview.revert.bodyRename', { path: revert.file.oldPath })}</p>
        ) : revert?.target.kind === 'file' && (revert.file.untracked || revert.file.status === 'added') ? (
          <p className="text-sm text-muted">{t('localReview.revert.bodyTrash')}</p>
        ) : null}
      </Dialog>
    </div>
  )
}

/** One card per repo: branch → base, its pull request, a note, its comments. A click narrows the file list to it. */
function RepoCards({ repos, selected, onSelect, counts }: { repos: LocalReviewRepo[]; selected: string; onSelect: (root: string) => void; counts: ReviewComment[] }) {
  const { t, tn } = useI18n()
  return (
    <div className="flex shrink-0 gap-2 overflow-x-auto border-b border-border px-5 py-2" role="list" aria-label={t('localReview.repos')}>
      {repos.map((r) => {
        const n = counts.filter((c) => c.repoRoot === r.root).length
        const active = selected === r.root
        return (
          <button
            key={r.root}
            type="button"
            role="listitem"
            title={[r.root, r.note ? t(`localReview.repoNote.${r.note}`) : ''].filter(Boolean).join('\n')}
            onClick={() => onSelect(active ? ALL : r.root)}
            aria-pressed={active}
            className={cn('flex min-w-52 max-w-80 shrink-0 flex-col rounded-lg border px-3 py-2 text-left text-sm transition-colors duration-150 hover:bg-surface-hover', active ? 'border-accent bg-accent-soft' : 'border-border bg-surface')}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <FolderGit2 className="size-3.5 shrink-0 text-subtle" aria-hidden />
              <span className="truncate font-semibold">{r.name}</span>
              <span className="ml-auto shrink-0 text-xs">
                <Counts additions={sum(r.files, 'additions')} deletions={sum(r.files, 'deletions')} />
              </span>
            </span>
            <span className="truncate font-mono text-xs text-muted">{branchLine(r, t('localReview.detached'))}</span>
            <span className="flex min-w-0 items-center gap-1.5 text-xs">
              {r.pullRequest ? (
                <span className="inline-flex items-center gap-1 text-text">
                  <GitPullRequest className="size-3" aria-hidden />#{r.pullRequest.number}
                </span>
              ) : r.note ? (
                <span className="truncate text-warning">{t(`localReview.repoNote.${r.note}`)}</span>
              ) : (
                <span className="text-subtle">{t('localReview.noPr')}</span>
              )}
              {n > 0 && <span className="ml-auto shrink-0 text-accent">{tn('localReview.commentCount', n)}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function FilePane({
  sessionId,
  repo,
  file,
  onRevertFile,
  ...diff
}: { sessionId: string; repo: LocalReviewRepo; file: LocalReviewFile; /** Reverts every uncommitted change to the file; absent: no button. */ onRevertFile?: () => void } & Omit<Parameters<typeof LocalDiff>[0], 'file'>) {
  const { t } = useI18n()
  const viewFile = async () => {
    const path = await window.hub.localReview.filePath(sessionId, repo.root, file.path)
    if (path) void window.hub.files.openWindow(path)
  }
  const openFile = () => void window.hub.localReview.openFile(sessionId, repo.root, file.path)
  const canOpen = file.status !== 'deleted'
  return (
    <div>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-bg px-4 py-2 text-sm">
        <span className="text-xs font-semibold text-subtle">{repo.name}</span>
        <span className="min-w-0 truncate font-mono font-medium" title={file.path}>
          {file.path}
        </span>
        <Badge>{t(`pr.files.status.${file.status}`)}</Badge>
        {file.oldPath && <span className="truncate text-xs text-subtle">{t('localReview.renamedFrom', { path: file.oldPath })}</span>}
        <span className="ml-auto flex items-center gap-1">
          {repo.webUrl && (
            <Button size="sm" variant="ghost" icon={<ExternalLink className="size-3.5" aria-hidden />} onClick={() => window.hub.openExternal(repo.webUrl!)}>
              {repo.pullRequest ? t('localReview.openPr', { number: repo.pullRequest.number }) : t('localReview.openOnGitHub')}
            </Button>
          )}
          {canOpen && (
            <Button size="sm" variant="ghost" icon={<FileText className="size-3.5" aria-hidden />} onClick={() => void viewFile()}>
              {t('localReview.viewFile')}
            </Button>
          )}
          {canOpen && (
            <Button size="sm" variant="ghost" icon={<AppWindow className="size-3.5" aria-hidden />} title={t('localReview.openFileHint')} onClick={openFile}>
              {t('localReview.openFile')}
            </Button>
          )}
          {onRevertFile && (
            <Button size="sm" variant="ghost" className="text-danger" icon={<Undo2 className="size-3.5" aria-hidden />} title={t('localReview.revert.fileHint')} onClick={onRevertFile} data-testid="review-revert-file">
              {t('localReview.revert.file')}
            </Button>
          )}
        </span>
      </header>
      {file.hunks.length === 0 ? (
        <EmptyState
          compact
          icon={<FileText className="size-5" aria-hidden />}
          title={file.note ? t(`localReview.fileNote.${file.note}`) : t('localReview.noDiff')}
          description={file.status === 'deleted' ? t('localReview.deleted') : t('localReview.noDiff')}
        />
      ) : (
        <LocalDiff file={file} {...diff} />
      )}
    </div>
  )
}

/** The local review window (`#review?session=…`): a session's local changes and the user's comments on them. */
export function LocalReviewWindow({ sessionId }: { sessionId: string }) {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div className="flex h-full min-h-0 flex-col bg-bg">
          <Review sessionId={sessionId} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  )
}
