// Inicio (decision 2): what the other screens would tell the person, in one page that scrolls:
// the environments, the sessions that need them, the high alerts, the next meeting and the
// milestones at risk. Each block ends in a link to its screen; the phone's capabilities decide
// which blocks exist (home-data.ts).
import { Plus } from 'lucide-react'
import { useI18n } from '../../renderer/i18n/I18nProvider'
import { navigate, useClientStatus, useConfig, useProfileId } from '../app-context'
import { useHealthView, useMetricAlerts } from '../health-data'
import { visibleBlocks } from '../home-data'
import { Body, Empty, Header, IconButton, Screen } from '../ui'
import { AlertsBlock, EnvironmentsStrip, MeetingsBlock, MilestonesBlock, NeedsBlock } from './home/HomeBlocks'
import { ProfilePicker } from './ProfilePicker'

export function HomeScreen() {
  const { t, formatDate } = useI18n()
  const status = useClientStatus()
  const capabilities = status.desktop?.capabilities ?? []
  const { config } = useConfig()
  const [profileId, setProfileId] = useProfileId(config)
  const blocks = visibleBlocks(capabilities)
  const has = (b: (typeof blocks)[number]) => blocks.includes(b)
  // A hook is called either way; its profile is null when the block is left out, so nothing is asked.
  const health = useHealthView(has('environments') ? profileId : null)
  const alerts = useMetricAlerts(has('alerts') ? profileId : null)
  const date = formatDate(Date.now(), { weekday: 'long', day: 'numeric', month: 'long' })
  const subtitle = [date.charAt(0).toUpperCase() + date.slice(1), status.desktop?.name].filter(Boolean).join(' · ')
  return (
    <Screen>
      <Header
        title={t('web.homeView.title')}
        subtitle={subtitle}
        right={
          <div className="flex items-center gap-1">
            <ProfilePicker config={config} value={profileId} onChange={setProfileId} />
            {capabilities.includes('sessions') && (
              <IconButton aria-label={t('web.homeView.newSession')} onClick={() => navigate({ screen: 'new' })} className="text-accent" data-testid="home-new">
                <Plus className="size-6" aria-hidden />
              </IconButton>
            )}
          </div>
        }
      />
      <Body className="pb-6">
        {blocks.length === 0 ? (
          <Empty title={t('web.homeView.empty')} hint={t('web.homeView.emptyHint')} />
        ) : (
          <>
            {has('environments') && <EnvironmentsStrip health={health} />}
            {has('needs') && <NeedsBlock />}
            {has('alerts') && <AlertsBlock alerts={alerts} />}
            {has('meetings') && <MeetingsBlock profileId={profileId} />}
            {has('milestones') && <MilestonesBlock profileId={profileId} />}
          </>
        )}
      </Body>
    </Screen>
  )
}
