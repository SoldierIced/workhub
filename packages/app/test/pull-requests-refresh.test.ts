import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PullRequest, PullRequestDetail } from '@workhub/core'
import { TooltipProvider } from '../src/renderer/components/atoms'
import { ModeSwitch, ScopeSelect, SearchRow } from '../src/renderer/screens/pullRequests/ListHeader'
import { PrWindowBar } from '../src/renderer/screens/pullRequests/PrWindowBar'
import { Conversation, REVIEW_ACTIONS } from '../src/renderer/screens/pullRequests/PullRequestDetail'

const noop = () => {}
const render = (node: ReactNode) => renderToStaticMarkup(h(TooltipProvider, { children: node }))
const counts = { toReview: 4, mine: 5, stale: 1, all: 10 }

describe('the list header: Open | Merged and a scope select (q13 A)', () => {
  it('offers two modes in one radio group, each with its count', () => {
    const out = render(h(ModeSwitch, { mode: 'open', onChange: noop, openCount: 10, mergedCount: 44 }))
    expect(out).toContain('role="radiogroup"')
    expect(out).toContain('aria-label="Open or merged pull requests"')
    expect(out.match(/role="radio"/g)).toHaveLength(2)
    expect(out).toMatch(/data-testid="pr-mode-open"[^>]*>.*Open.*10/)
    expect(out).toMatch(/data-testid="pr-mode-merged"[^>]*>.*Merged.*44/)
    // The slots share the column, so a count that arrives moves nothing.
    expect(out).toContain('grid w-full')
  })

  it('keeps the room of a count that is not known yet', () => {
    const out = render(h(ModeSwitch, { mode: 'merged', onChange: noop, openCount: null, mergedCount: null }))
    expect(out.match(/min-w-\[2ch\]/g)).toHaveLength(2)
    expect(out).toMatch(/aria-checked="true"[^>]*data-testid="pr-mode-merged"|data-testid="pr-mode-merged"[^>]*aria-checked="true"/)
  })

  it('shows the chosen scope and its count in the closed select, at a fixed width', () => {
    const out = render(h(ScopeSelect, { value: 'stale', onChange: noop, counts }))
    expect(out).toContain('role="combobox"')
    expect(out).toContain('aria-label="Which open pull requests"')
    expect(out).toContain('w-37')
    expect(out).toMatch(/Stale.*>1</)
  })

  it('puts the select beside the search for the open ones', () => {
    const out = render(h(SearchRow, { mode: 'open', value: 'toReview', onChange: noop, counts, query: '', onQuery: noop }))
    expect(out).toContain('data-testid="pr-scope"')
    expect(out).toContain('placeholder="Search"')
    expect(out).toContain('aria-label="Search by title, author, branch or ticket"')
  })

  it('leaves the search alone in the row for the merged ones', () => {
    const out = render(h(SearchRow, { mode: 'merged', value: 'toReview', onChange: noop, counts, query: 'retry', onQuery: noop }))
    expect(out).not.toContain('role="combobox"')
    expect(out).toContain('value="retry"')
    expect(out).toContain('aria-label="Search by title, author or branch"')
  })
})

describe('one filled button in a pull request (q03 A)', () => {
  it('draws Approve, Comment and Request changes without fill: Merge is the one filled button', () => {
    expect(REVIEW_ACTIONS.map((a) => [a.action, a.variant])).toEqual([
      ['comment', 'secondary'],
      ['requestChanges', 'danger'],
      ['approve', 'secondary']
    ])
  })

  it("draws the composer's Comment bordered, not filled", () => {
    const pr = { provider: 'github', owner: 'acme', repo: 'web', number: 12, url: 'https://github.com/acme/web/pull/12', title: 'Add retries', author: 'ana', branch: 'feat/retries', base: 'main', state: 'open', isDraft: false, reviewDecision: 'none', ci: 'success', mergeable: 'mergeable', additions: 1, deletions: 1, changedFiles: 1, updatedAt: 1000, headSha: 'sha1' } as PullRequest
    const detail = { ...pr, body: 'Adds retries.', labels: [], requestedReviewers: [], reviews: [], comments: [], threads: [], commits: [], checks: [] } as unknown as PullRequestDetail
    const out = render(h(Conversation, { detail, profileId: null, tickets: [], canComment: true, canReply: false, onComment: async () => null, onReply: async () => null, onShowChecks: noop }))
    const send = out.match(/<button[^>]*data-testid="pr-composer-send"[^>]*>/)?.[0] ?? ''
    expect(send).not.toBe('')
    expect(send).toContain('border-border')
    expect(send).not.toContain('bg-accent')
  })
})

describe('the pull request window bar (q12 B)', () => {
  const bar = (props: Partial<Parameters<typeof PrWindowBar>[0]> = {}) =>
    render(
      h(PrWindowBar, {
        name: 'web#12',
        title: 'Add retries to the webhook sender',
        refreshing: false,
        onCopyLink: noop,
        onOpenBrowser: noop,
        onShowInWorkhub: noop,
        onRefresh: noop,
        platform: 'mac',
        ...props
      })
    )

  it('is one 48 px draggable bar with the repo#number, the title and "More"', () => {
    const out = bar()
    expect(out).toContain('data-testid="pr-window-bar"')
    expect(out).toContain('drag-region')
    expect(out).toContain('h-12')
    expect(out).toMatch(/font-mono[^"]*text-accent[^>]*>web#12</)
    expect(out).toMatch(/<h1[^>]*>Add retries to the webhook sender<\/h1>/)
    expect(out).toContain('data-testid="window-more"')
    // The copy, browser, show and refresh actions are in "More", not drawn in the bar.
    expect(out).not.toContain('Copy link')
    expect(out).not.toContain('animate-spin')
  })

  it('shows a spinner while the pull request is read again', () => {
    expect(bar({ refreshing: true })).toContain('animate-spin')
  })

  it('names the window "Pull request" before the first read, with no identity yet', () => {
    const out = bar({ name: undefined, title: 'Pull request' })
    expect(out).not.toContain('font-mono')
    expect(out).toMatch(/<h1[^>]*>Pull request<\/h1>/)
  })
})
