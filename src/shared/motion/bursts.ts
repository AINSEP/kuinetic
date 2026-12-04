import { CHANNEL } from '../types.js'
import type { ParameterSchema } from '../types.js'
import type {
  PresetDescriptor,
  PrimitiveDescriptor,
  TrackDeclaration,
  TrackDescriptor,
  TrackSet,
  TrackStop,
  TrackValue,
} from './descriptors.js'

/**
 * The feedback bursts: `ripple`, `badge-pop`, `count-bump`, `heart-burst`, `confetti-burst`,
 * `copy-confirm` and `pull-to-refresh`, plus the `kui-confetti-piece` track the generated
 * confetti children play. The loops and notices are in `feedback.ts`.
 *
 * Not described here, on purpose: the static rules in `feedback.css` (the ripple disc, the five
 * confetti gradients, the heart's colour), the `@property` registrations and the feedback-layer
 * rules stay hand-written. So does every web binding: the layer element behind `origin:`, the
 * generated confetti children, the timers and the pointer handling are DOM work in
 * `effects/catalog/feedback.ts` and `confetti.ts`.
 */

const POP_PARAMETERS = {
  duration: { type: 'time', default: '420ms', cssProperty: '--kui-duration' },
  ease: { type: 'easing', default: 'back-out', cssProperty: '--kui-ease' },
  scale: { type: 'number', default: '1.18', cssProperty: '--kui-pop-scale', finite: true, minimum: 1 },
} as const satisfies ParameterSchema

/**
 * Everything an author might retune about the ripple disc. `extent`, not `spread`: `spread` is a
 * hoisted attribute-level key (the stagger budget), so a parameter by that name is unreachable.
 * Empty defaults (`color`) mean unauthored is absent, so the stylesheet's `currentColor` stays.
 */
export const RIPPLE_PARAMETERS = {
  origin: { type: 'keyword', default: '', keywords: ['pointer'], cssProperty: '' },
  duration: { type: 'time', default: '600ms', cssProperty: '--kui-duration' },
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  extent: { type: 'number', default: '4', cssProperty: '--kui-ripple-scale', finite: true, minimum: 1 },
  color: { type: 'color', default: '', cssProperty: '--kui-ripple-color' },
  strength: {
    type: 'number|percentage',
    default: '0.6',
    cssProperty: '--kui-ripple-opacity',
    finite: true,
    minimum: 0,
    maximum: 1,
  },
  startScale: { type: 'number', default: '0.2', cssProperty: '--kui-ripple-start', finite: true, minimum: 0 },
} as const satisfies ParameterSchema

/**
 * `pop` plus the five particles `confetti-burst` throws. Every literal is repeated as the `var()`
 * fallback in the stylesheet. `fan`, not `spread`, for the same hoisting reason as `extent`.
 * The gradient count is fixed at five by the stylesheet; `pieces:` selects the generated-child
 * renderer instead.
 */
export const BURST_PARAMETERS = {
  ...POP_PARAMETERS,
  origin: { type: 'keyword', default: '', keywords: ['pointer', 'center'], cssProperty: '' },
  pieces: { type: 'number', default: '0', cssProperty: '', finite: true, integer: true, minimum: 0, maximum: 96 },
  distance: { type: 'length|percentage', default: '45%', cssProperty: '--kui-confetti-distance' },
  fan: { type: 'number', default: '1', cssProperty: '--kui-confetti-fan', finite: true, minimum: 0 },
  size: { type: 'length', default: '6px', cssProperty: '--kui-confetti-size' },
  spill: { type: 'length', default: '24px', cssProperty: '--kui-confetti-spill' },
  color1: { type: 'color', default: '', cssProperty: '--kui-confetti-c1' },
  color2: { type: 'color', default: '', cssProperty: '--kui-confetti-c2' },
  color3: { type: 'color', default: '', cssProperty: '--kui-confetti-c3' },
  color4: { type: 'color', default: '', cssProperty: '--kui-confetti-c4' },
  color5: { type: 'color', default: '', cssProperty: '--kui-confetti-c5' },
} as const satisfies ParameterSchema

