import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DropdownMenu } from 'radix-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, TooltipProvider } from '../src/renderer/components/atoms'
import {
  ContextMenuArea,
  MENU_ITEM,
  MenuCheckItem,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  PageFrame,
  PageHeader,
  ROW_MENU_GROUP,
  RowMenuButton,
  SegmentedControl,
  segmentedKeyTarget,
  SideSheetPanel,
  Tabs,
  WindowHeader,
  WindowHeaderBar,
  windowHeaderInset
} from '../src/renderer/components/molecules'
import { escapeCloses, SIDE_SHEET_ATTR } from '../src/renderer/lib/closeOnEscape'
import { scrollAreaOf } from '../src/renderer/lib/rowAnchor'

const noop = () => {}
const render = (node: ReactNode) => renderToStaticMarkup(h(TooltipProvider, null, node))
afterEach(() => vi.unstubAllGlobals())

describe('PageFrame', () => {
  it('centres the page column at 1152 px with the padding of Plan and Health', () => {
    const out = render(h(PageFrame, null, 'body'))
    expect(out).toContain('data-page-frame="page"')
    expect(out).toContain('mx-auto max-w-6xl')
    expect(out).toContain('px-8 py-7')
  })

  it('grows to 1600 px for wide screens and has no limit for split screens', () => {
    expect(render(h(PageFrame, { width: 'wide', children: 'x' }))).toContain('max-w-[1600px]')
    const full = render(h(PageFrame, { width: 'full', children: 'x' }))
    expect(full).toContain('data-page-frame="full"')
    expect(full).not.toMatch(/max-w-/)
    expect(full).not.toContain('mx-auto')
  })
})

describe('PageHeader', () => {
  it('shows the name as the h1 and one muted subtitle line', () => {
    const out = render(h(PageHeader, { title: 'Plan', subtitle: 'Today and what is next' }))
    expect(out).toContain('<h1 class="truncate text-2xl font-semibold tracking-tight">Plan</h1>')
    expect(out).toContain('text-base text-muted">Today and what is next</p>')
    // Nothing at the right: no empty cluster.
    expect(out).not.toContain('data-page-actions')
  })

  it('keeps the right cluster in order: status, refresh, secondary actions, primary', () => {
    const out = render(
      h(PageHeader, {
        title: 'Health',
        primary: h(Button, { variant: 'primary' }, 'PRIMARY'),
        actions: h(Button, null, 'SECONDARY'),
        refresh: h(Button, null, 'REFRESH'),
        status: 'STATUS'
      })
    )
    const at = (s: string) => out.indexOf(s)
    expect(at('STATUS')).toBeGreaterThan(0)
    expect(at('STATUS')).toBeLessThan(at('REFRESH'))
    expect(at('REFRESH')).toBeLessThan(at('SECONDARY'))
    expect(at('SECONDARY')).toBeLessThan(at('PRIMARY'))
  })

  it('puts the tabs under the title row, so the cluster does not move with them', () => {
    const out = render(h(PageHeader, { title: 'Usage', status: 'STATUS', tabs: h('div', { role: 'tablist' }, 'TABS') }))
    expect(out.indexOf('data-page-actions')).toBeLessThan(out.indexOf('TABS'))
    // The cluster sits in the same row as the h1, before the tabs.
    expect(out.indexOf('<h1')).toBeLessThan(out.indexOf('data-page-actions'))
  })

  it('with a title slot, shows the tabs as the title and keeps the name as a hidden h1', () => {
    const out = render(h(PageHeader, { title: 'Health', titleSlot: h('div', { role: 'tablist' }, 'TABS'), status: 'STATUS' }))
    expect(out).toContain('<h1 class="sr-only">Health</h1>')
    expect(out).not.toContain('text-2xl')
    // One row: the tabs, then the cluster, over one rule.
    expect(out.indexOf('TABS')).toBeLessThan(out.indexOf('STATUS'))
    expect(out).toContain('border-b border-border')
  })
})

