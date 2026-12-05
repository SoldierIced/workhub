import { useSyncExternalStore } from 'react'
import type { ThemePreference } from '@shared/api'
import type { LanguagePreference } from '../i18n/translate'
import { funnelChartPref, parseFunnelChartPrefs, type FunnelChart } from './dashboardCharts'
import { cardChartPref, cardOrderPref, funnelTabPref, healthTabPref, parseCardChartPrefs, parseCardOrderPrefs, parseFunnelTabPrefs, parseHealthTabPrefs, type FunnelTab, type HealthTab, type MetricCardChart } from './metricsPrefs'

/**
 * Appearance and language preferences of this install. They are UI-only, so they live in the
 * renderer's localStorage (kept in the app's own userData folder), not in the shared config.
 */
export interface Prefs {
  theme: ThemePreference
  language: LanguagePreference
  /** The model last picked per agent key (`claude`, `claude:work`), used for the next session. */
  models: Record<string, string>
  /** The mode (Kiro or OpenCode agent, Codex preset) last picked per agent key, used for the next session. */
  modes: Record<string, string>
  /** Terminal color scheme by name (lib/terminalThemes); '' keeps Workhub's own colors. */
  terminalTheme: string
  /** Whether the whole app takes the terminal theme's colors (and its light or dark look). */
  themeApp: boolean
  /** Terminal font family; '' is the default monospace stack. */
  terminalFontFamily: string
  /** Terminal font size in px. */
  terminalFontSize: number
  /** Lines of scrollback each terminal keeps (xterm's own default is 1,000). */
  terminalScrollback: number
  /** Conversation (chat) text size in px. */
  chatFontSize: number
  /** Base text size of the whole app in px; every text style scales with it. */
  textSize: number
  /** Width of the session monitor panel in px. */
  monitorWidth: number
  /** Width of the left sidebar in px. */
  sidebarWidth: number
  /** Width of the service detail sheet of the Health board in px. */
  healthDetailWidth: number
  /** Width of a chat's live board panel (beside the chat) in px. */
  boardPanelWidth: number
  /** Monitor sections the user folded (section ids). */
  monitorCollapsed: string[]
  /** Whether the left sidebar is folded away (Workhub 1's sidebar toggle). */
  sidebarHidden: boolean
  /** Whether the session monitor panel is folded away (Workhub 1's Inspector toggle). */
  monitorHidden: boolean
  /** What Review changes shows: the files the session's agent edited, or every change in the repo. */
  reviewFiles: 'session' | 'repo'
  /** Folders starred in the sidebar (Workhub 1's Favorites), in the order they were added. */
  favoriteFolders: string[]
  /**
   * The profile folders whose section of the folders panel is unfolded. Sections start folded, as
   * "All folders" did, so a folder holding dozens of repositories does not push the list down.
   */
  expandedFolders: string[]
  /** Whether the part detail drawer of the Flow maps screen is folded. */
  flowMapDrawerCollapsed: boolean
  /** Flow maps starred in the list (map ids), shown as quick chips and under Favorites in the view menu. */
  favoriteFlowMaps: string[]
  /** Flow maps: only the starred maps are listed. */
  flowMapsFavoritesOnly: boolean
  /** Health services starred on the Environments board (`healthFavoriteKey`), shown first as large cards. */
  favoriteHealthServices: string[]
  /** Health board: only the starred services. */
  healthFavoritesOnly: boolean
  /** Metric alerts pinned on Health → Alerts (`pinnedAlertKey`), shown first as large cards. */
  pinnedMetricAlerts: string[]
  /** Health → Alerts: only the pinned alerts. */
  alertsPinnedOnly: boolean
  /** How Health → Alerts lays the alerts out: cards (the default) or the compact list. */
  alertsLayout: 'cards' | 'list'
  /** Health → Metrics: a card per metric with its chart, or the table. */
  metricsLayout: 'cards' | 'list'
  /** Health → Metrics: the view of the metrics file last chosen, per profile id (absent: all metrics). */
  metricsView: Record<string, string>
  /** Health → Metrics: the starred views (view ids), per profile id, shown as quick chips and under Favorites in the view menu. */
  favoriteMetricViews: Record<string, string[]>
  /** Health → Metrics: how each view's funnel is drawn (`funnelChartKey`: profile and view); Columns when absent. */
  metricsFunnelChart: Record<string, FunnelChart>
  /** Health → Metrics: the order of a view's metric cells (`metricsViewKey`: profile and view); the file's order when absent. */
  metricsCardOrder: Record<string, string[]>
  /** Health → Metrics: how each metric's small chart is drawn (`metricChartKey`); bars for a count and a line for a rate when absent. */
  metricsCardChart: Record<string, MetricCardChart>
  /** Health → Metrics: the funnel tab each view opens on (`metricsViewKey`); Daily totals when absent. */
  metricsFunnelTab: Record<string, FunnelTab>
  /** Health: the tab last looked at, per profile id; Environments when absent. */
  healthTab: Record<string, HealthTab>
  /** Automations screen: every profile's automations, not only the open profile's. */
  automationsShowAll: boolean
  /** Whether the menu bar panel's folded "Usage" (more than 3 accounts) is unfolded. */
  trayPopoverUsageExpanded: boolean
  /** The menu bar panel's "Recent" left open (true) or closed, per context (lib/trayPopover `recentExpanded`). */
  trayPopoverRecent: { busy?: boolean; quiet?: boolean }
  /**
   * Live boards: where the person moved graph boxes, per graph (`boardLayoutKey`), newest last. Only the
   * drawing on this computer changes; nothing goes back to the tool.
   */
  boardLayouts: Array<{ key: string; boxes: Record<string, { x: number; y: number }> }>
  /** Top bar: the routes shown, in the person's order, per profile id (absent: the default order). */
  topNav: Record<string, string[]>
  /** Home: the cards' order, the pinned ones and the hidden ones, per profile id (absent: the default layout). */
  homeCards: Record<string, HomeCardsLayout>
  /** Width of Plan's item sheet (Tasks, Milestones, People) in px. */
  planSheetWidth: number
  /** Width of Health → Metrics' metric sheet in px. */
  metricSheetWidth: number
  /** Usage: the tab last looked at, the report or the week. */
  usageTab: UsageTab
}

