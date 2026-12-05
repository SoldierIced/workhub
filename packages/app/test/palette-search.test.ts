import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AutomationDefinition, PullRequestItem, Ticket } from '@workhub/core'
import type { HistoryItem } from '../src/shared/api'
import type { FlowMapSummary } from '../src/shared/health-api'
import type { PlannerView } from '../src/shared/planner-api'
import { translate, type Locale, type MessageKey, type Params } from '../src/renderer/i18n/translate'
import { findInText, matchedText, matchingLine, rankPalette, type PaletteKind } from '../src/renderer/lib/commandPalette'
import {
  actionSources,
  automationSources,
  flowMapSources,
  messageSources,
  pastSessionSources,
  planSources,
  pullRequestSources,
  runPaletteTarget,
  screenPageSources,
  screenSources,
  sessionSources,
  settingsSources,
  ticketSources,
  type PaletteDeps,
  type PaletteSource
} from '../src/renderer/lib/paletteSources'
import type { Route } from '../src/renderer/lib/nav'
import { onFindRequest, takeFindRequest } from '../src/renderer/lib/chatReveal'
import { onFlowMapRequest, pendingFlowMapEnvironment, takeFlowMapRequest } from '../src/renderer/lib/flowMapFocus'
import { onAutomationRequest, pendingAutomation } from '../src/renderer/lib/automationFocus'
import { pendingPlanItem, pendingPlanTab } from '../src/renderer/plannerStore'
import type { SessionData } from '../src/renderer/store'

const ROUTES: Route[] = ['home', 'sessions', 'pullRequests', 'tickets', 'slack', 'automations', 'history', 'usage', 'flowMaps', 'health', 'plan']

const tr =
  (locale: Locale) =>
  (key: MessageKey, params?: Params): string =>
    translate(locale, key, params)

function session(id: string, name: string, items: SessionData['items'] = [], cwd = '/work/acme-api'): SessionData {
  return {
    view: { id, identity: `claude:${id}`, agentId: 'claude', accountId: null, profileId: 'acme', cwd, state: 'ready', startedAt: 1, agentName: 'Claude Code', adapter: 'acp', name },
    items,
    monitor: {}
  } as unknown as SessionData
}

const PROMPT = 'Please check the Métricas del checkout before the release'
const REPLY = 'The checkout metrics look stable; nothing to change'
const SESSIONS = [
  session('s-health', 'health-metrics dashboard'),
  session('s-bill', 'Refactor billing', [
    { id: 11, kind: 'user', text: PROMPT },
    { id: 12, kind: 'agent', text: REPLY },
    { id: 13, kind: 'user', text: 'rename the invoice module' }
  ] as SessionData['items'])
]

const PRS = [
  {
    pr: { provider: 'github', owner: 'acme', repo: 'acme-web', number: 42, url: 'https://example.com/acme/acme-web/pull/42', title: 'Add retry to the checkout', author: 'dev-ana', branch: 'feature/retry-checkout', base: 'main' }
  }
] as unknown as PullRequestItem[]
const TICKETS = [{ key: 'DEMO-123', provider: 'jira', title: 'Notificación de pago duplicada', status: 'In progress', category: 'inProgress' }] as unknown as Ticket[]
const MAPS: FlowMapSummary[] = [{ id: 'checkout-flow', name: 'Checkout de pagos', group: 'Payments', description: 'From the cart to the receipt', environmentId: 'prod', file: 'checkout-flow.json', nodes: 3, edges: 2 }]
const PLANNER = {
  enabled: true,
  inbox: [
    { id: 'i1', kind: 'task', title: 'Revisar alertas de latencia', detail: '', source: { kind: 'manual' }, area: 'Backend', status: 'pending', ticket: { key: 'DEMO-77' }, createdAt: 1 },
    { id: 'i2', kind: 'bug', title: 'Discarded idea about caching', detail: '', source: { kind: 'manual' }, status: 'discarded', createdAt: 1 }
  ],
  milestones: [{ milestone: { id: 'm1', name: 'Lanzamiento Q1', start: '2026-01-05', end: '2026-03-27', source: { kind: 'items', items: [] } }, status: 'onTrack', progress: 40, elapsed: 50 }],
  itemTickets: {},
  proposals: [],
  agentMilestones: 'ask',
  tracker: { search: false, create: false },
  today: '2026-02-01'
} as unknown as PlannerView
const AUTOMATIONS = [
  { id: 'nightly', name: 'Revisión nocturna de PRs', prompt: '/review-prs', profileId: 'acme', folder: '/work/acme-web' },
  { id: 'other', name: 'Other profile digest', prompt: '/digest', profileId: 'globex', folder: '/work/globex' }
] as unknown as AutomationDefinition[]
const HISTORY = [
  { agentId: 'claude', accountId: null, agentSessionId: 'old-1', title: 'Migrate the database schema', firstPrompt: 'migrate the users table', cwd: '/work/acme-api', lastModified: 5, agentName: 'Claude Code', resumable: true },
  { agentId: 'claude', accountId: null, agentSessionId: 'open-1', title: 'Already open elsewhere', cwd: '/work/acme-api', lastModified: 6, agentName: 'Claude Code', resumable: true }
] as unknown as HistoryItem[]

