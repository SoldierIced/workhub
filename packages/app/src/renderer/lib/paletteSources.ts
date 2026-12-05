/**
 * What the command palette lists, built from what the renderer already holds: the screens (and
 * Health's and Plan's tabs), the actions, Settings (sections and every row of its search index),
 * the open sessions and their messages, and what the screens loaded (pull requests, tickets, flow
 * maps, Plan items and milestones, automations, past sessions). Each result names its kind and says
 * what opening it does (`PaletteTarget`); `runPaletteTarget` carries that out through the same
 * seams the screens use. Pure: the shell gathers the data and passes the side effects in.
 */
import { Bot, Flag, GitPullRequest, History, ListTodo, MessageSquareText, Plus, Route as RouteIcon, Settings, SlidersHorizontal, SquareTerminal, Ticket as TicketIcon, UserRound, type LucideIcon } from 'lucide-react'
import { automationsForProfile, historyId, sessionIdentity, statusLevel, type AutomationDefinition, type PullRequestItem, type Ticket } from '@workhub/core'
import type { HistoryItem } from '@shared/api'
import type { FlowMapSummary } from '@shared/health-api'
import type { PlannerView } from '@shared/planner-api'
import { translate, type MessageKey, type Params } from '../i18n/translate'
import { HEALTH_TABS, type HealthTab } from './metricsPrefs'
import { INBOX_KIND_LABEL, INBOX_STATUS_LABEL, MILESTONE_STATUS_LABEL } from './planner'
import { requestFind, type FindSearch } from './chatReveal'
import { requestFlowMap } from './flowMapFocus'
import { requestAutomation } from './automationFocus'
import { matchedText, type PaletteItem } from './commandPalette'
import { folderName } from './home'
import { LEVEL_LABEL } from './attention'
import type { NavItem, Route } from './nav'
import { ROUTE_ICON, ROUTE_LABEL } from './routes'
import type { Shortcut } from './shortcuts'
import { sessionLabel } from './sessionGroups'
import { awaitingAnswer, type SessionData } from '../store'
import { profileEntries, SETTINGS_INDEX, settingRowId, hitKey, type SettingsIndexEntry } from '../screens/settings/settings-index'
import { SETTINGS_SECTIONS, sectionMeta, type SettingsSectionId } from '../screens/settings/sections'
import { requestPlanItem, requestPlanTab } from '../plannerStore'

/** What opening a result does. */
export type PaletteTarget =
  | { kind: 'route'; route: Route }
  | { kind: 'healthTab'; tab: HealthTab }
  | { kind: 'planTab'; tab: string }
  | { kind: 'session'; sessionId: string }
  /** A message: its session, shown with the find bar open on the text typed and this message's match current. */
  | { kind: 'message'; sessionId: string; identity: string; itemId: number; text: string }
  /** Settings on a section (`section` as `settings.open` takes it) and, with `row`, on that row (`settingRowId`). */
  | { kind: 'settings'; section: string; row?: string }
  | { kind: 'newSession' }
  | { kind: 'customizeBar' }
  | { kind: 'pullRequest'; url: string }
  | { kind: 'ticket'; profileId: string; key: string }
  | { kind: 'flowMap'; id: string; environmentId?: string }
  | { kind: 'planItem'; item: 'inbox' | 'milestone'; id: string }
  | { kind: 'automation'; id: string }
  /** A past session, shown in History (its search set to the session's id). */
  | { kind: 'pastSession'; query: string }

export interface PaletteSource extends PaletteItem {
  target: PaletteTarget
  icon?: LucideIcon
  /** The screen's key, shown at the right. */
  shortcut?: Shortcut
  /** Run once the palette has closed and given the focus back: what it opens takes the focus (a panel, the find bar). */
  afterClose?: boolean
}

type T = (key: MessageKey, params?: Params) => string

