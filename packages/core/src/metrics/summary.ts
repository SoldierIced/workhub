/**
 * A view's `summary` template: one sentence (or two) in the user's language with placeholders the
 * dashboard fills from the numbers it already shows, `{day}`, `{<metricId>}`, `{<metricId>:delta}`,
 * `{reason}`. This module only reads the template and checks it; the words each placeholder becomes
 * are the app's (they follow its language). Pure.
 */

/** The longest template a view may have. */
export const VIEW_SUMMARY_MAX = 500

/** What follows `:` after a metric id. */
export const SUMMARY_METRIC_MODIFIERS = ['delta', 'typical', 'per100', 'goal'] as const
export type SummaryMetricModifier = (typeof SUMMARY_METRIC_MODIFIERS)[number]
/** What follows `:` after `reason`. */
export const SUMMARY_REASON_MODIFIERS = ['share'] as const
/** Names that are not metric ids. */
export const SUMMARY_RESERVED = ['day', 'reason'] as const

export type SummaryToken = { kind: 'text'; text: string } | { kind: 'placeholder'; raw: string; name: string; modifier?: string }

const BRACES = /\{([^{}]*)\}/g
const INNER = /^([A-Za-z0-9][A-Za-z0-9_.-]*)(?::([a-z0-9]+))?$/

/** The template as text and placeholders, in order. A `{…}` that is not a placeholder comes back as a placeholder with an empty name. */
export function parseSummaryTemplate(template: string): SummaryToken[] {
  const out: SummaryToken[] = []
  let last = 0
  for (const m of template.matchAll(BRACES)) {
    if (m.index > last) out.push({ kind: 'text', text: template.slice(last, m.index) })
    const inner = INNER.exec(m[1]!)
    out.push(inner ? { kind: 'placeholder', raw: m[0], name: inner[1]!, ...(inner[2] ? { modifier: inner[2] } : {}) } : { kind: 'placeholder', raw: m[0], name: '' })
    last = m.index + m[0].length
  }
  if (last < template.length) out.push({ kind: 'text', text: template.slice(last) })
  return out
}

/** What is wrong with a template, one line each (empty when it is fine). `metricIds` are the file's metrics; `hasReasons` whether the view's funnel names reasons. */
export function summaryTemplateErrors(template: string, metricIds: ReadonlySet<string>, hasReasons: boolean): string[] {
  const errors: string[] = []
  const unknownMetrics = new Set<string>()
  const unknownModifiers = new Set<string>()
  const malformed = new Set<string>()
  let reasonWithout = false
  for (const t of parseSummaryTemplate(template)) {
    if (t.kind !== 'placeholder') continue
    if (t.name === '') malformed.add(t.raw)
    else if (t.name === 'day') {
      if (t.modifier !== undefined) unknownModifiers.add(t.raw)
    } else if (t.name === 'reason') {
      if (t.modifier !== undefined && !(SUMMARY_REASON_MODIFIERS as readonly string[]).includes(t.modifier)) unknownModifiers.add(t.raw)
      if (!hasReasons) reasonWithout = true
    } else if (!metricIds.has(t.name)) unknownMetrics.add(t.raw)
    else if (t.modifier !== undefined && !(SUMMARY_METRIC_MODIFIERS as readonly string[]).includes(t.modifier)) unknownModifiers.add(t.raw)
  }
  if (malformed.size) errors.push(`not a placeholder: ${[...malformed].join(', ')}`)
  if (unknownMetrics.size) errors.push(`unknown metric in ${[...unknownMetrics].join(', ')}`)
  if (unknownModifiers.size) errors.push(`unknown modifier in ${[...unknownModifiers].join(', ')} (metrics take ${SUMMARY_METRIC_MODIFIERS.map((m) => `:${m}`).join(' ')}; reason takes :share; day takes none)`)
  if (reasonWithout) errors.push('{reason} needs a funnel with "reasons" in the view')
  return errors
}