/** Everything the palette lists for the profile `acme`, in the order the shell builds it. */
function sources(locale: Locale): PaletteSource[] {
  const t = tr(locale)
  return [
    ...screenSources(
      ROUTES.map((route) => ({ route })),
      t
    ),
    ...sessionSources(SESSIONS, t),
    ...actionSources(t, { key: 't' }),
    ...settingsSources(t, [{ id: 'acme', name: 'Acme Web' }]),
    ...screenPageSources(new Set(ROUTES), t),
    ...pullRequestSources(PRS),
    ...ticketSources(TICKETS, 'acme'),
    ...flowMapSources(MAPS),
    ...planSources(PLANNER, t),
    ...automationSources(AUTOMATIONS, 'acme'),
    ...pastSessionSources(HISTORY, new Set(['claude\u0000open-1'])),
    ...messageSources(SESSIONS)
  ]
}

const ids = (locale: Locale, query: string) => rankPalette(sources(locale), query).map((s) => s.id)
const byId = (locale: Locale, id: string) => sources(locale).find((s) => s.id === id)!

interface Case {
  name: string
  kind: PaletteKind
  id: string
  locale: Locale
  /** Queries that must find it, by what they test. */
  find: Record<string, string>
  /** Queries that must not. */
  miss: string[]
}

const SETTING_LANGUAGE = 'setting:general\u0000\u0000\u0000\u0000\u0000settings.language'

