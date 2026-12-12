import type {
  Activation,
  Channel,
  EffectPhase,
  NamedActivation,
  ParameterSchema,
  PerfClass,
  ReducedMotionPolicy,
  Timeline,
} from '../types.js'
import type { TweenDirection } from '../tween/model.js'

/** Host-free primitives, presets and fixed keyframe tracks for one tier. */
export interface TierCatalog {
  readonly primitives: readonly PrimitiveDescriptor[]
  readonly presets: readonly PresetDescriptor[]
  readonly tracks: readonly TrackDescriptor[]
}

/**
 * Host-free descriptions of the effect catalog.
 *
 * A `Primitive` and a `Preset` in `src/core/types.ts` mix two kinds of fact: what the effect *is*
 * (its name, channels, parameters, defaults, the motion it describes) and how the web renders it
 * (the renderer, a `prepare` hook, the CSS property each parameter writes, the keyframe ident a
 * stylesheet looks up). Only the first kind is portable. These descriptors hold exactly that
 * first kind, so a second renderer can consume the same catalog; the web keeps its own bindings
 * and builds its `Primitive`/`Preset` rows from a descriptor plus the web-only parts.
 */

/**
 * A value inside a track stop.
 *
 * Either a literal (`'0'`, `'100%'`) or a reference to one of the primitive's parameters. A
 * reference takes its fallback from that parameter's declared default, so the number appears in
 * one place only; `negate` flips the sign for a mirrored direction.
 */
export type TrackValue =
  | { readonly literal: string }
  /**
   * A transform function applied to a value, written `name(value)`. Declarations list their
   * values in order and CSS composes `transform` left to right, so the order of the list is the
   * transform order (`perspective(...)` must come before the rotation it gives depth to).
   */
  | { readonly fn: string; readonly arg: TrackValue }
  /** Several values written as one space-separated argument (`inset(0 <start>)`). */
  | { readonly list: readonly TrackValue[] }
  | {
      readonly param: string
      /**
       * Read this instead of the parameter's declared default as the fallback. For a track whose
       * own resting value differs from its primitive's default (`swing-in` tilts from -15deg on a
       * primitive that defaults to -8deg); the preset's own override still wins at runtime.
       */
      readonly fallback?: string
      readonly negate?: boolean
      /** Multiply by this factor (`0.6` for a drift a little shorter than `distance`). Applied last. */
      readonly scale?: number
      /**
       * Multiply by the host's inline direction (+1 left-to-right, -1 right-to-left), so the value
       * follows writing mode. The web reads `--kui-dir`; a native host supplies its own layout
       * direction. Applied before `negate`, so `negate` still mirrors the logical edge.
       */
      readonly logical?: 'inline'
    }

/** One property the track writes at a stop. Several values make a space-separated list (`translate: x y`). */
export interface TrackDeclaration {
  /** The animated property: a CSS property name, which is also the channel it claims. */
  readonly property: string
  readonly values: readonly TrackValue[]
}

/** The declarations at one point of the track. */
export interface TrackStop {
  /**
   * `'from'` and `'to'` name the endpoints; a number is a percentage between them. A list shares
   * one block between several points (`[0, 100]` is `0%, 100%`, `['from', 'to']` is `from, to`),
   * the way a loop that returns to its start writes it.
   */
  readonly at: 'from' | 'to' | number | readonly (number | 'from' | 'to')[]
  readonly declarations: readonly TrackDeclaration[]
}

/**
 * A named piece of motion, as data.
 *
 * Endpoints are optional on purpose: an entrance that lists only `from` leaves its resting end
 * implicit, so the host resolves it against the element's own underlying value. Filling the
 * missing end in would pin that value and break composition, so a stop that is absent stays absent.
 */
export interface TrackDescriptor {
  readonly id: string
  readonly stops: readonly TrackStop[]
}

/** The tracks one primitive plays; each is rendered against that primitive's parameters. */
export interface TrackSet {
  readonly primitive: PrimitiveDescriptor
  readonly tracks: readonly TrackDescriptor[]
}

/** Host-free facts about one primitive: what it claims, what it accepts, where it can run. */
export interface PrimitiveDescriptor {
  readonly id: string
  readonly channels: readonly string[]
  readonly parameters: ParameterSchema
  readonly timelines?: readonly Timeline[]
  readonly activations?: readonly NamedActivation[]
  readonly defaultActivation?: Activation
  readonly reducedMotion?: ReducedMotionPolicy
  readonly perfClass?: PerfClass
}

/** A primitive whose host supplies its own renderer and lifecycle hooks. */
export interface JavascriptPrimitiveDescriptor extends PrimitiveDescriptor {
  readonly timelines: readonly Timeline[]
  readonly activations: readonly NamedActivation[]
  readonly defaultActivation: Activation
  readonly reducedMotion: ReducedMotionPolicy
  readonly perfClass: PerfClass
}

/**
 * Host-free facts about one preset: a name, the primitive it resolves to, the parameter defaults
 * it overrides, and the track it plays. Several presets can name one track (an alias) and differ
 * only in `params`.
 */
export interface PresetDescriptor {
  readonly name: string
  readonly primitive: string
  /** Channels this preset writes when they differ from the primitive's defaults. */
  readonly channels?: readonly Channel[]
  /** The `TrackDescriptor.id` this preset plays. Absent for a preset driven by input, not a track. */
  readonly track?: string
  /** Selects tracks from the shared tween vocabulary using the authored parameters. */
  readonly tweenDirection?: TweenDirection
  readonly params?: Readonly<Record<string, string>>
  /** Starts from a state the visitor must not see before the runtime installs it. */
  readonly cloak?: boolean
  readonly phase?: EffectPhase
  readonly requiresOwnSubtree?: boolean
  /**
   * Repeats forever. A fact about the preset, not the track: the web writes it as the
   * `--kui-fx-<name>-iterations` custom property the compiled declaration reads per name, so it
   * reaches only this preset's own animation and never a track composed beside it.
   */
  readonly repeat?: 'infinite'
}
