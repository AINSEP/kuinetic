import type { Registry } from '../../core/registry.js'
import type {
  EffectSpec,
  EffectInstance,
  EffectVariant,
  ParameterSchema,
  Preset,
  Primitive,
} from '../../core/types.js'
import { inertInstance } from '../../core/types.js'
import { presetFromDescriptor, primitiveFromDescriptor } from '../catalog/descriptor-bindings.js'
import { TWEEN_DESCRIPTOR, TWEEN_FROM_DESCRIPTOR, TWEEN_ORIGINS, TWEEN_PRESET_DESCRIPTORS } from '../../shared/tween/descriptors.js'
import type { PrimitiveDescriptor } from '../../shared/motion/descriptors.js'
import { createJsInstance } from '../../core/instances.js'
import { claimStyleValue } from '../../core/owned-styles.js'
import { prepareToggle, toggleProperty } from './toggle.js'
import { readPropertyTracks } from './css-properties.js'
import type { PropertyTrack } from './css-properties.js'
import { adoptTweenRule, registerCustomTweenProperty } from './custom-properties.js'
import { gateRelativeTracks, relativeTracks, resolveRelative } from './relative.js'
import { gateMatches } from '../../core/breakpoints.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { TWEEN_GROUP_CHANNELS, TWEEN_PROPERTIES, TWEEN_SCHEMA } from './properties.js'
import type { TweenGroup } from './properties.js'
import { planTween, readTween } from '../../shared/tween/model.js'
import type { TweenDirection, TweenEasing } from '../../shared/tween/model.js'
import { readTweenOffsets } from '../../shared/tween/waypoints.js'
import { renderTweenTracks } from './css.js'
import type { TweenKeyframeRule } from './css.js'
import { writeWaypoints } from './waypoints.js'

/**
 * The generic tween — the one effect that is not in the catalog.
 *
 * Everything else in `effects/` is a name with a fixed meaning: `fade-up` moves up and fades, and
 * an author who wants something the catalog does not have is stuck. This closes that: the author
 * names the properties instead of the effect.
 *
 *     <div data-kui="tween x:100 opacity:0 rotate:45deg 800ms">   <!-- to the given values -->
 *     <div data-kui="tween-from y:40 opacity:0 600ms">            <!-- from them, to rest -->
 *
 * **It renders as CSS keyframes, like the rest of the catalog.** That is worth stating because
 * "arbitrary values" reads like a reason to reach for JavaScript, and it is not one: the compiler
 * already writes author values into custom properties. The grouped vocabulary selects shipped
 * keyframes for even spacing. Uneven spacing and site-defined custom properties use a constructed
 * stylesheet with the same timing.
 *
 * **The other half of "from the element's current state" is free.** A keyframe block that declares
 * only a `to` step has its `from` step constructed by the browser from the element's own computed
 * style — so `tween x:100` starts wherever the element already is, with nothing measuring anything
 * and no forced layout. `tween-from` is the mirror: a `from`-only block, whose implicit `to` is
 * the element's natural state. That is exactly GSAP's `.to()`/`.from()` pair, and CSS has had it
 * all along.
 *
 * **Why two names rather than one name and a `from` token.** The sketch for this feature spelled
 * the second form `tween from y:40`, and the grammar has nowhere to put that: a spec is
 * `name [duration] [delay] [easing] key:value*` (see `core/parse.ts`), where the first token is the
 * name and every later bare token is either a time or an easing. Admitting a bare keyword would
 * mean every future mistyped token had to be checked against a keyword list before it could be
 * reported as unrecognised, weakening the one diagnostic the grammar has, for one effect's benefit.
 * Encoding direction in the name is also simply what this library already does — `fade-in`/
 * `fade-out`, `flip-in-x`/`flip-out-x`, 48 names in the entrance matrix built exactly this way.
 */

/**
 * Warn when a `from` tween starts at zero scale.
 *
 * A collapsed start makes viewport activation depend on a point or line instead of the resting
 * box. This can strand an entrance outside the observer root, but is not a guaranteed deadlock:
 * IntersectionObserver explicitly allows zero-area targets to intersect. Diagnose the risk
 * without claiming to know the element's geometry, its transforms, or its activation at compile time.
 *
 * A warning rather than a clamp, and rather than the `[data-kui-state='ready']` gate the six
 * presets use. Clamping would silently animate something other than what the author wrote, and the
 * ready-gate trick works there because those keyframes have one known collapsing value to
 * neutralise — here the from-state *is* the author's parameter, so neutralising it would make every
 * legitimate `tween-from scale:0.5` sit at full size while it waits and then jump when released.
 *
 * @complexity O(1) time and space — three fixed keys.
 * @overallScore 100
 */
