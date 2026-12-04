import { CHANNEL, SUBTREE_CHANNEL } from '../types.js'
import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'

/**
 * The icon toggles' parts and poses. The motion is a CSS transition in `svg.css` keyed off
 * `aria-expanded` / `aria-pressed`; what is shared is which state attribute and label each icon
 * uses, and what each pose writes. Finding bars, stamping
 * attributes and listening for clicks stay web.
 */

export const ICON_TOGGLE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'icon-toggle',
  // The subtree too: the host's bars are generated or stamped, so a deck beside it would be moved.
  channels: [CHANNEL.translate, CHANNEL.rotate, CHANNEL.scale, CHANNEL.opacity, CHANNEL.clip, SUBTREE_CHANNEL],
  parameters: {
    parts: { type: 'keyword', default: 'bars', keywords: ['bars', 'dots'], cssProperty: '--kui-icon-parts' },
    toggle: { type: 'keyword', default: 'none', keywords: ['none', 'click'], cssProperty: '' },
    duration: { type: 'time', default: '260ms', cssProperty: '--kui-duration' },
    delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
    ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  } as const satisfies ParameterSchema,
  timelines: ['time'],
  activations: ['load'],
  perfClass: 'compositor',
  reducedMotion: 'disable',
}

export type IconKind = 'hamburger' | 'plus' | 'play'

/** The preset name each toggle goes by. */
export const ICON_TOGGLE_NAMES: Readonly<Record<IconKind, string>> = {
  hamburger: 'hamburger-to-x',
  play: 'play-to-pause',
  plus: 'plus-to-minus',
}

export const ICON_TOGGLE_PRESET_DESCRIPTORS = {
  hamburger: { name: ICON_TOGGLE_NAMES.hamburger, phase: 'state', primitive: ICON_TOGGLE_DESCRIPTOR.id, requiresOwnSubtree: true },
  play: { name: ICON_TOGGLE_NAMES.play, phase: 'state', primitive: ICON_TOGGLE_DESCRIPTOR.id, requiresOwnSubtree: true },
  plus: { name: ICON_TOGGLE_NAMES.plus, primitive: ICON_TOGGLE_DESCRIPTOR.id, requiresOwnSubtree: true },
} satisfies Record<IconKind, PresetDescriptor>

/** What an icon button keeps in sync with its pose. */
export interface IconSemantics {
  /** The ARIA state attribute: pressed for a play button, expanded for the rest. */
  readonly state: 'aria-pressed' | 'aria-expanded'
  /** The accessible name per pose; `undefined` for an icon whose label the author owns. */
  readonly labels: { readonly off: string; readonly on: string } | undefined
}

export function iconSemantics(kind: IconKind): IconSemantics {
  if (kind === 'play') return { state: 'aria-pressed', labels: { off: 'Play', on: 'Pause' } }
  return { state: 'aria-expanded', labels: kind === 'plus' ? { off: 'Expand', on: 'Collapse' } : undefined }
}

/** What one pose writes: the state value, the label (when the icon has one) and whether a controlled panel is hidden. */
export interface IconPose {
  readonly value: 'true' | 'false'
  readonly label: string | undefined
  readonly panelHidden: boolean
}

export function iconPose(kind: IconKind, on: boolean): IconPose {
  const { labels } = iconSemantics(kind)
  return { value: on ? 'true' : 'false', label: labels && (on ? labels.on : labels.off), panelHidden: !on }
}