const CASES: Case[] = [
  {
    name: 'the Health screen, in English',
    kind: 'screen',
    id: 'screen:health',
    locale: 'en',
    find: { exact: 'Health', prefix: 'heal', partial: 'ealt', lowerCase: 'health', otherLanguage: 'Salud', noAccents: 'metricas', keyword: 'alerts', keyword2: 'environments', routeId: 'health' },
    miss: ['billing', 'zzzz']
  },
  {
    name: 'the Health screen, in Spanish',
    kind: 'screen',
    id: 'screen:health',
    locale: 'es',
    find: { exact: 'Salud', prefix: 'sal', partial: 'alud', lowerCase: 'salud', otherLanguage: 'health', noAccents: 'metricas', keyword: 'alertas', keyword2: 'entornos' },
    miss: ['facturación', 'zzzz']
  },
  {
    name: 'the Pull requests screen',
    kind: 'screen',
    id: 'screen:pullRequests',
    locale: 'es',
    find: { exact: 'Pull requests', prefix: 'pull', partial: 'eques', lowerCase: 'pull requests', keyword: 'pr', keyword2: 'review', noAccents: 'revision', routeId: 'pullRequests' },
    miss: ['salud', 'zzzz']
  },
  {
    name: 'the Flow maps screen',
    kind: 'screen',
    id: 'screen:flowMaps',
    locale: 'en',
    find: { exact: 'Flow maps', prefix: 'flow', partial: 'maps', lowerCase: 'flow maps', otherLanguage: 'Mapas de flujo', keyword: 'diagram', keywordOtherLanguage: 'diagrama' },
    miss: ['tickets', 'zzzz']
  },
  {
    name: 'Health › Metrics (a tab of a screen)',
    kind: 'screen',
    id: 'page:health:metrics',
    locale: 'es',
    find: { exact: 'Métricas', prefix: 'métr', partial: 'tricas', noAccents: 'metricas', otherLanguage: 'metrics', screenName: 'salud metricas' },
    miss: ['tickets', 'zzzz']
  },
  {
    name: 'the New session action',
    kind: 'action',
    id: 'action:newSession',
    locale: 'es',
    find: { exact: 'Nueva sesión', prefix: 'nueva', partial: 'eva ses', lowerCase: 'nueva sesión', noAccents: 'nueva sesion', otherLanguage: 'new session', keyword: 'iniciar' },
    miss: ['salud', 'zzzz']
  },
  {
    name: 'a Settings section',
    kind: 'setting',
    id: 'settings:notifications',
    locale: 'en',
    find: { exact: 'Notifications and alerts', prefix: 'notif', partial: 'ificat', lowerCase: 'notifications and alerts', otherLanguage: 'Notificaciones', noAccents: 'notificacion', keyword: 'sounds', sectionId: 'notifications' },
    miss: ['billing', 'zzzz']
  },
  {
    name: 'a Settings row',
    kind: 'setting',
    id: SETTING_LANGUAGE,
    locale: 'en',
    find: { exact: 'Language', prefix: 'langu', partial: 'nguag', lowerCase: 'language', otherLanguage: 'Idioma', hint: 'operating system' },
    miss: ['billing', 'zzzz']
  },
  {
    name: 'a profile, by its name',
    kind: 'setting',
    id: 'setting:profiles\u0000identity\u0000\u0000\u0000acme\u0000settingsV2.nav.profiles',
    locale: 'es',
    find: { exact: 'Acme Web', prefix: 'acme w', partial: 'cme we', lowerCase: 'acme web' },
    miss: ['globex', 'zzzz']
  },
  {
    name: 'an open session',
    kind: 'session',
    id: 'session:s-bill',
    locale: 'es',
    find: { exact: 'Refactor billing', prefix: 'refac', partial: 'illin', lowerCase: 'refactor billing', folder: 'acme-api' },
    miss: ['salud', 'zzzz']
  },
  {
    name: 'a pull request',
    kind: 'pullRequest',
    id: 'pr:https://example.com/acme/acme-web/pull/42',
    locale: 'en',
    find: { exact: 'Add retry to the checkout', prefix: 'add retry', partial: 'etry', lowerCase: 'add retry to the checkout', number: '42', hashNumber: '#42', repo: 'acme-web', branch: 'feature/retry', author: 'dev-ana' },
    miss: ['43', 'zzzz']
  },
  {
    name: 'a ticket',
    kind: 'ticket',
    id: 'ticket:DEMO-123',
    locale: 'es',
    find: { exact: 'Notificación de pago duplicada', prefix: 'notificación de', partial: 'duplic', noAccents: 'notificacion de pago', key: 'DEMO-123', lowerCaseKey: 'demo-123', keyNumber: '123' },
    miss: ['DEMO-124', 'zzzz']
  },
  {
    name: 'a flow map',
    kind: 'flowMap',
    id: 'flowMap:checkout-flow',
    locale: 'en',
    find: { exact: 'Checkout de pagos', prefix: 'checkout de', partial: 'agos', lowerCase: 'checkout de pagos', id: 'checkout-flow', description: 'receipt', group: 'payments' },
    miss: ['salud', 'zzzz']
  },
  {
    name: 'a Plan task',
    kind: 'planItem',
    id: 'plan:i1',
    locale: 'es',
    find: { exact: 'Revisar alertas de latencia', prefix: 'revisar', partial: 'atenci', lowerCase: 'revisar alertas de latencia', ticket: 'DEMO-77', area: 'backend' },
    miss: ['caching', 'zzzz']
  },
  {
    name: 'a milestone',
    kind: 'milestone',
    id: 'milestone:m1',
    locale: 'es',
    find: { exact: 'Lanzamiento Q1', prefix: 'lanzam', partial: 'zamient', lowerCase: 'lanzamiento q1' },
    miss: ['q2', 'zzzz']
  },
  {
    name: 'an automation',
    kind: 'automation',
    id: 'automation:nightly',
    locale: 'es',
    find: { exact: 'Revisión nocturna de PRs', prefix: 'revisión noc', partial: 'octurn', noAccents: 'revision nocturna', prompt: 'review-prs' },
    miss: ['digest', 'zzzz']
  },
  {
    name: 'a past session',
    kind: 'pastSession',
    id: 'past:claude:old-1',
    locale: 'en',
    find: { exact: 'Migrate the database schema', prefix: 'migrate the d', partial: 'atabas', lowerCase: 'migrate the database schema', firstPrompt: 'users table', folder: 'acme-api' },
    miss: ['Already open elsewhere', 'zzzz']
  },
  {
    name: 'a message the owner sent',
    kind: 'prompt',
    id: 'message:s-bill:11',
    locale: 'es',
    find: { phrase: 'Métricas del checkout', partial: 'del check', lowerCase: 'métricas del checkout', noAccents: 'metricas del checkout', wordsApart: 'release metricas' },
    miss: ['Refactor billing', 'zzzz']
  },
  {
    name: "an agent's answer",
    kind: 'reply',
    id: 'message:s-bill:12',
    locale: 'en',
    find: { phrase: 'metrics look stable', partial: 'look stab', lowerCase: 'nothing to change' },
    miss: ['Refactor billing', 'zzzz']
  }
]