describe('SegmentedControl', () => {
  const options = [
    { value: 'open', label: 'Open', count: 4 },
    { value: 'merged', label: 'Merged', count: null },
    { value: 'closed', label: 'Closed', disabled: true }
  ] as const
  const control = (value: 'open' | 'merged' | 'closed', extra: object = {}) =>
    render(h(SegmentedControl<'open' | 'merged' | 'closed'>, { label: 'Pull requests', value, options: [...options], onChange: noop, ...extra }))

  it('is a labelled radio group with the chosen option checked and the only tab stop', () => {
    const out = control('merged')
    expect(out).toContain('role="radiogroup" aria-label="Pull requests"')
    const radios = [...out.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map((m) => m[0])
    expect(radios).toHaveLength(3)
    expect(radios[0]).toContain('aria-checked="false"')
    expect(radios[0]).toContain('tabindex="-1"')
    expect(radios[1]).toContain('aria-checked="true"')
    expect(radios[1]).toContain('tabindex="0"')
    expect(radios[1]).toContain('bg-surface-raised font-semibold')
    expect(radios[2]).toContain('disabled=""')
  })

  it('falls back to the first option it can choose as the tab stop when nothing matches', () => {
    const radios = [...control('closed').matchAll(/<button[^>]*role="radio"[^>]*>/g)].map((m) => m[0])
    expect(radios[0]).toContain('tabindex="0"')
    expect(radios[2]).toContain('tabindex="-1"')
  })

  it('has equal slots and keeps the room of a count that has not loaded yet', () => {
    const out = control('open')
    expect(out).toContain('auto-cols-fr grid-flow-col')
    // The count of Open, the empty but reserved count of Merged, and none for Closed.
    const counts = [...out.matchAll(/<span class="min-w-\[2ch\][^"]*">([^<]*)<\/span>/g)].map((m) => m[1])
    expect(counts).toEqual(['4', ''])
    // Each label is laid out in both weights, so choosing an option does not widen it.
    expect(out).toContain('aria-hidden="true" class="invisible col-start-1 row-start-1 h-0 truncate font-semibold">Merged</span>')
  })

  it('has two sizes, 24 and 28 px, and can fill its container', () => {
    expect(control('open', { size: 'sm' })).toContain('h-6 px-1.5 text-xs')
    expect(control('open')).toContain('h-7 px-2 text-sm')
    expect(control('open', { fill: true })).toContain('grid w-full')
    expect(control('open')).toContain('inline-grid')
  })

  it('moves with the arrows, Home and End, wrapping and skipping disabled options', () => {
    const disabled = [false, false, true, false]
    expect(segmentedKeyTarget('ArrowRight', 0, disabled)).toBe(1)
    expect(segmentedKeyTarget('ArrowRight', 1, disabled)).toBe(3)
    expect(segmentedKeyTarget('ArrowDown', 3, disabled)).toBe(0)
    expect(segmentedKeyTarget('ArrowLeft', 0, disabled)).toBe(3)
    expect(segmentedKeyTarget('ArrowUp', 3, disabled)).toBe(1)
    expect(segmentedKeyTarget('Home', 3, [true, false, false])).toBe(1)
    expect(segmentedKeyTarget('End', 0, [false, false, true])).toBe(1)
    expect(segmentedKeyTarget('Enter', 0, disabled)).toBeNull()
    expect(segmentedKeyTarget('ArrowRight', 0, [true, true])).toBeNull()
  })
})

describe('Tabs', () => {
  it('names a tab on hover with the Tooltip atom, without losing which tab is chosen', () => {
    const out = render(
      h(Tabs, {
        label: 'Environment',
        value: 'prod',
        onChange: noop,
        items: [
          { value: 'prod', label: 'Production', tooltip: 'Healthy', content: 'P' },
          { value: 'dev', label: 'Development', content: 'D' }
        ]
      })
    )
    const tabs = [...out.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0])
    expect(tabs[0]).toContain('data-state="active"')
    expect(tabs[1]).toContain('data-state="inactive"')
    // The tooltip's trigger is the wrapper, which carries its own state.
    expect(out).toMatch(/<span class="inline-flex shrink-0" data-state="closed"><button[^>]*role="tab"/)
    expect(out).not.toContain('title=')
  })
})

describe('Menu', () => {
  const open = (children: ReactNode) => render(h(DropdownMenu.Root, { open: true }, h(DropdownMenu.Trigger, null, 'menu'), h(DropdownMenu.Content, null, children)))

  it('draws items 32 px high with an icon, a label and a shortcut hint', () => {
    const out = open([h(MenuLabel, { key: 'l', children: 'Resume' }), h(MenuItem, { key: 'i', icon: h('svg'), shortcut: 'Enter', onSelect: noop, children: 'Resume in the app' }), h(MenuSeparator, { key: 's' })])
    expect(MENU_ITEM).toContain('h-8')
    expect(out).toContain('role="menuitem"')
    expect(out).toContain('Resume in the app')
    expect(out).toContain('text-xs text-subtle">Enter</span>')
    expect(out).toContain('text-xs font-medium text-subtle">Resume</div>')
    expect(out).toContain('role="separator"')
    expect(out).toContain('data-[highlighted]:bg-accent-soft')
  })

  it('marks a destructive item in red, without the accent tint', () => {
    const out = open(h(MenuItem, { danger: true, onSelect: noop, children: 'Delete' }))
    expect(out).toContain('text-danger data-[highlighted]:bg-danger-soft')
    expect(out).not.toContain('bg-accent-soft')
  })

  it('checks a check item', () => {
    const out = open([h(MenuCheckItem, { key: 'a', checked: true, onCheckedChange: noop, children: 'Only starred' }), h(MenuCheckItem, { key: 'b', checked: false, onCheckedChange: noop, children: 'Show hidden' })])
    expect(out).toContain('role="menuitemcheckbox" aria-checked="true"')
    expect(out).toContain('role="menuitemcheckbox" aria-checked="false"')
  })

  it('shows the row "⋯" only on hover or focus of its row, and keeps it when asked', () => {
    expect(ROW_MENU_GROUP).toBe('group/row')
    const hidden = render(h(RowMenuButton, { children: h(MenuItem, { onSelect: noop, children: 'Copy' }) }))
    expect(hidden).toContain('aria-label="More actions"')
    expect(hidden).toContain('aria-haspopup="menu"')
    expect(hidden).toContain('opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100')
    // The row's right-click menu holds it in view as well.
    expect(hidden).toContain('group-data-[state=open]/row:opacity-100')
    expect(hidden).toContain('focus-visible:opacity-100')
    expect(hidden).toContain('data-row-menu="closed"')
    const shown = render(h(RowMenuButton, { visible: true, label: 'More actions for DEMO-123', children: h(MenuItem, { onSelect: noop, children: 'Copy' }) }))
    expect(shown).toContain('aria-label="More actions for DEMO-123"')
    expect(shown).not.toContain('opacity-0')
  })

  it('makes a right-click area of its child, or leaves the child alone when off', () => {
    const row = h('li', { 'data-testid': 'row' }, 'A row')
    expect(render(h(ContextMenuArea, { menu: h(MenuItem, { onSelect: noop, children: 'Copy' }), children: row }))).toContain('data-state="closed"')
    expect(render(h(ContextMenuArea, { menu: null, enabled: false, children: row }))).toBe('<li data-testid="row">A row</li>')
  })
})

describe('SideSheet', () => {
  const panel = (width: number, extra: object = {}) =>
    render(h(SideSheetPanel, { label: 'Details of DEMO-123', title: h('h2', null, 'DEMO-123'), width, onWidth: noop, min: 380, max: 900, defaultWidth: 520, onClose: noop, top: 48, children: 'BODY', ...extra }))

  it('is a labelled region under the top bar, as wide as asked, marked as a sheet', () => {
    const out = panel(520)
    expect(out).toMatch(/^<aside aria-label="Details of DEMO-123"/)
    expect(out).toContain(`${SIDE_SHEET_ATTR}=""`)
    expect(out).toContain('top:48px;width:520px')
    expect(out).toContain('BODY')
  })

  it('has a resize edge with its range, a widen button and a close button', () => {
    const out = panel(520)
    expect(out).toContain('role="separator"')
    expect(out).toContain('aria-valuemin="380" aria-valuemax="900" aria-valuenow="520"')
    expect(out).toContain('aria-label="Resize the panel"')
    expect(out).toContain('aria-label="Widen the panel"')
    expect(out).toContain('aria-label="Close"')
    // At its widest the button offers the usual width back.
    expect(panel(900)).toContain('aria-label="Back to the usual width"')
  })

  it('starts under the screen scroll area even when the page fits and nothing overflows', () => {
    type Node = { name: string; overflowY: string; top: number; parentElement: Node | null; getBoundingClientRect: () => { top: number } }
    const node = (name: string, overflowY: string, top: number, parent: Node | null): Node => ({ name, overflowY, top, parentElement: parent, getBoundingClientRect: () => ({ top }) })
    const body = node('body', 'visible', 0, null)
    // The main column scrolls (overflow-y auto) but its page is short: it still counts.
    const main = node('main', 'auto', 48, body)
    const page = node('page', 'visible', 48, main)
    const anchor = node('anchor', 'visible', 0, page)
    expect(scrollAreaOf(anchor, (n) => n.overflowY)?.name).toBe('main')
    expect(scrollAreaOf(node('x', 'auto', 0, node('y', 'scroll', 60, body)), (n) => n.overflowY)?.name).toBe('y')
    // A hidden overflow is not a scroll area; with none the sheet starts at the top.
    expect(scrollAreaOf(node('a', 'visible', 0, node('b', 'hidden', 10, body)), (n) => n.overflowY)).toBeNull()
  })

  it('shows header actions before widen and close, and a footer only when given', () => {
    const out = panel(520, { actions: h(Button, null, 'ACTION'), footer: h(Button, { variant: 'primary' }, 'SAVE') })
    expect(out.indexOf('ACTION')).toBeLessThan(out.indexOf('Widen the panel'))
    expect(out).toContain('<footer')
    expect(out).toContain('SAVE')
    expect(panel(520)).not.toContain('<footer')
  })
})

describe('WindowHeader', () => {
  const bar = (platform: 'mac' | 'windows' | 'linux', extra: object = {}) => render(h(WindowHeaderBar, { platform, title: 'Add sign-in with a single provider', ...extra }))

  it('is one 48 px drag bar, with room for the window buttons of each platform', () => {
    const mac = bar('mac')
    expect(mac).toContain('drag-region flex h-12')
    expect(mac).toContain('pl-22')
    expect(windowHeaderInset('windows')).toContain('pr-36')
    expect(bar('linux')).toContain('pr-36')
    expect(bar('linux')).not.toContain('pl-22')
  })

  it('shows the identity, the title as the h1, a context pill and the actions out of the drag region', () => {
    const out = bar('mac', { identity: 'DEMO-123', identityKind: 'key', context: 'Production', contextTone: 'success', actions: h(Button, { variant: 'primary' }, 'Talk') })
    expect(out).toContain('font-mono text-accent">DEMO-123</span>')
    expect(out).toContain('data-window-title="true">Add sign-in with a single provider</h1>')
    expect(out).toContain('Production</span>')
    expect(out).toContain('bg-success')
    expect(out).toContain('role="toolbar" aria-label="Window actions"')
    expect(out).toContain('-webkit-app-region:no-drag')
    expect(out.indexOf('DEMO-123')).toBeLessThan(out.indexOf('Add sign-in'))
  })

  it('names a kind in muted text, and adds a "More" menu after the actions', () => {
    const out = bar('mac', { identity: 'Inbox', menu: h(MenuItem, { onSelect: noop, children: 'Copy link' }) })
    expect(out).toContain('text-muted">Inbox</span>')
    expect(out).toContain('aria-label="More"')
    expect(out).toContain('data-testid="window-more"')
  })

  it('reads the platform from the preload bridge when not given', () => {
    vi.stubGlobal('window', { hub: { platform: 'windows' } })
    expect(render(h(WindowHeader, { title: 'Checkout' }))).toContain('pr-36')
  })
})

describe('Escape', () => {
  const doc = (open: string[] = [], active: Partial<HTMLElement> | null = null) => ({
    activeElement: active as Element | null,
    querySelector: (selectors: string) => (selectors.split(',').some((s) => open.includes(s.trim())) ? ({} as Element) : null)
  })
  const esc = { key: 'Escape', defaultPrevented: false }

  it('closes when nothing is open over the page and no field is being edited', () => {
    expect(escapeCloses(esc, doc())).toBe(true)
    expect(escapeCloses({ ...esc, key: 'Enter' }, doc())).toBe(false)
    expect(escapeCloses({ ...esc, defaultPrevented: true }, doc())).toBe(false)
    expect(escapeCloses({ ...esc, isComposing: true }, doc())).toBe(false)
  })

  it('leaves Escape to an open dialog, menu, list or side sheet', () => {
    expect(escapeCloses(esc, doc(['[role="dialog"]']))).toBe(false)
    expect(escapeCloses(esc, doc(['[role="menu"]']))).toBe(false)
    expect(escapeCloses(esc, doc(['[role="listbox"]']))).toBe(false)
    expect(escapeCloses(esc, doc([`[${SIDE_SHEET_ATTR}]`]))).toBe(false)
    // The sheet itself is that layer: only what opened over it goes first.
    expect(escapeCloses(esc, doc([`[${SIDE_SHEET_ATTR}]`]), { sheets: false })).toBe(true)
  })

  it('does not close while a field is being edited', () => {
    expect(escapeCloses(esc, doc([], { tagName: 'INPUT' }))).toBe(false)
    expect(escapeCloses(esc, doc([], { tagName: 'TEXTAREA' }))).toBe(false)
    expect(escapeCloses(esc, doc([], { tagName: 'DIV', isContentEditable: true }))).toBe(false)
    expect(escapeCloses(esc, doc([], { tagName: 'BUTTON' }))).toBe(true)
  })
})