function warnZeroScale(name: string, starts: Record<string, string>, warn: (m: string) => void): void {
  const zero = ['scale-x', 'scale-y'].filter((key) => Number(starts[key] ?? starts.scale ?? '1') === 0)
  if (zero.length === 0) return
  warn(
    `"${name}" starts with no box area on ${zero.join(', ')}, which can prevent on:enter activation ` +
      `depending on its geometry — use a small non-zero scale, or on:load`,
  )
}

/**
 * Sort the properties an author named into the keyframe blocks that render them.
 *
 * @param direction - Which end of the animation the authored values sit at.
 * @param spec - The authored spec, untouched — the returned params are a fresh record.
 * @param warn - Diagnostic sink, used for a tween that animates nothing and for the zero-scale trap.
 * @returns The channels, keyframe blocks and normalised parameters for this one attribute.
 * @complexity O(p) time and space in the number of authored parameters.
 * @overallScore 100
 */
/**
 * What activation writes rather than what compile writes: two sequenced tweens sharing one of
 * these slots collide even when their deltas are identical, because both endpoints land in the
 * same custom property before either plays.
 */
function markRuntimeSlots(variant: EffectVariant, relative: ReturnType<typeof relativeTracks>): void {
  if (relative.length === 0) return
  variant.runtimeSlots = [...new Set(relative.flatMap(({ slots }) => slots.map(({ slot }) => slot)))]
}

function warnNoProperties(name: string, warn: (message: string) => void): void {
  warn(
    `"${name}" names no properties to animate — add at least one, e.g. ` +
      `"${name} x:100" (known: ${Object.keys(TWEEN_PROPERTIES).join(', ')})`,
  )
}

function tweenChannels(
  touched: ReturnType<typeof readTween>['groups'],
  properties: ReturnType<typeof readPropertyTracks>['tracks'],
  params: ReturnType<typeof readTween>['params'],
): string[] {
  return [
    ...touched.map((group) => TWEEN_GROUP_CHANNELS[group]),
    ...properties.map(({ property }) => property),
    ...(TWEEN_ORIGINS.some((origin) => origin === params.origin?.trim()) ? ['transform-origin'] : []),
  ]
}

function toggleTransitions(
  touched: ReturnType<typeof readTween>['groups'],
  properties: ReturnType<typeof readPropertyTracks>['tracks'],
): NonNullable<EffectVariant['transitions']> {
  return [
    ...touched.map((group) => ({ property: toggleProperty(group), easing: `var(--kui-tween-${group}-ease, var(--kui-tween-${group}-default-ease, ease-out))` })),
    ...properties.map(({ property, perfClass }) => ({ property, perfClass })),
  ]
}

function buildVariant(
  direction: TweenDirection,
  spec: EffectSpec,
  warn: (message: string) => void,
): EffectVariant {
  const read = readTween(direction, spec.params, warn)
  const { params } = read
  const touched = read.groups
  const { tracks: properties, counts, schema, gatedVars } = readPropertyTracks(direction, spec.gate, params, warn)
  const groupedCounts = read.values.map(([, values]) => values.length)
  const offsets = readTweenOffsets(params.offsets, [...groupedCounts, ...counts], warn)
  delete params.offsets
  if (touched.length === 0 && properties.length === 0) {
    warnNoProperties(spec.name, warn)
    return { channels: [], keyframes: [], params }
  }
  warnZeroScale(spec.name, read.starts, warn)

  const plan = planTween(direction, read, spec.easing, warn)
  const { keyframes, rules } = renderTweenTracks(direction, plan.tracks, properties, offsets)
  for (const accepted of plan.accepted.values()) writeWaypoints(accepted, params, schema)
  writeGroupSchema(direction, plan, schema, params)

  const variant: EffectVariant = {
    channels: tweenChannels(touched, properties, params),
    keyframes,
    keyframePerfClasses: [
      ...plan.tracks.map(() => 'paint' as const),
      ...properties.map(({ perfClass }) => perfClass),
    ],
    params,
    schema,
    gatedVars,
  }
  const relative = relativeTracks(variant, read, plan, { properties, gate: spec.gate })
  markRuntimeSlots(variant, relative)
  const toggle = plan.toggle.eligible && properties.every(({ kind }) => typeof kind !== 'number')
  if (plan.toggle.requested && !toggle) warn('toggle:true needs a scalar tween')
  if (toggle) {
    variant.keyframes = []
    delete variant.keyframePerfClasses
    variant.transitions = toggleTransitions(touched, properties)
  }
  if (!toggle) gateRelativeTracks(variant, relative, spec.gate)
  const ready = variant.keyframeGates
  gateUnevenTracks(variant, rules)
  variant.prepare = prepareTween(touched, toggle, properties, {
    perspective: params.perspective, gate: spec.gate, relative, ready, rules,
  })
  return variant
}

