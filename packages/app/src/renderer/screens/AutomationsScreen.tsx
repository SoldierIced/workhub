import { Bot, Pencil, Play, Plus, Square, SquareArrowOutUpRight, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { automationsForProfile, newAutomation, prReviewsPreset, type AutomationDefinition, type AutomationRun, type EffectiveAgent, type Profile } from '@workhub/core'
import type { AutomationStatus } from '@shared/chat-api'
import { Badge, Button, IconButton, Spinner, Switch } from '../components/atoms'
import { Card, CardBody, CardHeader, ConfirmDeleteDialog, EmptyState, PageFrame, PageHeader, SegmentedControl, useToast } from '../components/molecules'
import { useAgentChanges, useAutomations, useSlack } from '../chatStore'
import { changesOf } from '../lib/agentChanges'
import { refreshConfig } from '../configStore'
import { useI18n } from '../i18n/I18nProvider'
import { useAsyncAction } from '../lib/useAsyncAction'
import { onAutomationRequest } from '../lib/automationFocus'
import { readPrefs, setPrefs } from '../lib/prefs'
import { relativeTime } from '../lib/pullRequests'
import { PR_KIND_LABEL } from '../lib/prEvents'
import { formatTokens } from '../lib/home'
import { runUsageLabel } from '../lib/runUsage'
import { shortDuration } from '../lib/subagentView'
import { AutomationEditor, type AutomationPreset } from './automations/AutomationEditor'
import type { TriggerKind } from './automations/triggers'

const HEALTH_TONE = { off: 'neutral', idle: 'success', waiting: 'info', paused: 'warning', failing: 'danger', running: 'accent' } as const
const OUTCOME_TONE = { ok: 'success', error: 'danger', rateLimited: 'warning', timeout: 'danger', skipped: 'neutral', coalesced: 'neutral', stopped: 'neutral' } as const

export interface AutomationsScreenProps {
  profile: Profile | undefined
  /** Every profile, to name an automation's profile while every profile is shown. */
  profiles?: Profile[]
  agents: EffectiveAgent[]
  onOpenSession: (viewId: string) => void
}

/** Automations (⌘5): prompts sent to a dedicated session on a Slack message or a schedule, with their run log. */
export function AutomationsScreen({ profile, profiles = [], agents, onOpenSession }: AutomationsScreenProps) {
  const { t } = useI18n()
  const toast = useToast()
  const snap = useAutomations()
  const slack = useSlack()
  const [editing, setEditing] = useState<{ automation: AutomationDefinition; kinds?: TriggerKind[] } | null>(null)
  const [removing, setRemoving] = useState<AutomationDefinition | null>(null)
  const [now, setNow] = useState(Date.now())
  const [showAll, setShowAll] = useState(() => readPrefs().automationsShowAll)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])
  // An automation asked for from elsewhere (the command palette) opens in the editor, once the list is here.
  const known = snap?.automations
  useEffect(() => {
    if (!known) return
    return onAutomationRequest((id) => {
      const found = known.find((s) => s.definition.id === id)
      if (found) setEditing({ automation: found.definition })
      return Boolean(found)
    })
  }, [known])
  const header = (primary?: ReactNode) => <PageHeader title={t('nav.automations')} subtitle={t('automations.subtitle')} primary={primary} />
  if (!snap) {
    return (
      <PageFrame>
        {header()}
        <p className="flex items-center gap-2 py-8 text-sm text-muted" role="status">
          <Spinner />
        </p>
      </PageFrame>
    )
  }
  const channels = slack?.settings.channels ?? []
  const defaultAgent = agents.find((a) => a.agent.id === 'claude')?.key ?? agents[0]?.key ?? 'claude'
  const folder = profile?.folders?.[0] ?? '~'

  const save = async (a: AutomationDefinition) => {
    const r = await window.hub.automations.save(a)
    if (!r.ok) toast(r.issues.map((i) => i.message).join('; '), 'danger')
    else void refreshConfig()
    return r.ok
  }
  const remove = async (id: string) => {
    const r = await window.hub.automations.remove(id)
    if (r.ok) void refreshConfig()
    else toast(r.issues.map((i) => i.message).join('; '), 'danger')
  }
  const open = async (id: string) => {
    const viewId = await window.hub.automations.openSession(id)
    if (viewId) onOpenSession(viewId)
    else toast(t('automations.noSession'), 'danger')
  }
  const fresh = () => crypto.randomUUID().slice(0, 8)
  const definitions = snap.automations.map((s) => s.definition)
  const visibleIds = new Set(automationsForProfile(definitions, profile?.id, showAll).map((d) => d.id))
  const visible = snap.automations.filter((s) => visibleIds.has(s.definition.id))
  const hidden = snap.automations.length - visible.length
  const runs = showAll ? snap.runs : snap.runs.filter((r) => visibleIds.has(r.automationId) || !snap.automations.some((s) => s.definition.id === r.automationId))
  const profileName = (id: string | null) => (id ? (profiles.find((p) => p.id === id)?.name ?? id) : null)
  const reviewsPreset = () => prReviewsPreset(fresh(), { profileId: profile?.id ?? null, agentKey: defaultAgent, folder, channels })
  const presets: AutomationPreset[] = [{ id: 'prReviews', label: t('automations.preset.prReviews'), build: reviewsPreset, kinds: ['chat'] }]
  const startBlank = () => setEditing({ automation: newAutomation(fresh(), { name: t('automations.newName'), profileId: profile?.id ?? null, agentKey: defaultAgent, folder }) })
  const startFromPreset = () => setEditing({ automation: reviewsPreset(), kinds: ['chat'] })
  const scope = (all: boolean) => {
    setShowAll(all)
    setPrefs({ automationsShowAll: all })
  }
  const none = snap.automations.length === 0
  const newButton = (
    <Button variant="primary" icon={<Plus className="size-3.5" aria-hidden />} onClick={startBlank} data-testid="automation-new">
      {t('automations.new')}
    </Button>
  )

  return (
    <PageFrame>
      {/* One filled button on the page: in the header, or in the empty state while there is nothing yet. */}
      {header(none ? undefined : newButton)}

      {none ? (
        <EmptyState
          icon={<Bot className="size-6" aria-hidden />}
          title={t('automations.empty.title')}
          description={t('automations.empty.hint')}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {newButton}
              <Button variant="secondary" onClick={startFromPreset} data-testid="automation-start-preset">
                {t('automations.empty.preset')}
              </Button>
            </div>
          }
        />
      ) : (
        <>
          <AutomationsScope showAll={showAll} hidden={hidden} onScope={scope} />
          {visible.length > 0 && (
            <div className="grid gap-3 lg:grid-cols-2">
              {visible.map((s) => (
                <AutomationCard
                  key={s.definition.id}
                  status={s}
                  profileName={showAll ? profileName(s.definition.profileId) : null}
                  now={now}
                  lastRun={snap.runs.find((r) => r.automationId === s.definition.id)}
                  channelName={(id) => channels.find((c) => c.id === id)?.name ?? id}
                  onEdit={() => setEditing({ automation: structuredClone(s.definition) })}
                  onRemove={() => setRemoving(s.definition)}
                  onOpen={() => void open(s.definition.id)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* The run log waits for a first run: an empty card under an empty state said "nothing" twice. */}
      {snap.runs.length > 0 && <RunLog runs={runs} now={now} isRemoved={(id) => !snap.automations.some((s) => s.definition.id === id)} onOpen={(id) => void open(id)} />}

      <ConfirmDeleteDialog name={removing?.name ?? ''} open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)} onConfirm={() => removing && void remove(removing.id)} />
      <AutomationEditor automation={editing?.automation ?? null} startKinds={editing?.kinds} agents={agents} channels={channels} presets={presets} onClose={() => setEditing(null)} onSave={save} />
    </PageFrame>
  )
}

/**
 * Which automations the list shows: this profile's (and those without one) or every profile's. A
 * segmented control says the scope in words; the switch it replaces read as missing when off.
 */
export function AutomationsScope({ showAll, hidden, onScope }: { showAll: boolean; hidden: number; onScope: (all: boolean) => void }) {
  const { t } = useI18n()
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="automations-scope">
      <SegmentedControl<'profile' | 'all'>
        label={t('automations.scope.label')}
        size="sm"
        value={showAll ? 'all' : 'profile'}
        onChange={(v) => onScope(v === 'all')}
        options={[
          { value: 'profile', label: t('automations.scope.profile'), tooltip: t('automations.scope.profileHint') },
          { value: 'all', label: t('automations.showAll') }
        ]}
      />
      {hidden > 0 && (
        <Button size="sm" variant="ghost" onClick={() => onScope(true)} data-testid="automations-hidden">
          {t('automations.hiddenCount', { count: hidden })}
        </Button>
      )}
    </div>
  )
}

function RunLog({ runs, now, isRemoved, onOpen }: { runs: AutomationRun[]; now: number; isRemoved: (automationId: string) => boolean; onOpen: (automationId: string) => void }) {
  const { t, locale } = useI18n()
  return (
    <Card>
      <CardHeader title={t('automations.runs')} meta={String(runs.length)} />
      <CardBody>
        {runs.length === 0 && <p className="text-sm text-subtle">{t('automations.noRuns')}</p>}
        <ul className="flex flex-col gap-1 text-sm" data-testid="automation-runs">
          {runs.slice(0, 30).map((r) => (
            <RunRow key={r.id} run={r} now={now} locale={locale} removed={isRemoved(r.automationId)} onOpen={() => onOpen(r.automationId)} />
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}

function AutomationCard({ status: s, profileName, now, lastRun, channelName, onEdit, onRemove, onOpen }: { status: AutomationStatus; profileName: string | null; now: number; lastRun: AutomationRun | undefined; channelName: (id: string) => string; onEdit: () => void; onRemove: () => void; onOpen: () => void }) {
  const { t, locale } = useI18n()
  const a = s.definition
  const byAgent = changesOf(useAgentChanges(), 'automation', a.id).length > 0
  const toggle = useAsyncAction(async (on: boolean) => {
    const r = await window.hub.automations.setEnabled(a.id, on)
    if (!r.ok) throw new Error(r.issues.map((i) => i.message).join('; '))
  })
  const stop = useAsyncAction(() => window.hub.automations.stop(a.id))
  const runNow = useAsyncAction(() => window.hub.automations.runNow(a.id))
  const triggers = [
    ...(a.triggers.chatChannelIds.length ? [t('automations.trigger.chat', { channels: a.triggers.chatChannelIds.map((id) => `#${channelName(id)}`).join(', ') })] : []),
    ...(a.triggers.prEvents?.length ? [t('automations.trigger.prEvents', { events: a.triggers.prEvents.map((k) => t(PR_KIND_LABEL[k])).join(', ') })] : []),
    ...(a.triggers.intervalMinutes ? [t('automations.trigger.interval', { minutes: a.triggers.intervalMinutes })] : [])
  ]
  return (
    <Card data-testid="automation-card">
      <CardHeader
        title={a.name}
        meta={
          <span className="inline-flex items-center gap-1.5">
            <Badge tone={HEALTH_TONE[s.health]}>{t(`automations.health.${s.health}`)}</Badge>
            {profileName && <Badge tone="neutral">{profileName}</Badge>}
            {byAgent && (
              <Badge tone="warning" data-testid="automation-agent-change" title={t('agentChanges.markerTitle')}>
                {t('agentChanges.marker')}
              </Badge>
            )}
          </span>
        }
        actions={<Switch checked={a.enabled} disabled={toggle.pending} onChange={toggle.run} aria-label={t('automations.field.enabled')} />}
      />
      <CardBody className="flex flex-col gap-2">
        <code className="truncate rounded bg-surface-raised px-2 py-1 text-sm" title={a.prompt}>
          {a.prompt || t('automations.noPrompt')}
        </code>
        <p className="text-sm text-muted">{triggers.length ? triggers.join(' · ') : t('automations.trigger.manual')}</p>
        <p className="text-xs text-subtle">
          {t(a.sessionPolicy === 'reuse' ? 'automations.policy.reuse' : 'automations.policy.newEachRun')} · {a.folder} ·{' '}
          {t('automations.counts', { window: s.startedInWindow, max: a.limits.maxRuns, minutes: a.limits.perMinutes, today: s.startedToday })}
          {a.limits.maxPerDay !== null && t('automations.dayMax', { max: a.limits.maxPerDay })}
        </p>
        {s.health !== 'off' && s.nextIntervalAt && <p className="text-xs text-subtle">{t('automations.nextCheck', { time: relativeTime(s.nextIntervalAt, now, locale) })}</p>}
        {s.lastCheck && (
          <p className="text-xs text-subtle">
            {t('automations.check', { time: relativeTime(s.lastCheck.at, now, locale), verdict: t(`automations.gate.${s.lastCheck.verdict.reason}` as 'automations.gate.pending', { queued: s.lastCheck.verdict.queued, stale: s.lastCheck.verdict.staleClaims }) })}
          </p>
        )}
        {lastRun && (
          <p className="flex items-center gap-1.5 text-xs text-subtle">
            {t('automations.lastRun', { time: relativeTime(lastRun.endedAt ?? lastRun.queuedAt, now, locale) })}
            <Badge tone={OUTCOME_TONE[lastRun.outcome]}>{t(`automations.outcome.${lastRun.outcome}`)}</Badge>
          </p>
        )}
        {!s.active && <p className="text-xs text-warning">{t('automations.moduleOff')}</p>}
        {s.waitReason && (
          <p className="text-xs text-subtle">
            {t('automations.waiting', { reason: t(`automations.reason.${s.waitReason.split('.')[0]}` as 'automations.reason.limit'), time: s.waitUntil ? relativeTime(s.waitUntil, now, locale) : '' })}
          </p>
        )}
        {s.lastError && <p className="truncate text-xs text-danger">{s.lastError}</p>}
        <div className="flex items-center gap-1">
          {s.health === 'running' ? (
            <Button size="sm" variant="secondary" icon={stop.pending ? <Spinner className="size-3.5" /> : <Square className="size-3.5" aria-hidden />} disabled={stop.pending} onClick={() => stop.run()}>
              {t('automations.stop')}
            </Button>
          ) : (
            <Button size="sm" icon={runNow.pending ? <Spinner className="size-3.5" /> : <Play className="size-3.5" aria-hidden />} disabled={runNow.pending} onClick={() => runNow.run()}>
              {t('automations.runNow')}
            </Button>
          )}
          {s.session && <IconButton size="sm" label={t('automations.openSession')} icon={<SquareArrowOutUpRight className="size-3.5" />} onClick={onOpen} />}
          <IconButton size="sm" label={t('automations.edit')} icon={<Pencil className="size-3.5" />} onClick={onEdit} />
          <IconButton size="sm" label={t('common.delete')} icon={<Trash2 className="size-3.5" />} onClick={onRemove} />
        </div>
      </CardBody>
    </Card>
  )
}

function RunRow({ run: r, now, locale, removed, onOpen }: { run: AutomationRun; now: number; locale: string; removed: boolean; onOpen: () => void }) {
  const { t, formatNumber } = useI18n()
  const usage = runUsageLabel(r, {
    money: (c) => formatNumber(c.amount, { style: 'currency', currency: c.currency, maximumFractionDigits: 2 }),
    tokens: (n) => t('automations.run.tokens', { count: formatTokens(n, locale) })
  })
  const detail = r.detail ? (r.detail.startsWith('timeout:') ? t('automations.detail.timeout', { minutes: r.detail.slice(8) }) : DETAIL_KEYS.has(r.detail) ? t(`automations.detail.${r.detail}` as 'automations.detail.paused') : r.detail) : ''
  return (
    <li className="flex items-center gap-2">
      <Badge tone={OUTCOME_TONE[r.outcome]}>{t(`automations.outcome.${r.outcome}`)}</Badge>
      <span className="font-medium">{r.automationName}</span>
      {removed && <span className="text-xs text-subtle">{t('automations.removed')}</span>}
      {(r.trigger === 'chat' || r.trigger === 'prEvent') && r.triggerLink && /^https?:\/\//.test(r.triggerLink) ? (
        <button type="button" className="text-accent hover:underline" onClick={() => window.hub.openExternal(r.triggerLink!)}>
          {t(r.trigger === 'chat' ? 'automations.slackMessage' : 'automations.pullRequest')}
        </button>
      ) : (
        <span className="text-subtle">{t(`automations.triggerKind.${r.trigger}`)}</span>
      )}
      {r.merged > 0 && <span className="text-xs text-subtle">{t('automations.merged', { count: r.merged })}</span>}
      <span className="min-w-0 flex-1 truncate text-muted" title={detail}>
        {detail}
      </span>
      {usage && (
        <span className="text-xs tabular-nums text-subtle" data-testid="run-usage" title={t('automations.run.usageTitle')}>
          {usage}
        </span>
      )}
      {r.startedAt && r.endedAt && <span className="text-xs tabular-nums text-subtle">{shortDuration(r.endedAt - r.startedAt)}</span>}
      {!removed && r.session && (
        <button type="button" className="text-xs text-accent hover:underline" onClick={onOpen}>
          {t('automations.openRunSession')}
        </button>
      )}
      <span className="text-xs text-subtle">{relativeTime(r.endedAt ?? r.startedAt ?? r.queuedAt, now, locale)}</span>
    </li>
  )
}

const DETAIL_KEYS = new Set(['window.days', 'window.hours', 'limit.window', 'limit.day', 'mergedIntoPending', 'sessionClosed', 'neverIdle', 'clearFailed', 'stoppedByUser', 'takenOver', 'moduleOff', 'paused', 'usage', 'backlogFull'])
