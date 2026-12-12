import type { EffectGate } from './breakpoints.js'
import type { StaggerEase } from './easing.js'

/**
 * Core type model.
 *
 * The four questions that the earlier `Tier` enum wrongly collapsed into one axis are kept
 * orthogonal here:
 *   - `renderer`           — who produces the frame
 *   - `Activation`         — what starts it
 *   - `Timeline`           — what drives progress
 *   - `prepare`            — whether DOM surgery is required first
 * A `css-keyframes` effect can still need observer activation; a `prepare`d effect (split-text)
 * can render through CSS afterwards. See docs/design.md §6.
 */

/**
 * A CSS property group an effect writes to. Two effects may only be composed in one
 * `data-kui` list when their channel sets are disjoint — see `core/channels.ts`.
 *
 * `translate` / `rotate` / `scale` are separate channels because they are independent CSS
 * properties in modern browsers. Under the old `transform` shorthand they would all have
 * collided and this composition model would be impossible.
 */
export const CHANNEL = {
  opacity: 'opacity',
  translate: 'translate',
  scale: 'scale',
  rotate: 'rotate',
  filter: 'filter',
  clip: 'clip',
  background: 'background',
  color: 'color',
  stroke: 'stroke',
  text: 'text',
  /**
   * Skew is the one transform CSS never gave an independent property to — there is no `skew:`
   * beside `translate:`/`rotate:`/`scale:`, so it can only be written through the `transform`
   * shorthand. That makes it its own channel: anything writing `transform` clobbers the whole
   * shorthand, so every primitive that does is on this channel, whatever the transform is for.
   * `scroll-skew` is one member; `flip-face` (`effects/three-d`) and `flip-3d`
   * (`effects/catalog/core`, the `flip-in-*`/`flip-out-*` family) are the other two — both need
   * the `perspective()` transform *function* for an element to have depth on itself, which
   * likewise only exists inside `transform`.
   */
  skew: 'skew',
} as const

/**
 * A CSS property group an effect writes to. Two effects may only be composed in one `data-kui`
 * list when their channel sets are disjoint — see `core/channels.ts`.
 *
 * `translate` / `rotate` / `scale` are separate channels because they are independent CSS
 * properties in modern browsers. Under the old `transform` shorthand they would all collide and
 * this composition model would be impossible.
 *
 * The open `string` arm is deliberate: third-party primitives register their own channels, so
 * the union documents the built-ins without closing the set.
 */
export type Channel = (typeof CHANNEL)[keyof typeof CHANNEL] | (string & {})

/**
 * The channel for an effect whose output is an attribute it writes on its own element.
 *
 * Named by the attribute, not by the kind of output. These primitives used to share one bucket
 * channel, `'state'`, and since a channel is exclusive, any two of them in one comma list were
 * refused: `swipe-y, carousel` compiled to `swipe-y` alone, with the deck dropped, though
 * `data-kui-swipe` and `data-kui-step` never touch. What two attribute writers can actually fight
 * over is one attribute, so that is what the claim says — `swipe-x, swipe-y` still collide on
 * `data-kui-swipe`, and `carousel, step-progress` on `data-kui-step`.
 *
 * Claim every attribute the effect writes on its host; attributes written on other elements (a
 * deck's slides, a spy's links) are not this element's to contend for.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function attributeChannel(attribute: string): string {
  return `attr:${attribute}`
}

/**
 * The channel for a widget that owns its host's children: it inserts elements of its own into the
 * host (a slideshow's controls, a compare's range and handle, hotspot markers, the slow-mo toggle),
 * its stylesheet lays the host's children out by where they sit (`scroll-story`'s sticky
 * `:first-child` beside a scrolling `:last-child`, `compare`'s stacked layers), or it takes the
 * host's children as its items (a step deck's slides when no `target:` names them).
 *
 * This is the one thing two such widgets genuinely fight over, so it is exclusive like any channel:
 * `slow-mo`'s toggle prepended into a `scroll-story` becomes the sticky first child, and a
 * `compare` range appended into `hotspots` sits under the markers it places in percent of the host,
 * and the same toggle inside a `carousel` becomes one of its slides.
 * It replaces the bucket the showcase used to share, `'widget'`, which refused every pair of
 * widgets — `lightbox` beside a slideshow included, though the lightbox only listens on the links
 * already there. Attributes a widget writes on its host are claimed separately, with
 * {@link attributeChannel}.
 *
 * Local to the showcase rather than a row of `CHANNEL`: it names a subtree, not a CSS property.
 */