/** A text in both languages (what finds a screen in Spanish when the app is in English, and the other way round). */
const both = (key: MessageKey): string[] => [translate('en', key), translate('es', key)]

/** The plain words of a keyword list in both languages ("health, alerts, metrics" and "salud, alertas, métricas"). */
const keywords = (key: MessageKey): string[] => both(key).flatMap((list) => list.split(',').map((w) => w.trim()).filter(Boolean))

const SCREEN_KEYWORDS: Record<Route, MessageKey> = {
  home: 'palette.keywords.home',
  sessions: 'palette.keywords.sessions',
  pullRequests: 'palette.keywords.pullRequests',
  tickets: 'palette.keywords.tickets',
  slack: 'palette.keywords.slack',
  automations: 'palette.keywords.automations',
  history: 'palette.keywords.history',
  usage: 'palette.keywords.usage',
  flowMaps: 'palette.keywords.flowMaps',
  health: 'palette.keywords.health',
  plan: 'palette.keywords.plan',
  settings: 'palette.keywords.settings'
}

const SECTION_KEYWORDS: Record<SettingsSectionId, MessageKey> = {
  general: 'palette.keywords.settings.general',
  notifications: 'palette.keywords.settings.notifications',
  agents: 'palette.keywords.settings.agents',
  connections: 'palette.keywords.settings.connections',
  remote: 'palette.keywords.settings.remote',
  profiles: 'palette.keywords.settings.profiles',
  prompts: 'palette.keywords.settings.prompts',
  advanced: 'palette.keywords.settings.advanced'
}

/** The screens: their name in both languages, their id and their plain words find them. */
export function screenSources(items: readonly NavItem[], t: T): PaletteSource[] {
  return items.map((i) => ({
    id: `screen:${i.route}`,
    kind: 'screen',
    label: t(ROUTE_LABEL[i.route]),
    terms: [...both(ROUTE_LABEL[i.route]), i.route],
    keywords: keywords(SCREEN_KEYWORDS[i.route]),
    icon: ROUTE_ICON[i.route],
    ...(i.shortcut ? { shortcut: i.shortcut } : {}),
    target: { kind: 'route', route: i.route }
  }))
}

const HEALTH_TAB_LABEL: Record<HealthTab, MessageKey> = { environments: 'health.tab.environments', alerts: 'health.tab.alerts', metrics: 'health.tab.metrics', people: 'health.tab.people' }
const PLAN_TAB_LABEL: Record<string, MessageKey> = { today: 'plan.tab.today', inbox: 'planner.tab.inbox', tasks: 'planner.tab.tasks', milestones: 'planner.tab.milestones', people: 'plan.tab.people' }

/** The tabs of Health and Plan, once something is typed ("Health › Metrics"), when those screens are on. */
export function screenPageSources(routes: ReadonlySet<Route>, t: T): PaletteSource[] {
  const page = (route: Route, tab: string, label: MessageKey, target: PaletteTarget): PaletteSource => ({
    id: `page:${route}:${tab}`,
    kind: 'screen',
    label: t('palette.page', { screen: t(ROUTE_LABEL[route]), page: t(label) }),
    terms: [...both(label), ...both(ROUTE_LABEL[route])],
    searchOnly: true,
    icon: ROUTE_ICON[route],
    target
  })
  return [
    ...(routes.has('health') ? HEALTH_TABS.map((tab) => page('health', tab, HEALTH_TAB_LABEL[tab], { kind: 'healthTab', tab })) : []),
    ...(routes.has('plan') ? Object.entries(PLAN_TAB_LABEL).map(([tab, label]) => page('plan', tab, label, { kind: 'planTab', tab })) : [])
  ]
}