describe('command palette search: every kind of result', () => {
  for (const c of CASES) {
    describe(c.name, () => {
      it(`is a ${c.kind} result`, () => {
        expect(byId(c.locale, c.id)?.kind).toBe(c.kind)
      })
      for (const [what, query] of Object.entries(c.find)) {
        it(`is found by "${query}" (${what})`, () => {
          expect(ids(c.locale, query)).toContain(c.id)
        })
      }
      it(`is the first ${c.kind} result for its exact name`, () => {
        const query = c.find['exact'] ?? c.find['phrase']!
        const first = rankPalette(sources(c.locale), query).find((s) => s.kind === c.kind)
        expect(first?.id).toBe(c.id)
      })
      for (const query of c.miss) {
        it(`is not found by "${query}"`, () => {
          expect(ids(c.locale, query)).not.toContain(c.id)
        })
      }
    })
  }

  it('leaves out discarded Plan items, the other profile’s automations and past sessions that are open', () => {
    const all = sources('en').map((s) => s.id)
    expect(all).not.toContain('plan:i2')
    expect(all).not.toContain('automation:other')
    expect(all).not.toContain('past:claude:open-1')
  })
})

describe('command palette search: order between kinds', () => {
  for (const locale of ['en', 'es'] as const) {
    it(`"health" lists the Health screen before a session named health-metrics (${locale})`, () => {
      const found = ids(locale, 'health')
      expect(found[0]).toBe('screen:health')
      expect(found).toContain('session:s-health')
      expect(found.indexOf('screen:health')).toBeLessThan(found.indexOf('session:s-health'))
    })
    it(`"salud" lists the Health screen first (${locale})`, () => {
      expect(ids(locale, 'salud')[0]).toBe('screen:health')
    })
    it(`"metricas" lists Health before a message that holds the word (${locale})`, () => {
      const found = ids(locale, 'metricas')
      expect(found.indexOf('screen:health')).toBeGreaterThanOrEqual(0)
      expect(found.indexOf('screen:health')).toBeLessThan(found.indexOf('message:s-bill:11'))
    })
  }

  it('"metricas" goes to the point first: Health › Metrics, then Health', () => {
    const found = ids('es', 'metricas')
    expect(found[0]).toBe('page:health:metrics')
    expect(found[1]).toBe('screen:health')
  })

  it('"plan milestones" lists Plan › Milestones before Plan (every word in its name)', () => {
    expect(ids('en', 'plan milestones')[0]).toBe('page:plan:milestones')
    expect(ids('es', 'plan hitos')[0]).toBe('page:plan:milestones')
  })

  it('lists the prompts sent before the agent’s answers', () => {
    const found = ids('en', 'checkout')
    expect(found.indexOf('message:s-bill:11')).toBeLessThan(found.indexOf('message:s-bill:12'))
    // And the things named so before the messages that only mention it.
    expect(found.indexOf('pr:https://example.com/acme/acme-web/pull/42')).toBeLessThan(found.indexOf('message:s-bill:11'))
    expect(found.indexOf('flowMap:checkout-flow')).toBeLessThan(found.indexOf('message:s-bill:11'))
  })

  it('finds a session by its name, never its messages by the session’s name', () => {
    expect(ids('en', 'billing')).toEqual(['session:s-bill'])
  })

  it('keeps the list as today while nothing is typed: screens, sessions, actions and the Settings sections', () => {
    const shown = rankPalette(sources('en'), '')
    expect([...new Set(shown.map((s) => s.kind))]).toEqual(['screen', 'session', 'action', 'setting'])
    expect(shown.every((s) => !s.searchOnly)).toBe(true)
    expect(shown.filter((s) => s.kind === 'setting').every((s) => s.id.startsWith('settings:'))).toBe(true)
  })

  it('shows at most a few results of one kind, so one kind never pushes the others out', () => {
    const many = Array.from({ length: 30 }, (_, i) => session(`a${i}`, `alpha task ${i}`))
    const found = rankPalette([...sessionSources(many, tr('en')), ...screenSources([{ route: 'home' }], tr('en'))], 'alpha')
    expect(found.filter((s) => s.kind === 'session')).toHaveLength(8)
  })

  it('finds nothing for a query that matches nothing', () => {
    expect(ids('en', 'qqqxxzz')).toEqual([])
  })
})