export const SUBTREE_CHANNEL = 'subtree'

/**
 * The activations the library gives a name of its own, because the DOM has no event for them or
 * because the name bundles more than one event. See `core/activation.ts` for what each
 * one binds.
 */
export type NamedActivation =
  | 'load'
  | 'enter'
  | 'enter-hover'
  | 'leave'
  | 'hover'
  | 'unhover'
  | 'focus'
  | 'blur'
  | 'click'
  | 'manual'

/**
 * What starts the animation. Distinct from — and never a substitute for — a Timeline.
 *
 * The open `string` arm is the whole point of `data-kui-on`: any DOM event type an author can pass
 * to `addEventListener` — `input`, `submit`, `pointerleave`, `cart:updated` — starts an animation,
 * and a `start/end` pair (`pointerenter/pointerleave`) plays it out again on the second one. The
 * union documents the names the library adds on top of that without closing the set, the same
 * shape and for the same reason as `Channel` above.
 *
 * A value may therefore be a `NamedActivation`, a raw event type, or a pair of either joined by
 * `/`. Anything reading it for meaning must go through `resolveActivationSpec` rather than
 * comparing strings — an equality test against `'load'` silently stops being true for
 * `'load/pointerleave'`.
 *
 * Plain `string`, not `NamedActivation | (string & {})`. The latter spelling — which `Channel`
 * above uses, and which preserves editor autocomplete for the documented names — is right where
 * the set is genuinely a set that third parties extend. This is not that: an authored activation
 * is an arbitrary event type by design, and pretending otherwise would put a hint in front of a
 * value that has no closed vocabulary at all. The place a closed vocabulary *does* still apply is
 * `Primitive.supportedActivations`, which is why that one is typed `NamedActivation[]` and keeps
 * its autocomplete.
 */
// Not redundant, despite resolving to `string`: this alias is the domain name the whole codebase
// and the published `.d.ts` read in — twenty-odd signatures, one public export — and the fact that
// an activation is *carried* as a string is the least interesting thing about it. Replacing it
// with `string` as the rule asks would delete the only place that says what those strings are.
// The alternative spelling `NamedActivation | (string & {})`, which keeps a literal hint, trades
// this one suppression for three `sonarjs/function-return-type` suppressions on every function
// that returns one, and puts an autocomplete list in front of a value with no closed vocabulary.
// eslint-disable-next-line sonarjs/redundant-type-aliases
export type Activation = string

/**
 * What drives progress.
 *
 * `time` runs a clock. `view` / `scroll` map progress continuously to scroll position and so
 * *reverse when the user scrolls back*, which a time-based reveal does not. These are different
 * animation models, not fallbacks for each other. See docs/design.md §5.
 */
/**
 * `pin` is the odd one out and deliberately so. `view`/`scroll` map to a native CSS
 * `animation-timeline`; `pin` has no native equivalent because CSS has no way to say "drive this
 * from another element's published progress". A pinned element's `view()` timeline *stalls* — it
 * stops travelling through the viewport, so its progress freezes for the whole hold, which is
 * exactly the span an author wants to animate across. `pin` fills that hole: the animation is
 * held paused and seeked with a negative `animation-delay` proportional to `--kui-progress`,
 * which the scroll-mechanics primitives already publish every frame. Verified in Chrome:
 * progress 0/0.25/0.5/0.75/1 renders -180/-135/-90/-45/0deg on a half-turn keyframe, re-seeks
 * live on every variable change, and composes with `--kui-stagger`.
 */
export type Timeline = 'time' | 'view' | 'scroll' | 'pointer' | 'pin'

export type Renderer = 'css-keyframes' | 'waapi' | 'javascript'

/** Governs the performance budget a primitive is held to in tests. */
export type PerfClass = 'compositor' | 'paint' | 'layout' | 'continuous' | 'dom-transform'

/**
 * Per-effect reduced-motion policy. A blanket `1ms` override is wrong: it does not meaningfully
 * reduce parallax, pinning, flashing or continuous ambient motion.
 */
export type ReducedMotionPolicy = 'shorten' | 'crossfade' | 'disable'

/**
 * Parameter types that name exactly one grammar.
 *
 * Kept separate from {@link UnionParamType} so the union members can be spelled as
 * `'<a>|<b>'` and expanded back into this list by one table in `core/params.ts`, rather than
 * every validation site learning which spellings are compound.
 */
