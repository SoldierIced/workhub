import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CampaignDetail } from '@workhub/core'
import type { MetricRow, MetricViewInfo, PeopleFunnel, PeopleFunnelResult, PeopleFunnelStep } from '../src/shared/metrics-api'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { createPeopleFunnelLoader, type PeopleFunnelState, funnelTabsOffered, nobodyEntered, peopleColumnSteps, peopleFunnelLoader, peopleHeadline, PEOPLE_FUNNEL_KEEP_MS, readableStepLabels, savedReportShown } from '../src/renderer/lib/peopleFunnel'
import { viewLeadMetric } from '../src/renderer/lib/metricsDashboard'
import { metricsViewKey } from '../src/renderer/lib/metricsPrefs'
import { setPrefs } from '../src/renderer/lib/prefs'
import { FunnelCard, type FunnelCardProps } from '../src/renderer/screens/health/FunnelCharts'
import { CampaignsRow, lastWentOut } from '../src/renderer/screens/health/CampaignsRow'
import { CampaignDetailBody, campaignStats, stateOfCampaignResult, type CampaignDetailState } from '../src/renderer/screens/health/CampaignDetailPanel'
import { PeopleFunnelBody, PeopleFunnelPanel } from '../src/renderer/screens/health/PeopleFunnelPanel'
import { ViewFunnelCard } from '../src/renderer/screens/health/ViewFunnelCard'
import { translate } from '../src/renderer/i18n/translate'

const wrap = (node: React.ReactElement) => renderToStaticMarkup(createElement(TooltipProvider, null, node))
const flush = () => new Promise((r) => setTimeout(r, 0))

function steps(counts: number[]): PeopleFunnelStep[] {
  return counts.map((count, i) => ({ label: `Step ${i + 1}`, count, ...(i > 0 ? { ofPrevious: counts[i - 1]! > 0 ? (count / counts[i - 1]!) * 100 : 0, ofFirst: counts[0]! > 0 ? (count / counts[0]!) * 100 : 0, lost: counts[i - 1]! - count } : {}) }))
}
const funnel = (over: Partial<PeopleFunnel> = {}): PeopleFunnel => ({ viewId: 'flow', source: 'steps', fromDay: '2026-03-01', toDay: '2026-03-07', windowDays: 7, steps: steps([248, 120, 24]), url: 'https://analytics.example.com/report/1', readAt: 1, ...over })
const ok = (f: PeopleFunnel): PeopleFunnelResult => ({ ok: true, funnel: f })

const info = (over: Partial<NonNullable<MetricViewInfo['peopleFunnel']>> = {}): NonNullable<MetricViewInfo['peopleFunnel']> => ({ steps: true, saved: false, windowDays: 7, labels: ['Step 1', 'Step 2', 'Step 3'], ...over })
let n = 0
/** A view with a fresh id, so the app-wide loader never serves another test's answer. */
const view = (people?: MetricViewInfo['peopleFunnel']): MetricViewInfo => ({ id: `flow-${++n}`, label: 'Flow', metrics: [], logs: [], ...(people ? { peopleFunnel: people } : {}) })

const totals = (over: Partial<FunnelCardProps> = {}): FunnelCardProps => ({
  steps: [
    { metric: 'a', label: 'Signed up', kind: 'count', source: 'app', value: 100 },
    { metric: 'b', label: 'Placed an order', kind: 'count', source: 'backend', value: 40, ofFirst: 40, drop: { lost: 60, pct: 60 } }
  ],
  goals: [undefined, undefined],
  reasons: [],
  range: 'yesterday',
  chart: 'columns',
  charts: ['columns', 'rings'],
  onChart: () => {},
  ...over
})

const peopleFunnel = vi.fn<(...args: unknown[]) => Promise<PeopleFunnelResult>>()
const openExternal = vi.fn()
const stored = new Map<string, string>()

beforeEach(() => {
  peopleFunnel.mockReset()
  openExternal.mockReset()
  stored.clear()
  ;(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) }
  ;(globalThis as { window?: unknown }).window = { hub: { openExternal, metrics: { peopleFunnel } } }
  setPrefs({ metricsFunnelTab: {} })
})
afterEach(() => {
  delete (globalThis as { window?: unknown }).window
  delete (globalThis as { localStorage?: unknown }).localStorage
})