/** How a profile's Home lays its cards out. A card is never both pinned and hidden: pinned wins. */
export interface HomeCardsLayout {
  /** Card ids in the person's order; cards not listed follow in their default order. */
  order: string[]
  pinned: string[]
  hidden: string[]
}

export type UsageTab = 'report' | 'week'

/** How many graphs keep their moved boxes; the one moved longest ago is forgotten first. */
export const BOARD_LAYOUTS_MAX = 40

/** Ranges of the size preferences, as Workhub 1 offered them. */
export const SIZE_RANGES = { terminalFontSize: [10, 24], terminalScrollback: [1000, 100_000], chatFontSize: [11, 20], textSize: [11, 20], monitorWidth: [240, 560], sidebarWidth: [200, 420], healthDetailWidth: [380, 900], boardPanelWidth: [360, 3000], planSheetWidth: [380, 900], metricSheetWidth: [480, 900] } as const
/** The app's base text size (styles.css `--text-base`). */
export const BASE_TEXT_SIZE = 13

const KEY = 'workhub.prefs'
export const DEFAULT_PREFS: Prefs = {
  theme: 'system',
  language: 'system',
  models: {},
  modes: {},
  terminalTheme: '',
  themeApp: false,
  terminalFontFamily: '',
  terminalFontSize: 13,
  terminalScrollback: 10_000,
  chatFontSize: BASE_TEXT_SIZE,
  textSize: BASE_TEXT_SIZE,
  monitorWidth: 320,
  healthDetailWidth: 520,
  boardPanelWidth: 900,
  sidebarWidth: 256,
  monitorCollapsed: [],
  sidebarHidden: false,
  monitorHidden: false,
  reviewFiles: 'session',
  favoriteFolders: [],
  expandedFolders: [],
  flowMapDrawerCollapsed: false,
  favoriteFlowMaps: [],
  flowMapsFavoritesOnly: false,
  favoriteHealthServices: [],
  healthFavoritesOnly: false,
  pinnedMetricAlerts: [],
  alertsPinnedOnly: false,
  alertsLayout: 'cards',
  metricsLayout: 'cards',
  metricsView: {},
  favoriteMetricViews: {},
  metricsFunnelChart: {},
  metricsCardOrder: {},
  metricsCardChart: {},
  metricsFunnelTab: {},
  healthTab: {},
  automationsShowAll: false,
  trayPopoverUsageExpanded: false,
  trayPopoverRecent: {},
  boardLayouts: [],
  topNav: {},
  homeCards: {},
  planSheetWidth: 520,
  metricSheetWidth: 640,
  usageTab: 'report'
}

