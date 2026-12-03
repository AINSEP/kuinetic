import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from '../motion/descriptors.js'

/**
 * View transitions: the names, parameters and `@keyframes` tracks behind `page-morph` and
 * `view-swap`. Naming an element for the browser's `::view-transition-*` tree, validating that
 * name, and starting a transition through the View Transitions API are web concepts and stay
 * there; the pseudo-element rules in `view-transitions.css` stay hand-written for the same reason.
 */

const literal = (value: string) => ({ literal: value })

/**
 * `page-morph`: writes `view-transition-name` once. Its own channel, distinct from `view-swap`'s,
 * so a card that is both clicked and morphed composes. `disable` under reduced motion: an
 * unnamed element is simply not part of the transition, so the page cuts instead of breaking.
 */
export const VIEW_MORPH_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'view-morph',
  channels: ['view-transition-name'],
  parameters: {
    name: { type: 'text', default: 'auto', cssProperty: '--kui-view-transition-name' },
  } as const satisfies ParameterSchema,
  timelines: ['time'],
  // No `enter`: the start moment is a navigation or a `view-swap`, not scrolling into view.
  activations: ['load', 'manual'],
  perfClass: 'compositor',
  reducedMotion: 'disable',
}

/**
 * `view-swap`: a click flips one attribute inside a view transition. `controls:` and not
 * `target:`, which relocates an effect; `type:` selects the motion in `view-transitions.css`.
 * `shorten`, not `disable`: the reduction happens inside the swap, which cuts to the new state,
 * so a reduced-motion visitor never gets a dead button.
 */
export const VIEW_SWAP_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'view-swap',
  channels: ['view-transition-run'],
  parameters: {
    controls: { type: 'text', default: '', cssProperty: '--kui-view-swap-controls' },
    attribute: { type: 'text', default: 'data-open', cssProperty: '--kui-view-swap-attribute' },
    value: { type: 'text', default: '', cssProperty: '--kui-view-swap-value' },
    values: { type: 'text', default: '', cssProperty: '--kui-view-swap-values' },
    type: { type: 'text', default: '', cssProperty: '--kui-view-swap-type' },
    delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
  } as const satisfies ParameterSchema,
  timelines: ['time'],
  activations: ['load', 'manual'],
  // The update repaints the page and the browser re-lays it out to capture the new state.
  perfClass: 'layout',
  reducedMotion: 'shorten',
}

/** `page-morph` keeps the name catalog section L has documented since before it existed. */
export const VIEW_TRANSITION_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'page-morph', primitive: VIEW_MORPH_DESCRIPTOR.id },
  { name: 'view-swap', primitive: VIEW_SWAP_DESCRIPTOR.id, phase: 'state' },
]

/**
 * Tracks read `--kui-vt-*` custom properties set on `:root`, never the per-element `--kui-*`
 * names: the `::view-transition` tree inherits from the document element only, and an unprefixed
 * value there would retint every effect on the page. They are literals for that reason.
 */
const fade = (id: string, stop: 'from' | 'to'): TrackDescriptor => ({
  id,
  stops: [{ at: stop, declarations: [{ property: 'opacity', values: [literal('0')] }] }],
})

const slideY = (id: string, stop: 'from' | 'to', distance: string): TrackDescriptor => ({
  id,
  stops: [
    {
      at: stop,
      declarations: [
        { property: 'opacity', values: [literal('0')] },
        { property: 'translate', values: [literal('0'), literal(distance)] },
      ],
    },
  ],
})

/** The sideways slide shares one body between both snapshots; a backward type flips the sign. */
const slideX = (id: string, stop: 'from' | 'to', offset: string): TrackDescriptor => ({
  id,
  stops: [
    {
      at: stop,
      declarations: [
        { property: 'opacity', values: [literal('0')] },
        { property: 'translate', values: [literal(offset), literal('0')] },
        { property: 'filter', values: [literal('blur(var(--kui-vt-blur, 0px))')] },
      ],
    },
  ],
})

const VT_DISTANCE = 'var(--kui-vt-distance, 40px)'
const VT_DIRECTION = 'var(--kui-vt-direction, 1)'

export const VIEW_TRANSITION_TRACKS: readonly TrackDescriptor[] = [
  slideX('kui-vt-slide-x-out', 'to', `calc(-1 * ${VT_DIRECTION} * ${VT_DISTANCE})`),
  slideX('kui-vt-slide-x-in', 'from', `calc(${VT_DIRECTION} * ${VT_DISTANCE})`),
  fade('kui-vt-fade-out', 'to'),
  fade('kui-vt-fade-in', 'from'),
  slideY('kui-vt-slide-out', 'to', `calc(-1 * ${VT_DISTANCE})`),
  slideY('kui-vt-slide-in', 'from', VT_DISTANCE),
  // Holds the outgoing snapshot at full opacity so the wipe has something to be wiped over.
  { id: 'kui-vt-hold', stops: [{ at: ['from', 'to'], declarations: [{ property: 'opacity', values: [literal('1')] }] }] },
  {
    id: 'kui-vt-wipe-in',
    stops: [
      { at: 'from', declarations: [{ property: 'clip-path', values: [literal('inset(0 0 100% 0)')] }] },
      { at: 'to', declarations: [{ property: 'clip-path', values: [literal('inset(0 0 0 0)')] }] },
    ],
  },
]