export type ScalarParamType =
  | 'length'
  | 'time'
  | 'number'
  | 'percentage'
  | 'angle'
  | 'color'
  | 'easing'
  | 'keyword'
  /**
   * Free text — a CSS selector, a URL pattern. Consumed only by JS primitives and **never
   * written to a stylesheet**, which is what makes accepting arbitrary characters safe here.
   * `resolveParams` drops these on the CSS path; `readParams` keeps them for `prepare`.
   */
  | 'text'
  /**
   * SVG path data, for `offset-path: path(...)`.
   *
   * Deliberately *not* `text`. `text` is the "arbitrary characters, never reaches CSS" escape
   * hatch, and the whole point of a motion path is that the geometry reaches a stylesheet: the
   * travel is a real CSS animation, not something JavaScript drives frame by frame. So this needs
   * a type of its own, validated by an allowlist narrow enough to be safe in a declaration —
   * command letters, digits, and separators, nothing else. See `validate` in `core/params.ts`,
   * which also explains why an accepted value comes back wrapped in quotes.
   */
  | 'path'

/**
 * Parameter types that accept two grammars from one parameter.
 *
 * CSS properties routinely take "a keyword or a value", or "a number or a percentage", and a
 * parameter that models one has to accept both spellings without inventing a second parameter for
 * the second spelling. `offset-rotate` is `[ auto | reverse ] || <angle>`; `opacity` is
 * `<alpha-value>`, which is a number *or* a percentage and means the same thing either way.
 *
 * **This list is deliberately closed and deliberately short.** The alternative — a per-property
 * table of CSS grammars, so any parameter can declare any combination — is a second CSS parser to
 * own and keep correct, and every entry in it is a new way for an authored value to be accepted
 * into a declaration nobody checked. Add a union only when a catalog parameter needs it.
 *
 * The member order is the order the grammars are tried, which matters only for
 * {@link ScalarParamType} overlaps; today there are none.
 */
export type UnionParamType =
  /**
   * `0.8` or `80%`, normalised to `0.8` before it reaches anything. Both spellings are legal CSS
   * for an `<alpha-value>` and mean the same thing, so accepting only one of them is a papercut
   * with no upside; normalising to the number means `minimum`/`maximum` still bound the parameter
   * whichever way it was written, and a custom property holding it composes inside `calc()`.
   */
  | 'number|percentage'
  /**
   * `24px` or `50%`. No normalisation is possible — a percentage resolves against a box this code
   * has not measured and must not guess at — so both spellings reach the stylesheet as written.
   *
   * Note that `length`'s own grammar has accepted `%` since it was written, and narrowing it now
   * would break authored pages, so this union is not currently wider than `length`. It exists
   * because it *says so*: a parameter declared `'length|percentage'` is one where a percentage is
   * a supported reading rather than an accident of the unit list, and a reader of the declaration
   * can tell which without going to look at the regex.
   */
  | 'length|percentage'
  /**
   * `45deg` or one of a closed set of words — the `offset-rotate` shape. The angle half also takes
   * the bare and `d`-suffixed spellings every `angle` parameter takes; the keyword half is
   * {@link KeywordParamSpec.keywords}, which is closed exactly as it is for `'keyword'` itself.
   */
  | 'angle|keyword'
  /** A number or a closed set of words, as in the stack's `travel:auto`. */
  | 'number|keyword'

export type ParamType = ScalarParamType | UnionParamType