/** The actions: a new session, and arranging the top bar. */
export function actionSources(t: T, newSessionShortcut: Shortcut): PaletteSource[] {
  return [
    { id: 'action:newSession', kind: 'action', label: t('toolbar.newSession'), terms: both('toolbar.newSession'), keywords: keywords('palette.keywords.newSession'), icon: Plus, shortcut: newSessionShortcut, target: { kind: 'newSession' } },
    { id: 'action:customizeBar', kind: 'action', label: t('shell.customize'), terms: both('shell.customize'), keywords: keywords('palette.keywords.customizeBar'), icon: SlidersHorizontal, afterClose: true, target: { kind: 'customizeBar' } }
  ]
}

/** Where a row of Settings opens: its section, or the profile it belongs to. */
function rowSection(entry: SettingsIndexEntry): string {
  if (entry.profileId) return `profiles/${entry.profileId}`
  return entry.tab ? 'profiles' : entry.section
}

/**
 * Settings: its sections (listed while nothing is typed) and, once typing, every row of its search
 * index and every profile by its name; a row opens the Settings window on that row, marked.
 */
export function settingsSources(t: T, profiles: readonly { id: string; name: string }[]): PaletteSource[] {
  const sections = SETTINGS_SECTIONS.map((s): PaletteSource => ({
    id: `settings:${s.id}`,
    kind: 'setting',
    label: t('palette.settingsSection', { section: t(s.label) }),
    terms: [...both(s.label), s.id],
    keywords: keywords(SECTION_KEYWORDS[s.id]),
    boost: 5,
    icon: Settings,
    target: { kind: 'settings', section: s.id }
  }))
  const seen = new Set<string>()
  const rows = [...SETTINGS_INDEX, ...profileEntries(profiles)].flatMap((entry): PaletteSource[] => {
    const key = hitKey(entry)
    if (seen.has(key)) return []
    seen.add(key)
    const where = [t(sectionMeta(entry.section).label), entry.subgroup && entry.subgroup !== entry.label ? t(entry.subgroup) : ''].filter(Boolean).join(' · ')
    return [
      {
        id: `setting:${key}`,
        kind: 'setting',
        label: entry.text ?? t(entry.label),
        detail: where,
        terms: entry.text ? [] : both(entry.label),
        keywords: entry.hint ? both(entry.hint) : [],
        searchOnly: true,
        icon: Settings,
        target: { kind: 'settings', section: rowSection(entry), row: settingRowId(entry) }
      }
    ]
  })
  return [...sections, ...rows]
}

/** The open sessions in sidebar order: their title, folder, agent and state. */
export function sessionSources(order: readonly SessionData[], t: T): PaletteSource[] {
  return order.map((d) => {
    const level = statusLevel({ state: d.view.state, unseen: d.unseen, awaitingAnswer: awaitingAnswer(d) })
    const detail = [folderName(d.view.cwd), d.view.agentName, level ? t(LEVEL_LABEL[level]) : ''].filter(Boolean).join(' · ')
    return { id: `session:${d.view.id}`, kind: 'session', label: sessionLabel(d), detail, icon: SquareTerminal, target: { kind: 'session', sessionId: d.view.id } }
  })
}

/** The messages kept per session, newest first: enough to find a recent prompt without slowing the list. */
export const MESSAGES_PER_SESSION = 400

/**
 * The messages of the open sessions (the prompts sent, then the agent's answers), found by their
 * text; each row shows the line that matched and the session's name. Opening one shows the session
 * with its find bar on that text and that match current.
 */
export function messageSources(order: readonly SessionData[]): PaletteSource[] {
  const out: PaletteSource[] = []
  for (const d of order) {
    const name = sessionLabel(d)
    const identity = sessionIdentity(d.view)
    let kept = 0
    for (let i = d.items.length - 1; i >= 0 && kept < MESSAGES_PER_SESSION; i--) {
      const item = d.items[i]!
      if ((item.kind !== 'user' && item.kind !== 'agent') || !item.text.trim()) continue
      kept++
      out.push({
        id: `message:${d.view.id}:${item.id}`,
        kind: item.kind === 'user' ? 'prompt' : 'reply',
        label: name,
        detail: name,
        body: item.text,
        searchOnly: true,
        icon: item.kind === 'user' ? UserRound : MessageSquareText,
        afterClose: true,
        target: { kind: 'message', sessionId: d.view.id, identity, itemId: item.id, text: item.text }
      })
    }
  }
  return out
}