function gateUnevenTracks(variant: EffectVariant, rules: TweenKeyframeRule[]): void {
  const gates: Record<string, string> = {}
  for (const { name, evenName } of rules) {
    if (!evenName) continue
    gates[name] = `--${name}-name`
    variant.keyframeFallbacks ??= []
    variant.keyframeFallbacks.push(evenName)
  }
  // A relative group already has a gate that must stay closed until activation.
  if (variant.keyframeFallbacks) variant.keyframeGates = { ...gates, ...variant.keyframeGates }
}

function writeGroupSchema(
  direction: TweenDirection,
  plan: ReturnType<typeof planTween>,
  schema: ParameterSchema,
  params: Record<string, string>,
): void {
  plan.tracks.forEach((track) => {
    const { group } = track
    const key = `${group}[ease]`
    const easing = groupEasing(direction, track.easing)
    params[key] = easing.value
    // Scalar from/to blocks can hand off a property without overwriting each other's inputs.
    const prefix = direction === 'from' && !track.waypoints ? '--kui-tween-from-' : '--kui-tween-'
    for (const [name, property] of Object.entries(TWEEN_PROPERTIES)) {
      if (property.group === group) schema[name] = { ...property.spec, cssProperty: `${prefix}${name}` }
    }
    schema[`${group}-ease`] = { ...TWEEN_SCHEMA[`${group}-ease`]!, cssProperty: `${prefix}${group}-ease` }
    schema[key] = { ...easing.schema, cssProperty: `${prefix}${group}-default-ease` }
  })
}

interface TweenSetup {
  perspective: string | undefined
  gate: EffectSpec['gate']
  relative: ReturnType<typeof relativeTracks>
  ready: EffectVariant['keyframeGates']
  rules: TweenKeyframeRule[]
}

function prepareTween(
  touched: TweenGroup[],
  toggle: boolean,
  properties: PropertyTrack[],
  { perspective, gate, relative, ready, rules }: TweenSetup,
): EffectVariant['prepare'] {
  const custom = properties.filter(({ property }) => property.startsWith('--'))
  if (!toggle && perspective === undefined && rules.length === 0 && relative.length === 0) return
  return (el, params, ctx) => {
    const parent = el.parentElement
    const distance = params.text('perspective')
    const release = parent && distance ? claimStyleValue(parent, 'perspective', distance) : undefined
    for (const track of custom) {
      if (track.relative) continue
      registerCustomTweenProperty(el, track)
      const { slots } = track
      for (const [slot, value] of Object.entries(slots)) ctx.style.set(slot, value)
    }
    const resolve = () => {
      const resolved = resolveRelative(el, relative, ctx)
      for (const track of custom) {
        if (track.relative && resolved.has(track.property)) {
          registerCustomTweenProperty(el, { ...track, values: [track.relative.delta.amount] })
        }
      }
      return resolved
    }
    if (!toggle) return prepareKeyframes(el, ctx, { gate, release, resolve, ready, relative, rules })
    const stopToggle = prepareToggle(el, touched, ctx, {
      properties: properties.map(toggleDestination),
      blocked: () => {
        const resolved = resolve()
        return new Set(relative.filter(({ property }) => !resolved.has(property)).map(({ property }) => property))
      },
    })
    return createJsInstance({ activate() {}, destroy() {
      stopToggle()
      release?.()
    } })
  }
}

function toggleDestination({ property, slots, values, relative }: PropertyTrack): { property: string; to: string } {
  const slot = relative?.slot ?? (property.startsWith('--') ? Object.keys(slots)[0] : undefined)
  return { property, to: slot ? `var(${slot})` : values[0]! }
}