/** Everything a parameter declares regardless of which grammar it accepts. */
interface ParamSpecBase {
  /** Used as the `var()` fallback in CSS. Never written to element.style — see design.md §7. */
  default: string
  /**
   * Custom property this parameter feeds, e.g. `--kui-reveal-distance`.
   *
   * **This is not, on its own, an escape hatch.** It is easy to read the field as a promise that
   * any parameter can be overridden from a page's own stylesheet by setting the custom property
   * directly — that a closed `keywords` list is therefore only a convenience, with the raw
   * property underneath it for anyone who needs a value the list does not have. That is true for
   * exactly one of the three ways a parameter is consumed:
   *
   * - **Read by CSS.** A stylesheet somewhere does `var(--kui-reveal-distance, 24px)`. The
   *   cascade decides, so a page rule genuinely wins and the parameter is overridable. Most of
   *   the catalog is here.
   * - **Read by JavaScript.** The property is written and then nothing reads it back: `prepare()`
   *   takes the *validated attribute string* through `readParams`, never `getComputedStyle`.
   *   `scramble-text`'s `charset` is the clearest case — `--kui-charset` is compiled and no
   *   `var()` anywhere consumes it, so setting it in a stylesheet changes nothing at all and says
   *   nothing about having changed nothing. There is **no** escape hatch for these, and widening
   *   one means widening its `keywords` list in this repository.
   * - **`type: 'text'`.** `resolveParams` drops these before the stylesheet, so the property is
   *   never written in the first place and this field is inert.
   *
   * Which class a parameter is in is not derivable from the declaration; it depends on whether
   * any shipped CSS reads the property. Do not tell an author to "just set the custom property"
   * without checking that something does.
   */
  cssProperty: string
  /** Require a numeric parameter to convert to a finite JavaScript number. */
  finite?: boolean
  /** Inclusive lower bound for numeric parameters. */
  minimum?: number
  /** Inclusive upper bound for numeric parameters. */
  maximum?: number
  /** Require a numeric parameter to have no fractional part. */
  integer?: boolean
  /**
   * Plain-words documentation for a reader, surfaced by `describeEffect` — never read at runtime.
   *
   * Optional, and absent on every built-in primitive on purpose: the catalog's notes live in
   * `src/notes/`, a separate entry only documentation pages load, so the prose does not ship in
   * the core bundle. This field is the inline route for a third-party primitive, whose notes have
   * nowhere else to live. Where both exist, this one wins.
   */
  note?: ParamNote
}

/**
 * What a reader needs to know about one parameter that its type and default cannot say.
 *
 * A bare string is shorthand for `{ why }`.
 */
export type ParamNote = string | ParamNoteDetail

export interface ParamNoteDetail {
  /** One short sentence, for a non-specialist: why would you set this? */
  why: string
  /** What happens when the author leaves it out, where the default value alone does not say. */
  whenOmitted?: string
  /** The effect does nothing useful without it. Documentation only; nothing enforces it. */
  required?: boolean
}

/**
 * A parameter with a keyword half: either nothing but words (`'keyword'`), or words beside a
 * value grammar (`'angle|keyword'` or `'number|keyword'`).
 *
 * `keywords` is **required**, not optional. A keyword parameter with no list accepts nothing at
 * all and can only ever fall back to its default, which is a declaration bug that used to compile
 * and then report `expected one of (none declared)` at runtime. Requiring the field moves that to
 * the type checker.
 */
export interface KeywordParamSpec extends ParamSpecBase {
  type: 'keyword' | 'angle|keyword' | 'number|keyword'
  /**
   * The complete set of words this parameter accepts. **Closed** — a value that is not in this
   * list is tried only against the other half of the grammar, if any.
   *
   * This field replaced `values`, which meant a closed set on `'keyword'` and *additive* extra
   * literals on every other type. One key with two meanings validated nothing on the second
   * reading while looking exactly like validation on the first: `{ type: 'number', values:
   * ['80%'] }` accepted every number in existence and said nothing. The additive meaning has not
   * been renamed, it has been removed — a parameter that wants "a value or a word" declares a
   * union type, which is checkable, instead of smuggling the words past the type.
   */
  keywords: readonly string[]
}

/**
 * A parameter whose grammar is entirely a value shape — a length, a time, a colour, a path.
 *
 * `keywords?: never` is the half of the split that does the work: it makes attaching a word list
 * to a numeric parameter a compile error rather than a silent no-op.
 */
export interface ValueParamSpec extends ParamSpecBase {
  type: Exclude<ParamType, KeywordParamSpec['type']>
  keywords?: never
}

/**
 * One parameter's declaration.
 *
 * A discriminated union on `type` rather than one interface with optional fields, so that the
 * relationship between the type and the word list is checked instead of documented.
 */
export type ParamSpec = KeywordParamSpec | ValueParamSpec

export type ParameterSchema = Record<string, ParamSpec>

export type ResolvedParams = Record<string, string>

