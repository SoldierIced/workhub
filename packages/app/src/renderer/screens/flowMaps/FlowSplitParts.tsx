import { ListOrdered, Sparkles, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { breaches, flowMeasures, flowThresholds, formatMs, worstHour, type FlowMap, type FlowMapReading, type FlowPartRank, type FlowPartRef, type FlowTiming, type FlowTrace } from '@workhub/core'
import { Badge, Button, IconButton } from '../../components/atoms'
import type { Tone } from '../../components/atoms/Badge'
import { AreaGradient, AXIS_TEXT, bands, chartClass, CHART_INK, Column, EndDot, GridY, placeLabel, SegmentedBar, seriesColor, smoothArea, smoothPath, sparseLine, stagger, Swatch, TONE_COLOR, useChartTip, type Box, type ChartTone } from '../../components/molecules/charts'
import { useI18n } from '../../i18n/I18nProvider'
import { cn } from '../../lib/cn'
import { escapeCloses } from '../../lib/closeOnEscape'
import { FLOW_METRIC_ERROR_KEY, flowMetricShown, flowMetricValues } from '../../lib/metricsUi'
import { MetricPartDetail } from './FlowMetricParts'
import { EDGE, WAIT } from './FlowMapSvg'
import { flowEntryNode, flowEntryTiming, flowPartHeading, flowPartKey, flowPartStanding, type FlowStanding, type FlowTone } from '../../lib/flowMapCards'

const BADGE_TONE: Record<FlowTone, Tone> = { ok: 'success', warn: 'warning', bad: 'danger' }
const TEXT_TONE: Record<FlowTone, string> = { ok: '', warn: 'text-warning', bad: 'text-danger' }

/** How a flow (or a part) stands, as a word: Normal, Slow, Errors, Over limit. */
export function StandingBadge({ standing, className }: { standing: FlowStanding; className?: string }) {
  const { t } = useI18n()
  return (
    <Badge tone={BADGE_TONE[standing.tone]} className={className} title={t(`flowMaps.standing.${standing.label}.hint`)} data-testid="flow-standing">
      {t(`flowMaps.standing.${standing.label}`)}
    </Badge>
  )
}

const pct = (r: number) => `${(r * 100).toFixed(1)} %`
const perMinute = (n: number) => (n >= 10 ? Math.round(n).toString() : n.toFixed(1))
const ratio = (timing: FlowTiming): number | undefined => (timing.weekly && timing.weekly.count > 0 && timing.weekly.p95Ms > 0 ? timing.p95Ms / timing.weekly.p95Ms : undefined)

/** One number of the band: its name, the value, and a line that puts the value in context. */
function BandStat({ label, value, caption, tone = 'ok', testId }: { label: string; value: React.ReactNode; caption?: React.ReactNode; tone?: FlowTone; testId: string }) {
  return (
    <div className="flex min-w-0 flex-col pr-4 @3xl:border-l @3xl:border-border @3xl:px-4" data-testid={testId}>
      <span className="truncate text-xs text-muted">{label}</span>
      <span className={cn('truncate text-lg font-semibold leading-tight tabular-nums', TEXT_TONE[tone])}>{value}</span>
      {/* A no-break space keeps the line when there is nothing to say, so every state of the band is as tall. */}
      <span className="truncate text-xs text-subtle">{caption || '\u00a0'}</span>
    </div>
  )
}

/** The lines that name what the band shows: stacked, except on a medium band, where they share one line over the numbers. */
const HEAD_LINES = 'flex min-w-0 flex-col @xl:flex-row @xl:items-baseline @xl:gap-3 @3xl:flex-col @3xl:items-stretch @3xl:gap-0'

const PART_DOT: Record<FlowTone, string> = { ok: 'bg-success', warn: 'bg-warning', bad: 'bg-danger' }

export interface FlowBandProps {
  map: FlowMap
  reading?: FlowMapReading
  ranks: readonly FlowPartRank[]
  standing: FlowStanding | null
  /** How each measured part stands, keyed `<of>:<key>`: the dot before a picked part's name. */
  tones: ReadonlyMap<string, FlowTone>
  /** The part picked in the diagram (or the table); the band shows the whole flow without one. */
  picked: FlowPartRef | null
  /** Picks a part (the slowest one, from the flow's numbers) or, with null, goes back to the whole flow. */
  onPick: (p: FlowPartRef | null) => void
  /** Health is off: no numbers, and a link to turn it on when this is set. */
  healthOff?: boolean
  onTurnOnHealth?: () => void
}

/**
 * The band under the diagram: the numbers of the whole flow (the entry's p95 against its usual, its
 * calls, its failure share against its limit, and where the time goes) or, with a part picked, that
 * part's in the same place (p95 and p50, calls, failures against its limit, its share of the flow's
 * time), with a cross that goes back to the flow. Its height does not change between the two, so
 * picking a part moves nothing on screen.
 */
export function FlowBand({ map, reading, ranks, standing, tones, picked, onPick, healthOff = false, onTurnOnHealth }: FlowBandProps) {
  const { t, locale, formatNumber } = useI18n()
  const section = useRef<HTMLElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const slowestLink = useRef<HTMLButtonElement>(null)
  // The control that had the focus goes away when the band swaps: the focus then moves to the one in its place.
  const refocus = useRef(false)
  const go = (p: FlowPartRef | null) => {
    refocus.current = section.current?.contains(document.activeElement) ?? false
    onPick(p)
  }
  useLayoutEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    ;(picked ? closeButton.current : (slowestLink.current ?? section.current))?.focus()
  }, [picked])
  // Escape goes back to the whole flow, unless something over the page (a menu, the legend) takes it first.
  useEffect(() => {
    if (!picked) return
    const onKey = (e: KeyboardEvent) => {
      if (!escapeCloses(e, document)) return
      e.preventDefault()
      go(null)
    }
    // Capture, so a window's own Escape (which closes it) sees the key handled.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [picked]) // eslint-disable-line react-hooks/exhaustive-deps
  const none = <span className="font-normal text-muted">–</span>
  const turnOn = onTurnOnHealth && (
    <>
      {' · '}
      <button type="button" className="text-accent underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none" onClick={onTurnOnHealth}>{t('flowMaps.tile.turnOnHealth')}</button>
    </>
  )
  // A line in place of the numbers, when there are none to show. It lies over empty numbers (two rows of them in the
  // narrow layout, one row wider), so the band keeps its height.
  const note = (text: React.ReactNode, tone: 'muted' | 'warning' | 'danger' = 'muted', testId = 'flow-band-note') => (
    <div className="col-span-2 grid min-w-0 @xl:col-span-4 @3xl:border-l @3xl:border-border">
      <div className="invisible col-start-1 row-start-1 flex flex-col gap-y-3 @xl:gap-y-0" aria-hidden>
        <BandStat label={' '} value={' '} testId="flow-band-spacer" />
        <div className="@xl:hidden">
          <BandStat label={' '} value={' '} testId="flow-band-spacer" />
        </div>
      </div>
      <p className={cn('col-start-1 row-start-1 min-w-0 self-center pr-4 text-sm @3xl:px-4', tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : 'text-muted')} data-testid={testId}>
        {text}
      </p>
    </div>
  )

  let head: React.ReactNode
  let stats: React.ReactNode
  if (!picked) {
    const timing = flowEntryTiming(map, reading)
    const entry = flowEntryNode(map)
    const limits = entry ? flowThresholds(map, { key: entry.id }) : {}
    const over = timing ? breaches(timing, limits) : []
    const r = timing ? ratio(timing) : undefined
    const slowest = ranks[0]
    head = (
      <div className={cn(HEAD_LINES, 'justify-center pr-4')}>
        <span className="shrink-0 truncate text-base font-semibold text-text">{t('flowMaps.numbers.flow')}</span>
        {/* Narrow: always two lines high, like the subtitle and the rank under a picked part's name, so the band keeps its height. */}
        <span className="line-clamp-2 min-h-[2lh] min-w-0 text-xs text-subtle @xl:line-clamp-1 @xl:min-h-0 @3xl:line-clamp-2">{t('flowMaps.numbers.flowHint')}</span>
      </div>
    )
    stats =
      healthOff || !reading ? (
        note(healthOff ? <>{t('flowMaps.numbers.healthOff')}{turnOn}</> : t('flowMaps.summary.noNumbers'))
      ) : (
        <>
          <BandStat
            testId="flow-band-p95"
            label={t('flowMaps.flow.p95')}
            value={timing ? formatMs(timing.p95Ms) : none}
            tone={over.some((b) => b.kind !== 'flowErrors') ? 'bad' : r !== undefined && r > 1.2 ? 'warn' : 'ok'}
            caption={!timing ? t('flowMaps.summary.noNumbers') : r !== undefined ? t('flowMaps.flow.vsWeek', { ratio: `×${r.toFixed(1)}` }) : t('flowMaps.flow.noUsual')}
          />
          <BandStat testId="flow-band-calls" label={t('flowMaps.calls')} value={timing ? formatNumber(timing.count) : none} caption={timing?.perMinute !== undefined ? t('flowMaps.flow.perMinute', { value: perMinute(timing.perMinute) }) : ''} />
          <BandStat
            testId="flow-band-errors"
            label={t('flowMaps.errors')}
            value={timing?.errorRate !== undefined ? pct(timing.errorRate) : none}
            tone={over.some((b) => b.kind === 'flowErrors') ? 'bad' : standing?.label === 'errors' ? standing.tone : 'ok'}
            caption={limits.errorRate !== undefined ? t('flowMaps.flow.errorLimit', { value: pct(limits.errorRate) }) : t('flowMaps.flow.noErrorLimit')}
          />
          <BandStat
            testId="flow-band-slowest"
            label={t('flowMaps.flow.slowest')}
            value={
              slowest ? (
                <button type="button" className="max-w-full truncate text-left underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none" ref={slowestLink} onClick={() => go({ of: slowest.of, key: slowest.key })} data-testid="flow-band-slowest-link">
                  {slowest.label}
                </button>
              ) : (
                none
              )
            }
            caption={slowest ? t('flowMaps.numbers.slowestShare', { share: `${Math.round(slowest.share * 100)} %` }) : t('flowMaps.summary.noNumbers')}
          />
        </>
      )
  } else {
    const key = flowPartKey(picked)
    const heading = flowPartHeading(map, picked)
    const tone = tones.get(key)
    const rankIndex = ranks.findIndex((x) => x.of === picked.of && x.key === picked.key)
    const rank = rankIndex >= 0 ? ranks[rankIndex] : undefined
    const kind = heading.kind === 'node' ? t(`flowMaps.legend.kind.${map.nodes.find((n) => n.id === picked.key)?.kind ?? 'service'}`) : heading.kind === 'stage' ? t('flowMaps.drawer.kind.stage') : t('flowMaps.drawer.kind.edge')
    const metric = flowMetricShown(map, reading, picked)
    head = (
      <div className="flex min-w-0 flex-1 items-start gap-2 pr-3">
        <div className={cn(HEAD_LINES, 'flex-1')}>
          <span className="flex min-w-0 shrink-0 items-center gap-1.5 text-base font-semibold text-text @xl:max-w-1/2 @3xl:max-w-none">
            <span className={cn('inline-block size-2 shrink-0 rounded-full', tone ? PART_DOT[tone] : 'bg-border-strong')} aria-hidden />
            <span className="truncate" data-testid="flow-band-name">{heading.name}</span>
          </span>
          <span className="truncate text-xs text-muted">{heading.subtitle ?? kind}</span>
          <span className="truncate text-xs text-subtle">
            {metric ? t('flowMaps.metric.badge') : rank ? t('flowMaps.numbers.rank', { rank: rankIndex + 1, total: ranks.length }) : heading.subtitle ? kind : '\u00a0'}
          </span>
        </div>
        <IconButton ref={closeButton} size="sm" className="size-6" label={t('flowMaps.numbers.back')} icon={<X className="size-3.5" aria-hidden />} onClick={() => go(null)} data-testid="flow-band-close" />
      </div>
    )
    const timing = reading ? reading[picked.of][picked.key] : undefined
    const error = reading ? reading.errors[picked.key] : undefined
    const measured = flowMeasures(map).some((m) => m.of === picked.of && m.key === picked.key)
    if (metric) {
      const values = metric.state === 'reading' ? flowMetricValues(metric.reading, locale) : null
      stats =
        metric.state === 'reading' && values ? (
          <>
            <BandStat testId="flow-band-today" label={t('flowMaps.metric.today')} value={values.today} caption={metric.reading.label} />
            <BandStat testId="flow-band-yesterday" label={t('flowMaps.metric.yesterday')} value={values.yesterday} />
            {/* Narrow: the second row of numbers stays, empty, so the band is as tall as with four. */}
            <div className="invisible col-span-2 @xl:hidden" aria-hidden>
              <BandStat label={' '} value={' '} testId="flow-band-spacer" />
            </div>
          </>
        ) : metric.state === 'error' ? (
          note(t(FLOW_METRIC_ERROR_KEY[metric.code]), 'warning')
        ) : (
          note(t('flowMaps.metric.noReading'))
        )
    } else if (!reading) {
      stats = note(measured ? <>{t('flowMaps.tile.noNumbers')}{healthOff && turnOn}</> : t('flowMaps.noMeasure'))
    } else if (error) {
      stats = note(t('flowMaps.measureFailed', { error }), 'danger')
    } else if (!measured) {
      stats = note(t('flowMaps.noMeasure'))
    } else if (!timing || timing.count === 0) {
      stats = note(t('flowMaps.coverage.noData.hint'), 'warning')
    } else {
      const limits = flowThresholds(map, picked)
      const over = breaches(timing, limits)
      const r = ratio(timing)
      stats = (
        <>
          <BandStat testId="flow-band-p95" label="p95" value={formatMs(timing.p95Ms)} tone={over.some((b) => b.kind !== 'flowErrors') ? 'bad' : r !== undefined && r > 1.2 ? 'warn' : 'ok'} caption={`p50 ${formatMs(timing.p50Ms)}`} />
          <BandStat testId="flow-band-calls" label={t('flowMaps.calls')} value={formatNumber(timing.count)} caption={timing.perMinute !== undefined ? t('flowMaps.flow.perMinute', { value: perMinute(timing.perMinute) }) : ''} />
          <BandStat
            testId="flow-band-errors"
            label={t('flowMaps.errors')}
            value={timing.errorRate !== undefined ? pct(timing.errorRate) : timing.failed !== undefined ? formatNumber(timing.failed) : '–'}
            tone={over.some((b) => b.kind === 'flowErrors') ? 'bad' : 'ok'}
            caption={[timing.failed !== undefined && timing.errorRate !== undefined ? formatNumber(timing.failed) : '', limits.errorRate !== undefined ? t('flowMaps.flow.errorLimit', { value: pct(limits.errorRate) }) : t('flowMaps.flow.noErrorLimit')].filter(Boolean).join(' · ')}
          />
          <BandStat testId="flow-band-share" label={t('flowMaps.numbers.share')} value={rank ? `${Math.round(rank.share * 100)} %` : '–'} caption={t('flowMaps.numbers.shareCaption')} />
        </>
      )
    }
  }
  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={picked ? flowPartHeading(map, picked).name : t('flowMaps.numbers.flow')}
      className={cn('@container rounded-lg border bg-surface transition-colors duration-150', picked ? 'border-accent' : 'border-border')}
      data-testid="flow-band"
      data-picked={picked ? flowPartKey(picked) : undefined}
    >
      {/* Narrow: the name over two rows of two numbers. Medium: the name on one line over the four numbers. Wide: one row. */}
      <div className="grid min-h-14 grid-cols-2 items-stretch gap-y-3 py-2.5 pl-4 @xl:grid-cols-4 @xl:gap-y-2 @3xl:grid-cols-[200px_repeat(4,minmax(0,1fr))] @3xl:gap-y-0">
        <div className="col-span-2 flex min-w-0 @xl:col-span-4 @xl:min-h-6 @3xl:col-span-1">{head}</div>
        {stats}
      </div>
    </section>
  )
}

