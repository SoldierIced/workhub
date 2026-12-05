import type { PullRequestWindowTab } from '@shared/codehost-api'
import { TooltipProvider } from '../components/atoms'
import { ToastProvider } from '../components/molecules'
import { I18nProvider, useI18n } from '../i18n/I18nProvider'
import { useCloseOnEscape } from '../lib/closeOnEscape'
import { PullRequestDetail } from './pullRequests/PullRequestDetail'

interface Props {
  profileId: string | null
  url: string
  tab?: PullRequestWindowTab
}

function Frame({ profileId, url, tab }: Props) {
  const { t } = useI18n()
  // Escape closes the window, unless a dialog, a menu or an open list takes it, or a field is being edited.
  useCloseOnEscape(() => window.close())
  return (
    <ToastProvider label={t('common.notifications')}>
      {/* The detail's first row is the window bar: no empty strip above it. */}
      <main className="h-full bg-bg">
        <PullRequestDetail profileId={profileId} url={url} standalone initialTab={tab} />
      </main>
    </ToastProvider>
  )
}

/** The window of one pull request (`#pr?profile=…&url=…[&tab=slack]`): the detail view alone under the window bar, titled `repo#N · title`. */
export function PullRequestWindow(props: Props) {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Frame {...props} />
      </TooltipProvider>
    </I18nProvider>
  )
}