/** One effect segment parsed out of a `data-kui` value. */
export interface EffectSpec {
  name: string
  duration?: string
  delay?: string
  easing?: string
  split?: 'chars' | 'words' | 'tiles'
  rows?: string
  /**
   * Authored `at:` position — where this segment starts relative to the one before it in the comma
   * list. Untrusted and unparsed; `core/sequence.ts` owns the grammar and every diagnostic.
   *
   * Beside `delay` rather than inside `params` for the same reason `delay` itself is: it is not a
   * parameter. No `ParameterSchema` declares it, it means the same thing for every effect in the
   * catalog, and `resolveParams` would reject it as unknown on all 255 of them. It is also not
   * hoisted to `ParsedValue` the way `on:`/`timeline:` are, because a position is per-segment by
   * definition — the whole point is that each segment can sit somewhere different.
   */
  at?: string
  /**
   * Authored condition, on either or both of two independent axes: viewport (`above:md`,
   * `below:lg`, or both for a band) and container (`wide:md`, `narrow:lg`, or both for a band,
   * measured against the nearest `data-kui-container` ancestor). Absent when the segment is
   * unconditional, which is every segment written before the viewport half of this existed.
   *
   * Beside `at` rather than inside `params` for the same reason `at` is: it is not a parameter. No
   * `ParameterSchema` declares it, it means the same thing for every effect in the catalog, and
   * `resolveParams` would reject it as unknown on all of them. And not hoisted to `ParsedValue` the
   * way `on:`/`timeline:` are, because the point of a gate is that each segment can carry a
   * different one — `fade-up below:md, parallax-y above:md` is the case this feature exists for, and
   * an element-scoped gate could not express it at all.
   *
   * Already validated by the time it lands here: `parse.ts` refuses a name that is not on the
   * scale, and refuses a band that can never match, on either axis. `core/breakpoints.ts` owns all
   * of it. The container half is further narrowed by `compile.ts`'s `refuseContainerGate`: a
   * `wide`/`narrow` on a JavaScript-rendered primitive is stripped (with a warning) before the plan
   * is built, because there is no JS mirror for it the way `above`/`below` have one.
   */
  gate?: EffectGate
  /**
   * Authored `repeat:` — how many times this segment plays, as the CSS
   * `animation-iteration-count` value it compiles to: a non-negative number, or `infinite`.
   *
   * Beside `at` and `gate` rather than inside `params` for the reason both of those are: it is not
   * a parameter. No `ParameterSchema` declares it, it means the same thing for every effect in the
   * catalog, and `resolveParams` would reject it as unknown on all of them. And not hoisted to
   * `ParsedValue` the way `on:`/`timeline:` are, because `declarations.ts` writes
   * `animation-iteration-count` as a per-*track* list precisely so a composed one-shot effect does
   * not inherit its neighbour's loop — an element-scoped repeat would undo that in the grammar.
   *
   * Already validated by the time it lands here (`core/repeat.ts` owns the value grammar), but not
   * yet reconciled with the element's timeline or renderer: `compile.ts`'s `refusePlayback` strips
   * a repeat the compiled output cannot honour, with a warning, before the plan is built.
   */
  repeat?: string
  /** Authored gap in milliseconds, validated against the track before sequencing. */
  repeatDelay?: number
  /**
   * Authored `yoyo:` — whether this segment alternates direction between iterations, compiling to
   * `animation-direction: alternate`. Spelled `yoyo` and not `direction` because `direction` is
   * already a parameter on the split-text primitive; see `core/repeat.ts`'s module comment.
   */
  yoyo?: boolean
  params: Record<string, string>
  /**
   * Segment-scoped hoists — see {@link SegmentHoists}. Present only when this segment carries a
   * `target:` or valid `split:` token and wrote at least one of these keys; `compile.ts`'s `scopeHoists` consumes
   * and clears it (for a declaring/unknown name) before anything else reads `EffectSpec`.
   */
  hoists?: SegmentHoists
}

/**
 * Element-scoped hoists recorded on a *targeted* segment rather than folded element-wide — D-B in
 * the plan. `parseSegment` cannot yet know whether the segment's primitive declares its own
 * `target` parameter (resolved later, in `compile.ts`), so it provisionally routes these here for
 * any segment carrying a `target:` token; `compile.ts`'s `scopeHoists` folds them back onto the
 * element-wide `ParsedValue` for a declaring primitive or an unknown name, where there is no group
 * to scope them to.
 *
 * `rm:`/`func:` excluded on purpose — they stay element-wide always (D-B.3): one element has one
 * reduced-motion policy and one completion callback, whatever it targets.
 */