/** Install each tween rule, collecting the cleanups, the property fallbacks and the even-spaced names. */
function adoptTweenRules(
  el: Element,
  ctx: PrepareContext,
  rules: TweenKeyframeRule[],
  ready: TweenSetup['ready'],
): { cleanups: Array<() => void>; fallback: PropertyTrack[]; evenNames: Map<string, string> } {
  const fallback: PropertyTrack[] = []
  const evenNames = new Map<string, string>()
  const cleanups = rules.flatMap((rule) => {
    const cleanup = adoptTweenRule(el, rule)
    if (rule.evenName) {
      if (!cleanup) {
        ctx.warn(`Cannot install "${rule.name}" for tween offsets, using evenly spaced keyframes`)
        evenNames.set(rule.name, rule.evenName)
      }
      if (!ready?.[rule.name]) ctx.style.set(`--${rule.name}-name`, evenNames.get(rule.name) ?? rule.name)
    }
    if (cleanup) return [cleanup]
    if (rule.fallback) fallback.push(rule.fallback)
    return []
  })
  return { cleanups, fallback, evenNames }
}

function prepareKeyframes(
  el: Element,
  ctx: PrepareContext,
  { gate, release, resolve, ready, relative, rules }: Omit<TweenSetup, 'perspective'> & {
    release?: () => void
    resolve: () => Map<string, string>
  },
): EffectInstance {
  const { cleanups, fallback, evenNames } = adoptTweenRules(el, ctx, rules, ready)
  const destroy = (): void => {
    cleanups.forEach((cleanup) => cleanup())
    release?.()
  }
  const settleFallback = (resolved?: Map<string, string>): void => {
    if (fallback.length === 0 || !gateMatches(gate, ctx.win)) return
    for (const { property, values } of fallback) {
      const value = resolved?.get(property) ?? values.at(-1)
      if (value !== undefined) ctx.style.set(property, value)
    }
  }
  if (!ready && fallback.length > 0) return createJsInstance({ activate: () => settleFallback(), destroy })
  const instance = { ...inertInstance(destroy), setupOnly: true as const }
  if (!ready) return instance
  // Replay remounts this instance. In-place repeats and reversals keep the same endpoints.
  let activated = false
  return {
    ...instance,
    activateBeforeCss: true,
    activate() {
      if (activated) return
      const resolved = resolve()
      for (const { name, property } of relative) {
        if (resolved.has(property)) ctx.style.set(ready[name]!, evenNames.get(name) ?? name)
      }
      settleFallback(resolved)
      activated = true
    },
  }
}

/**
 * A keyframe-local easing lets groups use different curves without changing the compiler's
 * shared animation timing list. Its fallback must preserve positional easing precedence and the
 * correct primitive's CSS theme variable, including for waypoint blocks shared by both names.
 * The keyword schema admits only this library-generated var() expression; author curves still
 * use the core easing validator and its named-curve/spring conversion.
 *
 * The two branches are written out rather than folded into one object with a ternary `type`,
 * because {@link ParamSpec} is now a union discriminated on `type` — a `'keyword'` spec must carry
 * a closed `keywords` list and an `'easing'` spec must not carry one at all, and a conditional
 * type cannot say which of those it is. Writing both is also the more honest shape: the value
 * being validated is a different thing in each case (an author's curve, or this function's own
 * generated `var()`), and only one of them ever needed the literal.
 */
function groupEasing(direction: TweenDirection, authored: TweenEasing) {
  const id = direction === 'from' ? 'tween-from' : 'tween'
  const fallback = `var(--kui-${id}-ease, ease-out)`
  if (authored.positional) {
    return { value: authored.positional, schema: { type: 'easing' as const, default: fallback } }
  }
  return {
    value: fallback,
    schema: { type: 'keyword' as const, default: fallback, keywords: [fallback] },
  }
}

/**
 * One direction of the tween.
 *
 * `channels: []` is the honest static answer and not an oversight: on its own the primitive writes
 * nothing, and every channel it ends up claiming comes from `variantFor` reading the attribute.
 * Geometry tracks override the primitive's paint classification with layout.
 *
 * @complexity O(p) time and space in the shared schema's size.
 * @overallScore 100
 */
