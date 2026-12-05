import { ExternalLink, Link, PanelLeft, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Platform } from '@shared/api'
import { Spinner } from '../../components/atoms'
import { MenuItem, MenuSeparator, WindowHeaderBar } from '../../components/molecules'
import { useI18n } from '../../i18n/I18nProvider'

export interface PrWindowBarProps {
  /** `repo#N`; absent while the pull request is read for the first time. */
  name?: string
  title: string
  /** After the title: the Slack badge, when Slack mentions the pull request. */
  children?: ReactNode
  /** A read is running: a spinner shows before "More". */
  refreshing: boolean
  onCopyLink: () => void
  onOpenBrowser: () => void
  onShowInWorkhub: () => void
  onRefresh: () => void
  platform: Platform
}

/**
 * The title bar of a pull request's own window: `repo#N`, the title, and "More" with copy link,
 * open in the browser, show in Workhub and refresh. The review actions stay on the toolbar below.
 */
export function PrWindowBar({ name, title, children, refreshing, onCopyLink, onOpenBrowser, onShowInWorkhub, onRefresh, platform }: PrWindowBarProps) {
  const { t } = useI18n()
  return (
    <WindowHeaderBar
      platform={platform}
      identity={name}
      identityKind="key"
      title={title}
      testId="pr-window-bar"
      actions={refreshing ? <Spinner className="mx-1 size-3.5" /> : undefined}
      menu={
        <>
          <MenuItem icon={<Link />} onSelect={onCopyLink}>
            {t('pr.detail.copyLink')}
          </MenuItem>
          <MenuItem icon={<ExternalLink />} onSelect={onOpenBrowser}>
            {t('pr.detail.openBrowser')}
          </MenuItem>
          <MenuItem icon={<PanelLeft />} onSelect={onShowInWorkhub}>
            {t('pr.detail.showInWorkhub')}
          </MenuItem>
          <MenuSeparator />
          <MenuItem icon={<RefreshCw />} disabled={refreshing} onSelect={onRefresh} testId="pr-window-refresh">
            {t('pr.refresh')}
          </MenuItem>
        </>
      }
    >
      {children}
    </WindowHeaderBar>
  )
}