export type SegmentHoists = Pick<
  ParsedValue,
  'activation' | 'via' | 'actions' | 'timeline' | 'range' | 'threshold' | 'rootMargin' | 'latch' | 'cascade' | 'spread' | 'staggerEase' | 'order' | 'cols' | 'along'
>

/**
 * The keys {@link SegmentHoists} carries, as a runtime-iterable tuple — the one place enumerating
 * them, so `compile.ts` and `bundles.ts` cannot drift into two different lists.
 *
 * NOTE: these are the `ParsedValue` *field* names, not the surface grammar words — `on:` writes
 * the field `activation`. `parse.ts` needs the surface-word spelling instead and keeps its own
 * local set for that (see its own comment).
 */
export const SEGMENT_HOIST_KEYS = [
  'activation',
  'via',
  'actions',
  'timeline',
  'range',
  'threshold',
  'rootMargin',
  'latch',
  'cascade',
  'spread',
  'staggerEase',
  'order',
  'cols',
  'along',
] as const

export type SegmentHoistKey = (typeof SEGMENT_HOIST_KEYS)[number]

/** The full parse of one element's `data-kui` attribute. */
export interface ParsedValue {
  specs: EffectSpec[]
  /**
   * Hoisted from the reserved `on:` / `actions:` / `timeline:` / `range:` / `threshold:` / `cascade:` /
   * `spread:` / `order:` / `cols:` / `along:` / `rm:` / `func:` keys. Element-scoped: one element
   * has one activation, one timeline, one stagger group, one reduced-motion policy and one
   * completion — so none of these can sensibly differ between the comma-separated segments of a
   * single attribute, and all of them are lifted out of the per-effect `params`.
   */
  activation?: Activation
  via?: string
  /**
   * What to do at each of the scroll trigger's four crossings, verbatim —
   * `play/pause/resume/reset`, in the order enter, leave, enter-back, leave-back.
   *
   * A refinement of `activation` rather than a peer of it: without one of the observed activations
   * there are no crossings to act on, and `toggle-actions.ts` says so rather than binding verbs
   * nothing will ever reach.
   */
  actions?: string
  timeline?: string
  range?: string
  threshold?: string
  rootMargin?: string
  latch?: string
  /**
   * Step between group members. Raw text so expressions such as `var(--speed)`
   * and `calc(90ms * 2)` work.
   */
  cascade?: string
  /**
   * Total stagger budget for this element's animated children — GSAP's `stagger.amount` to
   * `cascade`'s `stagger.each`. The whole group finishes within this time however many children it
   * has, so `stagger.ts` divides it by the group's largest rank to get the per-item step.
   *
   * Raw text and unvalidated for the same reason `cascade` is: it ends up inside a `calc()` written
   * to `--kui-stagger`, and `var(--speed)` divides exactly as well as `600ms` does.
   */
  spread?: string
  /** Shape the start gaps within a `spread:` budget. */
  staggerEase?: StaggerEase
  /** Where the stagger wave starts. */
  order?: string
  /**
   * The stagger group's column count, or `auto` to measure it — what turns `order:` from a rank
   * over DOM index into a rank over distance through a real 2D layout.
   *
   * Raw text, validated in `stagger.ts` beside the `order:` it modifies: the two are one
   * diagnostic, and splitting them across two modules would mean an author reading half a message.
   */
  cols?: string
  /**
   * Restrict a grid stagger to one axis — `x` or `y`. Spelled `along:` rather than GSAP's `axis:`
   * because `axis` is already a parameter on four primitives and a hoisted key never reaches
   * `spec.params`.
   */
  along?: string
  /**
   * Author-chosen reduced-motion policy, folded into the primitives' own by `compile.ts`.
   *
   * Validated at parse time (unlike `cascade`/`order`) because it is a closed three-value set with
   * no expression forms, so there is nothing a later stage could know that `parse.ts` does not.
   */
  rm?: ReducedMotionPolicy
  /**
   * Name of a global function to call when the element's effects finish — the no-build spelling of
   * `addEventListener('kui:finish', fn)`, and registered as exactly that listener.
   *
   * Raw text, deliberately unvalidated at parse time: whether a name resolves depends on script
   * order at runtime, which the parser cannot see. `core/callback.ts` owns the lookup and carries
   * the note on why this key must not be built from untrusted input.
   */
  func?: string
  /**
   * Replay cadence from the reserved `every:` key — a time token, verbatim (`2.6s`, `900ms`).
   * "While this element is on screen and nothing pauses it, perform one demonstration step every
   * period." Element-wide always, like `rm:`/`func:` (never in `SEGMENT_HOIST_KEYS`): one element
   * has one cadence, whatever its `target:` groups do. The animator owns the clamp and the runtime.
   */
  every?: string
  warnings: string[]
}

