import type { ParameterSchema, PerfClass, ReducedMotionPolicy } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDeclaration, TrackDescriptor, TrackSet } from './descriptors.js'
import { CURSOR_TRAIL_DESCRIPTOR } from '../pointer/descriptors.js'

/**
 * The hover family as data: thirteen reversible hover/focus names, the always-on `beam-border-auto`
 * and the seven keyframe tracks `interaction.css` plays. What stays web: the `:hover` and
 * `:focus-visible` selectors, the fine-pointer gate, `Preset.transitions`, `Preset.delivery` and the
 * timing-contract wording. Only the `@keyframes` blocks are generated.
 *
 * These primitives are JavaScript-rendered stand-ins, so the registry keeps each parameter's custom
 * property exactly as declared here (no per-primitive namespace).
 */

export type TimingParameter = 'duration' | 'delay' | 'ease'

/** `duration`, `delay` and `ease`, in that order, with the family's own default duration and easing. */
export function timingParameters(duration: string, ease = 'ease-out'): ParameterSchema {
  return {
    duration: { type: 'time', default: duration, cssProperty: '--kui-duration' },
    // Hover intent: the delay is spent entering a state, never leaving it.
    delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
    ease: { type: 'easing', default: ease, cssProperty: '--kui-ease' },
  }
}

const HOVER_TIMING = timingParameters('220ms')

/** The timing schema narrowed to the tokens a primitive honours, in declaration order. */
function timingFor(honours: readonly TimingParameter[]): ParameterSchema {
  return Object.fromEntries(Object.entries(HOVER_TIMING).filter(([name]) => honours.includes(name as TimingParameter)))
}

const ALL_TIMING: readonly TimingParameter[] = ['duration', 'delay', 'ease']
/** Continuous rotations run linear (a curve stutters at the seam), so they take no `ease`. */
const LINEAR_TIMING: readonly TimingParameter[] = ['duration', 'delay']

export const LIFT_PARAMETERS = {
  distance: { type: 'length', default: '6px', cssProperty: '--kui-lift-distance' },
} as const satisfies ParameterSchema

export const POP_PARAMETERS = {
  scale: { type: 'number', default: '1.06', cssProperty: '--kui-pop-scale', finite: true, minimum: 0 },
  press: { type: 'number', default: '1', cssProperty: '--kui-pop-press', finite: true, minimum: 0 },
} as const satisfies ParameterSchema

/**
 * `color:` for the border and underline families. Every default is empty on purpose: an unset
 * colour must emit no declaration at all, so the stylesheet's own `var(..., var(--accent, ...))`
 * chain still wins.
 */
export const COLOR_PARAMETERS = {
  borderDraw: { color: { type: 'color', default: '', cssProperty: '--kui-border-draw-color' } },
  borderGlow: { color: { type: 'color', default: '', cssProperty: '--kui-border-glow-color' } },
  underlineSlide: { color: { type: 'color', default: '', cssProperty: '--kui-underline-slide-color' } },
  underlineCenter: { color: { type: 'color', default: '', cssProperty: '--kui-underline-center-color' } },
} as const satisfies Record<string, ParameterSchema>

/**
 * `border-draw`: `color:` plus the ring's thickness and outset. `outset` defaults to `0px`, not
 * empty: a borderless host's padding box already is its border box, so "unauthored" has an answer.
 */
export const BORDER_DRAW_PARAMETERS = {
  ...COLOR_PARAMETERS.borderDraw,
  width: { type: 'length', default: '2px', cssProperty: '--kui-border-draw-width' },
  outset: { type: 'length', default: '0px', cssProperty: '--kui-border-draw-outset' },
} as const satisfies ParameterSchema

/**
 * `beam-border` and `beam-border-auto`. `color`/`outset` are empty by default (the CSS keeps its
 * rainbow). `arc` and `softness` reproduce the shipped ring at their defaults: a 100deg arc whose
 * colour ramp is 22% of it resolves to the stops 260/282/306/330/354. `softness` stops at 0.9
 * because 1 puts the first colour stop past the last and CSS then draws a hard edge.
 */
