// The phone app's screens, by URL hash. The desktop's push notifications open `#session/<id>`.
export const PLAN_TABS = ['today', 'inbox', 'tasks', 'milestones'] as const
export type PlanTab = (typeof PLAN_TABS)[number]

export type Route =
  /** The bare address (`#`): the first tab of the bottom bar, whatever the person pinned there. */
  | { screen: 'start' }
  /** Inicio: environments, what needs the person, high alerts, the next meeting, milestones at risk. */
  | { screen: 'home' }
  /** The sessions as the desktop's sidebar lists them. */
  | { screen: 'sessions' }
  | { screen: 'new' }
  | { screen: 'session'; id: string }
  /** A sub-agent's conversation, of an open session. */
  | { screen: 'subagent'; sessionId: string; id: string }
  /** What an open session changed, and its review loop. */
  | { screen: 'changes'; sessionId: string }
  | { screen: 'pullRequests' }
  /** Salud: environments, high alerts and the pinned view's metrics, in one page that scrolls. */
  | { screen: 'health' }
  /** Every alert of the profile. */
  | { screen: 'alerts' }
  /** One alert, by its series key: its curve, its number against the typical one, its data. */
  | { screen: 'alert'; key: string }
  /** The metric views of the profile's metrics file. */
  | { screen: 'metricViews' }
  /** One view: its summary and its metrics as cards. */
  | { screen: 'metricView'; id: string }
  /** One metric (30 and 90 days, goal, last days); `viewId` when it was opened from a view. */
  | { screen: 'metric'; id: string; viewId?: string }
  | { screen: 'automations' }
  | { screen: 'plan'; tab: PlanTab }
  /** An inbox item (a task, bug or decision). */
  | { screen: 'planItem'; id: string }
  | { screen: 'newItem' }
  | { screen: 'milestone'; id: string }
  | { screen: 'settings' }
  /** Search of past sessions (History). */
  | { screen: 'history' }
  /** «Más»: the screens not pinned to the bottom bar, then Settings. */
  | { screen: 'more' }
  /** The editor of the bottom bar: which four screens it holds, in what order. */
  | { screen: 'tabs' }
  /**
   * Pairing: `#pair` opens the screen (pairing another computer), a pairing link (`#pair=<offer>`)
   * too, and the screen reads the offer from the hash itself.
   */
  | { screen: 'pair' }

