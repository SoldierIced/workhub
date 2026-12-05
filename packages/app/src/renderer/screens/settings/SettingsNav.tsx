import { Bell, Bot, ChevronDown, ChevronRight, Languages, MessageSquareText, Plug, Search, SlidersHorizontal, Smartphone, Users } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { profileColor, type Profile } from '@workhub/core'
import { IconButton, Tooltip } from '../../components/atoms'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { SCREEN_ROWS } from './profileSummary'
import {
  HEALTH_PAGES,
  HEALTH_PAGE_LABEL,
  needsSavedProfile,
  PROFILE_CHILD_PAGES,
  PROFILE_TABS,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
  type HealthPage,
  type ProfileScreen,
  type ProfileTab,
  type SettingsNavGroup,
  type SettingsSectionId
} from './sections'

const ICON: Record<SettingsSectionId, ReactNode> = {
  general: <Languages className="size-4" aria-hidden />,
  notifications: <Bell className="size-4" aria-hidden />,
  agents: <Bot className="size-4" aria-hidden />,
  connections: <Plug className="size-4" aria-hidden />,
  remote: <Smartphone className="size-4" aria-hidden />,
  profiles: <Users className="size-4" aria-hidden />,
  prompts: <MessageSquareText className="size-4" aria-hidden />,
  advanced: <SlidersHorizontal className="size-4" aria-hidden />
}

/** The screens listed under a profile's Screens page: those with settings to open. */
export const NAV_SCREENS = SCREEN_ROWS.filter((row) => row.settings)

/** The group that stays at the bottom of the navigation, reachable however long the rest grows. */
const PINNED_GROUP: SettingsNavGroup = 'advanced'

/** Where a profile's entry (or one of its children) leads when that profile is not the open one. */
export interface ProfilePlace {
  page?: ProfileTab
  screen?: ProfileScreen
  healthPage?: HealthPage
}

export interface SettingsNavProps {
  section: SettingsSectionId
  onSection: (section: SettingsSectionId) => void
  /** Sections with a stored-config problem: they get a red dot. */
  withIssues: ReadonlySet<SettingsSectionId>
  profiles: readonly Profile[]
  activeProfileId: string | null
  /** The profile open in Profiles: its id, null for a new one, undefined when the list shows. */
  openProfileId: string | null | undefined
  /** Opens a profile: on its own page, or on the page (and screen) of `place`. */
  onProfile: (id: string, place?: ProfilePlace) => void
  /** The page of the open profile on screen. */
  openProfileTab?: ProfileTab
  /** Shows another page of the open profile (its children in the navigation). */
  onProfilePage?: (tab: ProfileTab) => void
  /** The screen under Screens that is marked as the current page (its row open on the Screens page). */
  currentScreen?: ProfileScreen | null
  /** Opens one screen's row on the open profile's Screens page. */
  onScreen?: (screen: ProfileScreen) => void
  /** The Health page open (null: Health closed, its pages not listed). */
  healthPage?: HealthPage | null
  /** Shows a Health page (the Screens page, Health open on it); null closes the list. */
  onHealthPage?: (page: HealthPage | null) => void
  /** The colour a new profile (open, not saved yet) gets: the dot of its entry. */
  newProfileColor?: string
  query: string
  onQuery: (query: string) => void
  onSearchKey: (e: KeyboardEvent<HTMLInputElement>) => void
  searchRef: RefObject<HTMLInputElement | null>
  groupLabel: (group: SettingsNavGroup) => string
  /** What the navigation starts out remembering of earlier profiles (tests; the window starts empty). */
  initialMemory?: ProfileNavMemory
}

const itemClass = (current: boolean, unavailable = false) =>
  cn(
    'flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none',
    current ? 'bg-accent-soft font-medium text-text' : unavailable ? 'cursor-default text-muted opacity-45' : 'text-muted hover:bg-surface-hover hover:text-text'
  )

/** The room of a chevron, so every label of one level starts at the same x. */
const Spacer = () => <span className="inline-block size-3.5 shrink-0" aria-hidden />