/** A time on the hour axis: the hour alone within a day, the weekday too over longer windows. */
const hourLabel = (at: number, locale: string, long: boolean): string =>
  long ? new Date(at).toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })

/** The p95 line of a part in the color of how it stands: the first series color when fine, the state's color when not. */
const LINE_COLOR: Record<FlowTone, string> = { ok: seriesColor(1), warn: TONE_COLOR.warning, bad: TONE_COLOR.danger }

/** About how wide a run of `text` is in the chart's 11 px type, to place a label before it is drawn. */
const textWidth = (text: string) => Math.ceil(text.length * 6.4) + 2

/** Under this many pixels per hour the dots of a long line would touch: only the points of short fragments keep one. */
const DOT_EVERY_MIN_STEP = 9

/**
 * The chart's geometry, without React: where the p95 line, its gap bridges, its dots and the label
 * of the slowest hour go, and the labels of the reference lines in the right gutter.
 */
export function partChartLayout(timing: Pick<FlowTiming, 'hourly'>, opts: { width: number; usual?: number; limit?: number; worstIndex: number; title: string; worstText: string }) {
  const pts = timing.hourly
  const W = opts.width
  const refs = opts.usual !== undefined || opts.limit !== undefined
  const L = 52, R = refs ? 52 : 12, plotW = W - L - R
  const titleY = 11
  const line = { y: 28, h: 60 }
  const base = line.y + line.h
  const callsTitleY = base + 24
  const bars = { y: callsTitleY + 10, h: 30 }
  const barBase = bars.y + bars.h
  const H = barBase + 22
  const maxP95 = Math.max(1, ...pts.map((p) => p.p95Ms), opts.usual ?? 0, opts.limit ?? 0) * 1.12
  const step = plotW / Math.max(1, pts.length)
  const cx = (i: number) => L + i * step + step / 2
  const yP = (ms: number) => line.y + line.h - (ms / maxP95) * line.h
  // An hour without calls has no p95: a gap, bridged faintly so the trend still reads as one line.
  const sparse = sparseLine(pts.map((p, i) => (p.count === 0 ? null : ([cx(i), yP(p.p95Ms)] as const))))
  const short = new Set(sparse.runs.filter((r) => !r.area).flatMap((r) => r.points))
  const dots = step >= DOT_EVERY_MIN_STEP ? sparse.points : sparse.points.filter((p) => short.has(p))
  // The reference lines are named at their right end, in the gutter, nudged apart when they meet.
  const refLabels: { kind: 'usual' | 'limit'; y: number }[] = []
  if (opts.usual !== undefined) refLabels.push({ kind: 'usual', y: yP(opts.usual) })
  if (opts.limit !== undefined) refLabels.push({ kind: 'limit', y: yP(opts.limit) })
  if (refLabels.length === 2 && Math.abs(refLabels[0]!.y - refLabels[1]!.y) < 12) {
    const mid = (refLabels[0]!.y + refLabels[1]!.y) / 2
    const [upper, lower] = refLabels[0]!.y <= refLabels[1]!.y ? [refLabels[0]!, refLabels[1]!] : [refLabels[1]!, refLabels[0]!]
    upper.y = mid - 6
    lower.y = mid + 6
  }
  // The slowest hour's value goes next to its dot, clear of the title and of the dashed lines.
  let worstLabel: Box | null = null
  const worst = opts.worstIndex >= 0 ? pts[opts.worstIndex] : undefined
  if (worst && worst.count > 0) {
    const avoid: Box[] = [{ x: L, y: 0, width: textWidth(opts.title), height: titleY + 4 }]
    for (const ms of [opts.usual, opts.limit]) if (ms !== undefined) avoid.push({ x: L, y: yP(ms) - 2, width: plotW, height: 4 })
    worstLabel = placeLabel([cx(opts.worstIndex), yP(worst.p95Ms)], textWidth(opts.worstText), 12, { x: L, y: 0, width: plotW, height: base }, avoid, 7)
  }
  // The top of the scale is often the usual or the limit itself: its dashed line and gutter label say it already.
  const topTick = yP(maxP95 / 1.12)
  const topLabel = !refLabels.some((r) => Math.abs(r.y - topTick) < 10)
  return { L, R, W, H, plotW, titleY, line, base, callsTitleY, bars, barBase, step, cx, yP, maxP95, topTick, topLabel, sparse, dots, refLabels, worstLabel }
}