/** A size clamped into its range, rounded; the default for anything that is not a number. */
export function clampSize(key: keyof typeof SIZE_RANGES, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_PREFS[key]
  const [min, max] = SIZE_RANGES[key]
  return Math.min(max, Math.max(min, Math.round(value)))
}

const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.slice(0, max) : '')

export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return DEFAULT_PREFS
  try {
    const v = JSON.parse(raw) as Partial<Prefs>
    return {
      theme: v.theme === 'light' || v.theme === 'dark' || v.theme === 'system' ? v.theme : DEFAULT_PREFS.theme,
      language: v.language === 'en' || v.language === 'es' || v.language === 'system' ? v.language : DEFAULT_PREFS.language,
      models: modelMap(v.models),
      modes: modelMap(v.modes),
      terminalTheme: str(v.terminalTheme),
      themeApp: v.themeApp === true,
      terminalFontFamily: str(v.terminalFontFamily),
      terminalFontSize: clampSize('terminalFontSize', v.terminalFontSize),
      terminalScrollback: clampSize('terminalScrollback', v.terminalScrollback),
      chatFontSize: clampSize('chatFontSize', v.chatFontSize),
      textSize: clampSize('textSize', v.textSize),
      monitorWidth: clampSize('monitorWidth', v.monitorWidth),
      healthDetailWidth: clampSize('healthDetailWidth', v.healthDetailWidth),
      boardPanelWidth: clampSize('boardPanelWidth', v.boardPanelWidth),
      sidebarWidth: clampSize('sidebarWidth', v.sidebarWidth),
      monitorCollapsed: Array.isArray(v.monitorCollapsed) ? v.monitorCollapsed.filter((x): x is string => typeof x === 'string').slice(0, 40) : [],
      sidebarHidden: v.sidebarHidden === true,
      monitorHidden: v.monitorHidden === true,
      reviewFiles: v.reviewFiles === 'repo' ? 'repo' : 'session',
      favoriteFolders: pathList(v.favoriteFolders, 100),
      expandedFolders: pathList(v.expandedFolders, 200),
      flowMapDrawerCollapsed: v.flowMapDrawerCollapsed === true,
      favoriteFlowMaps: pathList(v.favoriteFlowMaps, 200),
      flowMapsFavoritesOnly: v.flowMapsFavoritesOnly === true,
      favoriteHealthServices: pathList(v.favoriteHealthServices, 300),
      healthFavoritesOnly: v.healthFavoritesOnly === true,
      pinnedMetricAlerts: pathList(v.pinnedMetricAlerts, 300),
      alertsPinnedOnly: v.alertsPinnedOnly === true,
      alertsLayout: v.alertsLayout === 'list' ? 'list' : 'cards',
      metricsLayout: v.metricsLayout === 'list' ? 'list' : 'cards',
      metricsView: idMap(v.metricsView),
      favoriteMetricViews: idListMap(v.favoriteMetricViews),
      metricsFunnelChart: parseFunnelChartPrefs(v.metricsFunnelChart),
      metricsCardOrder: parseCardOrderPrefs(v.metricsCardOrder),
      metricsCardChart: parseCardChartPrefs(v.metricsCardChart),
      metricsFunnelTab: parseFunnelTabPrefs(v.metricsFunnelTab),
      healthTab: parseHealthTabPrefs(v.healthTab),
      automationsShowAll: v.automationsShowAll === true,
      trayPopoverUsageExpanded: v.trayPopoverUsageExpanded === true,
      trayPopoverRecent: recentMemory(v.trayPopoverRecent),
      boardLayouts: boardLayouts(v.boardLayouts),
      topNav: idListMap(v.topNav),
      homeCards: homeCardsMap(v.homeCards),
      planSheetWidth: clampSize('planSheetWidth', v.planSheetWidth),
      metricSheetWidth: clampSize('metricSheetWidth', v.metricSheetWidth),
      usageTab: v.usageTab === 'week' ? 'week' : 'report'
    }
  } catch {
    return DEFAULT_PREFS
  }
}

