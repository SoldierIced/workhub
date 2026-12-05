import { sessionsForTicket, ticketsInProgress, type Ticket } from '@workhub/core'
import type { TicketsStatus } from '@shared/tickets-api'
import { useI18n } from '../../i18n/I18nProvider'
import type { MessageKey } from '../../i18n/translate'
import { keyColumnChars, keyProviders, sessionRefs } from '../../lib/tickets'
import type { SessionData } from '../../store'
import { Spinner } from '../atoms/Spinner'
import { EmptyState } from '../molecules/EmptyState'
import { HomeCard, HomeCardLink, HomeNote } from '../molecules/HomeCard'
import { TicketRow } from '../molecules/TicketRow'

const SHOWN = 6

/** Whether the tracker answered (or shows its demo tickets). */
export function ticketsLive(status: TicketsStatus | undefined): boolean {
  return status?.state === 'ready' || status?.state === 'demo'
}

/** The card's count: "4 of 6 in progress". Also shown in the hidden cards' line. */
export function ticketsCount(status: TicketsStatus | undefined, tickets: readonly Ticket[], t: (key: MessageKey, params?: Record<string, string | number>) => string): string | undefined {
  if (!ticketsLive(status) || tickets.length === 0) return undefined
  return t('home.cards.ticketsCount', { count: ticketsInProgress(tickets).length, total: tickets.length })
}

/** Home's "Tickets" card: my tickets, those in progress first, from the profile's tracker. */
export function HomeTicketsCard(props: {
  profileId: string | undefined
  status: TicketsStatus | undefined
  tickets: Ticket[]
  loading: boolean
  error?: string
  sessions: SessionData[]
  onViewAll: () => void
  onOpenSettings: () => void
}) {
  const { t, tn } = useI18n()
  const { profileId, status, tickets, loading, error, sessions } = props
  const live = ticketsLive(status)
  const refs = sessionRefs(sessions)
  const providers = keyProviders(status)
  const ordered = [...ticketsInProgress(tickets), ...tickets.filter((x) => x.category !== 'inProgress')]
  const shown = ordered.slice(0, SHOWN)

  return (
    <HomeCard
      title={t('home.tickets')}
      detail={ticketsCount(status, tickets, t)}
      trailing={
        <>
          {loading && <Spinner className="size-3.5" />}
          {live && <HomeCardLink label={t('home.cards.viewAll')} onClick={props.onViewAll} />}
        </>
      }
      data-testid="home-tickets"
    >
      {!live ? (
        <HomeNote text={status?.state === 'incomplete' ? t('tickets.incomplete') : t('home.notConnected.tracker')} actionLabel={t('home.openSettings')} onAction={props.onOpenSettings} />
      ) : error && tickets.length === 0 ? (
        <p role="alert" className="text-sm text-danger">
          {t('home.ticketsError')}: {error}
        </p>
      ) : tickets.length === 0 ? (
        <EmptyState compact title={t('home.ticketsEmpty')} />
      ) : (
        <ul className="-mx-1.5 flex flex-col">
          {shown.map((ticket) => (
            <li key={ticket.key}>
              <TicketRow
                ticket={ticket}
                keyChars={keyColumnChars(shown)}
                sessionCount={sessionsForTicket(ticket.key, refs, providers).length}
                onOpen={() => profileId && void window.hub.tickets.openWindow(profileId, ticket.key)}
              />
            </li>
          ))}
          {tickets.length > SHOWN && <li className="px-1.5 pt-1 text-xs text-subtle">{tn('home.more', tickets.length - SHOWN)}</li>}
        </ul>
      )}
    </HomeCard>
  )
}
