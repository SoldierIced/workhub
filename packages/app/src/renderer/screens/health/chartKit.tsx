import { CheckCircle2, Flag } from 'lucide-react'
import { Pill } from '../../components/molecules/charts'
import { StatusLight } from './DashboardParts'

/**
 * The health screens' chart pieces. The shared ones (width, tooltip, legend table, colors) live in
 * the app's chart kit and are re-exported here; the pills below say a metric's status in its words.
 */
export { LegendTable, rampColor, rampStep, seriesColor, useChartTip, useWidth, type LegendRow, type TipContent, type TipRow } from '../../components/molecules/charts'

/** A traffic light as a pill: a drawn icon and its word (never the color alone), the reasons on hover. */
export const StatusPill = StatusLight

/** A pill for a goal met or missed: a drawn icon and its words. */
export function GoalPill({ state, text }: { state: 'below' | 'above' | 'within'; text: string }) {
  return (
    <Pill tone={state === 'within' ? 'good' : 'danger'} icon={state === 'within' ? CheckCircle2 : undefined} testId="goal-pill" data={{ 'data-state': state }}>
      <span className="min-w-0">{text}</span>
    </Pill>
  )
}

/** The pill of a marker metric (a campaign going out): it is not scored. */
export function MarkerPill({ text }: { text: string }) {
  return (
    <Pill tone="neutral" icon={Flag} className="whitespace-nowrap" testId="kpi-marker">
      {text}
    </Pill>
  )
}