const CONFIRM_PARAMETERS = {
  duration: { type: 'time', default: '1400ms', cssProperty: '--kui-duration' },
  ease: { type: 'easing', default: 'linear', cssProperty: '--kui-ease' },
} as const satisfies ParameterSchema

/** How far the pulled element travels, in CSS pixels; also the default release threshold. */
export const PULL_DISTANCE_PX = 36

const PULL_PARAMETERS = {
  distance: { type: 'length', default: `${PULL_DISTANCE_PX}px`, cssProperty: '--kui-pull-distance' },
} as const satisfies ParameterSchema

/** Claims the disc's `::after` through `sweep`, the ownership token `shine-sweep` shares. */
export const FEEDBACK_RIPPLE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-ripple',
  channels: [CHANNEL.scale, CHANNEL.opacity, 'sweep'],
  parameters: RIPPLE_PARAMETERS,
}
export const FEEDBACK_POP_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-pop',
  channels: [CHANNEL.scale],
  parameters: POP_PARAMETERS,
}
/** `background` and `opacity` stay over-declared on purpose: it keeps `gradient-mesh, confetti-burst` refused. */
export const FEEDBACK_BURST_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-burst',
  channels: [CHANNEL.scale, CHANNEL.opacity, CHANNEL.background, 'sweep'],
  parameters: BURST_PARAMETERS,
}
/** Bare `pop`: it paints the host's `scale` and `color` and nothing on a pseudo-element. */
export const FEEDBACK_HEART_BURST_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-heart-burst',
  channels: [CHANNEL.scale, CHANNEL.color],
  parameters: POP_PARAMETERS,
}
export const FEEDBACK_CONFIRM_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-confirm',
  channels: [CHANNEL.opacity],
  parameters: CONFIRM_PARAMETERS,
}
export const FEEDBACK_PULL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-pull',
  channels: [CHANNEL.translate],
  parameters: PULL_PARAMETERS,
}

export const BURST_PRIMITIVE_DESCRIPTORS: readonly PrimitiveDescriptor[] = [
  FEEDBACK_RIPPLE_DESCRIPTOR,
  FEEDBACK_POP_DESCRIPTOR,
  FEEDBACK_BURST_DESCRIPTOR,
  FEEDBACK_HEART_BURST_DESCRIPTOR,
  FEEDBACK_CONFIRM_DESCRIPTOR,
  FEEDBACK_PULL_DESCRIPTOR,
]

const declare = (property: string, value: string): TrackDeclaration => ({ property, values: [{ literal: value }] })
const lit = (value: string): TrackValue => ({ literal: value })
const at = (percent: number | readonly number[], ...declarations: TrackDeclaration[]): TrackStop => ({
  at: percent,
  declarations,
})
const popScale = (): TrackDeclaration => ({ property: 'scale', values: [{ param: 'scale' }] })

/** The disc grows (`--kui-ripple-progress`) while its alpha snaps up at 8% and fades out. */
export const RIPPLE_TRACK: TrackDescriptor = {
  id: 'kui-ripple',
  stops: [
    at(0, declare('--kui-ripple-progress', '0'), declare('--kui-ripple-alpha', '0')),
    at(8, { property: '--kui-ripple-alpha', values: [{ param: 'strength' }] }),
    at(100, declare('--kui-ripple-progress', '1'), declare('--kui-ripple-alpha', '0')),
  ],
}

export const BADGE_POP_TRACK: TrackDescriptor = {
  id: 'kui-badge-pop',
  stops: [at(0, declare('scale', '0.4')), at(60, popScale()), at(100, declare('scale', '1'))],
}
export const COUNT_BUMP_TRACK: TrackDescriptor = {
  id: 'kui-count-bump',
  stops: [at([0, 100], declare('scale', '1')), at(50, popScale())],
}
export const HEART_BURST_TRACK: TrackDescriptor = {
  id: 'kui-heart-burst',
  stops: [at(0, declare('scale', '1')), at(30, popScale()), at(55, declare('scale', '0.9')), at(100, declare('scale', '1'))],
}