/**
 * Playback state of an element's effects.
 *
 * Deliberately *not* `AnimationPlayState`: the native union has a `pending` member describing an
 * animation waiting on a style flush, which is an implementation detail of one renderer rather
 * than something an author can act on, and it has no member for "nothing has started yet", which
 * is the state every deferred effect sits in between install and activation.
 */
export type PlaybackState = 'idle' | 'running' | 'paused' | 'finished'

/**
 * One instance's playhead, as `control.ts` drives it.
 *
 * Progress is normalized 0..1 across the instance's whole span — from the instant the activation
 * fired to the moment its last composed animation ends, authored delays included. Milliseconds
 * would force the author to know each effect's duration to seek anywhere meaningful, and composed
 * effects on one element rarely share one.
 */
export interface InstanceControl {
  /** Hold the playhead where it is. */
  pause(): void
  /** Resume from wherever the playhead sits. */
  resume(): void
  /** Flip direction and keep running. */
  reverse(): void
  /** Move the playhead to `progress` (0..1), leaving the running/paused state alone. */
  seek(progress: number): void
  /** Multiply playback speed. `1` is authored speed; a negative value runs backwards. */
  rate(playbackRate: number): void
  /** Current position, 0..1. */
  readonly progress: number
  readonly playState: PlaybackState
}

/**
 * Author timing for one effect segment — the positional `2s 1s linear` of `data-kui`.
 *
 * Separate from `EffectParams` because it is not a parameter: it is not declared in any
 * `ParameterSchema`, it means the same thing for every effect, and the CSS renderer already reads
 * it straight off the `EffectSpec` in `declarations.ts`'s `pushTrack`. A JS-rendered primitive gets the same
 * three values here rather than having to declare look-alike parameters of its own.
 *
 * Every field is optional and `undefined` means *the author named none* — a primitive must be able
 * to tell that apart from an explicit `0ms` so its own default still applies.
 */
export interface EffectTiming {
  /** Total time the whole effect should take, in milliseconds. */
  durationMs?: number
  /** Time before the effect starts, in milliseconds. */
  delayMs?: number
  /** Validated CSS easing keyword or function. */
  easing?: string
}

/**
 * Validated parameter reader handed to JS-rendered primitives.
 *
 * A reader rather than a plain record for three reasons: every declared parameter is guaranteed
 * present (so no `| undefined` at every call site), unit conversion lives in one place instead of
 * being re-derived per primitive, and it is structurally distinct from `ResolvedParams`.
 *
 * That last point is not cosmetic. `prepare` previously declared `ResolvedParams` while the
 * animator passed raw author strings; both were `Record<string, string>`, so TypeScript accepted
 * a call that bypassed all validation. Two different shapes make that class of mistake impossible.
 */
export interface EffectParams {
  /** Validated string value. */
  text(name: string, fallback?: string): string
  /** Milliseconds, from a `time` parameter. */
  ms(name: string, fallback?: number): number
  /** Bare number, or a percentage as a 0–1 ratio. */
  num(name: string, fallback?: number): number
  /** Whether a keyword parameter equals `value` (default `'true'`). */
  is(name: string, value?: string): boolean
  /**
   * Author timing for this effect segment. Time-driven primitives should honour it; the many that
   * are driven by a pointer or the scroll position instead can ignore it entirely.
   */
  readonly timing: EffectTiming
}

