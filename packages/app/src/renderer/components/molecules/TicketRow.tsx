import { ExternalLink, GitPullRequest, Link, MessageSquarePlus, SquareTerminal } from 'lucide-react'
import type { Ticket } from '@workhub/core'
import { useI18n } from '../../i18n/I18nProvider'
import { CATEGORY_TONE } from '../../lib/tickets'
import { Badge } from '../atoms/Badge'
import { Tooltip } from '../atoms/Tooltip'
import { ContextMenuArea, MenuItem, ROW_MENU_GROUP, RowMenuButton } from './Menu'
import { cn } from '../../lib/cn'

export interface TicketRowProps {
  ticket: Ticket
  /** Open sessions that mention the ticket. */
  sessionCount?: number
  onOpen: () => void
  onOpenExternal?: (() => void) | undefined
  /** Starts a session about the ticket with a drafted prompt. */
  onStartSession?: (() => void) | undefined
  /** Copies the ticket's link (the row's menu shows it only when the ticket has one). */
  onCopyLink?: (() => void) | undefined
  /** Shows who has the ticket (the team backlog), or "Unassigned". */
  showAssignee?: boolean
  /** Width of the key column in characters, shared by the rows of one list (see `keyColumnChars`). */
  keyChars?: number
  className?: string
}

/**
 * One ticket in a list: key, title, links to PRs and sessions, status. A click anywhere on the row
 * opens the ticket window. At rest there are no buttons: with the pointer or the focus on the row, a
 * "⋯" holds the rest (new session, open in the browser, copy the link), and a right click opens the
 * same menu. A row given none of those actions (Home's card) has no menu, only the open click.
 */
export function TicketRow({ ticket, sessionCount = 0, onOpen, onOpenExternal, onStartSession, onCopyLink, showAssignee, keyChars, className }: TicketRowProps) {
  const { t, tn } = useI18n()
  const prs = ticket.pullRequestUrls?.length ?? 0
  const external = onOpenExternal && ticket.url ? onOpenExternal : undefined
  const copy = onCopyLink && ticket.url ? onCopyLink : undefined
  const hasMenu = Boolean(onStartSession || external || copy)
  const items = (
    <>
      {onStartSession && (
        <MenuItem icon={<MessageSquarePlus />} onSelect={onStartSession} testId="ticket-new-session">
          {t('tickets.menu.newSession', { key: ticket.key })}
        </MenuItem>
      )}
      {external && (
        <MenuItem icon={<ExternalLink />} onSelect={external} testId="ticket-open-browser">
          {t('tickets.openInBrowser')}
        </MenuItem>
      )}
      {copy && (
        <MenuItem icon={<Link />} onSelect={copy} testId="ticket-copy-link">
          {t('ticket.copyLink')}
        </MenuItem>
      )}
    </>
  )
  return (
    <ContextMenuArea menu={items} enabled={hasMenu}>
      <div
        className={cn(ROW_MENU_GROUP, 'relative flex items-center gap-2 rounded-md px-1 transition-colors duration-150 hover:bg-surface-hover data-[state=open]:bg-surface-hover has-[[data-row-menu=open]]:bg-surface-hover', className)}
        data-testid="ticket-row"
      >
        <button
          type="button"
          onClick={onOpen}
          aria-label={t('tickets.openTicket', { key: ticket.key })}
          className="absolute inset-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        />
        <span className="flex min-w-0 flex-1 items-center gap-3 py-1.5 pl-1.5 text-base">
          <span className="min-w-24 shrink-0 whitespace-nowrap font-mono text-sm font-medium text-accent" style={keyChars ? { width: `${keyChars}ch` } : undefined}>
            {ticket.key}
          </span>
          <span className="min-w-0 flex-1 truncate">{ticket.title}</span>
        </span>
        {prs > 0 && (
          <Tooltip content={tn('tickets.pullRequests', prs)}>
            <Badge tone="accent" className="relative" icon={<GitPullRequest className="size-3" aria-hidden />} aria-label={tn('tickets.pullRequests', prs)}>
              {prs}
            </Badge>
          </Tooltip>
        )}
        {sessionCount > 0 && (
          <Tooltip content={tn('tickets.sessions', sessionCount)}>
            <Badge tone="neutral" className="relative" icon={<SquareTerminal className="size-3" aria-hidden />} aria-label={tn('tickets.sessions', sessionCount)}>
              {sessionCount}
            </Badge>
          </Tooltip>
        )}
        <Badge tone={CATEGORY_TONE[ticket.category]} className="max-w-36 truncate">
          {ticket.status}
        </Badge>
        {/* After the status, so the column lines up whatever badges a row has. */}
        {showAssignee && (
          <Tooltip content={ticket.assignee ?? t('ticket.unassigned')}>
            <span className={cn('relative w-28 shrink-0 truncate text-sm', ticket.assignee ? 'text-muted' : 'text-muted/70 italic')}>{ticket.assignee ?? t('ticket.unassigned')}</span>
          </Tooltip>
        )}
        {hasMenu ? (
          <span className="relative flex">
            <RowMenuButton label={t('tickets.moreFor', { key: ticket.key })} testId="ticket-more">
              {items}
            </RowMenuButton>
          </span>
        ) : (
          <span className="size-7 shrink-0" aria-hidden />
        )}
      </div>
    </ContextMenuArea>
  )
}
