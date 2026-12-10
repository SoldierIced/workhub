import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { appOptions, EMPTY_SESSION_GROUPS, groupOf, historyId, nextNeedingYou, notificationTitle, orderAgents, pickAgent, profileDefaultFolder, refreshMembers, sessionIdentity, setGroupCollapsed, stepSession, worktreeDefault, type EffectiveAgent, type GroupMember } from '@workhub/core'
import type { SessionView, WorkspaceFolder } from '@shared/api'
import { Kbd, TooltipProvider } from './components/atoms'
import { ToastProvider, useToast } from './components/molecules'
import { NewSessionDialog, Sidebar, Toolbar } from './components/organisms'
import { CommandPalette, type PaletteEntry } from './components/organisms/CommandPalette'
import { TopNav } from './components/organisms/TopNav'
import { dropOnSessionsTitle, isWorking, SessionList } from './components/organisms/SessionList'
import { RenameSessionDialog } from './components/organisms/RenameSessionDialog'
import { CloseSessionDialog } from './components/organisms/CloseSessionDialog'
import { closeAsks } from './lib/closeSession'
import { reopenInput, ReopenAgentMissing } from './lib/reopen'
import { UpdatePromptDialog } from './components/organisms/UpdatePromptDialog'
import { ResumeSheet } from './components/organisms/ResumeSheet'
import { ConfigLoadErrorBanner } from './components/organisms/ConfigLoadErrorBanner'
import { QuitPendingBanner } from './components/organisms/QuitPendingBanner'
import { DetachedSessionNotice } from './screens/sessions/DetachedSessionNotice'
import { useDetachedSessions } from './lib/windows'
import type { MenuCommand } from '@shared/windows-api'
import { currentConfig, refreshConfig, useConfig } from './configStore'
import { I18nProvider, useI18n } from './i18n/I18nProvider'
import { setComposerDraft } from './lib/drafts'
import { loadPromptOverrides } from './lib/promptText'
import { runIntent, type IntentDeps, type IntentOutcome } from './lib/links'
import { PrPromptOfferDialog, type PrPromptOffer } from './screens/pullRequests/PrPromptOfferDialog'
import { keyProviders } from './lib/tickets'
import type { SessionIntent } from '@shared/links-api'
import { usageGroups } from './lib/home'
import { MONITOR_SHORTCUT, NEW_SESSION_SHORTCUT, SESSIONS_ITEM, SIDEBAR_SHORTCUT, type Route } from './lib/nav'
import { barLayout, barNavItems, barPref, barScreens, menuRoute } from './lib/topNav'
import { usePlatform } from './lib/platform'
import { attentionDetail, NOTIFY_BODY, NOTIFY_OPTION } from './lib/attention'
import { readPrefs, rememberHealthTab, rememberTopNav, setPrefs, usePrefs } from './lib/prefs'
import { useAppearance } from './lib/appearance'
import { toggleMonitorPanel } from './lib/sessionMonitorFold'
import { historyLookupKeys, listSessions, lookUpHistory, memberOf, sessionLabel, sessionRows, sidebarSessionOrder, stoppedMember, summarize, updateGroups, useSessionRows } from './lib/sessionGroups'
import { requestAnswerFocus } from './lib/pendingFocus'
import { requestFind } from './lib/chatReveal'
import { actionSources, automationSources, flowMapSources, messageSources, pastSessionSources, planSources, pullRequestSources, runPaletteTarget, screenPageSources, screenSources, sessionSources, settingsSources, ticketSources, type PaletteDeps, type PaletteSource } from './lib/paletteSources'
import { usePaletteData } from './lib/usePaletteData'
import { matchesShortcut } from './lib/shortcuts'
import { useAccountUsage, useUsageAlerts } from './lib/usage'
import { usePrEventNotifications } from './lib/usePrEventNotifications'
import { useAiReviewNotices } from './lib/useAiReviewNotices'
import { useChatNotices } from './lib/useChatNotices'
import { useContinuity } from './lib/continuity'
import { useTraySync } from './lib/useTraySync'
import { useReadAloud } from './lib/readAloud'
import { AutomationsScreen } from './screens/AutomationsScreen'
import { SlackScreen } from './screens/SlackScreen'
import { UsageReportsScreen } from './screens/UsageReportsScreen'
import { HistoryScreen } from './screens/HistoryScreen'
import { HealthScreen } from './screens/HealthScreen'
import { requestFlowMap } from './lib/flowMapFocus'
import { FlowMapsScreen } from './screens/flowMaps/FlowMapsScreen'
import { PlanScreen } from './screens/plan/PlanScreen'
import { HomeScreen, type HomeScreenProps } from './screens/HomeScreen'
import { PullRequestsScreen } from './screens/PullRequestsScreen'
import { SessionsScreen } from './screens/SessionsScreen'
import { SubagentSheet } from './screens/sessions/SubagentView'
import { TicketsScreen } from './screens/TicketsScreen'
import { awaitingAnswer, getSessions, hydrateFromMain, onAttention, sessionSnapshot, setExternalViewing, setViewing, startStore, useSessions, type SessionData } from './store'
import { errorText } from './lib/errorText'
import { quickSessionPlan } from './lib/quickSession'
import { createQuickSessionGate } from './lib/quickSessionGate'
import { abbreviateFolder } from './lib/sessionHeader'
import { startPromptQueue, submitPrompt } from './promptQueue'

