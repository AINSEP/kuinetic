import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'

/**
 * The switcher: a row of `button[value]` choices that replays another element's declaration or
 * sets one of its attributes. Finding the stage, the click listeners and the reopen choreography
 * stay web; what is decided from values lives here.
 */

/** The choices inside a switcher. */
export const SWITCHER_CHOICE_SELECTOR = 'button[value]'

const text = (key: string) => ({ type: 'text' as const, default: '', cssProperty: `--kui-switcher-${key}` })

export const SWITCHER_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'switcher',
  channels: ['switch-choice'],
  parameters: {
    stage: text('stage'),
    print: text('print'),
    attribute: text('attribute'),
    reopen: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-switcher-reopen' },
  } as const satisfies ParameterSchema,
  timelines: ['time'],
  activations: ['load', 'manual'],
  perfClass: 'compositor',
  reducedMotion: 'shorten',
}

export const SWITCHER_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'switcher', primitive: SWITCHER_DESCRIPTOR.id, phase: 'state' },
]

/**
 * `aria-pressed` for each choice, in order. With an `active` index only that choice is pressed;
 * without one, the first choice whose value is `value` is (a repeated value never presses twice).
 */
export function switcherPressed(choices: readonly string[], value: string | null, active?: number): boolean[] {
  let chosen = active
  return choices.map((choice, index) => {
    const selected = chosen === undefined ? choice === value : chosen === index
    if (selected) chosen = index
    return selected
  })
}

/** The attribute is written only when it would change, so a repeat click is not a mutation. */
export const switcherAttributeChanges = (current: string | null, value: string): boolean => current !== value

/** What the `print:` caption shows for `value`, or `null` to leave the caption alone. */
export const switcherCaption = (attribute: string, value: string | null): string | null =>
  value === null ? null : `${attribute}="${value}"`

/**
 * The declaration a replay button re-applies to `stage`: the stage's own `data-kui` source, never
 * the button's, and nothing when it is blank.
 */
export function switcherReplayDeclaration(declaration: string | null, isButton: boolean): string | null {
  return !isButton && declaration?.trim() ? declaration : null
}