describe('the people funnel loader', () => {
  const answer = ok(funnel())

  it('makes one read for two askers of the same key, and keeps the answer', async () => {
    const fetch = vi.fn().mockResolvedValue(answer)
    const loader = createPeopleFunnelLoader(fetch)
    const [a, b] = await Promise.all([loader.load('p', 'v', 'steps', 7), loader.load('p', 'v', 'steps', 7)])
    expect(a).toBe(b)
    expect(a.status).toBe('ready')
    await loader.load('p', 'v', 'steps', 7)
    expect(fetch).toHaveBeenCalledTimes(1)
    await loader.load('p', 'v', 'steps', 30)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenLastCalledWith('p', 'v', 'steps', 30, undefined)
  })

  it('peeks idle, loading while a read is on its way, then the answer', async () => {
    let resolve!: (r: PeopleFunnelResult) => void
    const loader = createPeopleFunnelLoader(() => new Promise((r) => (resolve = r)))
    expect(loader.peek('p', 'v', 'steps', 7)).toEqual({ status: 'idle' })
    const on = loader.load('p', 'v', 'steps', 7)
    await flush()
    expect(loader.peek('p', 'v', 'steps', 7)).toEqual({ status: 'loading' })
    resolve(answer)
    await on
    expect(loader.peek('p', 'v', 'steps', 7).status).toBe('ready')
  })

  it('Retry (forget) asks again; a saved report does not depend on the range', async () => {
    const fetch = vi.fn().mockResolvedValue(answer)
    const loader = createPeopleFunnelLoader(fetch)
    await loader.load('p', 'v', 'steps', 7)
    loader.forget('p', 'v', 'steps', 7)
    await loader.load('p', 'v', 'steps', 7)
    expect(fetch).toHaveBeenCalledTimes(2)
    await loader.load('p', 'v', 'saved')
    await loader.load('p', 'v', 'saved', 30)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('does not keep a rejection, an error or a spent budget, so asking again works', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(ok(funnel({ steps: [], error: { code: 'unreachable' } }))).mockResolvedValueOnce(ok(funnel({ steps: [], stale: 'budget' }))).mockResolvedValue(answer)
    const loader = createPeopleFunnelLoader(fetch)
    expect(await loader.load('p', 'v', 'steps', 7)).toEqual({ status: 'failed', reason: 'error', message: 'boom' })
    expect((await loader.load('p', 'v', 'steps', 7)).status).toBe('ready')
    expect((await loader.load('p', 'v', 'steps', 7)).status).toBe('ready')
    expect((await loader.load('p', 'v', 'steps', 7)).status).toBe('ready')
    expect(fetch).toHaveBeenCalledTimes(4)
    await loader.load('p', 'v', 'steps', 7)
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('keeps an answer only a few minutes, and a call that throws is a failed read', async () => {
    let at = 0
    const fetch = vi.fn().mockResolvedValue(answer)
    const loader = createPeopleFunnelLoader(fetch, () => at)
    await loader.load('p', 'v', 'steps', 1)
    at = PEOPLE_FUNNEL_KEEP_MS - 1
    await loader.load('p', 'v', 'steps', 1)
    expect(fetch).toHaveBeenCalledTimes(1)
    at = PEOPLE_FUNNEL_KEEP_MS
    await loader.load('p', 'v', 'steps', 1)
    expect(fetch).toHaveBeenCalledTimes(2)
    const sync = createPeopleFunnelLoader(() => {
      throw new Error('no bridge')
    })
    expect(await sync.load('p', 'v', 'steps', 7)).toMatchObject({ status: 'failed', reason: 'error' })
  })

  it('keeps an answer that says the view has no people funnel', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: false, reason: 'unsupported' })
    const loader = createPeopleFunnelLoader(fetch)
    expect(await loader.load('p', 'v', 'steps', 7)).toEqual({ status: 'failed', reason: 'unsupported' })
    await loader.load('p', 'v', 'steps', 7)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('what the card offers', () => {
  it('lists the tabs in order and only the ones with something to show', () => {
    expect(funnelTabsOffered(undefined, true)).toEqual(['totals'])
    expect(funnelTabsOffered(info(), true)).toEqual(['people', 'totals'])
    expect(funnelTabsOffered(info(), false)).toEqual(['people'])
    expect(funnelTabsOffered(info({ saved: true }), true)).toEqual(['people', 'totals', 'saved'])
    expect(funnelTabsOffered(info({ steps: false, saved: true }), true)).toEqual(['totals', 'saved'])
    expect(funnelTabsOffered(info({ steps: false, saved: true }), false)).toEqual(['saved'])
    expect(funnelTabsOffered(info({ steps: false, needsSignIn: true }), true)).toEqual(['people', 'totals'])
    expect(funnelTabsOffered(info({ steps: false }), false)).toEqual([])
  })

  it('works out the headline, the empty answer and the chart steps', () => {
    expect(peopleHeadline(funnel())).toEqual({ entered: 248, finished: 24, share: (24 / 248) * 100 })
    expect(peopleHeadline({ steps: steps([0, 0]) })).toEqual({ entered: 0, finished: 0 })
    expect(nobodyEntered({ steps: steps([0, 0]) })).toBe(true)
    expect(nobodyEntered({ steps: steps([5, 0]) })).toBe(false)
    expect(nobodyEntered({ steps: [] })).toBe(false)
    const cols = peopleColumnSteps({ steps: steps([200, 100, 50]) })
    expect(cols.map((c) => c.value)).toEqual([200, 100, 50])
    expect(cols[1]).toMatchObject({ ofFirst: 50, drop: { lost: 100, pct: 50 } })
    expect(cols[0]!.drop).toBeUndefined()
  })
})

describe('the funnel card', () => {
  const card = (v: MetricViewInfo, t: FunnelCardProps | null = totals(), extra: Record<string, unknown> = {}) => wrap(createElement(ViewFunnelCard, { profileId: 'acme', view: v, totals: t, ...extra }))
  const read = async (v: MetricViewInfo, result: PeopleFunnelResult, source: 'steps' | 'saved' = 'steps', days: 1 | 7 | 30 = 7) => {
    peopleFunnel.mockResolvedValueOnce(result)
    await peopleFunnelLoader().load('acme', v.id, source, source === 'steps' ? days : undefined)
  }
  /** The options of one switch of the card, by its test id. */
  const labels = (html: string, id = 'view-funnel-tabs') => {
    const at = html.indexOf(`data-testid="${id}"`)
    const end = html.indexOf('</div>', at)
    return at < 0 ? [] : [...html.slice(at, end).matchAll(/role="radio"[^>]*>(?:<[^>]*>)*([^<]+)</g)].map((m) => m[1])
  }

  it('without a people funnel is today\'s card, same markup, and nothing without totals', () => {
    const v = view()
    const props = totals()
    expect(card(v, props)).toBe(wrap(createElement(FunnelCard, props)))
    expect(card(v, props)).not.toContain('view-funnel-tabs')
    expect(card(v, null)).toBe('')
    expect(peopleFunnel).not.toHaveBeenCalled()
  })

  it('offers the tabs for each combination, Daily totals first shown', () => {
    expect(labels(card(view(info()), totals()))).toEqual(['By people', 'Daily totals'])
    expect(card(view(info()), totals())).toContain('data-tab="totals"')
    expect(labels(card(view(info({ saved: true })), totals()))).toEqual(['By people', 'Daily totals', 'Saved report'])
    expect(labels(card(view(info({ steps: false, saved: true })), totals()))).toEqual(['Daily totals', 'Saved report'])
    expect(labels(card(view(info({ steps: false, needsSignIn: true })), totals()))).toEqual(['By people', 'Daily totals'])
    expect(card(view(info({ steps: false })), null)).toBe('')
    // One tab alone has nothing to switch to.
    const alone = card(view(info({ saved: false })), null)
    expect(alone).not.toContain('view-funnel-tabs')
    expect(alone).toContain('data-tab="people"')
  })

  it('draws Daily totals unchanged inside one bordered card, without a second border or title', () => {
    const html = card(view(info()), totals())
    expect(html.match(/<h3/g)).toHaveLength(1)
    expect(html.match(/rounded-\[12px\] border border-border/g)).toHaveLength(1)
    expect(html).toContain('data-testid="funnel-chart-switch"')
    expect(html).toContain('data-testid="funnel-step"')
    expect(html).toContain('not the same people walking through the steps')
    expect(html).not.toContain('dashboard-funnel-title')
  })

  it('shows the remembered tab when it is offered, else Daily totals; and a pick is stored', () => {
    const v = view(info({ saved: true }))
    const key = metricsViewKey('acme', v.id)
    setPrefs({ metricsFunnelTab: { [key]: 'saved' } })
    expect(card(v)).toContain('data-tab="saved"')
    setPrefs({ metricsFunnelTab: { [key]: 'people' } })
    expect(card(v)).toContain('data-tab="people"')
    const w = view(info())
    setPrefs({ metricsFunnelTab: { [metricsViewKey('acme', w.id)]: 'saved' } })
    expect(card(w)).toContain('data-tab="totals"')
  })

  it('reads nothing on Daily totals, in either of its states', () => {
    card(view(info({ saved: true })))
    card(view(info({ saved: true })), totals())
    expect(peopleFunnel).not.toHaveBeenCalled()
  })

  it('the People tab: the headline, the days read, 7 days first, the same columns as Daily totals, the table and the button', async () => {
    const v = view(info())
    await read(v, ok(funnel()))
    setPrefs({ metricsFunnelTab: { [metricsViewKey('acme', v.id)]: 'people' } })
    const html = card(v)
    expect(html).toContain('24 of 248 finished · 9.7 %')
    expect(html).toContain('The same people, in order, within 7 days')
    expect(html).toMatch(/Sunday, March 1 to Saturday, March 7/)
    expect(html).toContain('data-testid="people-funnel-range"')
    expect(html).toMatch(/aria-checked="true"[^>]*>(?:<[^>]*>)*7 days</)
    expect(labels(html, 'people-funnel-range')).toEqual(['Yesterday', '7 days', '30 days'])
    expect(html.match(/data-testid="funnel-step"/g)).toHaveLength(3)
    expect(html).toContain('data-testid="funnel-columns"')
    expect(html).toContain('48 % of the step before')
    expect(html).toContain('20 % of the step before')
    expect(html).toContain('−128 · 52 % lost')
    expect(html).not.toContain('source-badge')
    expect(html.match(/data-testid="people-funnel-row"/g)).toHaveLength(3)
    expect(html).toContain('Open in Mixpanel')
    expect(html).not.toContain('people-funnel-skipped')
  })

  it('opens the report in the source from the button\'s url', async () => {
    const v = view(info())
    await read(v, ok(funnel()))
    const html = wrap(createElement(PeopleFunnelPanel, { profileId: 'acme', view: v, source: 'steps', days: 7, onDays: () => {} }))
    expect(html).toContain('data-testid="people-funnel-open"')
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('reads the range it is given, and the answer for the other range is not shown', async () => {
    const v = view(info())
    await read(v, ok(funnel({ steps: steps([1000, 500]) })), 'steps', 30)
    const panel = (days: 1 | 7 | 30) => wrap(createElement(PeopleFunnelPanel, { profileId: 'acme', view: v, source: 'steps', days, onDays: () => {} }))
    expect(panel(30)).toContain('500 of 1,000 finished · 50 %')
    expect(panel(7)).toContain('data-testid="people-funnel-skeleton"')
    expect(peopleFunnel).toHaveBeenCalledTimes(1)
    expect(peopleFunnel).toHaveBeenCalledWith('acme', v.id, 'steps', 30, undefined)
  })

  it('the Saved report tab: the report\'s name, its own period, no range switch', async () => {
    const v = view(info({ saved: true }))
    await read(v, ok(funnel({ source: 'saved', name: 'Checkout, last 30 days', ownRange: true, steps: steps([80, 40]) })), 'saved')
    setPrefs({ metricsFunnelTab: { [metricsViewKey('acme', v.id)]: 'saved' } })
    const html = card(v)
    expect(html).toContain('data-tab="saved"')
    expect(html).toContain('Checkout, last 30 days')
    expect(html).toContain('Shows the period the report was saved with.')
    expect(html).toContain('40 of 80 finished · 50 %')
    expect(html).toContain('Open in Mixpanel')
    expect(html).not.toContain('people-funnel-range')
    expect(html).not.toContain('people-funnel-window')
  })

  it('while the read is on its way it draws skeleton columns and no spinner', () => {
    const html = card(view(info()), null)
    expect(html).toContain('data-testid="people-funnel-skeleton"')
    expect(html).toContain('aria-busy="true"')
    expect(html).not.toContain('animate-spin')
    expect(html).not.toContain('funnel-columns')
  })

  const body = (state: PeopleFunnelState) => wrap(createElement(PeopleFunnelBody, { source: 'steps', state, days: 7, onDays: () => {}, onRetry: () => {}, windowDays: 7, skipped: [], needsSignIn: false, onOpen: () => {} }))

  it('a rejected read reads as a failed read with Retry', async () => {
    peopleFunnel.mockRejectedValueOnce(new Error('No handler registered'))
    const state = await peopleFunnelLoader().load('acme', view(info()).id, 'steps', 7)
    const html = body(state)
    expect(html).toContain('The people funnel could not be read.')
    expect(html).toContain('data-testid="people-funnel-retry"')
    expect(html).toContain('Try again')
    expect(html).toContain('role="alert"')
    expect(html).toContain('title="No handler registered"')
    expect(html).toContain('people-funnel-range')
  })

  it('a failed read in the source says the house wording for its code, with Retry', () => {
    const html = body({ status: 'ready', funnel: funnel({ steps: [], error: { code: 'auth', detail: 'HTTP 401' } }) })
    expect(html).toContain(translate('en', 'metrics.error.auth'))
    expect(html).toContain('title="HTTP 401"')
    expect(html).toContain('people-funnel-retry')
    expect(html).toContain('people-funnel-range')
  })

  it('out of budget says the budget wording, with Retry', () => {
    const html = body({ status: 'ready', funnel: funnel({ steps: [], stale: 'budget' }) })
    expect(html).toContain(translate('en', 'metrics.day.budget').replace(/'/g, '&#x27;'))
    expect(html).toContain('people-funnel-retry')
  })

  it('each answer that is not a funnel gets one plain sentence and no Retry', async () => {
    const sentences: Record<string, string> = {
      unsupported: 'does not sign in with your own account',
      noFunnel: 'has no people funnel',
      unknown: 'no longer in the metrics file',
      noFile: 'no metrics file',
      invalid: 'could not be asked for'
    }
    for (const [reason, text] of Object.entries(sentences)) {
      const v = view(info())
      await read(v, { ok: false, reason: reason as 'invalid' })
      const html = card(v, null)
      expect(html).toContain(text)
      expect(html).not.toContain('people-funnel-retry')
    }
  })

  it('needs sign-in: explains it, reads nothing, and offers Settings when it can', () => {
    const v = view(info({ steps: false, needsSignIn: true }))
    const html = card(v, null, { onOpenSettings: () => {} })
    expect(html).toContain('Sign in with Mixpanel')
    expect(html).toContain('data-testid="people-funnel-settings"')
    expect(html).not.toContain('people-funnel-range')
    expect(html).not.toContain('people-funnel-skeleton')
    expect(card(v, null)).not.toContain('people-funnel-settings')
    expect(peopleFunnel).not.toHaveBeenCalled()
  })

  it('says nobody entered when every step is 0', async () => {
    const v = view(info())
    await read(v, ok(funnel({ steps: steps([0, 0, 0]) })))
    const html = card(v, null)
    expect(html).toContain('Nobody entered in this period')
    expect(html).not.toContain('funnel-columns')
    expect(html).not.toContain('people-funnel-headline')
  })

  it('notes the steps left out, and that people may still finish when the range is shorter than the window', async () => {
    const v = view(info({ skipped: ['Paid', 'Shipped'], windowDays: 14 }))
    await read(v, ok(funnel({ windowDays: 14 })))
    const html = card(v, null)
    expect(html).toContain('Left out: Paid, Shipped: not app events.')
    expect(html).toContain('People who entered in this period may still finish: the window is 14 days.')
    const long = view(info({ windowDays: 7 }))
    await read(long, ok(funnel({ windowDays: 7 })))
    expect(card(long, null)).not.toContain('people-funnel-window')
    expect(card(long, null)).not.toContain('people-funnel-skipped')
  })

  it('draws 8 steps as rows with a bar each (columns that narrow cannot be read)', async () => {
    const v = view(info())
    await read(v, ok(funnel({ steps: steps([800, 700, 600, 500, 400, 300, 200, 100]) })))
    const html = card(v, null)
    expect(html).not.toContain('data-testid="funnel-column"')
    expect(html.match(/data-testid="people-funnel-bar"/g)).toHaveLength(8)
    expect(html.match(/data-testid="people-funnel-row"/g)).toHaveLength(8)
    expect(html).toContain('100 of 800 finished · 13 %')
  })

  it('has Spanish for every state it can draw', () => {
    expect(translate('es', 'metrics.people.headline', { finished: 24, entered: 248, pct: '9,7 %' })).toBe('24 de 248 terminaron · 9,7 %')
    expect(translate('es', 'metrics.funnelTab.saved')).toBe('Reporte guardado')
  })
})

describe('the campaigns of a view', () => {
  const day = (offset: number) => `2026-03-${String(10 + offset).padStart(2, '0')}`
  const row = (id: string, over: Partial<MetricRow> = {}): MetricRow => ({ id, label: id, kind: 'count', direction: 'downIsBad', type: 'moengage.campaign', days: [], ...over })
  const lead = row('orders', { label: 'Orders', type: 'mixpanel.event', days: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ day: day(i), value: i === 7 ? 70 : 100 })) })
  const v = (metrics: string[], markers?: string[]): MetricViewInfo => ({ id: 'v', label: 'V', metrics, logs: [], ...(markers ? { markers } : {}) })
  const render = (props: Partial<Parameters<typeof CampaignsRow>[0]> & { view: MetricViewInfo; rows: MetricRow[] }) => wrap(createElement(CampaignsRow, { profileId: 'acme', today: '2026-03-20', hasCampaignSource: true, ...props }))

  it('finds the newest stored day above 0', () => {
    expect(lastWentOut(row('c', { days: [{ day: day(0), value: 5 }, { day: day(3), value: 9 }, { day: day(4), value: 0 }] }))).toEqual({ day: day(3), value: 9 })
    expect(lastWentOut(row('c', { days: [{ day: day(0), value: 0 }] }))).toBeUndefined()
  })

  it('sets the campaigns against a metric that is not a campaign or a marker', () => {
    const push = row('push', { type: 'moengage.campaign', goal: { min: 600 } })
    const promo = row('promo', { type: 'moengage.campaign' })
    const orders = row('orders', { type: 'elastic.count' })
    const signups = row('signups', { type: 'mixpanel.event', goal: { min: 10 } })
    const view = (metrics: string[], extra: Partial<MetricViewInfo> = {}) => ({ ...v(metrics), ...extra })
    // A campaign with a goal is not the lead; the first other metric with a goal is.
    expect(viewLeadMetric(view(['push', 'orders', 'signups']), [push, orders, signups])?.id).toBe('signups')
    // Without a goal: the funnel's last step, else the first metric that is not a campaign or a marker.
    expect(viewLeadMetric(view(['promo', 'orders']), [promo, orders])?.id).toBe('orders')
    expect(viewLeadMetric(view(['orders', 'signups'], { markers: ['signups'] }), [orders, signups])?.id).toBe('orders')
    expect(viewLeadMetric(view(['signups', 'orders'], { funnel: { steps: [{ metric: 'signups', label: 'S' }, { metric: 'orders', label: 'O' }], reasons: [] } }), [{ ...signups, goal: undefined } as MetricRow, orders])?.id).toBe('orders')
    // Only campaigns: nothing to set them against, so the column is left out.
    expect(viewLeadMetric(view(['push', 'promo']), [push, promo])).toBeUndefined()
    expect(render({ view: v(['push', 'promo']), rows: [push, promo] })).not.toContain('that day</th>')
  })

  it('counts only complete days when told the day in course', () => {
    const days = [{ day: day(2), value: 7 }, { day: day(3), value: 9 }]
    // The day in course is still running: its number would be set against whole days.
    expect(lastWentOut(row('c', { days }), day(3))).toEqual({ day: day(2), value: 7 })
    expect(lastWentOut(row('c', { days }), day(4))).toEqual({ day: day(3), value: 9 })
    expect(lastWentOut(row('c', { days }), day(2))).toBeUndefined()
  })

  it('lists a campaign with when it last went out, its value, and how the lead metric did that day', () => {
    const welcome = row('welcome', { label: 'Welcome push', days: [{ day: day(2), value: 300 }, { day: day(7), value: 841 }, { day: day(8), value: 0 }] })
    const html = render({ view: v(['orders', 'welcome']), rows: [lead, welcome], lead })
    expect(html).toContain('data-testid="campaigns-row"')
    expect(html).toContain('>Campaigns<')
    // The title already says what the section is: no badge repeats it.
    expect(html).not.toContain('data-source-kind="campaigns"')
    expect(html).toContain('Welcome push')
    expect(html).toContain('Tuesday, March 17')
    expect(html).toContain('841')
    expect(html).toContain('Orders that day')
    expect(html).toContain('−30 %')
    expect(html.match(/data-testid="campaign-row"/g)).toHaveLength(1)
    expect(html).not.toContain('orders"')
  })

  it('has no lead column without a lead, and says when a campaign is not in the stored days', () => {
    const quiet = row('quiet', { label: 'Quiet push' })
    const html = render({ view: v(['quiet']), rows: [quiet] })
    expect(html).toContain('Not in the stored days')
    expect(html).not.toContain('that day</th>')
  })

  it('takes campaign metrics from the markers too, once each, and ignores other metrics', () => {
    const a = row('a')
    const html = render({ view: v(['a', 'orders'], ['a']), rows: [a, lead] })
    expect(html.match(/data-testid="campaign-row"/g)).toHaveLength(1)
  })

  it('lists at most 6, then says how many more', () => {
    const many = Array.from({ length: 9 }, (_, i) => row(`c${i}`, { days: [{ day: day(1), value: 1 }] }))
    const html = render({ view: v(many.map((m) => m.id)), rows: many })
    expect(html.match(/data-testid="campaign-row"/g)).toHaveLength(6)
    expect(html).toContain('and 3 more')
  })

  it('without a campaign in the view but a campaign source: a quiet line and a button to pick campaigns', () => {
    const onOpenSettings = vi.fn()
    const html = render({ view: v(['orders']), rows: [lead], onOpenSettings })
    expect(html).toContain('No campaign in this view yet.')
    expect(html).toContain('Pick campaigns')
    expect(html).not.toContain('campaigns-row')
    expect(render({ view: v(['orders']), rows: [lead] })).not.toContain('Pick campaigns')
  })

  it('without a campaign source: nothing at all', () => {
    expect(render({ view: v(['orders']), rows: [lead], hasCampaignSource: false })).toBe('')
  })
})

describe('a campaign opened in the campaigns of a view', () => {
  const row = (id: string, over: Partial<MetricRow> = {}): MetricRow => ({ id, label: id, kind: 'count', direction: 'downIsBad', type: 'moengage.campaign', days: [], ...over })
  const body = (state: CampaignDetailState) => wrap(createElement(CampaignDetailBody, { state, onRetry: () => undefined }))
  const campaign: CampaignDetail = {
    id: 'cmp-1',
    name: 'Weekend promotion',
    channel: 'PUSH',
    title: 'Weekend deals',
    message: 'Pay in installments this weekend.',
    fromDay: '2026-03-10',
    toDay: '2026-03-17',
    attributionHours: 36,
    totals: { attempted: 12000, sent: 10400, failed: 1600, delivery_rate: 71.2, impression: 7100, unique_impression: 7000, open: 0, click: 250, unique_click: 240, ctr: 3.5, revenue: 12 },
    goals: [
      { name: 'Order paid', event: 'order_paid', primary: true, viewed: { people: 31, times: 41, rate: 0.48 }, clicked: { people: 1, times: 4, rate: 0.87 } },
      { name: 'App opened' }
    ],
    platforms: [
      { platform: 'ANDROID', totals: { sent: 7600, click: 190, ctr: 3.6 } },
      { platform: 'IOS', totals: { sent: 2800 } }
    ]
  }

  it('gives each campaign a control that opens its detail, closed at first', () => {
    const html = wrap(createElement(CampaignsRow, { profileId: 'acme', today: '2026-03-20', hasCampaignSource: true, view: { id: 'v', label: 'V', metrics: ['welcome'], logs: [] }, rows: [row('welcome', { label: 'Welcome push' })] }))
    expect(html).toContain('data-testid="campaign-toggle"')
    expect(html).toContain('aria-expanded="false"')
    // It names the panel it controls only while that panel exists.
    expect(html).not.toContain('aria-controls')
    expect(html).toContain('Show what Welcome push sent and how it did')
    // Nothing is read until it is opened.
    expect(html).not.toContain('data-testid="campaign-detail"')
  })

  it('shows the known statistics the source gave, leaves out a count of 0 the channel lacks, and names the people of a count', () => {
    const shown = campaignStats(campaign.totals)
    expect(shown.map((s) => s.stat)).toEqual(['attempted', 'sent', 'failed', 'delivery_rate', 'impression', 'click', 'ctr'])
    expect(shown.find((s) => s.stat === 'click')).toMatchObject({ value: 250, people: 240, rate: false })
    expect(shown.find((s) => s.stat === 'delivery_rate')).toMatchObject({ value: 71.2, rate: true })
    // Sent always shows, also at 0; distinct people equal to the count are not repeated.
    expect(campaignStats({ sent: 0, click: 0 }).map((s) => s.stat)).toEqual(['sent'])
    expect(campaignStats({ sent: 5, click: 3, unique_click: 3 }).find((s) => s.stat === 'click')?.people).toBeUndefined()
  })

  it('draws what it said, its numbers, each goal both ways and the platforms', () => {
    const html = body({ status: 'ready', detail: { metricId: 'promo', campaign, readAt: 0 } })
    expect(html).toContain('What it said')
    expect(html).toContain('Weekend deals')
    expect(html).toContain('Pay in installments this weekend.')
    expect(html).toContain('10,400')
    expect(html).toContain('71.2 %')
    expect(html).toContain('240 people')
    expect(html).not.toContain('Opened')
    expect(html).toContain('Order paid')
    expect(html).toContain('Of those who saw it')
    expect(html).toContain('Of those who clicked')
    expect(html).toContain('main goal')
    expect(html).toContain('31 people')
    expect(html).toContain('0.48 %')
    expect(html).toContain('1 person')
    expect(html).toContain('No count')
    expect(html).toContain('ANDROID')
    expect(html).toContain('7,600')
    expect(html).toContain('A goal counts within 36 hours of the message.')
    expect(html).toContain('Tuesday, March 10')
  })

  it('leaves out the parts a campaign lacks, and the platform table for a single platform', () => {
    const html = body({ status: 'ready', detail: { metricId: 'promo', campaign: { id: 'cmp-2', fromDay: '2026-03-10', toDay: '2026-03-17', totals: { sent: 9 }, goals: [], platforms: [{ platform: 'WEB', totals: { sent: 9 } }] }, readAt: 0 } })
    expect(html).not.toContain('campaign-detail-message')
    expect(html).not.toContain('campaign-detail-goals')
    expect(html).not.toContain('campaign-detail-platforms')
    expect(html).toContain('Totals from Tuesday, March 10 to Tuesday, March 17.')
  })

  it('says when the numbers come from the app and offers to read the campaign again', () => {
    const { title: _title, message: _message, ...numbers } = campaign
    const html = body({ status: 'ready', detail: { metricId: 'promo', campaign: numbers, readAt: Date.UTC(2026, 2, 20, 12), storedAt: Date.UTC(2026, 2, 20, 12) } })
    expect(html).toContain('data-testid="campaign-detail-stored"')
    expect(html).toContain('Numbers stored on March 20')
    expect(html).toContain('What it said is not stored.')
    expect(html).toContain('Read again')
    expect(html).not.toContain('campaign-detail-message')
    // A campaign just read has no such line.
    expect(body({ status: 'ready', detail: { metricId: 'promo', campaign, readAt: 0 } })).not.toContain('campaign-detail-stored')
  })

  it('says what went wrong: reading, a source that cannot, a failed read with Retry, a spent budget', () => {
    expect(body({ status: 'loading' })).toContain('Reading the campaign…')
    expect(body(stateOfCampaignResult({ ok: false, reason: 'unsupported' }))).toContain('need a MoEngage connection that signs in')
    expect(body(stateOfCampaignResult({ ok: false, reason: 'unsupported' }))).not.toContain('campaign-detail-retry')
    const failed = body({ status: 'failed', reason: 'error', message: 'boom' })
    expect(failed).toContain('The campaign could not be read.')
    expect(failed).toContain('campaign-detail-retry')
    const refused = body({ status: 'ready', detail: { metricId: 'promo', readAt: 0, error: { code: 'auth', detail: 'sign in again' } } })
    expect(refused).toContain('campaign-detail-problem')
    expect(refused).toContain('title="sign in again"')
    expect(body({ status: 'ready', detail: { metricId: 'promo', readAt: 0, stale: 'budget' } })).toContain('campaign-detail-retry')
  })
})

describe('a view with several saved reports', () => {
  const reports = [
    { id: '20', label: 'Registration' },
    { id: '10' }
  ]

  it('shows the report picked while the view names it, else its first, and needs no choice with one report', () => {
    const people = info({ saved: true, savedReports: reports })
    expect(savedReportShown(people, undefined)).toBe('20')
    expect(savedReportShown(people, '10')).toBe('10')
    expect(savedReportShown(people, '99')).toBe('20')
    expect(savedReportShown(info({ saved: true }), '10')).toBeUndefined()
    expect(savedReportShown(undefined, '10')).toBeUndefined()
  })

  it('keeps the answer of each report apart', async () => {
    const fetch = vi.fn(async (_p: string, _v: string, _s: string, _d?: number, reportId?: string): Promise<PeopleFunnelResult> => ok(funnel({ source: 'saved', ...(reportId ? { reportId } : {}) })))
    const loader = createPeopleFunnelLoader(fetch as never)
    await loader.load('p', 'v', 'saved', undefined, '20')
    await loader.load('p', 'v', 'saved', undefined, '10')
    await loader.load('p', 'v', 'saved', undefined, '20')
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenLastCalledWith('p', 'v', 'saved', undefined, '10')
    expect(loader.peek('p', 'v', 'saved', undefined, '10')).toMatchObject({ status: 'ready', funnel: { reportId: '10' } })
    // A range does not split a saved report: it has its own period.
    expect(loader.peek('p', 'v', 'saved', 30, '10').status).toBe('ready')
  })

  it('offers the choice of report on the Saved report tab only, with each label or the report id', () => {
    const v = view(info({ steps: false, saved: true, savedReports: reports }))
    const html = wrap(createElement(ViewFunnelCard, { profileId: 'acme', view: v, totals: null }))
    expect(html).toContain('data-testid="view-funnel-reports"')
    expect(html).toContain('role="combobox"')
    expect(html).toContain('aria-label="Saved report"')
    const one = wrap(createElement(ViewFunnelCard, { profileId: 'acme', view: view(info({ steps: false, saved: true })), totals: null }))
    expect(one).not.toContain('data-testid="view-funnel-reports"')
  })
})

describe('a saved funnel of raw event names and many steps', () => {
  const names = ['shop_web_page_offer', 'shop_web_offer_approved_button_ask', 'shop_web_page_create_password', 'shop_web_page_address', 'shop_web_page_card', 'shop_web_page_phone', 'shop_web_code_check_ok', 'shop_web_page_offer_confirm', 'shop_web_button_offer_confirm', 'shop_web_page_pending']

  it('reads event names as words without the flow they all start with, and leaves labels the file gives alone', () => {
    expect(readableStepLabels(names)).toEqual(['Offer', 'Offer approved button ask', 'Create password', 'Address', 'Card', 'Phone', 'Code check ok', 'Offer confirm', 'Offer confirm', 'Pending'])
    expect(readableStepLabels(['Signed up', 'Placed an order'])).toEqual(['Signed up', 'Placed an order'])
    expect(readableStepLabels(['shop_offer', 'Placed'])).toEqual(['shop_offer', 'Placed'])
    // A name made only of the shared words keeps its last one.
    expect(readableStepLabels(['shop_web_page', 'shop_web_pay'])).toEqual(['Page', 'Pay'])
  })

  it('shows no drop where nobody was lost', () => {
    const cols = peopleColumnSteps({ steps: [{ label: 'a', count: 4 }, { label: 'b', count: 4, ofPrevious: 100, ofFirst: 100, lost: 0 }, { label: 'c', count: 2, ofPrevious: 50, ofFirst: 50, lost: 2 }] })
    expect(cols[1]!.drop).toBeUndefined()
    expect(cols[2]!.drop).toEqual({ lost: 2, pct: 50 })
  })

  it('draws more than six steps as rows with a bar each, readable names and the raw name on hover, without columns', () => {
    const counts = [100, 50, 50, 25, 25, 25, 25, 25, 20, 10]
    const steps = names.map((label, i) => ({ label, count: counts[i]!, ...(i > 0 ? { ofPrevious: (counts[i]! / counts[i - 1]!) * 100, ofFirst: counts[i]!, lost: counts[i - 1]! - counts[i]! } : {}) }))
    const html = wrap(createElement(PeopleFunnelBody, { source: 'saved', state: { status: 'ready', funnel: funnel({ source: 'saved', ownRange: true, steps, name: 'Checkout' }) }, days: 7, onDays: () => {}, onRetry: () => {}, windowDays: 7, skipped: [], needsSignIn: false, onOpen: () => {} }))
    expect(html.match(/data-testid="people-funnel-bar"/g)).toHaveLength(10)
    expect(html).not.toContain('data-testid="funnel-columns"')
    expect(html).toContain('>Offer approved button ask<')
    expect(html).toContain('title="shop_web_offer_approved_button_ask"')
    expect(html).not.toContain('−0')
    // Six steps or fewer keep the columns.
    const few = wrap(createElement(PeopleFunnelBody, { source: 'saved', state: { status: 'ready', funnel: funnel({ source: 'saved', ownRange: true, steps: steps.slice(0, 4) }) }, days: 7, onDays: () => {}, onRetry: () => {}, windowDays: 7, skipped: [], needsSignIn: false, onOpen: () => {} }))
    expect(few).not.toContain('data-testid="people-funnel-bar"')
  })
})