/**
 * A part hour by hour, as two plots over one time axis so each has its own scale (never two scales
 * on one plot): its p95 as a smooth line (every hour with calls a dot, gaps bridged by a faint
 * dashed connector, a soft wash only under runs of three hours or more), its seven-day usual and its
 * limit as dashed lines named in the right gutter, the slowest hour as a larger dot with its value
 * beside it; and its calls as columns (an hour without calls has none). Hovering an hour draws a
 * crosshair and gives its numbers in the dark tooltip.
 */
export function PartChart({ timing, usual, limit, tone, hours }: { timing: FlowTiming; usual?: number; limit?: number; tone: FlowTone; hours: number }) {
  const { t, locale, formatNumber } = useI18n()
  const id = useId()
  const { tip, bind } = useChartTip()
  const [hover, setHover] = useState<number | null>(null)
  // Drawn at the width it gets, one unit per pixel: a wider table makes the chart longer, not taller.
  const frame = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(760)
  useLayoutEffect(() => {
    const el = frame.current
    if (!el) return
    const measure = () => setW((prev) => (Math.abs(prev - el.clientWidth) < 1 || el.clientWidth < 200 ? prev : el.clientWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const pts = timing.hourly
  if (pts.length < 2) return null
  const worst = worstHour(timing)
  const worstIndex = worst ? pts.findIndex((p) => p.at === worst.at) : -1
  const title = t('flowMaps.band.p95Title')
  const worstText = worst ? formatMs(worst.p95Ms) : ''
  const g = partChartLayout(timing, { width: W, usual, limit, worstIndex, title, worstText })
  const { L, R, H, plotW, line, base, bars, barBase, step, cx, yP } = g
  const maxCount = Math.max(1, ...pts.map((p) => p.count))
  // One time label per ~100 px at most, so labels never touch in a narrow drawer.
  const every = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor(plotW / 100))))
  const long = hours > 24
  const color = LINE_COLOR[tone]
  const col = bands(pts.length, L, plotW, { max: 18, gap: 2 })
  return (
    <figure className="flex min-w-0 flex-col gap-1.5" data-testid="flow-part-chart">
      {/* The drawing is laid over a box of its height, so its width never widens what holds it (a table cell would grow to fit it). */}
      <div ref={frame} className="relative w-full overflow-hidden" style={{ height: H }}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="absolute left-0 top-0" role="img" aria-label={t('flowMaps.chart.title', { hours })} onPointerLeave={() => setHover(null)}>
        <defs>
          <AreaGradient id={`${id}-area`} color={color} from={0.2} />
        </defs>
        <text x={L} y={g.titleY} className="fill-muted text-[11px]">{title}</text>
        <GridY ticks={[...(g.topLabel ? [{ y: g.topTick, label: formatMs(g.maxP95 / 1.12) }] : []), { y: base, label: '0', base: true }]} x0={L} x1={W - R} labelX={L - 6} />
        {usual !== undefined && <line x1={L} x2={W - R} y1={yP(usual)} y2={yP(usual)} stroke="var(--wh-text-muted)" strokeDasharray="5 4" data-testid="flow-chart-usual" />}
        {limit !== undefined && <line x1={L} x2={W - R} y1={yP(limit)} y2={yP(limit)} stroke={TONE_COLOR.danger} strokeDasharray="5 4" data-testid="flow-chart-limit" />}
        {g.refLabels.map((r) => (
          <text key={r.kind} x={W - R + 6} y={r.y} dy="0.32em" className={cn(AXIS_TEXT, r.kind === 'limit' && 'fill-danger')} data-testid={`flow-chart-${r.kind}-label`}>
            {formatMs(r.kind === 'usual' ? usual! : limit!)}
          </text>
        ))}
        {g.sparse.runs.map((r, i) => (r.area ? <path key={`a${i}`} d={smoothArea(r.points, base)} fill={`url(#${id}-area)`} className={chartClass.fade} data-testid="flow-chart-area" /> : null))}
        {g.sparse.bridges.map(([a, b], i) => (
          <line key={`b${i}`} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeOpacity={0.45} strokeWidth={1.5} strokeDasharray="2 4" strokeLinecap="round" className={chartClass.fade} data-testid="flow-chart-bridge" />
        ))}
        {g.sparse.runs.map((r, i) => (r.points.length > 1 ? <path key={`l${i}`} d={smoothPath(r.points)} pathLength={1} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className={chartClass.draw} data-testid="flow-chart-line" /> : null))}
        {hover !== null && <line x1={cx(hover)} x2={cx(hover)} y1={line.y} y2={barBase} stroke={CHART_INK.axis} strokeWidth={1} pointerEvents="none" />}
        {g.dots.map(([x, y], i) => (
          <EndDot key={`d${i}`} cx={x} cy={y} color={color} r={3.5} testId="flow-chart-dot" />
        ))}
        {worstIndex >= 0 && pts[worstIndex]!.count > 0 && <EndDot cx={cx(worstIndex)} cy={yP(pts[worstIndex]!.p95Ms)} color={color} r={5} testId="flow-chart-worst" />}
        {g.worstLabel && (
          <text x={g.worstLabel.x} y={g.worstLabel.y + g.worstLabel.height / 2} dy="0.32em" className="fill-text text-[11px] font-semibold tabular-nums" stroke={CHART_INK.surface} strokeWidth={3} paintOrder="stroke" strokeLinejoin="round" pointerEvents="none" data-testid="flow-chart-worst-label">
            {worstText}
          </text>
        )}
        {hover !== null && hover !== worstIndex && pts[hover]!.count > 0 && <EndDot cx={cx(hover)} cy={yP(pts[hover]!.p95Ms)} color={color} r={4.5} />}
        <text x={L} y={g.callsTitleY} className="fill-muted text-[11px]">{t('flowMaps.band.callsTitle')}</text>
        <GridY ticks={[{ y: barBase, base: true }]} x0={L} x1={W - R} />
        <text x={L - 6} y={bars.y} dy="0.32em" textAnchor="end" className={AXIS_TEXT}>{formatNumber(maxCount)}</text>
        {pts.map((p, i) =>
          p.count > 0 ? (
            <Column key={p.at} x={col.barAt(i)} base={barBase} width={col.bar} height={Math.max(3, (p.count / maxCount) * bars.h)} radius={Math.min(3, col.bar / 2)} color={i === worstIndex ? color : CHART_INK.muted} opacity={i === worstIndex || hover === i ? 1 : 0.55} mark={false} delay={stagger(i, 10, 300)} data-testid="flow-chart-calls" />
          ) : null
        )}
        {pts.map((p, i) => (i % every === 0 ? <text key={p.at} x={cx(i)} y={H - 6} textAnchor="middle" className={AXIS_TEXT}>{hourLabel(p.at, locale, long)}</text> : null))}
        {/* One invisible column per hour, so pointing anywhere over it tells its numbers. */}
        {pts.map((p, i) => (
          <rect
            key={`hit:${p.at}`}
            x={L + i * step}
            y={line.y}
            width={step}
            height={barBase - line.y}
            fill="transparent"
            onPointerEnter={() => setHover(i)}
            {...bind(
              {
                title: hourLabel(p.at, locale, long),
                rows:
                  p.count > 0
                    ? [
                        { value: formatMs(p.p95Ms), label: 'p95', color },
                        { value: formatMs(p.p50Ms), label: 'p50' },
                        { value: formatNumber(p.count), label: t('flowMaps.calls'), color: CHART_INK.muted }
                      ]
                    : [{ value: formatNumber(0), label: t('flowMaps.calls'), color: CHART_INK.muted }]
              },
              { focusable: false, label: false }
            )}
          />
        ))}
      </svg>
      {tip}
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5"><Swatch shape="line" color={color} />{t('flowMaps.band.keyP95')}</span>
        {usual !== undefined && <span className="inline-flex items-center gap-1.5"><span className="inline-block w-4 border-t border-dashed border-current" aria-hidden />{t('flowMaps.band.keyUsual', { value: formatMs(usual) })}</span>}
        {limit !== undefined && <span className="inline-flex items-center gap-1.5 text-danger"><span className="inline-block w-4 border-t border-dashed border-current" aria-hidden />{t('flowMaps.band.keyLimit', { value: formatMs(limit) })}</span>}
        {worst && <span className="inline-flex items-center gap-1.5"><Swatch shape="dot" color={color} className="size-2" />{t('flowMaps.band.keyWorst', { hour: hourLabel(worst.at, locale, long), value: formatMs(worst.p95Ms) })}</span>}
      </figcaption>
    </figure>
  )
}

/** How a result reads: success, redirect, client error, server error or unknown, as the reserved state colors. */
const CODE_TONE = (code: string): ChartTone => (/\b2\d\d\b|2xx|OK|success/i.test(code) ? 'good' : /3xx|\b3\d\d\b/i.test(code) ? 'info' : /4xx|\b4\d\d\b/i.test(code) ? 'warning' : /5xx|\b5\d\d\b|fail|error/i.test(code) ? 'danger' : 'neutral')

/** How the calls ended, as one thin bar split by result (surface gaps between the parts) and the shares next to it. */
function ResultCodes({ timing }: { timing: FlowTiming }) {
  const { t, formatNumber } = useI18n()
  const { tip, bind } = useChartTip()
  const codes = timing.codes ?? []
  if (codes.length === 0) return null
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5" data-testid="flow-part-codes">
      <span className="text-muted">{t('flowMaps.detail.codes')}</span>
      <SegmentedBar
        className="w-28"
        parts={codes.map((c) => ({ key: c.code, value: c.count, color: TONE_COLOR[CODE_TONE(c.code)], props: bind({ title: c.code, rows: [{ value: pct(c.count / timing.count), label: formatNumber(c.count), color: TONE_COLOR[CODE_TONE(c.code)] }] }, { focusable: false, label: false }) }))}
      />
      {codes.map((c) => (
        <span key={c.code} className="inline-flex items-center gap-1 whitespace-nowrap" title={formatNumber(c.count)}>
          <Swatch shape="dot" color={TONE_COLOR[CODE_TONE(c.code)]} className="size-1.5" />
          {c.code} <span className="font-semibold tabular-nums text-text">{pct(c.count / timing.count)}</span>
        </span>
      ))}
      {tip}
    </div>
  )
}