/**
 * *When* an effect owns the channels it claims — the axis `core/channels.ts` needs to tell a real
 * collision apart from two effects that merely name the same CSS property.
 *
 * Channels alone answer "do these two write `translate`?" and the answer for `fade-up, lift` is
 * yes, which is why the compiler used to drop `lift`. It is the wrong question. `fade-up` is a
 * from-only `@keyframes` — `kui-in-up` declares a `from` block and no `to`, so its endpoint is the
 * *underlying* value the cascade supplies, re-evaluated every frame — and `lift` is a
 * `:hover`-scoped normal declaration with a transition. The entrance owns `translate` while it
 * plays and hands it straight back afterwards, which is precisely the layering an author asking for
 * "fade it in, then let it lift on hover" wants.
 *
 * The four values are the four ways an effect can hold a channel over time:
 *
 * - `entrance` — plays once on arrival from a hidden/displaced from-state, then yields the channel
 *   to whatever the cascade says. Every `cloak: true` preset in the catalog.
 * - `exit` — the mirror: starts at the rest state and plays once to a departed one.
 * - `idle` — runs unbounded, so it never yields the channel at all. Ambient loops, and anything an
 *   author promoted with `repeat:infinite`.
 * - `state` — held by a CSS state on the element (`:hover`, `[aria-expanded]`, a
 *   `data-kui-step-state`), so it changes only when the visitor does something.
 *
 * **This has to be declared, not derived** — the same conclusion `cloak` above reached, for the
 * same reason and after the same measurement. Phase cannot come from the `Primitive`: a primitive
 * carries no iteration count (that is a per-*preset* custom property, see
 * `declarations.ts`'s `iterationCountProperty`), and entrances and exits share primitives outright
 * — `fade-in` and `fade-out` are both `reveal`. A census of the 37 primitives backing two or more
 * presets found exactly two whose presets would disagree about phase (`path-draw`, six finite draws
 * beside an infinite `gradient-stroke`; `text-marquee`, an infinite `marquee` beside a
 * scroll-linked one), so preset granularity is where the fact actually lives.
 *
 * `entrance` is specifically "plays once and *releases* the channel". That is what makes the pairing
 * safe, and it is narrower than "is an entrance": fifteen of the catalog's fifty-four entrances
 * close their keyframe block with an explicit `to`, so their `animation-fill-mode: both` pins the
 * property for good and a composed hover would silently do nothing. `test/composition-phase.test.ts`
 * asserts the released half against the shipped stylesheets, the way `css-invariants.test.ts`
 * already does for `requiresOwnSubtree`.
 *
 * Undeclared is a real fifth state and not a synonym for any value: `compile.ts`'s `phaseOf` derives
 * `state` from `transitions` — sound by construction, a transition has no clock and emits no
 * animation track — and otherwise leaves the phase unknown, which conflicts with everything exactly
 * as the library behaved before this field existed. Nothing is guessed from `cloak`; see `phaseOf`
 * for the measurement that ruled it out.
 */
export type EffectPhase = 'entrance' | 'exit' | 'idle' | 'state'

/**
 * *How* a preset's motion reaches the element — the axis {@link EffectPhase} was mistaken for.
 *
 * `phase` answers **when** an effect holds a channel, and the `entrance|state` composition
 * exemption was built on it. Three of four auditors in the 2026-09-08 catalog review arrived
 * independently at the same correction: when is not the question that decides whether two effects
 * can coexist. *How each one's motion is delivered* is, because delivery decides which of them the
 * cascade lets win. Five mechanisms exist in this catalog:
 *
 * - **host transition / normal declaration** — sits in the cascade beneath a composed entrance, so
 *   a from-only keyframe resolves its missing endpoint against it. This is the one the exemption
 *   was actually reasoning about, and it is safe.
 * - **compiler-owned inline animation** — `compile.ts` writes `animation-name` and its longhands to
 *   `element.style`. Two of these on one channel replace each other by list order, which is what
 *   `channels.ts` already models.
 * - **stylesheet-owned host animation** — the motion is `[data-kui-fx~='name']:hover { animation: … }`
 *   in `src/css/*.css`, on the host box. **This is the one that needs declaring**, because an inline
 *   `animation-name` written by *any* composed neighbour outranks that author-rule shorthand
 *   outright, whatever channels either side claims. `fade-up, icon-spin` compiled with zero
 *   warnings and `icon-spin` could never run.
 * - **pseudo-element** — `::before`/`::after`. Inline style on the host cannot reach it, which is
 *   why `shine-sweep` and `beam-border` are unaffected and why `pseudo-before`/`sweep` model that
 *   box as a channel instead.
 * - **JS-driven** — the primitive writes inline style itself at runtime.
 *
 * Only the third has a name here, deliberately, and it is the same argument
 * `channels.ts`'s `CHANNEL_COMPOSITION` makes for being an allowlist with one member: a value the
 * compiler does not act on is documentation wearing a type's clothes. The other four are either
 * already modelled (inline animation is `renderer: 'css-keyframes'`; a pseudo-element box is a
 * channel) or need no rule at all, so naming them here would invite a declaration nothing reads.
 */
export type DeliveryMechanism = 'stylesheet-animation'