/** Applies the appearance preferences to <html> and tells the main process (native chrome). */
function useTheme(): 'light' | 'dark' {
  return useAppearance()
}

/** Screens kept mounted (hidden) after their first visit; the others remount, which also re-reads their data. */
const KEPT_ROUTES: ReadonlySet<Route> = new Set<Route>(['history', 'pullRequests'])
const SCREEN_PANE = 'h-full animate-fade-in [scrollbar-gutter:stable] overflow-y-auto'

function Shell() {
  const { t, tn, locale } = useI18n()
  const toast = useToast()
  const platform = usePlatform()
  const theme = useTheme()
  const snap = useConfig()
  // The rows, not every session: the shell (sidebar, toolbar, screens) skips the flushes of a streaming reply.
  const sessions = useSessionRows()
  const accountUsage = useAccountUsage()
  const [route, setRoute] = useState<Route>('home')
  // History and Pull requests stay mounted once visited: filters, selection and loaded lists survive a trip elsewhere.
  const [visited, setVisited] = useState<ReadonlySet<Route>>(() => new Set())
  useEffect(() => {
    if (KEPT_ROUTES.has(route)) setVisited((prev) => (prev.has(route) ? prev : new Set(prev).add(route)))
  }, [route])
  const kept = KEPT_ROUTES.has(route) && !visited.has(route) ? [...visited, route] : [...visited]
  const [selectedSession, setSelectedSession] = useState<string | null>(null)
  // A new object per request, so asking for the same PR again focuses it again.
  const [prFocus, setPrFocus] = useState<{ url: string } | null>(null)
  // Usage and reports asked History to show one session (a new object each time, so the same one shows again).
  const [historyFocus, setHistoryFocus] = useState<{ query: string } | null>(null)
  // The agents of the profile they were read for: another profile's list never shows (or starts) here.
  const [agentList, setAgentList] = useState<{ profileId: string | null; list: EffectiveAgent[] } | null>(null)
  const [dialog, setDialog] = useState<{ open: boolean; cwd?: string; agentKey?: string; groupId?: string }>({ open: false })
  const [renaming, setRenaming] = useState<SessionView | null>(null)
  const [resumeFolder, setResumeFolder] = useState<string | null>(null)
  const [closing, setClosing] = useState<SessionData | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  // Sessions shown in windows of their own: the main window shows a placeholder for them.
  const detached = useDetachedSessions()

  useEffect(() => {
    startStore()
    // A reloaded window (after a crash, or "Reload window") gets its chats back from main.
    void hydrateFromMain()
    // Listening now: main reopens the sessions of the last run, whose resumed chats replay here.
    window.hub.sessions.ready()
    startPromptQueue()
    void refreshConfig()
    // Main moves a session's group place to its real id by itself; the stale copy must not be saved back.
    return window.hub.config.onChanged(() => void refreshConfig())
  }, [])

  const profiles = snap?.config.profiles ?? []
  const activeProfileId = snap?.config.activeProfileId ?? null
  const profile = profiles.find((p) => p.id === activeProfileId)
  const layout = usePrefs()
  // The top bar as this profile arranged it (prefs.topNav), and the keys that follow its order.
  const barKey = activeProfileId ?? ''
  const barDefault = useMemo(() => barScreens(profile?.modules), [profile?.modules])
  const storedBar = layout.topNav[barKey]
  const bar = useMemo(() => barLayout(storedBar, barDefault), [storedBar, barDefault])
  const nav = useMemo(() => barNavItems(bar), [bar])
  const reachable = nav.reachable
  const [customizing, setCustomizing] = useState(false)
  const arrangeBar = useCallback(
    (rows: Route[], off: ReadonlySet<Route>) => rememberTopNav(barKey, barPref(rows, off, readPrefs().topNav[barKey], barDefault)),
    [barKey, barDefault]
  )

  // In the profile's order, so the quick picker and New session agree on which agent comes first.
  const agents = useMemo(() => (agentList && agentList.profileId === activeProfileId ? orderAgents(profile?.preferredAgents, agentList.list) : []), [agentList, activeProfileId, profile?.preferredAgents])
  useEffect(() => {
    if (!snap) return
    // Replies can arrive out of order (A then B switched quickly): only the current request's reply applies.
    let alive = true
    window.hub.config.effectiveAgents(activeProfileId).then(
      (list) => alive && setAgentList({ profileId: activeProfileId, list }),
      () => alive && setAgentList({ profileId: activeProfileId, list: [] })
    )
    return () => {
      alive = false
    }
  }, [snap, activeProfileId])

  // The sidebar's folder browser: the profile's folders and the folders inside them, read again when they change.
  const [workspaces, setWorkspaces] = useState<WorkspaceFolder[]>([])
  const folderKey = JSON.stringify([profile?.folders ?? [], profile?.folderOptions ?? {}])
  useEffect(() => {
    let alive = true
    void window.hub.profileFolders(activeProfileId).then((list) => alive && setWorkspaces(list), () => alive && setWorkspaces([]))
    return () => {
      alive = false
    }
  }, [activeProfileId, folderKey])
  const projectFolders = useMemo(() => workspaces.map((w) => w.path), [workspaces])

  // A module turned off in the active profile takes its screen with it.
  useEffect(() => {
    if (snap && !reachable.some((i) => i.route === route)) setRoute('home')
  }, [snap, reachable, route])

  // A session in its own window is not mounted here too: one terminal per session, one size.
  const docked = useMemo(() => sessions.filter((s) => !detached.has(s.view.id)), [sessions, detached])

  const groups = snap?.config.sessionGroups ?? EMPTY_SESSION_GROUPS
  const listed = useMemo(() => listSessions(sessions), [sessions])
  const liveKeys = useMemo(() => listed.map((s) => s.key), [listed])
  // Sessions that need the user (ready to review, waiting for an answer, failed): the top bar's count.
  const sessionsNeedYou = useMemo(() => summarize(listed.map((l) => l.data)).count, [listed])
  // Latest values for callbacks that outlive a render (notifications, opening a session).
  const latest = useRef({ groups, snap, t, tn, liveKeys })
  latest.current = { groups, snap, t, tn, liveKeys }
  usePrEventNotifications(() => latest.current)
  useChatNotices()
  useAiReviewNotices()
  // An automation moved a session's sidebar place in the stored config.
  useEffect(() => window.hub.automations.onConfigChanged(() => void refreshConfig()), [])

  const openSession = useCallback((id: string) => {
    setSelectedSession(id)
    setRoute('sessions')
    // Opening a session from anywhere (Home, a ticket, a notification) shows it: its group unfolds.
    const view = getSessions()[id]?.view
    const group = view && groupOf(latest.current.groups, sessionIdentity(view))
    if (group?.collapsed) void updateGroups((g) => setGroupCollapsed(g, group.id, false), latest.current.liveKeys)
  }, [])
  // A session the user picks (⌘K, Home, Plan, Slack, Automations, a ticket, a notification) opens ready for a
  // prompt: a stopped one starts again, as a click on its sidebar row does.
  const reopenRef = useRef<(member: GroupMember) => Promise<void>>(async () => {})
  const goToSession = useCallback(
    (id: string) => {
      const member = stoppedMember(getSessions()[id], latest.current.groups)
      if (member) void reopenRef.current(member)
      else openSession(id)
    },
    [openSession]
  )
  // Usage-limit offers, and following a session main moved to another account by itself.
  useContinuity(openSession, selectedSession)

  // Session windows: "Move to Main Window" selects the session here; a focused one counts as seen;
  // a new one starts from the chat this window holds.
  useEffect(() => window.hub.windows.onShowSession(openSession), [openSession])
  // Docked back: the chat followed the session's events meanwhile, but main's journal is the whole of it.
  useEffect(() => window.hub.windows.onShowSession((id) => void hydrateFromMain(id)), [])
  useEffect(() => window.hub.windows.onFocusedSession(setExternalViewing), [])
  useEffect(() => window.hub.windows.onSnapshotRequest((requestId, id) => window.hub.windows.replySnapshot(requestId, sessionSnapshot(id))), [])

  // A session counts as seen only while its screen is up (and the window focused: the store tracks that).
  useEffect(() => {
    const viewing = route === 'sessions' ? selectedSession : null
    setViewing(viewing)
    // A replaced automation session on screen is never closed under the user.
    window.hub.automations.setViewing(viewing)
  }, [route, selectedSession])

  // Sessions that need a look get an OS notification, named after their group when they have one.
  useEffect(
    () =>
      onAttention((id, kind) => {
        const { groups: stored, snap: config, t: tr } = latest.current
        const options = appOptions(config?.config ?? { options: undefined })
        // The store's own copy: the rows the shell renders may hold an older chat.
        const data = getSessions()[id]
        // An AI reviewer's turns are reported by the review itself (Review panel and its notices).
        if (!data || data.view.readOnly || !options[NOTIFY_OPTION[kind]]) return
        const group = groupOf(stored, sessionIdentity(data.view))
        // The kind, then what the agent said (or asks, or failed with), so the notification says what happened.
        const detail = attentionDetail(data.items, kind)
        window.hub.notifications.show({ title: notificationTitle(sessionLabel(data), group?.name), body: detail ? `${tr(NOTIFY_BODY[kind])}: ${detail}` : tr(NOTIFY_BODY[kind]), sessionId: id, kind })
      }),
    []
  )
  // Usage alerts (Settings → Usage): a click opens Home, where "Usage by agent" is.
  const showScreen = useCallback((r: Route) => setRoute(r), [])
  useUsageAlerts(useCallback(() => showScreen('home'), [showScreen]))
  // Slack notices have no session: their click opens the Slack screen.
  useEffect(() => window.hub.notifications.onOpen((id) => (id ? goToSession(id) : showScreen('slack'))), [goToSession, showScreen])

  // Members remember their title, agent and folder so they can be listed (and reopened) once closed.
  useEffect(() => {
    if (!snap || snap.loadError) return
    const live = listed.map(memberOf)
    if (refreshMembers(groups, live) !== groups) void updateGroups((g) => refreshMembers(g, live), liveKeys)
  }, [snap, groups, listed, liveKeys])
  // Members saved without their name or account, and reopened sessions known only by their folder,
  // are looked up once in the session history (the agent's title, its first prompt, its account).
  const historyAsked = useRef(new Set<string>())
  const [pastTitles, setPastTitles] = useState<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    if (!snap || snap.loadError) return
    const keys = historyLookupKeys(groups, listed, historyAsked.current)
    if (!keys.length) return
    for (const k of keys) historyAsked.current.add(k)
    void lookUpHistory(keys, liveKeys).then(
      (found) => found.size && setPastTitles((prev) => new Map([...prev, ...found])),
      () => undefined
    )
  }, [snap, groups, listed, liveKeys])
  const openPullRequest = useCallback((url?: string) => {
    setPrFocus(url ? { url } : null)
    showScreen('pullRequests')
  }, [showScreen])
  // A pull request window asked to show its PR here.
  // The PR may belong to another profile than the one the main window shows: switch to it first.
  useEffect(
    () =>
      window.hub.codeHost.onFocus((url, profileId) => {
        void (async () => {
          if (profileId && profileId !== activeProfileId && profiles.some((p) => p.id === profileId)) {
            const r = await window.hub.config.setActiveProfile(profileId)
            if (r.ok) await refreshConfig()
          }
          openPullRequest(url)
        })()
      }),
    [openPullRequest, activeProfileId, profiles]
  )
  // A ticket window asked to show one of the sessions.
  useEffect(() => window.hub.tickets.onOpenSession(goToSession), [goToSession])
  // Settings opens in a window of its own, which can stay open beside this one. Old tab ids
  // ('trackers', 'accounts', 'profiles'…) open the section that now holds them (the window maps them);
  // `section#anchor` (the menu bar's `general#updates`) also points at one group of it.
  const openSettings = useCallback((tab?: string, row?: string) => (row ? window.hub.settings.open(tab, row) : window.hub.settings.open(tab)), [])
  // Every way to Settings (sidebar, ⌘,, the menu bar icon, links to a tab) opens the Settings window.
  const navigate = useCallback(
    (r: Route, tab?: string) => {
      if (r === 'settings') return openSettings(tab)
      if (r === 'sessions') setSelectedSession(null)
      showScreen(r)
    },
    [openSettings, showScreen]
  )
  // A meeting reminder without a call link was clicked: show Plan.
  useEffect(() => window.hub.plan.onFocus(() => navigate('plan')), [navigate])
  // The full dialog: pick the agent, account and folder (the toolbar's arrow, a sidebar folder row).
  const newSession = useCallback((cwd?: string | null, agentKey?: string) => setDialog({ open: true, cwd: cwd ?? undefined, agentKey }), [])
  // "New session" (toolbar button, ⌘T, the menus): the profile's preferred agent in its default
  // folder, without asking. The dialog opens instead when that cannot start (no agent, not installed, an error).
  const [home, setHome] = useState<string | undefined>()
  useEffect(() => void window.hub.getDefaultCwd().then(setHome, () => undefined), [])
  const quickPlan = quickSessionPlan(profile, agents, home)
  const quick = useRef({ profile, agents, home, activeProfileId })
  quick.current = { profile, agents, home, activeProfileId }
  // ⌘T reaches us as the native menu accelerator and as a key event; one burst starts one session.
  const quickGate = useRef(createQuickSessionGate())
  const quickSession = useCallback(
    async (agentKey?: string) => {
      const { profile: p, agents: list, home: h, activeProfileId: profileId } = quick.current
      const plan = quickSessionPlan(p, list, h, agentKey)
      const agent = list.find((a) => a.key === plan?.agentKey)
      const installed = agent ? await window.hub.agents.availability(profileId ?? null).then((m) => m[agent.agent.id] !== false && m[agent.agent.id] !== 'unsupported', () => true) : false
      if (!plan || !installed) return newSession(null, agentKey)
      try {
        // The profile (or the folder) may start sessions in a worktree; a folder outside a repository starts as is.
        const worktree = worktreeDefault(p, plan.cwd, h) ? { worktree: { optional: true } } : {}
        const view = await window.hub.sessions.start({ profileId, agentKey: plan.agentKey, cwd: plan.cwd, cols: 100, rows: 30, ...worktree })
        openSession(view.id)
      } catch (e) {
        toast(errorText(e), 'danger')
        newSession(plan.cwd, plan.agentKey)
      }
    },
    [newSession, openSession, toast]
  )
  // The menu bar / notification area icon: it lists the sessions and opens screens and starts a new session.
  useTraySync({ sessions, groups, locale, navigate, newSession: () => void quickSession() })

  // The application menu (main sends its commands to the window they act on).
  const menuState = useRef({ route, selectedSession, reachable, groups, listed })
  menuState.current = { route, selectedSession, reachable, groups, listed }
  useEffect(
    () =>
      window.hub.menu.onCommand((command: MenuCommand) => {
        const { route: now, selectedSession: selected, reachable: items, groups: stored, listed: open } = menuState.current
        const current = now === 'sessions' ? getSessions()[selected ?? ''] : undefined
        const viewing = now === 'sessions' ? selected : null
        switch (command.kind) {
          case 'stepSession': {
            const id = stepSession(sidebarSessionOrder(stored, open).map((d) => d.view.id), viewing, command.step)
            if (id) openSession(id)
            return
          }
          case 'nextNeedsYou': {
            const order = sidebarSessionOrder(stored, open).map((d) => ({ id: d.view.id, attention: { state: d.view.state, unseen: d.unseen, awaitingAnswer: awaitingAnswer(d) } }))
            const id = nextNeedingYou(order, viewing)
            if (id) openSession(id)
            else toast(latest.current.t('keyboard.noneNeedsYou'))
            return
          }
          case 'answerRequest':
            if (current) requestAnswerFocus(current.view.id)
            return
          case 'findInChat':
            if (current) requestFind(current.view.id)
            return
          case 'commandPalette':
            setPaletteOpen(true)
            return
          case 'navigate': {
            // A plain route, or `bar:<digit>` (the View menu's ⌘2-⌘9): the screen in that place of this profile's bar.
            const target = menuRoute(command.route, items)
            if (target) navigate(target)
            return
          }
          case 'newSession':
            if (!command.agentKey && !quickGate.current()) return
            return void quickSession(command.agentKey)
          case 'closeSession':
            if (current) {
              if (closeAsks(current.view, isWorking(current), currentConfig()?.config.profiles ?? [])) setClosing(current)
              else void window.hub.sessions.close(current.view.id)
            }
            return
          case 'openInWindow':
            if (current && current.view.state !== 'stopped') window.hub.windows.openSession(current.view.id)
            return
          case 'showMode':
            if (current?.view.modes.includes(command.mode)) void window.hub.sessions.setMode(current.view.id, command.mode).catch(() => undefined)
            return
        }
      }),
    [navigate, quickSession, openSession, toast]
  )

  // ⌘K: the screens (Home, the bar's in its order, then the switched-off ones), the sessions in sidebar order,
  // then actions and Settings; once typing, also the tabs of Health and Plan, every Settings row, the messages
  // of the open sessions and what the screens hold (lib/paletteSources.ts). Read when it opens, not per key.
  const paletteRoutes = useMemo(() => new Set<Route>(reachable.map((i) => i.route)), [reachable])
  const paletteData = usePaletteData(paletteOpen, profile, profiles, paletteRoutes, home)
  const paletteDeps = useMemo(
    (): PaletteDeps => ({
      navigate,
      goToSession,
      openSettings,
      openPullRequest,
      openTicket: (profileId, key) => void window.hub.tickets.openWindow(profileId, key),
      showInHistory: (query) => {
        setHistoryFocus({ query })
        showScreen('history')
      },
      showHealthTab: (tab) => activeProfileId && rememberHealthTab(activeProfileId, tab),
      newSession: () => void quickSession(),
      customizeBar: () => setCustomizing(true)
    }),
    [navigate, goToSession, openSettings, openPullRequest, showScreen, activeProfileId, quickSession]
  )
  const paletteItems = useMemo((): PaletteEntry[] => {
    if (!paletteOpen) return []
    const order = sidebarSessionOrder(groups, listed)
    // The chats as the store holds them now (the rows the shell renders skip a streaming reply's flushes).
    const chats = order.map((d) => getSessions()[d.view.id] ?? d)
    const openHistory = new Set(order.flatMap((d) => (d.view.agentSessionId ? [historyId({ agentId: d.view.agentId, agentSessionId: d.view.agentSessionId })] : [])))
    const sources: PaletteSource[] = [
      ...screenSources([nav.home, ...nav.shown, ...nav.hidden], t),
      ...sessionSources(order, t),
      ...actionSources(t, NEW_SESSION_SHORTCUT),
      ...settingsSources(t, profiles),
      ...screenPageSources(paletteRoutes, t),
      ...pullRequestSources(paletteData.pullRequests),
      ...(activeProfileId ? ticketSources(paletteData.tickets, activeProfileId) : []),
      ...flowMapSources(paletteData.flowMaps),
      ...planSources(paletteData.planner, t),
      ...automationSources(paletteData.automations, activeProfileId),
      ...pastSessionSources(paletteData.pastSessions, openHistory),
      ...messageSources(chats)
    ]
    return sources.map(({ target, shortcut, ...item }) => ({
      ...item,
      ...(shortcut ? { hint: <Kbd shortcut={shortcut} /> } : {}),
      run: (query: string) => runPaletteTarget(target, paletteDeps, query)
    }))
  }, [paletteOpen, groups, listed, nav, t, profiles, paletteRoutes, paletteData, activeProfileId, paletteDeps])

  // CmdOrCtrl shortcuts for every screen (Home ⌘1, the bar's screens ⌘2-⌘9 in its order, Sessions ⌘0, Settings ⌘,), plus CmdOrCtrl+T for a new session.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (matchesShortcut(e, NEW_SESSION_SHORTCUT, platform)) {
        e.preventDefault()
        if (quickGate.current()) void quickSession()
        return
      }
      if (matchesShortcut(e, SIDEBAR_SHORTCUT, platform)) {
        e.preventDefault()
        setPrefs({ sidebarHidden: !readPrefs().sidebarHidden })
        return
      }
      if (matchesShortcut(e, MONITOR_SHORTCUT, platform)) {
        e.preventDefault()
        // Same rule as the header's button: on a narrow window the panel folds by itself, so the
        // key opens it by hand there instead of saving it as hidden.
        toggleMonitorPanel()
        return
      }
      const item = reachable.find((i) => i.shortcut && matchesShortcut(e, i.shortcut, platform))
      if (item) {
        e.preventDefault()
        navigate(item.route)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [reachable, platform, navigate, quickSession])

  const reopenMember = async (member: GroupMember) => {
    try {
      const asked = await reopenInput(member, activeProfileId, (id) => window.hub.config.effectiveAgents(id))
      // The same single start per identity as a Slack wake: both at once open one session.
      const view = await window.hub.sessions.reopen(member.key, {
        ...asked,
        cols: 100,
        rows: 30,
        fallbackModel: readPrefs().models[member.agentKey],
        modeId: readPrefs().modes[member.agentKey]
      })
      openSession(view.id)
    } catch (e) {
      toast(e instanceof ReopenAgentMissing ? t('groups.reopenNoAgent', { agent: e.agent }) : t('groups.reopenFailed', { message: errorText(e) }), 'danger')
    }
  }
  reopenRef.current = reopenMember

  // Investigate with Claude: a new app-mode session in the repository's folder (the profile's first one when no
  // folder matches) with the draft in the composer, not sent.
  const investigate = async (draft: string, folder: string | undefined) => {
    const claude = pickAgent(profile, agents, 'claude')
    if (!claude) return toast(t('health.investigate.noAgent'), 'danger')
    try {
      const cwd = folder ?? profile?.folders?.[0] ?? (await window.hub.getDefaultCwd())
      const view = await window.hub.sessions.start({ profileId: activeProfileId, agentKey: claude.key, cwd, cols: 100, rows: 30, mode: 'app', fallbackModel: readPrefs().models[claude.key] })
      setComposerDraft(view.id, draft)
      openSession(view.id)
      toast(t('health.investigate.drafted'))
    } catch (e) {
      toast(t('health.investigate.failed', { message: errorText(e) }), 'danger')
    }
  }

  // A flow map window asked for a Claude session about its map.
  const investigateRef = useRef(investigate)
  investigateRef.current = investigate
  useEffect(() => window.hub.flowMaps.onAsk((draft, folder) => void investigateRef.current(draft, folder)), [])

  // A pull request or ticket window (or screen) asked for a session: open it, or start one with a drafted, unsent prompt.
  // "Fix CI" / "Address review comments" send theirs (the user clicked), asking first when a session would have to start.
  const linkDeps = useRef<Pick<IntentDeps, 'agents' | 'profile' | 'sessions' | 'locale'>>({ agents, profile, sessions, locale })
  linkDeps.current = { agents, profile, sessions, locale }
  const [prOffer, setPrOffer] = useState<PrPromptOffer | null>(null)
  const carryOut = useCallback(
    (intent: SessionIntent) => {
      const deps: IntentDeps = {
        ...linkDeps.current,
        checkouts: (profileId) => window.hub.links.checkouts(profileId),
        providers: async (profileId) => keyProviders(await window.hub.tickets.status(profileId)),
        defaultCwd: () => window.hub.getDefaultCwd(),
        model: (agentKey) => readPrefs().models[agentKey],
        start: (input) => window.hub.sessions.start(input),
        setDraft: setComposerDraft,
        send: (sessionId, text, state) => submitPrompt(sessionId, state, false, text) !== 'refused'
      }
      void loadPromptOverrides()
        .then((overrides) => runIntent({ ...deps, overrides }, intent))
        .then((outcome: IntentOutcome) => {
          const tr = latest.current.t
          if (outcome.kind === 'error') return toast(tr(outcome.message, outcome.params), 'danger')
          if (outcome.kind === 'offer') return setPrOffer(outcome)
          openSession(outcome.sessionId)
          if (outcome.kind === 'sent') return toast(outcome.started ? tr('prFeedback.startedSent', { folder: outcome.started.folder }) : tr('prFeedback.sent'))
          toast(outcome.kind === 'opened' ? tr('links.opened') : outcome.drafted ? tr('links.drafted') : tr('links.started', { folder: outcome.folder }))
        })
    },
    [openSession, toast]
  )
  useEffect(() => window.hub.links.onIntent(carryOut), [carryOut])

  const selectProfile = async (id: string) => {
    const r = await window.hub.config.setActiveProfile(id)
    if (r.ok) await refreshConfig()
  }

  return (
    <div className="flex h-full">
      {!layout.sidebarHidden && (
        <Sidebar
          route={route}
          sessionsItem={SESSIONS_ITEM}
          onNavigate={navigate}
          profiles={profiles}
          activeProfileId={activeProfileId}
          onSelectProfile={(id) => void selectProfile(id)}
          onManageProfiles={() => openSettings('profiles')}
          sessions={sessions.map((s) => s.view)}
          selectedSessionId={selectedSession}
          sessionList={
            <SessionList
              sessions={sessions}
              groups={groups}
              selectedId={selectedSession}
              active={route === 'sessions'}
              onSelect={openSession}
              onReopen={(m) => void reopenMember(m)}
              profiles={profiles}
              accounts={snap?.config.accounts}
              pastTitles={pastTitles}
              onOpenSlack={reachable.some((i) => i.route === 'slack') ? () => navigate('slack') : undefined}
              onRename={setRenaming}
              onOpenInWindow={(id) => window.hub.windows.openSession(id)}
              onNewSessionInGroup={(groupId) => setDialog({ open: true, groupId })}
            />
          }
          attentionCount={sessions.filter((s) => s.unseen).length}
          onDropOnSessions={(e) => dropOnSessionsTitle(e, liveKeys)}
          workspaces={workspaces}
          onNewSessionIn={(f) => (f ? newSession(f) : void quickSession())}
          onResumeIn={setResumeFolder}
          usage={usageGroups(sessions, accountUsage)}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col bg-bg">
        <Toolbar
          nav={
            <TopNav
              home={nav.home}
              items={nav.shown}
              hidden={nav.hidden}
              bar={bar}
              defaultOrder={barDefault}
              route={route}
              onNavigate={navigate}
              profileId={activeProfileId}
              sessionsNeedYou={sessionsNeedYou}
              onOpenPalette={() => setPaletteOpen(true)}
              customizing={customizing}
              onCustomizingChange={setCustomizing}
              onArrange={arrangeBar}
              onResetBar={() => rememberTopNav(barKey, null)}
            />
          }
          agents={agents}
          onNewSession={() => void quickSession()}
          onChooseSession={(key) => newSession(null, key)}
          newSessionHint={quickPlan ? t('toolbar.newSessionIn', { agent: quickPlan.agentLabel, folder: abbreviateFolder(quickPlan.cwd) }) : undefined}
          onOpenSettings={() => openSettings()}
          sidebarHidden={layout.sidebarHidden}
          onToggleSidebar={() => setPrefs({ sidebarHidden: !layout.sidebarHidden })}
        />
        <ConfigLoadErrorBanner snap={snap} />
        <QuitPendingBanner />
        <main className="relative min-h-0 flex-1">
          {/* Sessions stay mounted so terminals and chats survive a visit to another screen. */}
          <div className={route === 'sessions' ? 'relative h-full' : 'hidden'}>
            <SessionsScreen sessions={docked} selectedId={selectedSession} visible={route === 'sessions'} theme={theme} onNewSession={() => void quickSession()} />
            {selectedSession && detached.has(selectedSession) && <DetachedSessionNotice data={sessions.find((s) => s.view.id === selectedSession)} />}
          </div>
          {kept.map((r) => (
            <div key={r} className={r === route ? SCREEN_PANE : 'hidden'}>
              {r === 'history' ? (
                <HistoryScreen profileId={activeProfileId} profiles={profiles} onOpened={openSession} visible={route === 'history'} focus={historyFocus} />
              ) : (
                <PullRequestsScreen profile={profile} focus={prFocus} onOpenSettings={openSettings} visible={route === 'pullRequests'} />
              )}
            </div>
          ))}
          {route !== 'sessions' && route !== 'settings' && !KEPT_ROUTES.has(route) && (
            <div key={route} className={SCREEN_PANE}>
              {route === 'home' ? (
                <LiveHomeScreen
                  profile={profile}
                  usage={accountUsage}
                  onOpenSession={goToSession}
                  onOpenSettings={openSettings}
                  onOpenPullRequest={openPullRequest}
                  onNavigate={navigate}
                />
              ) : route === 'health' ? (
                <HealthScreen profile={profile} projectFolders={projectFolders} onOpenSettings={openSettings} onOpenFlowMap={(id) => (requestFlowMap(id), navigate('flowMaps'))} onInvestigate={investigate} />
              ) : route === 'plan' ? (
                <PlanScreen profile={profile} onOpenSession={goToSession} onOpenSettings={openSettings} />
              ) : route === 'flowMaps' ? (
                <FlowMapsScreen profile={profile} onOpenSettings={openSettings} onInvestigate={investigate} />
              ) : route === 'tickets' ? (
                <TicketsScreen profile={profile} sessions={sessions} onOpenSettings={openSettings} />
              ) : route === 'slack' ? (
                <SlackScreen profile={profile} sessions={sessions} onOpenSession={goToSession} onOpenSettings={openSettings} />
              ) : route === 'usage' ? (
                <UsageReportsScreen
                  profileId={activeProfileId}
                  profiles={profiles}
                  onShowInHistory={(id) => {
                    setHistoryFocus({ query: id })
                    showScreen('history')
                  }}
                  onOpenSettings={() => openSettings('profiles')}
                />
              ) : route === 'automations' ? (
                <AutomationsScreen profile={profile} profiles={profiles} agents={agents} onOpenSession={goToSession} />
              ) : null}
            </div>
          )}
        </main>
      </div>
      <NewSessionDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        profileId={activeProfileId}
        agents={agents}
        preferredAgents={profile?.preferredAgents}
        initialCwd={dialog.cwd ?? profileDefaultFolder(profile, home)}
        folders={workspaces}
        profiles={profiles}
        initialAgentKey={dialog.agentKey}
        groups={groups}
        initialGroupId={dialog.groupId}
        onStarted={openSession}
      />
      <SubagentSheet />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} items={paletteItems} />
      <ReadAloud options={appOptions(snap?.config ?? { options: undefined })} platform={platform} />
      <RenameSessionDialog session={renaming} onClose={() => setRenaming(null)} />
      <UpdatePromptDialog />
      <PrPromptOfferDialog
        offer={prOffer}
        onClose={() => setPrOffer(null)}
        onStart={(offer) => {
          setPrOffer(null)
          carryOut({ ...offer.intent, start: true })
        }}
      />
      <ResumeSheet folder={resumeFolder} profileId={activeProfileId} onClose={() => setResumeFolder(null)} onOpened={openSession} />
      {closing && <CloseSessionDialog session={closing} working={isWorking(closing)} onDone={() => setClosing(null)} onError={(message) => toast(message, 'danger')} />}
    </div>
  )
}

/** Reads finished replies aloud. It follows every session's chat, so it renders on its own, not with the shell. */
function ReadAloud({ options, platform }: { options: Parameters<typeof useReadAloud>[1]; platform: Parameters<typeof useReadAloud>[2] }) {
  useReadAloud(useSessions(), options, platform)
  return null
}

/** Home shows what each session waits for, read from its chat: it follows the sessions itself, while it is open. */
function LiveHomeScreen(props: Omit<HomeScreenProps, 'sessions'>) {
  const all = useSessions()
  const sessions = useMemo(() => sessionRows(all), [all])
  return <HomeScreen {...props} sessions={sessions} />
}

export function App() {
  return (
    <I18nProvider>
      <AppProviders>
        <Shell />
      </AppProviders>
    </I18nProvider>
  )
}

function AppProviders({ children }: { children: ReactNode }) {
  const { t } = useI18n()
  return (
    <TooltipProvider>
      <ToastProvider label={t('common.notifications')}>{children}</ToastProvider>
    </TooltipProvider>
  )
}
