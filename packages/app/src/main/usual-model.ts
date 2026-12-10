import type { ModelOption } from '@workhub/core'

/** The days of turns the usual model is counted over. */
export const USUAL_MODEL_DAYS = 30
/** Fewer turns than this say nothing about a habit: no usual model. */
export const USUAL_MODEL_MIN_TURNS = 20

/**
 * How a model id reads as a picker's name: `claude-opus-5-5` → `Opus 5.5`,
 * `claude-haiku-4-5-20251001` → `Haiku 4.5`. Null for an id of another shape.
 */
export function modelDisplayName(id: string): string | null {
  const m = /^claude-([a-z]+)((?:-\d{1,2})+)(?:-\d{8})?$/.exec(id.toLowerCase())
  if (!m) return null
  const family = m[1]!
  return `${family[0]!.toUpperCase()}${family.slice(1)} ${m[2]!.slice(1).replace(/-/g, '.')}`
}

/** The picker option a model id from the turns stands for: the same id, else the option of the same name. */
export function optionOf(model: string, options: readonly ModelOption[]): ModelOption | undefined {
  const exact = options.find((o) => o.id === model)
  if (exact) return exact
  const name = modelDisplayName(model)
  return name ? options.find((o) => o.id !== 'default' && o.name.toLowerCase() === name.toLowerCase()) : undefined
}

/**
 * The model an account uses most, as a picker option id with its share of the turns (0-100): the
 * turns of each model counted under the option it stands for. With no options known the raw
 * model id is kept. Null with too few turns, or when the top model is not one the agent offers.
 */
export function usualModel(turns: readonly { model: string; turns: number }[], options: readonly ModelOption[]): { id: string; share: number } | null {
  const total = turns.reduce((n, t) => n + t.turns, 0)
  if (total < USUAL_MODEL_MIN_TURNS) return null
  const byOption = new Map<string, number>()
  for (const t of turns) {
    const id = options.length ? optionOf(t.model, options)?.id : t.model
    if (id) byOption.set(id, (byOption.get(id) ?? 0) + t.turns)
  }
  const top = [...byOption.entries()].sort((a, b) => b[1] - a[1])[0]
  return top ? { id: top[0], share: Math.round((top[1] / total) * 100) } : null
}
