import { AppWindowMac } from 'lucide-react'
import { Dialog as RDialog } from 'radix-ui'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Button, Tooltip, TooltipProvider } from '../components/atoms'
import { ToastProvider, useCloseOnEscape, useToast, WindowHeader } from '../components/molecules'
import { CloseSessionDialog } from '../components/organisms/CloseSessionDialog'
import { isWorking } from '../components/organisms/SessionList'
import { currentConfig, refreshConfig } from '../configStore'
import { requestSessionClose } from '../lib/closeSession'
import { requestAnswerFocus } from '../lib/pendingFocus'
import { requestFind } from '../lib/chatReveal'
import { I18nProvider, useI18n } from '../i18n/I18nProvider'
import { useAppearance } from '../lib/appearance'
import { errorText } from '../lib/errorText'
import { folderName } from '../lib/home'
import { isEditable } from '../lib/composer-focus'
import { abbreviateFolder } from '../lib/sessionHeader'
import { closeSubagent } from '../lib/subagentView'
import { sessionTitle } from '../lib/windows'
import { sessionName } from '../lib/sessionGroups'
import { hydrateFromMain, pushTurnEnd, pushUser, seedTerminals, setViewing, startStore, useSession } from '../store'
import { startPromptQueue } from '../promptQueue'
import { SessionPane } from './SessionsScreen'
import { SubagentBody } from './sessions/SubagentView'

function WindowProviders({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Toasts>{children}</Toasts>
      </TooltipProvider>
    </I18nProvider>
  )
}