/**
 * The host's own small pop plus the two registered properties the five gradients read
 * (`--kui-confetti-travel`, `--kui-confetti-fade`). It never opens at `opacity: 0`: a paused
 * animation with `fill-mode: both` would paint that from-state on every idle element.
 */
export const CONFETTI_BURST_TRACK: TrackDescriptor = {
  id: 'kui-confetti-burst',
  stops: [
    at(0, declare('scale', '1'), declare('--kui-confetti-travel', '0'), declare('--kui-confetti-fade', '0%')),
    at(14, declare('--kui-confetti-fade', '100%')),
    at(30, popScale()),
    at(70, declare('scale', '1'), declare('--kui-confetti-fade', '100%')),
    at(100, declare('scale', '1'), declare('--kui-confetti-travel', '1'), declare('--kui-confetti-fade', '0%')),
  ],
}

const pieceX = 'var(--kui-piece-x)'
/**
 * One generated piece's flight. `--kui-piece-x`, `--kui-piece-rise` and `--kui-piece-turn` are set
 * per piece from {@link confettiPose}; they are web custom properties with no parameter behind
 * them, so they stay in the literals, and `--kui-confetti-fan` scales only the horizontal reach.
 */
export const CONFETTI_PIECE_TRACK: TrackDescriptor = {
  id: 'kui-confetti-piece',
  stops: [
    at(0, declare('translate', '0 0'), declare('rotate', '0deg'), declare('opacity', '0')),
    at(10, declare('opacity', '1')),
    at(40, {
      property: 'translate',
      values: [lit(`calc(${pieceX} * 0.4 * var(--kui-confetti-fan, 1))`), lit('var(--kui-piece-rise)')],
    }),
    at(75, declare('opacity', '1')),
    at(
      100,
      {
        property: 'translate',
        values: [lit(`calc(${pieceX} * var(--kui-confetti-fan, 1))`), lit('calc(80px - var(--kui-piece-rise) * 0.5)')],
      },
      declare('rotate', 'var(--kui-piece-turn)'),
      declare('opacity', '0'),
    ),
  ],
}

/** Fade in, hold, fade out: one keyframe, no timer. */
export const COPY_CONFIRM_TRACK: TrackDescriptor = {
  id: 'kui-copy-confirm',
  stops: [at(0, declare('opacity', '0')), at(15, declare('opacity', '1')), at(85, declare('opacity', '1')), at(100, declare('opacity', '0'))],
}
export const PULL_TO_REFRESH_TRACK: TrackDescriptor = {
  id: 'kui-pull-to-refresh',
  stops: [
    at(0, declare('translate', '0 0')),
    at(45, { property: 'translate', values: [lit('0'), { param: 'distance' }] }),
    at(100, declare('translate', '0 0')),
  ],
}

/** Every burst track, rendered against the primitive that plays it. */
export const BURST_TRACK_SETS: readonly TrackSet[] = [
  { primitive: FEEDBACK_RIPPLE_DESCRIPTOR, tracks: [RIPPLE_TRACK] },
  { primitive: FEEDBACK_POP_DESCRIPTOR, tracks: [BADGE_POP_TRACK, COUNT_BUMP_TRACK] },
  { primitive: FEEDBACK_HEART_BURST_DESCRIPTOR, tracks: [HEART_BURST_TRACK] },
  { primitive: FEEDBACK_BURST_DESCRIPTOR, tracks: [CONFETTI_BURST_TRACK, CONFETTI_PIECE_TRACK] },
  { primitive: FEEDBACK_CONFIRM_DESCRIPTOR, tracks: [COPY_CONFIRM_TRACK] },
  { primitive: FEEDBACK_PULL_DESCRIPTOR, tracks: [PULL_TO_REFRESH_TRACK] },
]