/** Decodes one hash segment; null when its percent-encoding is malformed (`%E0`). */
function decodeId(raw: string): string | null {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

const isPlanTab = (s: string): s is PlanTab => (PLAN_TABS as readonly string[]).includes(s)

const START: Route = { screen: 'start' }

/** Hashes without an id, as they are written (`#prs` and `#pullRequests` both open Pull requests). */
const FIXED: Readonly<Record<string, Route>> = {
  '': START,
  'home': { screen: 'home' },
  'sessions': { screen: 'sessions' },
  'new': { screen: 'new' },
  'prs': { screen: 'pullRequests' },
  'pullRequests': { screen: 'pullRequests' },
  'health': { screen: 'health' },
  'alerts': { screen: 'alerts' },
  'views': { screen: 'metricViews' },
  'automations': { screen: 'automations' },
  'settings': { screen: 'settings' },
  'history': { screen: 'history' },
  'more': { screen: 'more' },
  'more/tabs': { screen: 'tabs' },
  'pair': { screen: 'pair' },
  'plan': { screen: 'plan', tab: 'today' },
  'item/new': { screen: 'newItem' }
}

/** A route made from one encoded id; the start when its percent-encoding is malformed (`%E0`). */
function withId(raw: string, make: (id: string) => Route): Route {
  const id = decodeId(raw)
  return id === null ? START : make(id)
}

/**
 * A hash may start with `d/<desktop fingerprint>/` (a notification from one of several paired
 * desktops): the fingerprint, and the hash without it.
 */
export function splitDesktop(hash: string): { desktop?: string; hash: string } {
  const m = /^#?\/?d\/([0-9a-f]{32})\/?(.*)$/.exec(hash)
  return m ? { desktop: m[1]!, hash: `#${m[2] ?? ''}` } : { hash }
}

export function parseRoute(hash: string): Route {
  const h = splitDesktop(hash).hash.replace(/^#\/?/, '')
  if (h.startsWith('pair=')) return { screen: 'pair' }
  if (Object.hasOwn(FIXED, h)) return FIXED[h]!
  const plan = /^plan\/([^/?#]+)/.exec(h)
  if (plan) return { screen: 'plan', tab: isPlanTab(plan[1]!) ? plan[1]! : 'today' }
  const item = /^item\/([^/?#]+)/.exec(h)
  if (item) return withId(item[1]!, (id) => ({ screen: 'planItem', id }))
  const milestone = /^milestone\/([^/?#]+)/.exec(h)
  if (milestone) return withId(milestone[1]!, (id) => ({ screen: 'milestone', id }))
  const alert = /^alert\/([^/?#]+)/.exec(h)
  if (alert) return withId(alert[1]!, (key) => ({ screen: 'alert', key }))
  const viewMetric = /^view\/([^/?#]+)\/metric\/([^/?#]+)/.exec(h)
  if (viewMetric) {
    const viewId = decodeId(viewMetric[1]!)
    const id = decodeId(viewMetric[2]!)
    return viewId === null || id === null ? START : { screen: 'metric', id, viewId }
  }
  const view = /^view\/([^/?#]+)/.exec(h)
  if (view) return withId(view[1]!, (id) => ({ screen: 'metricView', id }))
  const metric = /^metric\/([^/?#]+)/.exec(h)
  if (metric) return withId(metric[1]!, (id) => ({ screen: 'metric', id }))
  const changes = /^session\/([^/?#]+)\/changes$/.exec(h)
  if (changes) return withId(changes[1]!, (sessionId) => ({ screen: 'changes', sessionId }))
  const subagent = /^session\/([^/?#]+)\/agent\/([^/?#]+)/.exec(h)
  if (subagent) {
    const sessionId = decodeId(subagent[1]!)
    const id = decodeId(subagent[2]!)
    return sessionId === null || id === null ? START : { screen: 'subagent', sessionId, id }
  }
  const session = /^session\/([^/?#]+)/.exec(h)
  if (session) return withId(session[1]!, (id) => ({ screen: 'session', id }))
  return START
}

export function routeHash(route: Route): string {
  switch (route.screen) {
    case 'start':
      return '#'
    case 'home':
      return '#home'
    case 'sessions':
      return '#sessions'
    case 'health':
      return '#health'
    case 'alert':
      return `#alert/${encodeURIComponent(route.key)}`
    case 'metricViews':
      return '#views'
    case 'metricView':
      return `#view/${encodeURIComponent(route.id)}`
    case 'metric':
      return route.viewId === undefined ? `#metric/${encodeURIComponent(route.id)}` : `#view/${encodeURIComponent(route.viewId)}/metric/${encodeURIComponent(route.id)}`
    case 'more':
      return '#more'
    case 'tabs':
      return '#more/tabs'
    case 'new':
      return '#new'
    case 'session':
      return `#session/${encodeURIComponent(route.id)}`
    case 'subagent':
      return `#session/${encodeURIComponent(route.sessionId)}/agent/${encodeURIComponent(route.id)}`
    case 'changes':
      return `#session/${encodeURIComponent(route.sessionId)}/changes`
    case 'pullRequests':
      return '#prs'
    case 'alerts':
      return '#alerts'
    case 'automations':
      return '#automations'
    case 'plan':
      return `#plan/${route.tab}`
    case 'planItem':
      return `#item/${encodeURIComponent(route.id)}`
    case 'newItem':
      return '#item/new'
    case 'milestone':
      return `#milestone/${encodeURIComponent(route.id)}`
    case 'settings':
      return '#settings'
    case 'history':
      return '#history'
    case 'pair':
      return '#pair'
  }
}

/** The screen a notification's route names; anything unknown opens the start (the first tab). */
export function routeFromNotification(route: string | undefined): Route {
  return route ? parseRoute(route) : START
}

/**
 * Screens of a session: the chat, its changes, a sub-agent, and the forms that work like a chat
 * (a new session, a new item). They never show the bottom bar, so it does not come and go while
 * moving between them.
 */
export function hidesTabBar(route: Route): boolean {
  switch (route.screen) {
    case 'session':
    case 'subagent':
    case 'changes':
    case 'new':
    case 'newItem':
      return true
    default:
      return false
  }
}

/** The session a screen is about, when it is one (its chat, its changes, one of its sub-agents). */
function sessionOf(route: Route): string | null {
  return route.screen === 'session' ? route.id : route.screen === 'subagent' || route.screen === 'changes' ? route.sessionId : null
}

/**
 * A notification about the session that is already on screen says nothing new: no toast for it.
 * One that needs an answer is dropped only when the session's own screen is open: the Changes and
 * sub-agent screens cannot show a permission request.
 */
export function isAboutOpenSession(
  payloadRoute: string | undefined,
  payloadDesktop: string | undefined,
  current: Route,
  currentDesktop: string | undefined,
  kind?: string
): boolean {
  if (!payloadRoute) return false
  if (payloadDesktop && currentDesktop && payloadDesktop !== currentDesktop) return false
  const open = sessionOf(current)
  if (open === null || open !== sessionOf(parseRoute(payloadRoute))) return false
  return kind === 'needsAnswer' ? current.screen === 'session' && parseRoute(payloadRoute).screen === 'session' : true
}