/** A map of profile id to a chosen id: strings only, each kept short, at most 100 profiles. */
export function idMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw).slice(0, 100)) if (typeof v === 'string' && v !== '' && v.length <= 200) out[k.slice(0, 200)] = v
  return out
}

/** Lists of ids by profile id: strings only, no empty or repeated ones, a profile with none is dropped. */
export function idListMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string[]> = {}
  for (const [k, v] of Object.entries(raw).slice(0, 100)) {
    const ids = pathList(v, 200).filter((id) => id.length <= 200)
    if (ids.length > 0) out[k.slice(0, 200)] = ids
  }
  return out
}

/**
 * Home card layouts by profile id: three lists of card ids each (strings only, no empty or repeated
 * ones). A card both pinned and hidden stays pinned; a profile whose lists are all empty is dropped.
 */
export function homeCardsMap(raw: unknown): Record<string, HomeCardsLayout> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, HomeCardsLayout> = {}
  for (const [k, v] of Object.entries(raw).slice(0, 100)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue
    const { order, pinned, hidden } = v as Partial<Record<keyof HomeCardsLayout, unknown>>
    const ids = (list: unknown) => pathList(list, 100).filter((id) => id.length <= 200)
    const layout = { order: ids(order), pinned: ids(pinned), hidden: ids(hidden) }
    layout.hidden = layout.hidden.filter((id) => !layout.pinned.includes(id))
    if (layout.order.length + layout.pinned.length + layout.hidden.length > 0) out[k.slice(0, 200)] = layout
  }
  return out
}

/** The top bar map with a profile's routes set; `null` (or no route) goes back to the default order. */
export function topNavPref(map: Record<string, string[]>, profileId: string, routes: readonly string[] | null): Record<string, string[]> {
  const next = { ...map }
  const kept = routes ? [...new Set(routes.filter((r) => r !== ''))] : []
  if (kept.length > 0) next[profileId] = kept
  else delete next[profileId]
  return next
}

/** The Home layouts map with a profile's layout set, sanitised as on load; `null` goes back to the default layout. */
export function homeCardsPref(map: Record<string, HomeCardsLayout>, profileId: string, layout: HomeCardsLayout | null): Record<string, HomeCardsLayout> {
  const next = { ...map }
  const clean = layout ? homeCardsMap({ [profileId]: layout })[profileId] : undefined
  if (clean) next[profileId] = clean
  else delete next[profileId]
  return next
}

/** A list of folder paths or ids: strings only, no empty or repeated ones, each and the list kept short. */
function pathList(raw: unknown, max: number): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((f): f is string => typeof f === 'string' && f !== '').map((f) => f.slice(0, 1024)))].slice(0, max) : []
}

const BOX_MAX = 100_000
function boardLayouts(raw: unknown): Prefs['boardLayouts'] {
  if (!Array.isArray(raw)) return []
  const out: Prefs['boardLayouts'] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const { key, boxes } = item as { key?: unknown; boxes?: unknown }
    if (typeof key !== 'string' || !key || key.length > 600 || !boxes || typeof boxes !== 'object' || Array.isArray(boxes)) continue
    const kept: Record<string, { x: number; y: number }> = {}
    for (const [id, p] of Object.entries(boxes).slice(0, 60)) {
      const { x, y } = (p ?? {}) as { x?: unknown; y?: unknown }
      if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y)) kept[id.slice(0, 60)] = { x: Math.min(BOX_MAX, Math.max(0, x)), y: Math.min(BOX_MAX, Math.max(0, y)) }
    }
    if (Object.keys(kept).length > 0 && !out.some((l) => l.key === key)) out.push({ key, boxes: kept })
  }
  return out.slice(-BOARD_LAYOUTS_MAX)
}