function tweenPrimitive(descriptor: PrimitiveDescriptor, direction: TweenDirection): Primitive {
  return {
    ...primitiveFromDescriptor(descriptor),
    variantFor: (spec, warn) => buildVariant(direction, spec, warn),
  }
}

const [tween, tweenFrom] = TWEEN_PRESET_DESCRIPTORS
export const TWEEN_PRIMITIVES: Primitive[] = [
  tweenPrimitive(TWEEN_DESCRIPTOR, tween.tweenDirection),
  tweenPrimitive(TWEEN_FROM_DESCRIPTOR, tweenFrom.tweenDirection),
]

/**
 * Two names, no parameter defaults of their own.
 *
 * `tween-from` cloaks and `tween` does not, which is the same rule every other name in the catalog
 * follows: a `from` tween's start state is installed by the runtime, so between first paint and
 * `start()` the element is painted at its *rest* state and then jumps back to animate — the flash
 * `Preset.cloak` exists to remove. A `to` tween starts at the rest state by construction, so there
 * is nothing to hide and cloaking it would blank an element that was always meant to be visible.
 *
 * **Neither declares `phase`, and that is deliberate — checked against the actual stylesheet, not
 * assumed from "generic effect, therefore unknowable".**
 *
 * `tween` (the `to` direction) is knowable and the answer is still "no phase fits". Every block in
 * `kui-tween-to-*` (`src/css/tween.css`) declares an explicit `to` — `translate: var(--kui-tween-x,
 * 0) ...`, not a missing endpoint — so, per D1's correction #5, `animation-fill-mode: both` pins that
 * exact authored value on the channel forever once the animation finishes; it never resolves against
 * whatever the cascade underneath would otherwise say. That is precisely the shape `EffectPhase`'s
 * own doc calls out as the trap: fifteen of the catalog's `cloak: true` entrances (ninety-six presets carry the flag in all,
 * counted from the registry) close
 * their block the same way and are *deliberately* left unphased rather than marked `entrance`,
 * because `entrance` specifically means "plays once and releases the channel". `tween` is that same
 * closed shape by construction — every property group's `to` block closes, with no exception — so it
 * belongs in that same deliberately-unphased set on the same grounds, not because nothing is known.
 * It is not `state` either (nothing gates it behind a visitor condition — it runs the moment it
 * activates), not `idle` (it is a bounded, one-shot animation, not an unbounded loop), and not `exit`
 * (it does not start at rest and depart; it moves *to* an arbitrary authored value).
 *
 * `tween-from` is where "cannot be known statically" is the literal, checked reason, not a hedge.
 * Its two-point blocks (`kui-tween-from-*`) are the mirror of `tween`'s — `from` is explicit and `to`
 * is missing, so a plain `tween-from y:40` *does* release: it is structurally identical to an open
 * entrance like `fade-up`, and would be a defensible `phase: 'entrance'` on its own. But
 * `waypoints.ts`'s `waypointKeyframes` compiles a **different, fully-explicit block** the moment any
 * key in the group is authored as a list — `tween-from x:'0,100,40'` renders through
 * `kui-tween-keys3-translate`, whose own comment in `tween.css` says it plainly: "unlike everything
 * above they are fully explicit from 0% to 100%... there is no implicit half left for the browser to
 * fill from computed style." That block does **not** release, for the same fill-forever reason
 * `tween`'s `to` blocks do not. So whether this preset's one instance releases its channel depends on
 * whether the *author* wrote a single value or a list for at least one key in the group — a fact
 * about the spec, not about the preset, and exactly the shape D1 was killed over (`repeat:` turning
 * a finite entrance into a loop at author time, invisible to a preset-level field). Declaring
 * `phase: 'entrance'` here would be right for `tween-from y:40` and silently wrong for `tween-from
 * y:'0,40'` on the very same element — the "wrong phase is worse than none" case this project was
 * warned about, so it stays undeclared and collides with everything, exactly as before this field
 * existed. See `test/catalog-phase-mechanics.test.ts` for what stays checked instead.
 */
export const TWEEN_PRESETS: Preset[] = TWEEN_PRESET_DESCRIPTORS.map(presetFromDescriptor)

/**
 * Register the generic tween.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(1) time and space — two primitives, two presets.
 * @overallScore 100
 */
export function registerTween(registry: Registry): Registry {
  return registry.registerPrimitives(TWEEN_PRIMITIVES).registerPresets(TWEEN_PRESETS)
}
