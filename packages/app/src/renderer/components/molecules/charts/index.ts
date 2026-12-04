/**
 * The chart kit: the pieces every chart of the app is drawn with, so they read as one system.
 * Colors are theme tokens (styles.css); motion and hover dimming are the `wh-chart-*` classes there.
 */
export { CHART_INK, inkOn, rampColor, rampStep, seriesColor, TONE_COLOR, type ChartTone } from './colors'
export { BAR_RADIUS, bands, boxesOverlap, endRoundedPath, MAX_BAR, nearestIndex, niceCountScale, niceScale, placeLabel, smoothArea, smoothPath, smoothRuns, sparseLine, stagger, SURFACE_GAP, topRoundedPath, type Bands, type Box, type Point, type SparseLine } from './geometry'
export { ChartTipCard, tipLabel, useChartTip, type ChartTipApi, type TipBindOptions, type TipContent, type TipRow } from './ChartTip'
export { LegendTable, Swatch, type LegendRow } from './LegendTable'
export { AreaGradient, AXIS_TEXT, chartClass, Column, EndDot, GridY, HBar, SegmentedBar, type ColumnProps, type SegmentPart } from './marks'
export { Pill, type PillProps } from './Pill'
export { useWidth } from './useWidth'
