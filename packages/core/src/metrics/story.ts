/**
 * A log document told as a sentence for people who do not read logs: a log source's `story`
 * template (`Asked {request.amount} → {result.reason}`) filled with a document's values, each value
 * shown by its label when the file gives one (`valueLabels`). Pure: the caller reads the values.
 */

/** Placeholders one story may have: each is a field read from every document of a person. */
export const STORY_FIELDS_MAX = 10
/** What a placeholder whose field a document lacks shows. */
export const STORY_MISSING = '—'

const PLACEHOLDER = /\{([^{}\s]{1,200})\}/g

/** The fields a story names, in order, each once. */
export function storyFields(template: string): string[] {
  return [...new Set([...template.matchAll(PLACEHOLDER)].map((m) => m[1]!))]
}

/** What a log source says about how its documents are shown. */
export interface StorySource {
  messageField?: string | readonly string[]
  story?: string
  valueLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>
  fieldLabels?: Readonly<Record<string, string>>
}

/** The fields a document's text is taken from, in order (`messageField` as a list). */
export function messageFields(source: Pick<StorySource, 'messageField'>): string[] {
  const m = source.messageField
  return m === undefined ? ['message'] : typeof m === 'string' ? [m] : [...m]
}

/** A field's value as shown: its label from `valueLabels`, or the value itself. */
export function labelValue(source: Pick<StorySource, 'valueLabels'>, field: string, value: string): string {
  const labels = source.valueLabels?.[field]
  return labels && Object.hasOwn(labels, value) ? labels[value]! : value
}

/** A field's name as shown: its label from `fieldLabels`, or the field name. */
export function fieldLabel(source: Pick<StorySource, 'fieldLabels'>, field: string): string {
  const labels = source.fieldLabels
  return labels && Object.hasOwn(labels, field) ? labels[field]! : field
}

/**
 * The story filled with `read`'s values (labeled); undefined when the document has none of its
 * fields, so the caller shows the message instead.
 */
export function renderStory(template: string, read: (field: string) => string | undefined, source: Pick<StorySource, 'valueLabels'> = {}): string | undefined {
  let found = false
  const text = template.replace(PLACEHOLDER, (_all, field: string) => {
    const value = read(field)
    if (value === undefined || value === '') return STORY_MISSING
    found = true
    return labelValue(source, field, value)
  })
  return found ? text : undefined
}

/**
 * The title of a document: its story, else the first of its `messageField`s it has, else
 * `fallback` (a group or an action the source knows). `fromStory` says which one it is.
 */
export function documentTitle(source: StorySource, read: (field: string) => string | undefined, fallback?: string): { title: string | undefined; fromStory: boolean; message: string | undefined } {
  const message = messageFields(source)
    .map(read)
    .find((v) => v !== undefined && v !== '')
  const story = source.story ? renderStory(source.story, read, source) : undefined
  if (story !== undefined) return { title: story, fromStory: true, message }
  return { title: message ?? fallback, fromStory: false, message }
}
