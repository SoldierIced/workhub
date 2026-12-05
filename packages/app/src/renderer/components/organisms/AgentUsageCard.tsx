import type { CreditSpend } from '@workhub/core'
import { useI18n } from '../../i18n/I18nProvider'
import { kiroSpendLines } from '../../lib/agent-usage'

// Home's "Usage by agent" card is gone (Home shows what needs the owner, not usage); what is left
// here is Kiro's spend, which the sidebar's usage card shows.

const round2 = (n: number) => Math.round(n * 100) / 100

/** The hover block of Kiro's spend: today and 7 days, the per-day split, and why credits left may be missing. */
export function useKiroSpendHover(): (spend: CreditSpend, remainingKnown: boolean) => string {
  const { t, formatNumber } = useI18n()
  return (spend, remainingKnown) =>
    [
      t('agentUsage.kiroSpentShort', { today: formatNumber(round2(spend.today)), week: formatNumber(round2(spend.week)) }),
      kiroSpendLines(t('agentUsage.kiroDays'), spend.days, formatNumber),
      remainingKnown ? '' : t('agentUsage.kiroNoRemaining')
    ]
      .filter(Boolean)
      .join('\n\n')
}

/** Kiro credits spent today and this week, shown when its credits left are not read (the details are in the row's tooltip). */
export function KiroSpent({ spend, compact = false }: { spend: CreditSpend; /** Only today's credits (the sidebar). */ compact?: boolean }) {
  const { t, formatNumber } = useI18n()
  if (compact) {
    return (
      <span className="min-w-0 truncate text-2xs text-subtle tabular-nums" data-testid="kiro-spend">
        {t('usage.spentToday', { today: formatNumber(round2(spend.today)) })}
      </span>
    )
  }
  return (
    <span className="block text-xs text-muted tabular-nums" data-testid="kiro-spend">
      {t('agentUsage.kiroSpentShort', { today: formatNumber(round2(spend.today)), week: formatNumber(round2(spend.week)) })}
      <span className="ml-1.5 text-2xs text-subtle underline decoration-dotted underline-offset-2">{t('agentUsage.kiroRemainingUnknown')}</span>
    </span>
  )
}