/** Up and Down (and Home, End) move between the entries of the navigation. */
function moveFocus(e: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const target = e.target as HTMLElement
  if (!target.matches('[data-nav-item]')) return
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-nav-item]:not(:disabled)')]
  const at = items.indexOf(target as HTMLButtonElement)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : at + (e.key === 'ArrowDown' ? 1 : -1)
  const item = items[next]
  if (!item) return
  e.preventDefault()
  item.focus()
}

/**
 * Settings' left column, 232 px: the search box, then the sections by group. Profiles lists every
 * profile under it; the open one is a section of its own whose pages (Folders, Screens with each
 * screen under it, Agents, Sessions and links) are its children, and a profile opened before keeps
 * its pages listed. The groups above Advanced scroll when they grow taller than the window, with an
 * edge at the top once scrolled; Advanced stays at the bottom, and the current page is kept in view.
 */
export function SettingsNav(props: SettingsNavProps) {
  const { t } = useI18n()
  const scroller = useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  // The groups above Advanced scroll on their own: a rule over Advanced says there is more above.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const check = () => {
      setOverflows(el.scrollHeight > el.clientHeight + 1)
      setScrolled(el.scrollTop > 0)
    }
    check()
    const observer = new ResizeObserver(check)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [])

  // Profiles opened before keep their shape when another one opens (see ProfileNavMemory).
  const openId = props.section === 'profiles' ? props.openProfileId : undefined
  const [stored, setStored] = useState<ProfileNavMemory>(props.initialMemory ?? EMPTY_NAV_MEMORY)
  const memory = rememberOpenProfile(stored, openId, props.healthPage ?? null)
  useEffect(() => setStored((m) => rememberOpenProfile(m, openId, props.healthPage ?? null)), [openId, props.healthPage])
  const toggleScreens = (id: string) =>
    setStored((m) => ({ ...m, screensFolded: m.screensFolded.includes(id) ? m.screensFolded.filter((x) => x !== id) : [...m.screensFolded, id] }))

  // A click never moves the entry clicked: when what is above it changes height, the list scrolls by as much.
  const clicked = useRef<{ el: HTMLElement; top: number } | null>(null)
  const onClickCapture = (e: MouseEvent<HTMLElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-nav-item]')
    clicked.current = el && scroller.current?.contains(el) ? { el, top: el.getBoundingClientRect().top } : null
  }
  useLayoutEffect(() => {
    const was = clicked.current
    const el = scroller.current
    if (!was || !el) return
    clicked.current = null
    if (!was.el.isConnected) return
    const moved = was.el.getBoundingClientRect().top - was.top
    if (Math.abs(moved) >= 1) el.scrollTop += moved
  })

  const currentKey = [props.section, props.openProfileId ?? '', props.openProfileTab ?? '', props.currentScreen ?? '', props.healthPage ?? '', props.query ? 'q' : ''].join('|')
  // The current page is always in view, also when it was opened from elsewhere (a link, a search hit).
  useEffect(() => {
    const current = scroller.current?.querySelector<HTMLElement>('[aria-current="page"]')
    current?.scrollIntoView({ block: 'nearest' })
  }, [currentKey, stored.screensFolded])

  const group = (id: SettingsNavGroup) => {
    const items = SETTINGS_SECTIONS.filter((s) => s.group === id)
    return (
      <div key={id} className="flex flex-col gap-0.5" data-testid={`settings-nav-group-${id}`}>
        <span className="px-2 pb-1 text-xs font-semibold tracking-wide text-subtle uppercase">{props.groupLabel(id)}</span>
        {items.map((s) => {
          // With a profile open, the profile (or its page) is the current page, not the list.
          const profileOpen = props.section === 'profiles' && props.openProfileId !== undefined
          const current = s.id === props.section && !props.query && !(s.id === 'profiles' && profileOpen)
          return (
            <div key={s.id} className="flex flex-col gap-0.5">
              <button type="button" data-nav-item aria-current={current ? 'page' : undefined} data-testid={`settings-nav-${s.id}`} onClick={() => props.onSection(s.id)} className={itemClass(current)}>
                <span className={current ? 'text-accent' : 'text-subtle'}>{ICON[s.id]}</span>
                <span className="min-w-0 flex-1 truncate">{t(s.label)}</span>
                {props.withIssues.has(s.id) && (
                  <Tooltip content={t('settings.nav.hasIssues')} side="right">
                    <span className="size-2 shrink-0 rounded-full bg-danger" role="img" aria-label={t('settings.nav.hasIssues')} data-testid={`settings-nav-issue-${s.id}`} />
                  </Tooltip>
                )}
              </button>
              {s.id === 'profiles' && !props.query && <ProfilesNav {...props} memory={memory} onToggleScreens={toggleScreens} />}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <nav aria-label={t('settings.navLabel')} onKeyDown={moveFocus} onClickCapture={onClickCapture} className="flex w-[232px] shrink-0 flex-col border-r border-border bg-surface" data-testid="settings-nav">
      <div className="relative mx-3 mt-4 mb-2 shrink-0">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" aria-hidden />
        <input
          ref={props.searchRef}
          type="search"
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
          onKeyDown={props.onSearchKey}
          placeholder={t('settings.search.placeholder')}
          aria-label={t('settings.search.placeholder')}
          spellCheck={false}
          data-testid="settings-search"
          className="h-8 w-full rounded-md border border-border bg-bg pr-2 pl-8 text-sm text-text placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none"
        />
      </div>
      {/* The scrollbar (10 px) takes the right padding's place, so the entries keep their width when it shows.
          The top edge shows once the list is scrolled, so an entry cut under the search box reads as scrolled away. */}
      <div
        ref={scroller}
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}
        className={cn('flex min-h-0 shrink flex-col gap-4 overflow-y-auto border-t pt-2 pb-3 pl-3', scrolled ? 'border-border' : 'border-transparent', overflows ? 'pr-0.5' : 'pr-3')}
        data-scrolled={scrolled || undefined}
        data-testid="settings-nav-scroll"
      >
        {SETTINGS_GROUPS.filter((g) => g !== PINNED_GROUP).map(group)}
      </div>
      <div className={cn('shrink-0 border-t px-3 pt-3 pb-4', overflows ? 'border-border' : 'border-transparent')} data-testid="settings-nav-pinned">
        {group(PINNED_GROUP)}
      </div>
    </nav>
  )
}

/**
 * What the navigation remembers of the profiles opened in this window, so a profile keeps its shape
 * (its pages, its Health pages, its folded screen list) when another one opens: nothing above an
 * entry changes height when it is clicked, so the entry stays under the pointer.
 */
export interface ProfileNavMemory {
  /** Profiles opened in this window: they stay unfolded with their pages. */
  kept: readonly string[]
  /** Profiles whose list of screens under Screens is folded. */
  screensFolded: readonly string[]
  /** The Health page each profile had open when it was last the open one (null: Health closed). */
  health: Readonly<Record<string, HealthPage | null>>
}

export const EMPTY_NAV_MEMORY: ProfileNavMemory = { kept: [], screensFolded: [], health: {} }

/** The memory once `openId` is the open profile with `healthPage` shown; the same object when nothing changed. */
export function rememberOpenProfile(memory: ProfileNavMemory, openId: string | null | undefined, healthPage: HealthPage | null): ProfileNavMemory {
  if (!openId) return memory
  const kept = memory.kept.includes(openId) ? memory.kept : [...memory.kept, openId]
  const health = memory.health[openId] === healthPage ? memory.health : { ...memory.health, [openId]: healthPage }
  return kept === memory.kept && health === memory.health ? memory : { ...memory, kept, health }
}

interface ProfilesNavProps extends SettingsNavProps {
  memory: ProfileNavMemory
  onToggleScreens: (profileId: string) => void
}

/**
 * Every profile under Profiles. The open one shows its pages under it, and so does every profile
 * opened before in this window (kept as it was), so opening one profile never folds another above it.
 */
function ProfilesNav(props: ProfilesNavProps) {
  const { t } = useI18n()
  const onProfiles = props.section === 'profiles'
  const openId = onProfiles ? props.openProfileId : undefined
  return (
    <ul className="flex flex-col gap-0.5 pl-6" data-testid="settings-nav-profile-list">
      {props.profiles.map((p) => {
        const isOpen = p.id === openId
        const current = isOpen && props.openProfileTab === 'identity'
        const name = p.name || p.id
        return (
          <li key={p.id} className="flex flex-col gap-0.5">
            <button type="button" data-nav-item aria-current={current ? 'page' : undefined} onClick={() => props.onProfile(p.id)} data-testid={`settings-nav-profile-${p.id}`} className={itemClass(current)}>
              <ProfileDot color={profileColor(props.profiles, p.id)} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {p.id === props.activeProfileId && <span className="text-xs text-subtle">{t('settingsV2.nav.activeMark')}</span>}
            </button>
            {(isOpen || props.memory.kept.includes(p.id)) && (
              <ProfilePagesNav
                {...props}
                profileId={p.id}
                name={name}
                isOpen={isOpen}
                healthPage={isOpen ? (props.healthPage ?? null) : (props.memory.health[p.id] ?? null)}
                screensShown={!props.memory.screensFolded.includes(p.id)}
              />
            )}
          </li>
        )
      })}
      {openId === null && (
        <li className="flex flex-col gap-0.5">
          <button type="button" data-nav-item aria-current={props.openProfileTab === 'identity' ? 'page' : undefined} onClick={() => props.onProfilePage?.('identity')} data-testid="settings-nav-profile-new" className={itemClass(props.openProfileTab === 'identity')}>
            {/* The colour the new profile gets once saved (the one its form holds). */}
            <ProfileDot color={props.newProfileColor} testId="settings-nav-profile-new-dot" />
            <span className="min-w-0 flex-1 truncate">{t('settings.newProfile')}</span>
          </button>
          <ProfilePagesNav {...props} profileId={null} name={t('settings.newProfile')} isOpen healthPage={null} screensShown={false} />
        </li>
      )}
    </ul>
  )
}

function ProfileDot({ color, testId }: { color: string | undefined; testId?: string }) {
  return <span className="size-2 shrink-0 rounded-full" style={{ background: color ?? 'var(--wh-accent)' }} data-testid={testId} aria-hidden />
}

interface ProfilePagesNavProps extends ProfilesNavProps {
  /** The profile these pages belong to; null for a new one (not saved yet). */
  profileId: string | null
  name: string
  /** The profile on screen: its entries carry the current mark and switch pages without asking about drafts. */
  isOpen: boolean
  healthPage: HealthPage | null
  screensShown: boolean
}

/**
 * The pages of a profile, its permanent children: Folders, Screens (each screen with settings under
 * it; a click opens that screen's row), Agents, Sessions and links. A new profile waits for its first
 * save before Screens and Agents open; they stay focusable and say so.
 */
function ProfilePagesNav(props: ProfilePagesNavProps) {
  const { t } = useI18n()
  const { profileId, isOpen } = props
  const tab = isOpen ? props.openProfileTab : undefined
  const openPage = (page: ProfileTab) => (isOpen ? props.onProfilePage?.(page) : profileId && props.onProfile(profileId, { page }))
  return (
    <ul className="flex flex-col gap-0.5 pl-3" aria-label={t('settingsV2.nav.profilePages', { name: props.name })} data-testid="settings-nav-profile-pages">
      {PROFILE_CHILD_PAGES.map((page) => {
        const label = t(PROFILE_TABS.find((x) => x.id === page)!.label)
        // Screens stays the current page while its screen list is folded: the marked screen is hidden then.
        const current = tab === page && (page !== 'screens' || !props.currentScreen || !props.screensShown)
        if (profileId === null && needsSavedProfile(page))
          return (
            <li key={page}>
              <Tooltip content={t('settingsV2.nav.saveFirst')} side="right">
                <button type="button" data-nav-item aria-disabled="true" data-testid={`settings-nav-page-${page}`} className={itemClass(false, true)}>
                  <Spacer />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                </button>
              </Tooltip>
            </li>
          )
        if (page !== 'screens' || profileId === null)
          return (
            <li key={page}>
              <button type="button" data-nav-item aria-current={current ? 'page' : undefined} onClick={() => openPage(page)} data-testid={`settings-nav-page-${page}`} className={itemClass(current)}>
                <Spacer />
                <span className="min-w-0 flex-1 truncate">{label}</span>
              </button>
            </li>
          )
        return (
          <li key={page} className="flex flex-col gap-0.5">
            <div className="relative">
              <button type="button" data-nav-item aria-current={current ? 'page' : undefined} onClick={() => openPage('screens')} data-testid="settings-nav-page-screens" className={itemClass(current)}>
                <Spacer />
                <span className="min-w-0 flex-1 truncate">{label}</span>
              </button>
              <IconButton
                label={t(props.screensShown ? 'settingsV2.nav.hideScreens' : 'settingsV2.nav.showScreens')}
                aria-expanded={props.screensShown}
                icon={props.screensShown ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
                onClick={() => props.onToggleScreens(profileId)}
                data-testid="settings-nav-screens-toggle"
                className="absolute top-1/2 left-1 size-6 -translate-y-1/2 rounded-sm text-subtle focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none"
              />
            </div>
            {props.screensShown && <ScreensNav {...props} profileId={profileId} />}
          </li>
        )
      })}
    </ul>
  )
}

/** The screens with settings, under Screens; Health opens into its pages. */
function ScreensNav(props: ProfilePagesNavProps & { profileId: string }) {
  const { t } = useI18n()
  const { profileId, isOpen } = props
  const onScreens = isOpen && props.openProfileTab === 'screens'
  const openScreen = (screen: ProfileScreen) => (isOpen ? props.onScreen?.(screen) : props.onProfile(profileId, { page: 'screens', screen }))
  const openHealth = (page: HealthPage | null) => (isOpen ? props.onHealthPage?.(page) : props.onProfile(profileId, { page: 'screens', screen: 'health', healthPage: page ?? 'general' }))
  return (
    <ul className="flex flex-col gap-0.5 pl-9" data-testid="settings-nav-screens">
      {NAV_SCREENS.map(({ key, label }) => {
        if (key === 'health' && props.onHealthPage)
          return (
            <li key={key}>
              <HealthNav page={props.healthPage} current={onScreens && props.currentScreen === 'health'} onPage={openHealth} />
            </li>
          )
        const current = onScreens && props.currentScreen === key
        return (
          <li key={key}>
            <button type="button" data-nav-item aria-current={current ? 'page' : undefined} onClick={() => openScreen(key)} data-testid={`settings-nav-screen-${key}`} className={itemClass(current)}>
              <span className="min-w-0 flex-1 truncate">{t(label)}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Health under Screens: it opens into its pages (General, one per metric source, the metrics
 * file). Closed, only Health shows (marked when it is the screen picked); open, the page on screen
 * is marked. A click opens Health (on its last page), or closes it when it is already the one picked.
 */
function HealthNav({ page, current, onPage }: { page: HealthPage | null; current: boolean; onPage: (page: HealthPage | null) => void }) {
  const { t } = useI18n()
  const expanded = page !== null
  const marked = current && !expanded
  return (
    <div className="flex flex-col gap-0.5" data-testid="settings-nav-health">
      <button type="button" data-nav-item aria-expanded={expanded} aria-current={marked ? 'page' : undefined} onClick={() => onPage(expanded && current ? null : (page ?? 'general'))} data-testid="settings-nav-health-toggle" className={itemClass(marked)}>
        <span className="min-w-0 flex-1 truncate">{t('module.health')}</span>
        <span className="text-subtle">{expanded ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}</span>
      </button>
      {expanded && (
        <ul className="flex flex-col gap-0.5 pl-3">
          {HEALTH_PAGES.map((id) => {
            const on = current && page === id
            return (
              <li key={id}>
                <button type="button" data-nav-item aria-current={on ? 'page' : undefined} onClick={() => onPage(id)} data-testid={`settings-nav-health-${id}`} className={itemClass(on)}>
                  <span className="min-w-0 flex-1 truncate">{t(HEALTH_PAGE_LABEL[id])}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