/** The seven names in catalog order. `kui-confetti-piece` is played by generated children, not a name. */
export const BURST_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'ripple', primitive: 'feedback-ripple', track: RIPPLE_TRACK.id },
  { name: 'badge-pop', primitive: 'feedback-pop', track: BADGE_POP_TRACK.id },
  { name: 'count-bump', primitive: 'feedback-pop', track: COUNT_BUMP_TRACK.id, params: { duration: '280ms', scale: '1.3' } },
  { name: 'heart-burst', primitive: 'feedback-heart-burst', track: HEART_BURST_TRACK.id, params: { duration: '700ms', scale: '1.4' } },
  { name: 'confetti-burst', primitive: 'feedback-burst', track: CONFETTI_BURST_TRACK.id, params: { duration: '900ms', scale: '1.15' } },
  { name: 'copy-confirm', primitive: 'feedback-confirm', track: COPY_CONFIRM_TRACK.id },
  { name: 'pull-to-refresh', primitive: 'feedback-pull', track: PULL_TO_REFRESH_TRACK.id, params: { duration: '900ms', ease: 'ease-out' } },
]

/** A uniform `[0, 1)` value for the piece at `index`, drawn with a per-quantity `salt`. */
export type ConfettiRandom = (index: number, salt: number) => number

/**
 * Today's source: a seeded integer hash of `(index, salt)`, so a piece lands in the same place
 * every build and a test needs no stubbing. (It is not `Math.random`; pass one in to get that.)
 */
export function scatter(index: number, salt: number): number {
  let hash = Math.imul(index + 1, salt)
  hash = Math.imul(hash ^ (hash >>> 16), 0x21f0aaad)
  hash = Math.imul(hash ^ (hash >>> 15), 0x735a2d97)
  return ((hash ^ (hash >>> 15)) >>> 0) / 2 ** 32
}

/** The share of a piece's duration its launch can be pushed back by, so pieces do not leave in lockstep. */
export const CONFETTI_DELAY_SPREAD = 0.12

/** One generated piece, as numbers: the host formats them into `px`, `deg` and `ms`. */
export interface ConfettiPose {
  /** Horizontal reach in px, before `--kui-confetti-fan`. */
  readonly x: number
  /** Vertical peak in px (negative is up). */
  readonly rise: number
  /** Total rotation in deg. */
  readonly turn: number
  /** `[0, 1)`; times {@link CONFETTI_DELAY_SPREAD} of the duration is added to the delay. */
  readonly delayShare: number
  /** Which of the five colour slots (1-5) the piece reads. */
  readonly slot: number
  /** A circle rather than a streamer; every third piece. */
  readonly round: boolean
}

/**
 * The pose of piece `index`. Draws in the order the pieces always have (delay, x, rise, turn), so
 * a sequential `random` such as `Math.random` is consumed predictably.
 *
 * @complexity O(1) time and space.
 */
export function confettiPose(index: number, random: ConfettiRandom = scatter): ConfettiPose {
  const delayShare = random(index, 29)
  return {
    x: (random(index, 11) - 0.5) * 360,
    rise: -40 - random(index, 17) * 200,
    turn: (random(index, 23) - 0.5) * 1440,
    delayShare,
    slot: (index % 5) + 1,
    round: index % 3 === 0,
  }
}

/** How far through a pull the host is, `[0, 1]`: `distance` over `threshold`, clamped. */
export function pullProgress(distance: number, threshold: number = PULL_DISTANCE_PX): number {
  if (Number.isNaN(threshold) || threshold <= 0) return distance > 0 ? 1 : 0
  return Math.min(1, Math.max(0, distance / threshold))
}

/** Whether releasing at `distance` starts a refresh: only once the pull reached its threshold. */
export function pullArmed(distance: number, threshold: number = PULL_DISTANCE_PX): boolean {
  return pullProgress(distance, threshold) >= 1
}
