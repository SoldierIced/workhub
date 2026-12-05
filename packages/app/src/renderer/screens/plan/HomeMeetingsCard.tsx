import { Video } from 'lucide-react'
import { nextMeetings, type CalendarEvent, type Profile } from '@workhub/core'
import { Button } from '../../components/atoms'
import { HOME_INSET_ROW, HomeCard, HomeNote } from '../../components/molecules'
import { HomeCardLink } from '../../components/molecules/HomeCard'
import { useI18n } from '../../i18n/I18nProvider'
import { CALENDAR_FAILURE_KEY, eventTimes } from '../../lib/plan'
import { useNow } from '../../lib/usage'
import { usePlan } from '../../planStore'

/** Meetings the card lists. */
const SHOWN = 3
/** How long before it starts the next meeting says "in N min". */
const SOON_MS = 60 * 60_000

/** What marks the meeting that is on now or next: "Now", "in N min" when it starts within the hour, else nothing. */
export function meetingMarker(event: Pick<CalendarEvent, 'start' | 'end'>, now: number): { kind: 'now' } | { kind: 'in'; minutes: number } | null {
  if (event.start <= now && event.end > now) return { kind: 'now' }
  const wait = event.start - now
  return wait > 0 && wait <= SOON_MS ? { kind: 'in', minutes: Math.max(1, Math.ceil(wait / 60_000)) } : null
}

/** Today's meetings that are on or still to come, read from the Plan. */
function useMeetings(profile: Profile | undefined) {
  const { view } = usePlan(profile?.id, Boolean(profile))
  const now = useNow()
  const live = view?.state === 'ready' || view?.state === 'demo'
  const left = live ? nextMeetings(view.events, now, 50) : []
  return { view, now, left }
}

/** The card's count ("5 left today"), also shown in the hidden cards' line. */
export function HomeMeetingsDetail({ profile }: { profile: Profile | undefined }) {
  const { tn } = useI18n()
  const { left } = useMeetings(profile)
  return left.length ? <>{tn('home.cards.meetingsLeft', left.length)}</> : null
}

/**
 * Home's "Meetings": the meetings of today that are on or next, one line each. Only the first (on
 * now or next) has the filled "Join" and a "Now" / "in N min" marker. Shown while Plan is on.
 */
export function HomeMeetingsCard({ profile, onOpenPlan, onOpenSettings }: { profile: Profile | undefined; onOpenPlan: () => void; onOpenSettings: (tab?: string) => void }) {
  const { t, tn } = useI18n()
  const { view, now, left } = useMeetings(profile)
  const next = left.slice(0, SHOWN)
  return (
    <HomeCard
      title={t('home.cards.meetings')}
      detail={left.length ? tn('home.cards.meetingsLeft', left.length) : undefined}
      trailing={<HomeCardLink label={t('home.cards.viewAll')} onClick={onOpenPlan} />}
      data-testid="home-meetings"
    >
      {!view ? (
        <HomeNote text={t('plan.loading')} />
      ) : view.state === 'noConnection' || view.state === 'moduleOff' ? (
        <HomeNote text={t('plan.home.noCalendar')} actionLabel={t('plan.openSettings')} onAction={() => onOpenSettings('plan')} />
      ) : view.state === 'error' ? (
        <HomeNote text={t(CALENDAR_FAILURE_KEY[view.calendars[0]?.failure ?? 'unreachable'])} actionLabel={t('plan.openSettings')} onAction={() => onOpenSettings('plan')} />
      ) : next.length === 0 ? (
        <HomeNote text={t('plan.home.none')} />
      ) : (
        <HomeMeetingsList events={next} now={now} onJoin={(url) => window.hub.openExternal(url, profile?.id ?? null)} />
      )}
    </HomeCard>
  )
}

/**
 * The meetings Home's "Meetings" lists, one line each: time, title and "Join". Only the first (on
 * now or next) has the filled "Join" and a "Now" / "in N min" marker; the others keep a quiet one.
 */
export function HomeMeetingsList({ events, now, onJoin }: { events: readonly CalendarEvent[]; now: number; onJoin: (url: string) => void }) {
  const { t, formatDate } = useI18n()
  const time = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' })
  return (
    <ul className="flex flex-col gap-1.5">
      {events.map((e, i) => {
        const first = i === 0
        const marker = first ? meetingMarker(e, now) : null
        return (
          <li key={e.id} className={`${HOME_INSET_ROW} flex min-h-11 items-center gap-2 py-1.5`} data-testid={first ? 'home-meeting-next' : undefined}>
            <span className="min-w-24 shrink-0 whitespace-nowrap text-sm tabular-nums text-muted">{eventTimes(e, time)}</span>
            <span className="min-w-0 flex-1 truncate font-semibold">{e.title || t('plan.untitled')}</span>
            {marker && <span className="shrink-0 text-sm font-medium text-accent">{marker.kind === 'now' ? t('plan.now') : t('home.cards.meetingIn', { minutes: marker.minutes })}</span>}
            {e.meetingUrl && (
              <Button size="sm" variant={first ? 'primary' : 'ghost'} icon={<Video className="size-3.5" aria-hidden />} data-testid="home-meeting-join" onClick={() => onJoin(e.meetingUrl!)}>
                {t('plan.join')}
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