export interface PartDetailProps {
  map: FlowMap
  reading?: FlowMapReading
  /** The chosen execution, when one is laid over the map: the detail says what this part took in it. */
  trace: FlowTrace | null
  part: FlowPartRef
  /** Opens Settings → Flow maps, where the map's limits are looked after. */
  onAdjust?: () => void
  /** Health is off: the detail links to Settings → Health instead of showing numbers. */
  onTurnOnHealth?: () => void
  /** "Investigate": the Claude draft, focused on the part. */
  onInvestigate: (part: FlowPartRef) => void
  /** Shows the real executions of the flow (the Executions tab); absent without Health. */
  onExecutions?: () => void
}

/**
 * What a row of the Parts table opens, under the row: the part's kind, how it stands and why in a
 * sentence, with what to do next; the window hour by hour; and how its calls ended, with its
 * limits. The numbers themselves stay in the row, so nothing is said twice.
 */
export function PartDetail({ map, reading, trace, part, onAdjust, onTurnOnHealth, onInvestigate, onExecutions }: PartDetailProps) {
  const { t, tn } = useI18n()
  // A part that shows a metric has day values, not latency: no chart, no limits, no executions.
  const metric = flowMetricShown(map, reading, part)
  if (metric) return <MetricPartDetail shown={metric} part={part} onInvestigate={onInvestigate} />
  const timing = reading ? reading[part.of][part.key] : undefined
  const error = reading ? reading.errors[part.key] : undefined
  const hop = trace ? trace.hops[part.key] : undefined
  const measured = flowMeasures(map).some((m) => m.of === part.of && m.key === part.key)
  const limits = flowThresholds(map, part)
  const standing = flowPartStanding(map, reading, part)
  const kind = part.of === 'nodes' ? t(`flowMaps.legend.kind.${map.nodes.find((n) => n.id === part.key)?.kind ?? 'service'}`) : part.of === 'stages' ? t('flowMaps.drawer.kind.stage') : t('flowMaps.drawer.kind.edge')
  const numbers = timing && timing.count > 0 ? timing : null
  const usual = numbers?.weekly && numbers.weekly.count > 0 ? numbers.weekly : undefined
  const reason = standing?.reason
  const why = !reason
    ? ''
    : reason.kind === 'overErrors'
      ? t('flowMaps.why.overErrors', { value: pct(reason.value), limit: pct(reason.limit) })
      : reason.kind === 'overP95'
        ? t('flowMaps.why.overP95', { value: formatMs(reason.value), limit: formatMs(reason.limit) })
        : reason.kind === 'overSlowShare'
          ? t('flowMaps.why.overSlowShare', { value: pct(reason.value), over: formatMs(reason.overMs), limit: pct(reason.limit) })
          : reason.kind === 'moreErrors'
            ? t('flowMaps.why.moreErrors', { value: pct(reason.value), usual: pct(reason.usual) })
            : reason.kind === 'slower'
              ? t('flowMaps.why.slower', { value: formatMs(reason.value), usual: formatMs(reason.usual), ratio: `×${reason.ratio.toFixed(1)}` })
              : t('flowMaps.why.fine')
  const message = !reading ? (measured ? t('flowMaps.tile.noNumbers') : t('flowMaps.noMeasure')) : error ? t('flowMaps.measureFailed', { error }) : !measured ? t('flowMaps.noMeasure') : !numbers ? t('flowMaps.coverage.noData.hint') : ''
  const hasLimits = limits.p95Ms !== undefined || limits.errorRate !== undefined || limits.slowMs !== undefined
  const over = (k: string) => (reason?.kind === k ? 'danger' : 'neutral') as 'danger' | 'neutral'
  return (
    <div className="flex flex-col gap-3" data-testid="flow-part-detail">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        <Badge className="shrink-0">{kind}</Badge>
        {standing && <StandingBadge standing={standing} className="shrink-0" />}
        <p className={cn('min-w-0 flex-1 basis-64 text-xs', error ? 'text-danger' : 'text-muted')} data-testid="flow-part-why">
          {numbers ? why : message}
          {!reading && measured && onTurnOnHealth && (
            <>
              {' · '}
              <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={onTurnOnHealth}>{t('flowMaps.tile.turnOnHealth')}</button>
            </>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="sm" variant="primary" icon={<Sparkles className="size-3.5" aria-hidden />} onClick={() => onInvestigate(part)}>
            {t('flowMaps.band.investigate')}
          </Button>
          {onExecutions && (
            <Button size="sm" variant="secondary" icon={<ListOrdered className="size-3.5" aria-hidden />} onClick={onExecutions}>
              {t('flowMaps.tab.executions')}
            </Button>
          )}
        </div>
      </div>
      {numbers && (
        <p className="-mt-1 text-xs text-muted" data-testid="flow-part-more">
          {[
            numbers.p99Ms !== undefined ? `p99 ${formatMs(numbers.p99Ms)}` : '',
            numbers.perMinute !== undefined ? t('flowMaps.flow.perMinute', { value: perMinute(numbers.perMinute) }) : '',
            numbers.previous && numbers.previous.count > 0 && numbers.previous.p95Ms > 0 ? t('flowMaps.detail.vsPrevious', { ratio: `×${(numbers.p95Ms / numbers.previous.p95Ms).toFixed(1)}` }) : ''
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {numbers && <PartChart timing={numbers} usual={usual?.p95Ms} limit={limits.p95Ms} tone={standing?.tone ?? 'ok'} hours={reading?.windowHours ?? 0} />}
      {(numbers || measured || hop) && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          {numbers && <ResultCodes timing={numbers} />}
          {measured && (
            <div className="flex flex-wrap items-center gap-1.5" data-testid="flow-part-limits">
              <span className="text-muted">{t('flowMaps.drawer.limits')}</span>
              {!hasLimits && <span className="text-subtle">{t('flowMaps.band.noLimits')}</span>}
              {limits.p95Ms !== undefined && <Badge tone={over('overP95')}>{t('flowMaps.drawer.limitP95', { value: formatMs(limits.p95Ms) })}</Badge>}
              {limits.slowMs !== undefined && <Badge tone={over('overSlowShare')}>{t('flowMaps.band.limitSlow', { value: formatMs(limits.slowMs) })}</Badge>}
              {limits.errorRate !== undefined && <Badge tone={over('overErrors')}>{t('flowMaps.drawer.limitErrors', { value: pct(limits.errorRate) })}</Badge>}
              {onAdjust && <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={onAdjust}>{t('flowMaps.drawer.adjust')}</button>}
            </div>
          )}
          {hop && (
            <span className="rounded bg-accent-soft px-1.5 py-0.5" data-testid="flow-part-hop">
              {t('flowMaps.band.execution', { duration: formatMs(hop.durationMs), start: formatMs(hop.startMs) })}
              {hop.failed ? ` · ${t('flowMaps.traces.outcome.failure')}` : hop.count > 1 ? ` · ${tn('flowMaps.traces.times', hop.count)}` : ''}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

/** A swatch and what it means, for the key. */
function KeyRow({ swatch, children }: { swatch: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2.5">
      <span className="flex w-12 shrink-0 items-center justify-center" aria-hidden>{swatch}</span>
      <span>{children}</span>
    </li>
  )
}

/** How to read the diagram, as three short keys with the marks drawn: how a part stands, what a node shows, what the arrows are. */
export function StandingLegend({ compact = false, metrics = false }: { /** One column, for a popover. */ compact?: boolean; /** The map has parts that show a metric: the key says how they are drawn. */ metrics?: boolean }) {
  const { t } = useI18n()
  const dot = (cls: string) => <span className={cn('inline-block size-2.5 rounded-full', cls)} />
  const lineKey = (cls: string, style?: React.CSSProperties) => <span className={cn('inline-block w-8 border-t-2', cls)} style={style} />
  return (
    <div className={cn('grid gap-x-8 text-xs text-muted', compact ? 'gap-y-4' : 'gap-y-5 md:grid-cols-3')} data-testid="flow-legend">
      <section className="flex flex-col gap-2">
        <h4 className="font-medium text-text">{t('flowMaps.key.standing')}</h4>
        <ul className="flex flex-col gap-1.5">
          <KeyRow swatch={dot('bg-success')}>{t('flowMaps.key.ok')}</KeyRow>
          <KeyRow swatch={dot('bg-warning')}>{t('flowMaps.key.warn')}</KeyRow>
          <KeyRow swatch={dot('bg-danger')}>{t('flowMaps.key.bad')}</KeyRow>
          <KeyRow swatch={<span className="inline-block h-3.5 w-7 rounded border border-dashed border-border-strong opacity-70" />}>{t('flowMaps.key.unmeasured')}</KeyRow>
          <KeyRow swatch={<span className="inline-block h-3.5 w-7 rounded border border-border-strong" style={{ background: 'repeating-linear-gradient(45deg, transparent 0 3px, var(--color-border-strong) 3px 4px)' }} />}>{t('flowMaps.key.noData')}</KeyRow>
          {metrics && <KeyRow swatch={<span className="whitespace-nowrap rounded border border-dashed border-border-strong px-1 text-[10px]">1,204 / 980</span>}>{t('flowMaps.key.metric')}</KeyRow>}
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h4 className="font-medium text-text">{t('flowMaps.key.node')}</h4>
        <div className="flex w-44 flex-col gap-1 rounded-lg border border-border-strong bg-surface px-2.5 py-2" aria-hidden>
          <span className="flex items-center gap-1.5 text-[12px] font-semibold text-text">{dot('bg-success')}orders</span>
          <span className="flex items-baseline justify-between text-[11px]"><span>place order</span><span className="font-semibold text-text">1.6 s</span></span>
          <span className="h-1 overflow-hidden rounded-full bg-border"><span className="block h-full w-1/3 rounded-full bg-success" /></span>
        </div>
        <ul className="flex list-inside list-disc flex-col gap-1">
          <li>{t('flowMaps.key.nodeWhat')}</li>
          <li>{t('flowMaps.key.nodeP95')}</li>
          <li>{t('flowMaps.key.nodeBar')}</li>
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h4 className="font-medium text-text">{t('flowMaps.key.arrows')}</h4>
        <ul className="flex flex-col gap-1.5">
          <KeyRow swatch={lineKey('', { borderColor: EDGE })}>{t('flowMaps.key.sync')}</KeyRow>
          <KeyRow swatch={lineKey('border-dashed', { borderColor: EDGE })}>{t('flowMaps.key.async')}</KeyRow>
          <KeyRow swatch={lineKey('border-dotted', { borderColor: WAIT })}>{t('flowMaps.key.wait')}</KeyRow>
          <KeyRow swatch={<span className="whitespace-nowrap rounded border border-border-strong px-1 text-[10px]">652 ms</span>}>{t('flowMaps.key.label')}</KeyRow>
        </ul>
        <p>{t('flowMaps.key.percentiles')}</p>
      </section>
    </div>
  )
}