function recentMemory(raw: unknown): Prefs['trayPopoverRecent'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const r = raw as Record<string, unknown>
  return { ...(typeof r['busy'] === 'boolean' ? { busy: r['busy'] } : {}), ...(typeof r['quiet'] === 'boolean' ? { quiet: r['quiet'] } : {}) }
}

function modelMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''))
}

let prefs: Prefs = typeof localStorage === 'undefined' ? DEFAULT_PREFS : parsePrefs(localStorage.getItem(KEY))
const listeners = new Set<() => void>()

export function readPrefs(): Prefs {
  return prefs
}

/** Remembers the model picked for an agent key; the next session of that agent starts with it. */
export function rememberModel(agentKey: string, modelId: string | null): void {
  const models = { ...prefs.models }
  if (modelId) models[agentKey] = modelId
  else delete models[agentKey]
  setPrefs({ models })
}

/** Remembers the mode (agent, persona, preset) picked for an agent key; the next session of that agent starts in it. */
export function rememberMode(agentKey: string, modeId: string | null): void {
  const modes = { ...prefs.modes }
  if (modeId) modes[agentKey] = modeId
  else delete modes[agentKey]
  setPrefs({ modes })
}

/** Remembers how a view's funnel is drawn (`funnelChartKey`); Columns, the default, is forgotten. */
export function rememberFunnelChart(key: string, chart: FunnelChart): void {
  setPrefs({ metricsFunnelChart: funnelChartPref(prefs.metricsFunnelChart, key, chart) })
}

/** Remembers the order of a view's metric cells (`metricsViewKey`); `null` goes back to the file's order. */
export function rememberCardOrder(key: string, ids: readonly string[] | null): void {
  setPrefs({ metricsCardOrder: cardOrderPref(prefs.metricsCardOrder, key, ids) })
}

/** Remembers how a metric's small chart is drawn (`metricChartKey`); `null` goes back to the default for its kind. */
export function rememberCardChart(key: string, chart: MetricCardChart | null): void {
  setPrefs({ metricsCardChart: cardChartPref(prefs.metricsCardChart, key, chart) })
}

/** Remembers the funnel tab a view opens on (`metricsViewKey`); Daily totals, the default, is forgotten. */
export function rememberFunnelTab(key: string, tab: FunnelTab): void {
  setPrefs({ metricsFunnelTab: funnelTabPref(prefs.metricsFunnelTab, key, tab) })
}

/** Remembers the Health tab a profile was last on; Environments, the default, is forgotten. */
export function rememberHealthTab(profileId: string, tab: HealthTab): void {
  if ((prefs.healthTab[profileId] ?? 'environments') === tab) return
  setPrefs({ healthTab: healthTabPref(prefs.healthTab, profileId, tab) })
}

/** Remembers the routes a profile shows in the top bar, in order; `null` goes back to the default. */
export function rememberTopNav(profileId: string, routes: readonly string[] | null): void {
  setPrefs({ topNav: topNavPref(prefs.topNav, profileId, routes) })
}

/** Remembers how a profile's Home lays its cards out; `null` goes back to the default layout. */
export function rememberHomeCards(profileId: string, layout: HomeCardsLayout | null): void {
  setPrefs({ homeCards: homeCardsPref(prefs.homeCards, profileId, layout) })
}

export function setPrefs(patch: Partial<Prefs>): void {
  prefs = { ...prefs, ...patch }
  localStorage.setItem(KEY, JSON.stringify(prefs))
  for (const l of listeners) l()
}

// Another window of the app (the menu bar popover, a pull request window) saved: follow it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return
    prefs = parsePrefs(event.newValue)
    for (const l of listeners) l()
  })
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => prefs,
    // Rendered outside a window (the tests' static markup): the same snapshot.
    () => prefs
  )
}

/** The OS color scheme, live. */
export function useSystemDark(): boolean {
  return useSyncExternalStore(
    (l) => {
      const mq = matchMedia('(prefers-color-scheme: dark)')
      mq.addEventListener('change', l)
      return () => mq.removeEventListener('change', l)
    },
    () => matchMedia('(prefers-color-scheme: dark)').matches
  )
}

export function resolveTheme(pref: ThemePreference, systemDark: boolean): 'light' | 'dark' {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref
}
