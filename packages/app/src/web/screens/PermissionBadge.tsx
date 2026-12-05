import { ShieldAlert } from 'lucide-react'
import type { SessionView } from '../../shared/api'
import { useI18n } from '../../renderer/i18n/I18nProvider'
import { sessionPermissionName } from '../../renderer/lib/sessionHeader'

/** Whether the phone shows the session's permission mode: only while its tools run without asking. */
export function showsPermissionBadge(view: Pick<SessionView, 'permissionMode'>): boolean {
  return view.permissionMode?.unattended === true
}

/**
 * The permission mode, read-only (the phone never changes it), in the warning tint, and only for a
 * session whose tools run without asking. A mode the agent does not report, or one that asks, says
 * nothing worth a line on a phone.
 */
export function PermissionBadge({ view }: { view: SessionView }) {
  const { t } = useI18n()
  if (!showsPermissionBadge(view)) return null
  const shown = sessionPermissionName(view, t)
  return (
    <span data-testid="permission-badge" title={t('session.permissionMode', { mode: shown })} className="inline-flex max-w-full items-center gap-1 rounded-full bg-warning-soft px-2 py-px text-xs font-semibold text-warning">
      <ShieldAlert className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{shown}</span>
    </span>
  )
}