export const BEAM_PARAMETERS = {
  color: { type: 'color', default: '', cssProperty: '--kui-beam-border-c1' },
  outset: { type: 'length', default: '', cssProperty: '--kui-beam-border-outset' },
  arc: { type: 'angle', default: '100deg', cssProperty: '--kui-beam-border-arc' },
  softness: {
    type: 'number|percentage',
    default: '0.22',
    cssProperty: '--kui-beam-border-softness',
    finite: true,
    minimum: 0,
    maximum: 0.9,
  },
} as const satisfies ParameterSchema

/** `shine-sweep`: the band's colour (empty), rake, and width as a fraction of the gradient span. */
export const SHINE_PARAMETERS = {
  color: { type: 'color', default: '', cssProperty: '--kui-shine-sweep-color' },
  angle: { type: 'angle', default: '115deg', cssProperty: '--kui-shine-sweep-angle' },
  width: {
    type: 'number|percentage',
    default: '0.2',
    cssProperty: '--kui-shine-sweep-width',
    finite: true,
    minimum: 0,
    maximum: 1,
  },
} as const satisfies ParameterSchema

const FACTS = {
  timelines: ['time'],
  activations: ['load'],
  // Not 'disable': a hover micro-interaction at this scale is not a vestibular trigger.
  reducedMotion: 'shorten' as ReducedMotionPolicy,
  perfClass: 'compositor' as PerfClass,
} as const

function hover(
  id: string,
  channels: readonly string[],
  extra: ParameterSchema = {},
  honours: readonly TimingParameter[] = ALL_TIMING,
): PrimitiveDescriptor {
  return { id, channels, parameters: { ...timingFor(honours), ...extra }, ...FACTS }
}

/**
 * `pseudo-before` is the ownership token for "this preset paints its own `::before`", the exact
 * mirror of `feedback.ts`'s `sweep` for `::after` — read that primitive's comment for the full
 * argument, which applies here word for word. `::before` is one physical box per host element, so
 * two presets that both paint it cannot compose, and a shared channel is how the compiler is told
 * to refuse the pair instead of letting the later rule in source order silently win the box.
 *
 * `border-draw` joined that box when its ring moved off `border-image` (see `interaction.css`),
 * and choosing which box to move it *to* was the decision, not an implementation detail. The two
 * candidates were not equally priced:
 *
 * - **`::after`** is painted by `shine-sweep` (this file), `underline-slide`/`underline-center`
 *   (this file), and `ripple`/`confetti-burst` (`feedback.ts`). Landing there would newly refuse
 *   five pairs, and three of them — `border-draw, shine-sweep`, `border-draw, ripple`,
 *   `border-draw, confetti-burst` — are the ordinary furniture of a single button. A button that
 *   draws its border on hover and ripples on click is not an exotic composition; it is the
 *   default one.
 * - **`::before`** is painted by `beam-border`/`beam-border-auto` (this file), `cursor-spotlight`
 *   (this file), and `redaction-reveal` (`text.css`, another cluster's file). Two of those four
 *   cost *nothing*: both beam presets already share `border-draw`'s `border` channel, so the
 *   compiler has always refused them against it — a second ring on one box was never composable.
 *   That leaves two genuinely new refusals, `border-draw, cursor-spotlight` and `border-draw,
 *   redaction-reveal`, neither of which is a pattern anything in this repository writes.
 *
 * So `::before` costs two marginal pairs where `::after` costs three load-bearing ones, and the
 * ring goes on `::before`. The channel is added to `beam-border`, `beam-border-auto` and
 * `cursor-spotlight` in the same change rather than to `border-draw` alone, because a channel
 * with one member refuses nothing: declaring it only on the new arrival would have documented the
 * ownership without enforcing it, which is the failure mode the whole channel model exists to
 * avoid. `redaction-reveal` is the one `::before` painter left out, for the mundane reason that
 * `catalog/text.ts` belongs to another cluster in this change — so `border-draw +
 * redaction-reveal` lands in `css-composition-invariants.test.ts`'s enumerated
 * "known reachable collision" list rather than being refused. Adding `pseudo-before` there is the
 * one-line follow-up that closes it.
 *
 * Net effect on that enumerated list: two entries leave it (`beam-border + cursor-spotlight`,
 * `beam-border-auto + cursor-spotlight` are now refused outright) and one joins it.
 */