/** The profile's pull requests the Pull requests screen (or Home) last read: by number, title, repository, branch and author. */
export function pullRequestSources(items: readonly PullRequestItem[]): PaletteSource[] {
  const seen = new Set<string>()
  return items.flatMap(({ pr }): PaletteSource[] => {
    if (seen.has(pr.url)) return []
    seen.add(pr.url)
    return [
      {
        id: `pr:${pr.url}`,
        kind: 'pullRequest',
        label: pr.title,
        detail: [`${pr.repo} #${pr.number}`, pr.author].filter(Boolean).join(' · '),
        terms: [`#${pr.number}`, String(pr.number), pr.repo, `${pr.owner}/${pr.repo}`, pr.branch, pr.author].filter(Boolean),
        searchOnly: true,
        icon: GitPullRequest,
        target: { kind: 'pullRequest', url: pr.url }
      }
    ]
  })
}

/** The profile's tickets the Tickets screen (or Home) last read: by key and title. */
export function ticketSources(tickets: readonly Ticket[], profileId: string): PaletteSource[] {
  return tickets.map((ticket) => ({
    id: `ticket:${ticket.key}`,
    kind: 'ticket',
    label: ticket.title,
    detail: [ticket.key, ticket.status].filter(Boolean).join(' · '),
    terms: [ticket.key, ...(ticket.key.includes('-') ? [ticket.key.split('-').pop()!] : [])],
    searchOnly: true,
    icon: TicketIcon,
    target: { kind: 'ticket', profileId, key: ticket.key }
  }))
}

/** The stored flow maps: by name, id, group and description. */
export function flowMapSources(maps: readonly FlowMapSummary[]): PaletteSource[] {
  return maps
    .filter((m) => !m.error)
    .map((m) => ({
      id: `flowMap:${m.id}`,
      kind: 'flowMap',
      label: m.name,
      ...(m.group ? { detail: m.group } : {}),
      terms: [m.id],
      keywords: m.description ? [m.description] : [],
      searchOnly: true,
      icon: RouteIcon,
      target: { kind: 'flowMap', id: m.id, ...(m.environmentId ? { environmentId: m.environmentId } : {}) }
    }))
}

/** Plan's inbox items (not the discarded ones) and milestones: by title, area and ticket; a milestone by name. */
export function planSources(view: PlannerView | null, t: T): PaletteSource[] {
  if (!view) return []
  const items = view.inbox
    .filter((i) => i.status !== 'discarded')
    .map((i): PaletteSource => ({
      id: `plan:${i.id}`,
      kind: 'planItem',
      label: i.title,
      detail: [t(INBOX_KIND_LABEL[i.kind]), t(INBOX_STATUS_LABEL[i.status]), i.area ?? ''].filter(Boolean).join(' · '),
      terms: [...(i.ticket?.key ? [i.ticket.key] : [])],
      searchOnly: true,
      icon: ListTodo,
      target: { kind: 'planItem', item: 'inbox', id: i.id }
    }))
  const milestones = view.milestones.map((m): PaletteSource => ({
    id: `milestone:${m.milestone.id}`,
    kind: 'milestone',
    label: m.milestone.name,
    detail: [t(MILESTONE_STATUS_LABEL[m.status]), `${m.milestone.start} – ${m.milestone.end}`].join(' · '),
    searchOnly: true,
    icon: Flag,
    target: { kind: 'planItem', item: 'milestone', id: m.milestone.id }
  }))
  return [...items, ...milestones]
}