function Toasts({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  return <ToastProvider label={t('common.notifications')}>{children}</ToastProvider>
}

/** The root of a session window (`#session?id=…`): one session, no navigation. */
export function SessionWindowRoot({ sessionId }: { sessionId: string }) {
  return (
    <WindowProviders>
      <SessionWindow sessionId={sessionId} />
    </WindowProviders>
  )
}

/**
 * Whether Esc may close a session window (the session goes back to the main window): only once the
 * session shows, and never while the agent works, where Esc is the composer's "interrupt" and a
 * press that misses the composer must not close the window.
 */
export function sessionEscapeCloses({ shown, working }: { shown: boolean; working: boolean }): boolean {
  return shown && !working
}

/** A part of the bar that is not a drag handle: it takes the hover (its tooltip). */
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as CSSProperties

/** The window's title before a session names it: what the page was opened with (the app's name). */
const initialTitle = typeof document === 'undefined' ? '' : document.title

function SessionWindow({ sessionId }: { sessionId: string }) {
  const { t } = useI18n()
  const toast = useToast()
  const theme = useAppearance()
  const data = useSession(sessionId)
  const [loaded, setLoaded] = useState(false)
  const [closing, setClosing] = useState(false)
  const seen = useRef(false)
  const latest = useRef({ data, t, toast })
  latest.current = { data, t, toast }

  useEffect(() => {
    startStore()
    // Messages queued while the agent works go out from this window too.
    startPromptQueue()
    // The close dialog reads the profiles (whether a worktree is kept or removed on close).
    void refreshConfig().catch(() => undefined)
    const offConfig = window.hub.config.onChanged(() => void refreshConfig().catch(() => undefined))
    // The chat so far comes from main's journal; the terminals' output, which main does not keep,
    // from the main window. The live messages follow both (numbered, or held by main until the snapshot is in).
    void hydrateFromMain(sessionId)
    void window.hub.windows.snapshot(sessionId).then((snapshot) => {
      if (snapshot?.terminals) seedTerminals(sessionId, snapshot.terminals)
    })
    setViewing(sessionId)
    const offPrompted = window.hub.automations.onPrompted((id, text, seq) => id === sessionId && pushUser(id, text, undefined, seq))
    const offTurnEnded = window.hub.automations.onTurnEnded((id, stopReason, seq) => id === sessionId && pushTurnEnd(id, stopReason, seq))
    const offMenu = window.hub.menu.onCommand((command) => {
      // ⌘⇧W asks like the main window does: a working session, or a worktree to keep or remove.
      const current = latest.current.data
      if (command.kind === 'closeSession' && current) {
        void requestSessionClose(current.view, isWorking(current), {
          profiles: async () => (currentConfig() ?? (await refreshConfig())).config.profiles,
          ask: () => setClosing(true),
          close: () => window.hub.sessions.close(sessionId),
          fail: (e) => latest.current.toast(latest.current.t('sessions.closeFailed', { message: errorText(e) }), 'danger')
        })
      }
      if (command.kind === 'showMode') void window.hub.sessions.setMode(sessionId, command.mode).catch(() => undefined)
      if (command.kind === 'answerRequest') requestAnswerFocus(sessionId)
      if (command.kind === 'findInChat') requestFind(sessionId)
    })
    void window.hub.sessions.list().then(() => setLoaded(true))
    return () => {
      offPrompted()
      offTurnEnded()
      offMenu()
      offConfig()
    }
  }, [sessionId])

  useCloseOnEscape(() => window.close(), { enabled: sessionEscapeCloses({ shown: Boolean(data), working: Boolean(data && isWorking(data)) }) })

  if (data) seen.current = true
  // Closed here or anywhere else: the window has nothing left to show (main closes it as well).
  useEffect(() => {
    if (loaded && !data) {
      const timer = setTimeout(() => window.close(), seen.current ? 0 : 1500)
      return () => clearTimeout(timer)
    }
  }, [loaded, data])

  const title = data ? sessionTitle(data.view) : ''
  useEffect(() => {
    document.title = data ? `${title} · ${folderName(data.view.cwd)}` : initialTitle
  }, [title, data])

  if (!data) {
    return (
      <div className="flex h-full flex-col bg-bg">
        <WindowHeader title={initialTitle} />
        <p className="m-auto text-sm text-muted">{loaded ? t('window.sessionGone') : null}</p>
      </div>
    )
  }
  const v = data.view
  return (
    <div className="flex h-full flex-col bg-bg" data-testid="session-window">
      <SessionWindowBar title={sessionName(data)} folder={v.cwd} onDock={() => window.hub.windows.dock(v.id)} />
      <div className="flex min-h-0 flex-1 flex-col">
        <SessionPane data={data} visible theme={theme} inWindow />
      </div>
      {closing && <CloseSessionDialog session={data} working={isWorking(data)} onDone={() => setClosing(false)} onError={(message) => toast(message, 'danger')} />}
    </div>
  )
}

/**
 * The session window's bar: the session's name as the title (the one its sidebar row and its own bar show), the folder it works in after it
 * (shortened, the whole path in a tooltip), and one labelled action, "Move to main window".
 */
export function SessionWindowBar({ title, folder, onDock }: { title: string; folder: string; onDock: () => void }) {
  const { t } = useI18n()
  return (
    <WindowHeader
      title={title}
      testId="session-window-header"
      actions={
        <Tooltip content={t('window.moveToMainHint')}>
          <Button size="sm" variant="ghost" icon={<AppWindowMac className="size-3.5" aria-hidden />} data-testid="move-to-main" onClick={onDock}>
            {t('window.moveToMain')}
          </Button>
        </Tooltip>
      }
    >
      <Tooltip content={folder}>
        {/* Not a drag handle, or the bar would swallow the hover that shows the whole path. */}
        <span className="min-w-0 truncate font-mono text-xs text-subtle" style={NO_DRAG} data-testid="session-window-folder">
          {abbreviateFolder(folder)}
        </span>
      </Tooltip>
    </WindowHeader>
  )
}

/** The root of a sub-agent window (`#subagent?session=…&id=…`): its conversation, read live. */
export function SubagentWindowRoot({ sessionId, subagentId }: { sessionId: string; subagentId: string }) {
  return (
    <WindowProviders>
      <SubagentWindow sessionId={sessionId} subagentId={subagentId} />
    </WindowProviders>
  )
}

function SubagentWindow({ sessionId, subagentId }: { sessionId: string; subagentId: string }) {
  const { t } = useI18n()
  useAppearance()
  const [stack, setStack] = useState([subagentId])
  const current = stack[stack.length - 1]!
  useEffect(() => closeSubagent, [])
  return (
    <div className="flex h-full flex-col bg-bg">
      <WindowHeader title={t('subagent.label')} />
      {/* The conversation view is built for a dialog; here it is one that never closes but with the window. */}
      <RDialog.Root open modal={false} onOpenChange={(o) => !o && window.close()}>
        <RDialog.Content
          className="flex min-h-0 flex-1 flex-col focus-visible:outline-none"
          onEscapeKeyDown={(e) => {
            // The window is the dialog: Esc closes it, unless a field has it.
            e.preventDefault()
            if (!isEditable(document.activeElement)) window.close()
          }}
          onInteractOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <SubagentBody
            key={`${current}:${stack.length}`}
            sessionId={sessionId}
            subagentId={current}
            depth={stack.length}
            onBack={() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s))}
            onOpenNested={(id) => setStack((s) => [...s, id])}
            inWindow
          />
        </RDialog.Content>
      </RDialog.Root>
    </div>
  )
}