/**
 * `skew` is the `transform` shorthand's channel, which `split-flap` writes (its keyframe has no
 * standalone `rotate:`); `discrete` because its rule also pins `display: inline-block`.
 */
export const HOVER_DESCRIPTORS: readonly PrimitiveDescriptor[] = [
  hover('lift', ['translate'], LIFT_PARAMETERS),
  hover('pop', ['scale'], POP_PARAMETERS),
  hover('lift-shadow', ['translate', 'shadow'], LIFT_PARAMETERS),
  hover('shine-sweep', ['sweep'], SHINE_PARAMETERS),
  hover('split-flap', ['skew', 'discrete']),
  hover('border-draw', ['border', 'pseudo-before'], BORDER_DRAW_PARAMETERS),
  hover('border-glow', ['shadow'], COLOR_PARAMETERS.borderGlow),
  hover('beam-border', ['border', 'pseudo-before'], BEAM_PARAMETERS, LINEAR_TIMING),
  hover('underline-slide', ['scale'], COLOR_PARAMETERS.underlineSlide),
  hover('underline-center', ['scale'], COLOR_PARAMETERS.underlineCenter),
  hover('icon-wiggle', ['rotate']),
  hover('icon-spin', ['rotate'], {}, LINEAR_TIMING),
  hover('icon-bounce', ['translate']),
]

/**
 * `beam-border-auto`: the beam with no hover gate. `duration` only — there is no start moment to
 * delay from, and it spins linear. `disable` under reduced motion: an infinite loop has no
 * meaningful shorter duration.
 */
export const CONTINUOUS_BORDER_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'beam-border-auto',
  channels: ['border', 'pseudo-before'],
  parameters: { duration: HOVER_TIMING.duration!, ...BEAM_PARAMETERS },
  ...FACTS,
  reducedMotion: 'disable',
}

const declare = (property: string, value: string): TrackDeclaration => ({ property, values: [{ literal: value }] })

const PERSPECTIVE = 'var(--kui-split-flap-perspective, 600px)'

export const SHINE_SWEEP_TRACK: TrackDescriptor = {
  id: 'kui-shine-sweep',
  stops: [
    { at: 'from', declarations: [declare('background-position', '120% 0')] },
    { at: 'to', declarations: [declare('background-position', '-20% 0')] },
  ],
}

/**
 * A card tipping 32deg in space, lifted by `perspective * 0.16` so its projected height never drops
 * below 100% and `:hover` holds for the whole flip. The perspective custom property has no
 * parameter, so it is written literally. The 50% value is wrapped across two lines in the shipped
 * stylesheet, and the line break is part of the bytes.
 */
export const SPLIT_FLAP_TRACK: TrackDescriptor = {
  id: 'kui-split-flap',
  stops: [
    {
      at: [0, 100],
      declarations: [declare('transform', `perspective(${PERSPECTIVE}) translateZ(0) rotateX(0deg)`)],
    },
    {
      at: 50,
      declarations: [
        declare(
          'transform',
          `perspective(${PERSPECTIVE})\n        translateZ(calc(${PERSPECTIVE} * 0.16)) rotateX(-32deg)`,
        ),
      ],
    },
  ],
}

export const BEAM_ROTATE_TRACK: TrackDescriptor = {
  id: 'kui-beam-rotate',
  stops: [{ at: 'to', declarations: [declare('--kui-border-angle', '360deg')] }],
}