describe('message rows', () => {
  it('show the line that matched, cut around the match when long', () => {
    expect(matchingLine(`First line\n${PROMPT}\nLast line`, 'metricas')).toBe(PROMPT)
    const long = `${'word '.repeat(60)}the needle is here ${'tail '.repeat(60)}`
    const line = matchingLine(long, 'needle', 60)
    expect(line).toContain('needle')
    expect(line.startsWith('…')).toBe(true)
    expect(line.endsWith('…')).toBe(true)
    expect(line.length).toBeLessThanOrEqual(62)
  })

  it('carry the session’s name as their detail', () => {
    expect(byId('en', 'message:s-bill:11').detail).toBe('Refactor billing')
  })

  it('find the text as written, accents and case kept', () => {
    expect(matchedText(PROMPT, 'metricas')).toBe('Métricas')
    expect(findInText(PROMPT, 'METRICAS DEL')).toEqual({ start: 17, end: 29 })
    expect(matchedText(PROMPT, 'absent')).toBe('absent')
  })
})

describe('running a result', () => {
  const calls: unknown[][] = []
  const deps: PaletteDeps = {
    navigate: (route) => void calls.push(['navigate', route]),
    goToSession: (id) => void calls.push(['goToSession', id]),
    openSettings: (...args) => void calls.push(['openSettings', ...args]),
    openPullRequest: (url) => void calls.push(['openPullRequest', url]),
    openTicket: (profileId, key) => void calls.push(['openTicket', profileId, key]),
    showInHistory: (query) => void calls.push(['showInHistory', query]),
    showHealthTab: (tab) => void calls.push(['showHealthTab', tab]),
    newSession: () => void calls.push(['newSession']),
    customizeBar: () => void calls.push(['customizeBar'])
  }
  const run = (id: string, query = '', locale: Locale = 'en') => {
    calls.length = 0
    runPaletteTarget(byId(locale, id).target, deps, query)
    return calls
  }
  beforeEach(() => {
    takeFlowMapRequest()
  })

  it('a screen goes to its route', () => {
    expect(run('screen:health')).toEqual([['navigate', 'health']])
  })

  it('a tab of Health picks the tab, then shows Health', () => {
    expect(run('page:health:metrics')).toEqual([
      ['showHealthTab', 'metrics'],
      ['navigate', 'health']
    ])
  })

  it('a tab of Plan asks Plan for the tab, then shows Plan', () => {
    expect(run('page:plan:milestones')).toEqual([['navigate', 'plan']])
    expect(pendingPlanTab()).toBe('milestones')
  })

  it('a session opens it (a stopped one starts again in the shell)', () => {
    expect(run('session:s-bill')).toEqual([['goToSession', 's-bill']])
  })

  it('a message opens its session with the find bar on the text as written and that message current', () => {
    expect(run('message:s-bill:11', 'metricas')).toEqual([['goToSession', 's-bill']])
    const waiting = takeFindRequest('s-bill', undefined)
    expect(waiting?.search).toEqual({ query: 'Métricas', itemId: 11, occurrence: 0, itemText: PROMPT })
    expect(waiting?.identity).toBe('claude:s-bill')
  })

  it('a message whose session reopened under a new id still reaches it, by its identity', () => {
    run('message:s-bill:12', 'stable')
    expect(takeFindRequest('s-new', 'claude:other')).toBeNull()
    expect(takeFindRequest('s-new', 'claude:s-bill')?.search?.query).toBe('stable')
  })

  it('a message whose chat is on screen opens its find bar at once', () => {
    const seen: unknown[] = []
    const off = onFindRequest((id, search) => {
      seen.push([id, search?.query])
      return id === 's-bill'
    })
    run('message:s-bill:11', 'del checkout')
    off()
    expect(seen).toEqual([['s-bill', 'del checkout']])
    expect(takeFindRequest('s-bill', 'claude:s-bill')).toBeNull()
  })

  it('a Settings section opens the Settings window on it', () => {
    expect(run('settings:notifications')).toEqual([['openSettings', 'notifications']])
  })

  it('a Settings row opens the Settings window on that row', () => {
    expect(run(SETTING_LANGUAGE)).toEqual([['openSettings', 'general', 'general~~~~~settings.language']])
  })

  it("a profile's row opens that profile's page", () => {
    expect(run('setting:profiles\u0000identity\u0000\u0000\u0000acme\u0000settingsV2.nav.profiles')).toEqual([['openSettings', 'profiles/acme', 'profiles~identity~~~acme~settingsV2.nav.profiles']])
  })

  it('a row of a profile page opens the profile section on that row', () => {
    const row = sources('en').find((s) => s.kind === 'setting' && s.target.kind === 'settings' && s.target.row?.startsWith('profiles~screens~health~'))!
    expect(run(row.id)[0]!.slice(0, 2)).toEqual(['openSettings', 'profiles'])
  })

  it('the actions start a session and arrange the bar', () => {
    expect(run('action:newSession')).toEqual([['newSession']])
    expect(run('action:customizeBar')).toEqual([['customizeBar']])
    expect(byId('en', 'action:customizeBar').afterClose).toBe(true)
  })

  it('a pull request opens in Pull requests', () => {
    expect(run('pr:https://example.com/acme/acme-web/pull/42')).toEqual([['openPullRequest', 'https://example.com/acme/acme-web/pull/42']])
  })

  it('a ticket opens in its window', () => {
    expect(run('ticket:DEMO-123')).toEqual([['openTicket', 'acme', 'DEMO-123']])
  })

  it('a flow map is asked of Flow maps (with its environment), then Flow maps shows', () => {
    expect(run('flowMap:checkout-flow')).toEqual([['navigate', 'flowMaps']])
    expect(pendingFlowMapEnvironment()).toBe('prod')
    expect(takeFlowMapRequest()).toBe('checkout-flow')
  })

  it('a flow map goes straight to a Flow maps screen on view', () => {
    const off = onFlowMapRequest((request) => request.id === 'checkout-flow')
    run('flowMap:checkout-flow')
    off()
    expect(takeFlowMapRequest()).toBeNull()
  })

  it('a Plan task opens Tasks with its sheet; a milestone opens Milestones with its sheet', () => {
    expect(run('plan:i1')).toEqual([['navigate', 'plan']])
    expect(pendingPlanItem()).toEqual({ kind: 'inbox', id: 'i1' })
    expect(pendingPlanTab()).toBe('tasks')
    expect(run('milestone:m1')).toEqual([['navigate', 'plan']])
    expect(pendingPlanItem()).toEqual({ kind: 'milestone', id: 'm1' })
    expect(pendingPlanTab()).toBe('milestones')
  })

  it("an automation opens in Automations with its editor, once the screen knows it", () => {
    expect(run('automation:nightly')).toEqual([['navigate', 'automations']])
    expect(pendingAutomation()).toBe('nightly')
    const opened: string[] = []
    // A list without it leaves the request waiting; the list that has it opens the editor.
    onAutomationRequest(() => false)()
    expect(pendingAutomation()).toBe('nightly')
    const off = onAutomationRequest((id) => (opened.push(id), true))
    off()
    expect(opened).toEqual(['nightly'])
    expect(pendingAutomation()).toBeNull()
  })

  it('a past session shows in History', () => {
    expect(run('past:claude:old-1')).toEqual([['showInHistory', 'old-1']])
  })
})

describe('find requests waiting for their chat', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('expire after a minute', () => {
    vi.setSystemTime(1_000_000)
    runPaletteTarget(byId('en', 'message:s-bill:11').target, { goToSession: () => undefined } as unknown as PaletteDeps, 'release')
    expect(takeFindRequest('s-bill', undefined, 1_000_000 + 61_000)).toBeNull()
  })
})

describe('scattered letters', () => {
  it('find screens and sessions ("prq" finds Pull requests), never a long title of a ticket or a task', () => {
    expect(ids('en', 'prq')[0]).toBe('screen:pullRequests')
    // "dpd" is in "Notificación de pago duplicada" only as scattered letters.
    expect(ids('es', 'ndpd')).not.toContain('ticket:DEMO-123')
  })
})