/** The automations of the profile (and those of every profile): by name and prompt. */
export function automationSources(definitions: readonly AutomationDefinition[], profileId: string | null | undefined): PaletteSource[] {
  return automationsForProfile(definitions, profileId, false).map((a) => ({
    id: `automation:${a.id}`,
    kind: 'automation',
    label: a.name,
    detail: folderName(a.folder),
    keywords: [a.prompt.slice(0, 200)],
    searchOnly: true,
    icon: Bot,
    target: { kind: 'automation', id: a.id }
  }))
}

/** Past sessions listed, newest first; more would slow the list for little. */
export const PAST_SESSIONS_MAX = 300

/** The profile's past sessions (History) that are not open now (`openHistoryIds`: their `historyId`): by title, first prompt, folder and branch. */
export function pastSessionSources(entries: readonly HistoryItem[], openHistoryIds: ReadonlySet<string>): PaletteSource[] {
  return [...entries]
    .filter((e) => !openHistoryIds.has(historyId(e)))
    .sort((a, b) => b.lastModified - a.lastModified)
    .slice(0, PAST_SESSIONS_MAX)
    .map((e) => ({
      id: `past:${e.agentId}:${e.agentSessionId}`,
      kind: 'pastSession',
      label: e.title || e.firstPrompt || e.agentSessionId,
      detail: [e.cwd ? folderName(e.cwd) : '', e.agentName].filter(Boolean).join(' · '),
      terms: e.gitBranch ? [e.gitBranch] : [],
      keywords: e.firstPrompt ? [e.firstPrompt.slice(0, 200)] : [],
      searchOnly: true,
      icon: History,
      target: { kind: 'pastSession', query: e.agentSessionId }
    }))
}

/** What carrying out a result needs from the shell; the rest goes through the screens' own request seams. */
export interface PaletteDeps {
  navigate: (route: Route) => void
  goToSession: (sessionId: string) => void
  openSettings: (section?: string, row?: string) => void
  openPullRequest: (url: string) => void
  openTicket: (profileId: string, key: string) => void
  showInHistory: (query: string) => void
  showHealthTab: (tab: HealthTab) => void
  newSession: () => void
  customizeBar: () => void
}

/**
 * Carries out a result: the route, the session, Settings on its row, the PR, ticket, map, Plan item
 * or automation opened (through `requestFlowMap`, `requestPlanItem`, `requestAutomation`, the
 * screens' own seams), a past session in History, or a message: its session with the find bar on
 * the part of the message the query matched, that match current.
 */
export function runPaletteTarget(target: PaletteTarget, deps: PaletteDeps, query: string): void {
  switch (target.kind) {
    case 'route':
      return deps.navigate(target.route)
    case 'healthTab':
      deps.showHealthTab(target.tab)
      return deps.navigate('health')
    case 'planTab':
      requestPlanTab(target.tab)
      return deps.navigate('plan')
    case 'session':
      return deps.goToSession(target.sessionId)
    case 'message': {
      const search: FindSearch = { query: matchedText(target.text, query), itemId: target.itemId, occurrence: 0, itemText: target.text }
      // First the request (a chat on screen takes it now, one still opening when it shows), then the session.
      requestFind(target.sessionId, search, target.identity)
      return deps.goToSession(target.sessionId)
    }
    case 'settings':
      return target.row ? deps.openSettings(target.section, target.row) : deps.openSettings(target.section)
    case 'newSession':
      return deps.newSession()
    case 'customizeBar':
      return deps.customizeBar()
    case 'pullRequest':
      return deps.openPullRequest(target.url)
    case 'ticket':
      return deps.openTicket(target.profileId, target.key)
    case 'flowMap':
      requestFlowMap(target.id, target.environmentId)
      return deps.navigate('flowMaps')
    case 'planItem':
      requestPlanItem(target.item, target.id)
      return deps.navigate('plan')
    case 'automation':
      requestAutomation(target.id)
      return deps.navigate('automations')
    case 'pastSession':
      return deps.showInHistory(target.query)
  }
}