export const ICON_WIGGLE_TRACK: TrackDescriptor = {
  id: 'kui-icon-wiggle',
  stops: [
    { at: [0, 100], declarations: [declare('rotate', '0deg')] },
    { at: 20, declarations: [declare('rotate', '-12deg')] },
    { at: 40, declarations: [declare('rotate', '10deg')] },
    { at: 60, declarations: [declare('rotate', '-6deg')] },
    { at: 80, declarations: [declare('rotate', '4deg')] },
  ],
}

export const ICON_SPIN_TRACK: TrackDescriptor = {
  id: 'kui-icon-spin',
  stops: [
    { at: 'from', declarations: [declare('rotate', '0deg')] },
    { at: 'to', declarations: [declare('rotate', '360deg')] },
  ],
}

export const ICON_BOUNCE_TRACK: TrackDescriptor = {
  id: 'kui-icon-bounce',
  stops: [
    { at: [0, 100], declarations: [declare('translate', '0 0')] },
    { at: 30, declarations: [declare('translate', '0 -7px')] },
    { at: 55, declarations: [declare('translate', '0 1px')] },
    { at: 75, declarations: [declare('translate', '0 -3px')] },
  ],
}

/** `cursor-trail`'s photo: in at 70% scale, held from 15% to 55%, out at 90%. */
export const TRAIL_PHOTO_TRACK: TrackDescriptor = {
  id: 'kui-trail-photo',
  stops: [
    { at: 0, declarations: [declare('opacity', '0'), declare('scale', '0.7')] },
    { at: [15, 55], declarations: [declare('opacity', '1'), declare('scale', '1')] },
    { at: 100, declarations: [declare('opacity', '0'), declare('scale', '0.9')] },
  ],
}

const descriptorOf = (id: string): PrimitiveDescriptor => HOVER_DESCRIPTORS.find((candidate) => candidate.id === id)!

/** Tracks written one line per stop (the shine, the beam and the icon family). */
export const HOVER_COMPACT_TRACK_SETS: readonly TrackSet[] = [
  { primitive: descriptorOf('shine-sweep'), tracks: [SHINE_SWEEP_TRACK] },
  { primitive: descriptorOf('beam-border'), tracks: [BEAM_ROTATE_TRACK] },
  { primitive: descriptorOf('icon-wiggle'), tracks: [ICON_WIGGLE_TRACK] },
  { primitive: descriptorOf('icon-spin'), tracks: [ICON_SPIN_TRACK] },
  { primitive: descriptorOf('icon-bounce'), tracks: [ICON_BOUNCE_TRACK] },
]

/** `split-flap` is written across lines, with a stop list one percentage per line (the entrance shape). */
export const SPLIT_FLAP_TRACK_SETS: readonly TrackSet[] = [{ primitive: descriptorOf('split-flap'), tracks: [SPLIT_FLAP_TRACK] }]

/** `cursor-trail`'s photo is written across lines, but with a stop list on one line (`15%, 55%`). */
export const TRAIL_TRACK_SETS: readonly TrackSet[] = [{ primitive: CURSOR_TRAIL_DESCRIPTOR, tracks: [TRAIL_PHOTO_TRACK] }]

/** The track each keyframed hover name plays; the transition-only names play none. */
const HOVER_TRACKS: Readonly<Record<string, string>> = {
  'shine-sweep': SHINE_SWEEP_TRACK.id,
  'split-flap': SPLIT_FLAP_TRACK.id,
  'beam-border': BEAM_ROTATE_TRACK.id,
  'icon-wiggle': ICON_WIGGLE_TRACK.id,
  'icon-spin': ICON_SPIN_TRACK.id,
  'icon-bounce': ICON_BOUNCE_TRACK.id,
}

export const HOVER_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  ...HOVER_DESCRIPTORS.map((descriptor) => ({
    name: descriptor.id,
    primitive: descriptor.id,
    ...(HOVER_TRACKS[descriptor.id] ? { track: HOVER_TRACKS[descriptor.id]! } : {}),
  })),
  { name: 'beam-border-auto', primitive: 'beam-border-auto', track: BEAM_ROTATE_TRACK.id },
]
