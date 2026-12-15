import { gateBand, gateProperty } from './breakpoints.js'
import type { EffectGate, GateDirection } from './breakpoints.js'
import {
  additiveResolution,
  claimsOverlap,
  deliveryClobbers,
  findConflicts,
} from './channels.js'
import type { ChannelClaim } from './channels.js'
import {
  additivelyComposable as canBeAdditive,
  derivePhase,
  refusalWarning,
} from '../shared/composition/decisions.js'
import { declarationsFor, emptyTracks, pushTrack, pushTransitions } from './declarations.js'
import type { AnimationTracks } from './declarations.js'
import { resolveTimelineHead } from './element-config.js'
import {
  intersect,
  isHostTarget,
  mergeHostFacts,
  resolveDefaultActivation,
  resolvedPolicy,
  strictestPolicy,
} from './host-facts.js'
import type { ActivationSupportClaim } from './activation.js'
import { loopPolicy } from '../shared/reduced-motion.js'
import { assignOnce } from './parse.js'
import { isSafeCssValue, resolveParams } from './params.js'
import type { Registry, ResolvedEffect } from './registry.js'
import { suggest } from './registry.js'
import { resolvePlayback } from './repeat.js'
import { resolveSequence, startsAfter } from './sequence.js'
import type { SequenceMember, SequenceStep } from './sequence.js'
import type { TargetScope } from './target.js'
import { resolveRepeatGap } from '../shared/timing/playback.js'
import { cascadeTime, isPositionable, memberRepeat } from '../shared/timing/sequence.js'
import { findUnquotedSelectors, unquotedSelectorWarning } from './unquoted-selectors.js'
import { SEGMENT_HOIST_KEYS } from './types.js'
import type {
  Activation,
  Channel,
  EffectPhase,
  EffectSpec,
  EffectVariant,
  NamedActivation,
  ParameterSchema,
  ParsedValue,
  PerfClass,
  Preset,
  ReducedMotionPolicy,
  SegmentHoistKey,
  SegmentHoists,
  Timeline,
} from './types.js'

export interface Entry {
  spec: EffectSpec
  resolved: ResolvedEffect
  tileFit?: 'stretch'
  /**
   * Per-spec refinement from `primitive.variantFor`, computed once in `resolveEntries` and carried
   * on the entry so nothing downstream has to call it a second time. Absent for every primitive
   * that is fully described without seeing an attribute, which is all but the generic tween.
   */
  variant?: EffectVariant
  /**
   * Concrete milliseconds an `at:` position resolved to, for JS-rendered entries only.
   *
   * A CSS-rendered entry needs no such field: its position is a symbolic `calc()` the browser
   * evaluates, which is both more accurate and re-evaluated when a stylesheet moves one of the
   * durations underneath it (see `core/sequence.ts`). A JS-rendered one has no `animation-delay`
   * to write to and needs a number, so the sequencer's numeric mirror is carried here and applied
   * by `js-effect-preparer.ts` over whatever `readEffectTiming` read off the spec.
   *
   * Absent when the segment carries no `at:`, and when the position was refused — in both cases the
   * effect keeps its own authored delay. There is no third case: a sequenced step always carries a
   * real number, because the sequencer refuses a duration it cannot read rather than passing an
   * unknown along.
   */
  sequencedDelayMs?: number
  /**
   * Where the sequencer placed this segment, resolved once for the whole authored comma list
   * before {@link compileTargets} partitions it by target — see that function's own comment for
   * why the order matters. Always present once an entry leaves `compileTargets`; absent only on an
   * `Entry` a test builds by hand without going through it.
   */
  step?: SequenceStep
  /**
   * Selector this entry retargets to, lifted out of `spec.params` by `resolveEntries` for any
   * primitive that does not declare a `target` parameter of its own. Undefined means "compiles on
   * the host", which is every entry today and every entry whose primitive owns `target:` itself
   * (see `liftTarget`'s comment for the current set — they read the key from `spec.params`,
   * unchanged).
   */
  target?: string
  /** Which tree {@link target} is searched in. Only meaningful when `target` is set. */
  scope?: TargetScope
  mountTargets?: CompiledTarget['mountTargets']
  /**
   * `animation-composition` for every track this entry compiles, when the composition resolver had
   * to make it additive to let a same-channel neighbour survive — see {@link resolveComposition}.
   *
   * Absent means the CSS initial value, `replace`, which is what every entry compiled before this
   * existed and what all but the handful of additively-resolved ones still compile to.
   * `declarations.ts` omits the declaration entirely when no track sets it, the same way it already
   * omits an all-`normal` `animation-direction`.
   */
  composite?: 'add'
  trackCascadeStep?: string
  handoffChannels?: ReadonlySet<Channel>
  handoffPredecessor?: boolean
}

/**
 * Channels one entry writes: the preset or primitive declaration, widened by any variant.
 *
 * Read by conflict detection *and* by the plan's channel union, which must agree: a `tween x:100`
 * that is checked for collisions on `translate` but reports no channel to `style-plan.ts` would
 * compose correctly and then skip the individual-transform fallback that same channel exists to
 * trigger.
 *
 * @complexity O(c) time and space in the entry's channel count.
 * @overallScore 100
 */
export function channelsFor(entry: Entry): Channel[] {
  const { preset, primitive } = entry.resolved
  const declared = preset.channels ?? primitive.channels
  if (!entry.variant?.channels) return declared
  return [...declared, ...entry.variant.channels]
}

/**
 * Authored parameter values in force for one entry — `spec.params`, or a variant's normalisation
 * of them. Exported because the JS-effect path reads them too, and the two must not disagree about
 * what the author wrote.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function authoredParams(entry: Entry): Record<string, string> {
  return entry.variant?.params ?? entry.spec.params
}

/**
 * The parameter specs one entry's values are validated against — the primitive's declaration,
 * extended by any its variant synthesised for keys the primitive could not declare statically.
 *
 * Merged rather than replaced: see `EffectVariant.schema`. The primitive's own specs stay in force,
 * so a variant can add parameters but never relax one.
 *
 * @complexity O(p) time and space in the schema size, and only when a variant declares one.
 * @overallScore 100
 */
export function schemaFor(entry: Entry): ParameterSchema {
  const extra = entry.variant?.schema
  if (!extra) return entry.resolved.primitive.parameters
  return { ...entry.resolved.primitive.parameters, ...extra }
}

export interface CompiledPlan {
  /** Effect names to stamp into `data-kui-fx` for CSS hooks and debugging. */
  fxNames: string[]
  /** Custom properties to write. Author overrides only — defaults stay in CSS `var()` fallbacks. */
  vars: Record<string, string>
  /** Longhand animation declarations, compiled as parallel lists so effects compose. */
  declarations: Record<string, string>
  /**
   * The bare `@keyframes` idents behind those declarations, one per track, in the same order.
   *
   * Carried separately because `animation-name` is no longer a list of idents that can be recovered
   * by splitting it: a gated segment compiles to `var(--kui-above-md, kui-in-up)` (see
   * `core/breakpoints.ts`), and `String.split(',')` shreds that into `var(--kui-above-md` and
   * `kui-in-up)`. `animator.ts` hands this list to `createCssInstance`, which matches it against
   * `getAnimations()` to decide which handles it owns — so a re-parse that produced `kui-in-up)`
   * would own nothing, settle its completion promise immediately, and strand `data-kui-state` on
   * `finished` while the animation was still visibly running.
   */
  keyframeNames: string[]
  /** Performance classifications in keyframe order when a variant classifies its tracks. */
  keyframePerfClasses?: PerfClass[]
  repeatDelays?: AnimationTracks['repeatDelays']
  /** Effects whose renderer needs JS setup. */
  jsEffects: Entry[]
  /** Names that are not registered. Must NOT be stamped, or the element is never rescanned. */
  unknown: string[]
  /** Strictest reduced-motion policy among the composed effects. */
  reducedMotion: ReducedMotionPolicy
  /** Activation preferred by the composed primitives when the author named none. */
  defaultActivation?: Activation
  /** Activations every composed primitive supports, for enforcement by the animator. */
  supportedActivations: NamedActivation[]
  /**
   * What each composed effect declares on its own, in authoring order. `supportedActivations` above
   * is their intersection and cannot say *which* effect a trigger does not suit, or whether an
   * entrance beside it is what the trigger was written for — `warnAboutActivation` needs both.
   */
  activationClaims: ActivationSupportClaim[]
  /**
   * Timelines every composed primitive supports. Empty means none — `style-plan.ts` must not
   * apply a native `view()`/`scroll()` timeline the author's effect doesn't declare support for,
   * even when the browser itself is capable of one; `warnUnsupportedTimeline` only warns, it
   * doesn't change what's compiled, so this is what actually stops the mismatch from being applied.
   */
  supportedTimelines: Timeline[]
  /** Union of channels every composed effect writes to, so callers can react to what actually moves. */
  channels: Channel[]
  /**
   * Merged `transition` shorthand value for the composed effects' declared {@link TransitionSegment}s,
   * or absent when none of them transitions anything. Consumed by the one
   * `:where([data-kui-fx])` rule in `base.css` through the ledger, the same way `vars`/`declarations`
   * are.
   *
   * Deliberately NOT folded into `declarations`: `style-plan.ts` reads that field's emptiness as
   * "this element has a CSS animation" and would gate every one of these ten presets — all
   * `renderer: 'javascript'` — behind `animation-play-state: paused`, pausing an animation that
   * does not exist. Deliberately NOT folded into `vars` either: that field means "author parameter
   * overrides", and several tests assert its exact contents with `toEqual`.
   */
  transition?: string
  warnings: string[]
}

/**
 * Turn a parsed `data-kui` value into the writes an element needs.
 *
 * Pure: same inputs always produce the same plan, and nothing is applied to the DOM here. That
 * is what lets composition rules, parameter validation, and declaration output be asserted
 * directly rather than through a rendered document.
 *
 * @param parsed - Output of `parse`.
 * @param registry - Effect catalog to resolve names against.
 * @param timeline - Element-scoped timeline, used to warn on unsupported combinations.
 * @returns A plan describing custom properties, declarations, JS effects, and warnings.
 * @complexity O(e * p) time in composed effects and their parameters; O(e) space.
 * @overallScore 100
 */
export function compile(
  parsed: ParsedValue,
  registry: Registry,
  timeline: Timeline,
): CompiledPlan {
  // `compileTargets` puts the host first when present. A target-only or split-only declaration
  // has no host plan, so this single-plan API returns the first derived group's plan instead.
  //
  // The one field that has to be rebuilt is `warnings`. A group's plan carries only the warnings
  // raised *inside that group*; the ones raised before partitioning live on the document (see
  // `CompiledDocument.warnings`). A single-plan caller has no document to read, so the two halves
  // are concatenated back into the flat list this function has always returned — and concatenated
  // here, once, rather than by aliasing one array into both places, which is what made
  // `animator.ts` report every warning twice.
  const { targets, warnings } = compileTargets(parsed, registry, timeline)
  const host = targets[0]!.plan
  return { ...host, warnings: [...warnings, ...host.warnings] }
}

/**
 * One `target:`-partitioned group of a compiled `data-kui` attribute — the plan for the segments
 * that share one `(scope, selector)` pair, plus which pair that is.
 *
 * A group with an empty selector and no `split` is the host, the element the attribute is authored
 * on. Other groups use generated pieces or a `target:` that the primitive did not claim for itself.
 */
export interface CompiledTarget {
  /** `''` for the host and split groups. */
  selector: string
  scope: TargetScope
  split?: EffectSpec['split']
  rows?: EffectSpec['rows']
  tileFit?: Entry['tileFit']
  mountTargets?(host: Element, warn: (message: string) => void): Element[]
  /**
   * Segment-scoped hoists merged across this group's own member entries, or absent when none of
   * them carried one. `resolveGroupConfig` applies them over the host's config at runtime.
   */
  hoists?: SegmentHoists
  /** This group's lifted specs (target/scope stripped, hoists kept), authored order — what a
   *  multi-group union recompiles from (2b `compileUnion`). */
  specs: EffectSpec[]
  plan: CompiledPlan
}

/**
 * The full compilation of one authored `data-kui` value, before it is narrowed to a single plan.
 *
 * `warnings` here are the ones about the authored comma list as a whole rather than about any one
 * target group: unknown effect names, the `at:` sequencer's own diagnostics, a refused container
 * gate, a retarget the preset would not survive, and the hoisted `rm:`'s one-way-ratchet refusal.
 * A group's own composition/parameter warnings live on `CompiledTarget.plan.warnings` instead,
 * exactly where they always have.
 *
 * The two lists are disjoint, and that is load-bearing rather than tidy: `animator.ts` reports this
 * one and then every group's, so a warning reachable through both would be printed twice — which is
 * exactly what a shared array reference used to do to all of them.
 */
export interface CompiledDocument {
  targets: CompiledTarget[]
  warnings: string[]
  /** 9b: stray segments that look like an unquoted selector list — surfaced by 5b in
   *  `data-kui-unmatched`. */
  suspectSelectors?: string[]
}

/**
 * Compile a parsed `data-kui` value into one plan per `target:`/`scope:` group.
 *
 * The host group is first when present. If every entry targets another element or generated piece,
 * there is no host group.
 *
 * A fixed order, not to be reshuffled:
 *
 * 1. **Resolve and lift**, once, over the whole authored list (`resolveEntries`). Every entry gets
 *    a primitive; every entry whose primitive does not own `target:` itself gets `.target`/`.scope`
 *    pulled off its params here, before anything downstream can see them.
 * 2. **Sanitize container gates** (`refuseContainerGate`), before composition sees them — see that
 *    function's own comment for why a stripped gate must not still count as "these can never
 *    collide".
 * 3. **Sequence**, once, over the whole *unpartitioned* list. `at:` positions a segment against its
 *    neighbours in the authored comma list — `fade-up target:h1, slide-left target:p at:-200ms` is
 *    one author's clearly-linked pair, and partitioning first would make them neighbourless.
 * 4. **Partition, then compose and build, per group.** Channel conflicts are only real within a
 *    group — two effects that land on different elements cannot collide — so `findConflicts`
 *    (inside `resolveComposition`) has to run after the split, not before it.
 *
 * @param parsed - Output of `parse`.
 * @param registry - Effect catalog to resolve names against.
 * @param timeline - Element-scoped timeline, used to warn on unsupported combinations.
 * @param repeatDelaySupport - Runtime timing support, or 'reduced' to omit holds for reduced motion.
 * @complexity O(e * p) time in composed effects and their parameters; O(e) space.
 * @overallScore 100
 */
export function compileTargets(
  parsed: ParsedValue,
  registry: Registry,
  timeline: Timeline,
  repeatDelaySupport: boolean | 'reduced' = true,
): CompiledDocument {
  if (parsed.specs.some((spec) => spec.split !== undefined)) parsed = scopeHoists(parsed, registry)
  const warnings = [...parsed.warnings]
  // 9b: an unquoted, comma-containing `target:` selector splits into stray segments that look like
  // effect names and are not — caught here, against the raw parsed specs, before any of them are
  // resolved against the registry at all.
  const unquoted = findUnquotedSelectors(parsed.specs, registry)
  for (const found of unquoted) warnings.push(unquotedSelectorWarning(found))
  const suspects = unquoted.length > 0 ? { suspectSelectors: unquoted.map((found) => found.segment) } : {}
  const { entries, unknown } = resolveEntries(parsed.specs, registry, warnings)

  if (entries.length === 0) {
    // `[]`, not `warnings`: everything raised so far is document-scoped, and handing the same array
    // to the plan would make `plan.warnings` and `document.warnings` the same object — see this
    // function's own `warnings` comment above.
    return {
      targets: [{ selector: '', scope: 'self', specs: [], plan: emptyPlan(unknown, []) }],
      warnings,
      ...suspects,
    }
  }

  const sequenced = sequenceEntries(entries, timeline, repeatDelaySupport, warnings)
  warnCrossGroupSequencing(sequenced, parsed.activation, warnings)

  // Per-group now, not merged across the document (D-B.4): a `target:` group is a derived host in
  // its own right, so its `supportedActivations`/`supportedTimelines`/`channels`/
  // `defaultActivation` are its own rather than the intersection/union of every group's. Only
  // `reducedMotion` still folds element-wide, below, via the narrowed `mergeHostFacts`.
  const targets = partitionByTarget(sequenced).map(({ entries: group, ...identity }) => {
    // A sink of its own per group, never the document's. `buildPlan` stores the array it is handed
    // *by reference* as `plan.warnings`, so passing `warnings` here would make every plan and the
    // document share one object: `animator.ts` walks the document's list and then each group's,
    // and printed every warning 1 + (group count) times off a single authored attribute.
    const groupWarnings: string[] = []
    const derived = !isHostTarget(identity)
    if (derived) applyTrackStagger(group, parsed.spread)
    const groupHoists = mergeGroupHoists(group, groupWarnings, derived || parsed.activation === undefined)
    const [rows, ...conflicts] = new Set(group.flatMap(({ spec }) =>
      spec.split === 'tiles' && spec.rows !== undefined ? [spec.rows] : [],
    ))
    for (const conflict of conflicts) {
      groupWarnings.push(`conflicting tile row counts "${rows}" and "${conflict}" in one split:tiles group — the first wins`)
    }
    // A group's own timeline, not the element-wide one: `parallax-scale target:video
    // timeline:view` must warn against `view`, not against `flip-card`'s (or any other host
    // segment's) `time` — see `scopeHoists`'s and `types.ts`'s `SegmentHoists` comments for why
    // this hoist is scoped to the group at all.
    const groupTimeline = resolveTimelineHead(groupHoists?.timeline, timeline)
    const composed = resolveComposition(group, registry, groupWarnings, groupTimeline)
    const plan = buildPlan(composed, groupTimeline, unknown, groupWarnings)
    // Decided per group rather than once over the whole document (D-B.4): a derived host's
    // preferred activation depends only on which of *its own* effects is an entrance, not on a
    // sibling group's. See `resolveDefaultActivation`'s own comment for the rule itself.
    plan.defaultActivation = resolveDefaultActivation(
      composed.map((entry) => ({
        phase: phaseOf(entry),
        defaultActivation: entry.variant?.defaultActivation ?? entry.resolved.primitive.defaultActivation,
      })),
    )
    const tileFit = group.find((entry) => entry.tileFit)?.tileFit
    return { ...identity, ...(rows === undefined ? {} : { rows }), ...(tileFit && { tileFit }), hoists: groupHoists, specs: group.map((entry) => entry.spec), plan }
  })
  // Only `reducedMotion` remains a true single-element fact after D-B.4 — one author decision
  // (`rm:`) folded against the strictest declared policy across every group, however many there
  // are. See `host-facts.ts`'s module comment for why the rest of what this used to merge is gone.
  mergeHostFacts(targets, parsed.activation, warnings)
  // `rm:` is hoisted off the whole attribute and `mergeHostFacts` has already folded one policy
  // across every group, so this resolves once, against the document, and is written back to all of
  // them. Resolving it per group instead re-raised the identical "may only strengthen" warning once
  // per group for a decision that was only ever made once.
  const reducedMotion = resolvedPolicy(targets[0]!.plan.reducedMotion, parsed.rm, warnings)
  for (const target of targets) target.plan.reducedMotion = reducedMotion
  return { targets, warnings, ...suspects }
}

function sequenceEntries(
  entries: Entry[],
  timeline: Timeline,
  repeatDelaySupport: boolean | 'reduced',
  warnings: string[],
): (Entry & { step: SequenceStep })[] {
  // Both sanitizers run before the sequencer, and `refusePlayback` has to: `at:after` measures the
  // previous segment's whole playback, so it must see the repeat that survived rather than the one
  // that was authored.
  // Last write to the map wins, so use reverse author order to match mergeGroupHoists.
  const scopedTimelines = new Map(entries.flatMap((entry) =>
    entry.spec.hoists?.timeline === undefined ? [] : [[groupKeyOf(entry), entry.spec.hoists.timeline] as const],
  ).reverse())
  const sanitized = entries.map((entry) => refusePlayback(refuseContainerGate(entry, warnings),
    entry.spec.repeatDelay ? resolveTimelineHead(scopedTimelines.get(groupKeyOf(entry)), timeline) : timeline,
    repeatDelaySupport, warnings))
  // Sequenced once, over the full list, before the group split in `compileTargets`.
  // `resolveSequence` always returns one step per member, in the same order, so zipping
  // by index is safe.
  const steps = resolveSequence(sanitized.map(memberFor), timeline, (m) => warnings.push(m))
  return sanitized.map((entry, index) => ({ ...entry, step: steps[index]! }))
}

/**
 * Fold a targeted segment's provisional hoists (`spec.hoists`, from `parse.ts`) back onto the
 * element-wide `ParsedValue` for any spec whose primitive is not itself a `target:`-declaring one
 * (or is unknown) — see `types.ts`'s `SegmentHoists`.
 *
 * `parseSegment` cannot know, at parse time, whether a targeted segment's own primitive declares
 * a `target` parameter — that requires the registry, which only `compile.ts` has. A segment whose
 * primitive *does* declare `target` (the nine listed on `liftTarget`'s comment) never becomes a
 * group at all: `target:` there means "this primitive's own participants", so its hoists were
 * always meant to be element-wide, same as before this feature existed. An unknown name is folded
 * the same way, for the same reason `resolveEntries` already treats it as staying on the host:
 * there is no group to scope anything to.
 *
 * Called from `animator.ts`'s `process()`, right after `bundles.expand` and before
 * `resolveConfig` — `resolveConfig` reads `parsed.activation`/`timeline`/etc. and must see the
 * folded answer, not a value still sitting on a declaring spec's `hoists`.
 *
 * @param parsed - Output of `parse`/`bundles.expand`.
 * @param registry - Effect catalog, needed to tell a declaring primitive from a retargeting one.
 * @returns `parsed` unchanged (by reference) when nothing needed folding — the identity path for
 *   every attribute with no `target:` at all — or a new `ParsedValue` with the fold applied.
 * @complexity O(s * k) time in spec count and the nine hoist keys; O(s) space.
 * @overallScore 100
 */
export function scopeHoists(parsed: ParsedValue, registry: Registry): ParsedValue {
  const ignoreSplit = parsed.specs.some((spec) => spec.split !== undefined) &&
    parsed.specs.some((spec) => Object.hasOwn(spec.params, 'target'))
  if (!ignoreSplit && !parsed.specs.some((spec) => spec.hoists)) return parsed
  const warnings = [...parsed.warnings]
  if (ignoreSplit) warnings.push('cannot combine "split:" with "target:" on one element — ignoring "split:"')
  const folded: ParsedValue = { ...parsed, warnings }
  const specs = parsed.specs.map((spec) => {
    if (!ignoreSplit && !spec.hoists) return spec
    const rest = { ...spec }
    if (ignoreSplit) {
      delete rest.split
      delete rest.rows
    }
    if (rest.hoists && staysOnHost(rest, registry)) {
      for (const key of SEGMENT_HOIST_KEYS) {
        const value = rest.hoists[key]
        if (value !== undefined) assignOnce(folded, key, value as never, HOIST_LABELS[key])
      }
      delete rest.hoists
    }
    return rest
  })
  return { ...folded, specs }
}

/**
 * Whether a spec's hoists belong element-wide rather than scoped to a `target:` group — true for
 * a primitive that declares its own `target` parameter (the segment never becomes a group; see
 * `liftTarget`) and for an unknown name (nothing to scope to; `resolveEntries` already keeps it on
 * the host).
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function staysOnHost(spec: EffectSpec, registry: Registry): boolean {
  if (spec.split !== undefined) return false
  if (!spec.params.target) return true
  const resolved = registry.resolve(spec.name)
  if (!resolved) return true
  return Object.hasOwn(resolved.primitive.parameters, 'target')
}

/**
 * Human-readable labels for {@link SEGMENT_HOIST_KEYS}, mirroring the literal label arguments
 * `parse.ts`'s own `HOISTS` table already passes to `assignOnce` — kept in sync by inspection, not
 * import, since those are string literals scattered across that table's ~9 call sites.
 */
const HOIST_LABELS: Record<SegmentHoistKey, string> = {
  activation: 'activations',
  via: 'activation sources',
  actions: 'crossing actions',
  timeline: 'timelines',
  range: 'ranges',
  threshold: 'thresholds',
  rootMargin: 'root margins',
  latch: 'scroll latches',
  cascade: 'stagger steps',
  spread: 'stagger budgets',
  staggerEase: 'stagger easings',
  order: 'stagger orders',
  cols: 'stagger column counts',
  along: 'stagger axes',
}

/**
 * Merge one `target:` group's member entries' `spec.hoists` into a single answer for the group,
 * first-wins plus a conflict warning — the same precedence `assignOnce` gives the element-wide
 * hoists, applied one level down.
 *
 * @returns `undefined` when no member of the group carried a hoist at all, so `CompiledTarget
 *   .hoists` stays unset rather than growing an all-`undefined` object.
 * @complexity O(e * k) time in the group's entry count and the nine hoist keys; O(k) space.
 * @overallScore 100
 */
function applyTrackStagger(entries: Entry[], fallbackSpread?: string): void {
  if (entries.length < 2) return
  const spread = entries.map(({ spec }) => spec.hoists?.spread).find((value) => value !== undefined) ?? fallbackSpread
  if (spread !== undefined && isSafeCssValue(spread)) return
  for (const entry of entries) {
    const cascade = entry.spec.hoists?.cascade
    if (cascade !== undefined && isSafeCssValue(cascade) && entry.resolved.primitive.renderer === 'css-keyframes') {
      entry.trackCascadeStep = cascade
    }
  }
}

function mergeGroupHoists(entries: Entry[], warnings: string[], warnOnActivation: boolean): SegmentHoists | undefined {
  let merged: Partial<Record<SegmentHoistKey, string>> | undefined
  for (const entry of entries) {
    if (!entry.spec.hoists) continue
    merged = absorbGroupHoists(merged ?? {}, entry.spec.hoists, warnings, {
      rendersCascade: entry.trackCascadeStep !== undefined,
      warnOnActivation,
    })
  }
  return merged as SegmentHoists | undefined
}

/**
 * Absorb one entry's `spec.hoists` into a group's running merge, key by key — the inner loop
 * {@link mergeGroupHoists} delegates to so its own cognitive complexity stays under the project's
 * ceiling.
 *
 * @complexity O(k) time in the nine hoist keys; O(1) space beyond the accumulator.
 * @overallScore 100
 */
function absorbGroupHoists(
  merged: Partial<Record<SegmentHoistKey, string>>,
  hoists: SegmentHoists,
  warnings: string[],
  { rendersCascade, warnOnActivation }: { rendersCascade: boolean; warnOnActivation: boolean },
): Partial<Record<SegmentHoistKey, string>> {
  for (const key of SEGMENT_HOIST_KEYS) {
    const value = hoists[key]
    if (value === undefined) continue
    const current = merged[key]
    if (current === undefined) merged[key] = value
    else if (current !== value && (key !== 'cascade' || !rendersCascade) && (key !== 'activation' || warnOnActivation)) {
      warnings.push(
        `conflicting ${HOIST_LABELS[key]} "${current}" and "${value}" in one target: group — the ` +
          `first wins`,
      )
    }
  }
  return merged
}

/**
 * Name an `at:` offset that is relative to a segment in a *different* `target:`/`scope:` group when
 * the two groups may not start together.
 *
 * `core/sequence.ts` resolves `at:` positions over the whole authored comma list before this
 * module ever partitions it by group — deliberately, so a cross-group pair like `fade-up
 * target:h1, slide-left target:p at:-200ms` keeps working when both groups share a trigger. What it
 * cannot know is whether they actually do: once each `target:` group can carry its own scoped
 * `on:` (D-B), two neighbouring segments in different groups may now start at different times, and
 * a `calc()` offset relative to "the segment before this one in the source" is relative to a start
 * that may not exist yet.
 *
 * Deliberately a lightweight heuristic, not a fully-merged per-group answer: it compares only each
 * entry's own `spec.hoists.activation` (falling back to the element-wide activation when the
 * segment didn't scope one), not what `mergeGroupHoists` would resolve for the whole group. Good
 * enough for a warning; not load-bearing for correctness, and it touches nothing outside this
 * module — `sequence.ts`'s own per-list `PROGRESS_DRIVEN` check is unchanged.
 *
 * @param sequenced - Every entry, already sequenced, in authored order.
 * @param elementActivation - The element-wide `on:` (or `undefined`), the fallback for a segment
 *   that scoped none.
 * @complexity O(n) time in the entry count; O(1) space.
 * @overallScore 100
 */
function warnCrossGroupSequencing(
  sequenced: (Entry & { step: SequenceStep })[],
  elementActivation: Activation | undefined,
  warnings: string[],
): void {
  for (let i = 1; i < sequenced.length; i++) {
    const entry = sequenced[i]!
    if (!entry.step.sequenced) continue
    const previous = sequenced[i - 1]!
    if (groupKeyOf(entry) === groupKeyOf(previous)) continue
    const ownTrigger = entry.spec.hoists?.activation ?? elementActivation
    const previousTrigger = previous.spec.hoists?.activation ?? elementActivation
    if (ownTrigger === previousTrigger) continue
    warnings.push(
      `"${entry.spec.name}"'s at:"${entry.spec.at}" is relative to "${previous.spec.name}", ` +
        `which targets a different element and may start on a different trigger — the offset is ` +
        `relative to each one's own start, not a shared clock`,
    )
  }
}

/** Same grouping key `partitionByTarget` uses, so two entries in one group are never flagged. */
function groupKeyOf(entry: Entry): string {
  if (entry.spec.split !== undefined) return `split ${entry.spec.split}`
  return `${entry.scope ?? 'self'} ${entry.target ?? ''}`
}

/**
 * Group already-sequenced entries by `target:`/`scope:`, host first.
 *
 * The key is `` `${scope} ${target}` ``, not `target` alone: the same selector under `scope:self`
 * and `scope:page` names two different match sets and must not share a group. `target` is always
 * `''` for the host, so its key can never collide with a real selector's — a selector is never the
 * empty string once `resolveEntries` has lifted it.
 *
 * The host group is moved to index 0 when it exists but was not first in authoring order —
 * `data-kui="fade-up target:h1, blur-in"` still has to compile its host segment (`blur-in`) into
 * `targets[0]`, which is the contract `compile()`'s single-plan return relies on. When there is no
 * untargeted segment at all (`data-kui="fade-up target:h1"` alone), there is no host group to move
 * and the one group present is already first by construction.
 *
 * @complexity O(e) time and space in the entry count.
 * @overallScore 100
 */
function partitionByTarget(entries: (Entry & { step: SequenceStep })[]) {
  interface Group {
    selector: string
    scope: TargetScope
    split?: EffectSpec['split']
    mountTargets?: CompiledTarget['mountTargets']
    entries: (Entry & { step: SequenceStep })[]
  }
  const byKey = new Map<string, Group>()
  const order: Group[] = []

  for (const entry of entries) {
    const selector = entry.target ?? ''
    const scope = entry.scope ?? 'self'
    const key = groupKeyOf(entry)
    let group = byKey.get(key)
    if (!group) {
      group = { selector, scope, entries: [] }
      if (entry.spec.split !== undefined) group.split = entry.spec.split
      byKey.set(key, group)
      order.push(group)
    }
    if (entry.mountTargets) group.mountTargets ??= entry.mountTargets
    group.entries.push(entry)
  }

  const hostIndex = order.findIndex(isHostTarget)
  if (hostIndex > 0) {
    const [host] = order.splice(hostIndex, 1)
    order.unshift(host!)
  }
  return order
}

function emptyPlan(unknown: string[], warnings: string[]): CompiledPlan {
  return {
    fxNames: [],
    vars: {},
    declarations: {},
    keyframeNames: [],
    jsEffects: [],
    unknown,
    reducedMotion: 'shorten',
    supportedActivations: [],
    activationClaims: [],
    supportedTimelines: [],
    channels: [],
    warnings,
  }
}

/**
 * Look every named effect up in the registry, collecting unresolvable names separately.
 *
 * @returns Resolved entries plus the names that did not resolve.
 * @complexity O(e * n) time — the "did you mean" suggestion scans registered names. Only runs on
 *   the error path, so the common case is O(e).
 * @overallScore 100
 */
function resolveEntries(
  specs: EffectSpec[],
  registry: Registry,
  warnings: string[],
): { entries: Entry[]; unknown: string[] } {
  const entries: Entry[] = []
  const unknown: string[] = []
  let split: EffectSpec['split']

  for (const spec of specs) {
    const resolved = registry.resolve(spec.name)
    if (!resolved) {
      unknown.push(spec.name)
      warnUnknownEffect(spec.name, registry, warnings)
      continue
    }
    if (spec.split !== undefined) {
      split ??= spec.split
      if (spec.split !== split) {
        warnings.push(`cannot combine "split:${split}" with "split:${spec.split}" — skipping "${spec.name}"`)
        continue
      }
    }
    entries.push(entryFor(spec, resolved, warnings))
  }

  return { entries, unknown }
}

/**
 * Build one resolved entry: lift its `target:`/`scope:`, then refine it through the primitive's
 * own `variantFor`.
 *
 * @complexity O(p) time and space in the spec's parameter count.
 * @overallScore 100
 */
function entryFor(spec: EffectSpec, resolved: ResolvedEffect, warnings: string[]): Entry {
  const tileFit = spec.split === 'tiles' && spec.params.fit === 'stretch' ? 'stretch' : undefined
  if (tileFit) {
    spec = { ...spec, params: { ...spec.params } }
    delete spec.params.fit
  }
  const lifted = liftTarget(spec, resolved, warnings)
  // Variant is computed from the *lifted* spec, not the original: the generic tween's
  // `buildVariant` passes any parameter key it doesn't recognise straight through
  // (`effects/tween`'s `params[key] = raw`), so a `target`/`scope` still sitting in
  // `spec.params` here would ride along into `variant.params` and get validated as an
  // "unknown parameter" a second time, on top of the warning `liftTarget` already gave it.
  const variant = resolved.primitive.variantFor?.(lifted.spec, (m) => warnings.push(m))
  const entry: Entry = variant
    ? { spec: lifted.spec, resolved, variant }
    : { spec: lifted.spec, resolved }
  if (tileFit) entry.tileFit = tileFit
  if (lifted.mountTargets) entry.mountTargets = lifted.mountTargets
  if (lifted.target !== undefined) {
    entry.target = lifted.target
    entry.scope = lifted.scope
  }
  return entry
}

/**
 * Name an unregistered effect, with a "did you mean" when one of the registered names is close.
 *
 * @complexity O(n) time in the registry's name count — the error path only.
 * @overallScore 100
 */
function warnUnknownEffect(name: string, registry: Registry, warnings: string[]): void {
  const hint = suggest(name, registry.names())
  const suffix = hint ? ` — did you mean "${hint}"?` : ''
  warnings.push(`unknown effect "${name}"${suffix}`)
}

/**
 * Pull `target:`/`scope:` off a spec's params for any primitive that does not declare a `target`
 * parameter of its own.
 *
 * Some primitives declare `target` themselves — `scroll-progress`, `horizontal-track`,
 * `media-scrub`, `scroll-spy` and `scroll-snap` in `effects/scroll-mechanics/primitives.ts`,
 * `step-progress` in `effects/forms/primitives.ts`, `spatial-ring` in `effects/carousel/index.ts`,
 * `audio-source` in `advanced/audio.ts`, `model-3d` in `3d/model-3d.ts`, `hover-intent` and
 * `anchored-preview` in `effects/catalog/interaction-reveal.ts` (where `target:` names the revealed
 * part), showcase's `lightbox` and `hotspots`, among others — and read the key themselves through
 * `EffectParams` inside their
 * own `prepare`; see `effects/step-marking.ts`'s
 * module comment for where the shared `target:`/`scope:` grammar lives. Lifting it here too would
 * be lifting nothing, since `Object.hasOwn` below is false for none of them; the early return is
 * what keeps their existing behaviour untouched. This list is not the source of truth and will
 * drift the next time a primitive opts in — re-derive it with `grep -rn "'--kui-target'" src/
 * --include=*.ts` (excluding `__tests__`), the same query `test/target-declarers.test.ts` (5a)
 * pins the full set against, rather than trusting a remembered count.
 *
 * For every other primitive, `target:h1` is not a parameter that primitive has ever heard of, so
 * it must be gone from `spec.params` before `resolveParams`/`readParams` validate the rest — left
 * in place it would warn "unknown parameter" on every retargeted effect in the catalog.
 *
 * `scope` travels with `target`, always, and is read here rather than through {@link scopeParam}:
 * this runs on the raw `spec.params` record, before `readParams` builds an `EffectParams` reader
 * over it, and the `'self'` default matches `target:`'s settled meaning — "search inside myself" —
 * for every primitive that does not otherwise say so for itself.
 *
 * `Preset.requiresOwnSubtree` is checked here too, not as a separate pass, so a preset whose CSS
 * cannot survive relocation is warned about and dropped in the same place the lift itself happens
 * — see that field's own comment. Dropping keeps the effect on the host with `target:`/`scope:`
 * still stripped from its params, rather than warning once for the refusal and a second time for
 * an "unknown parameter" that was never really unknown, only unusable here.
 *
 * @returns The spec to compile with — copied and stripped only when a lift or a refusal happened —
 *   plus the lifted target/scope. `target` is `undefined` when nothing was authored, the primitive
 *   owns the key itself, or the preset refused relocation; `resolveEntries` reads that as "leave
 *   this entry on the host group".
 * @complexity O(p) time and space in the spec's parameter count.
 * @overallScore 100
 */
function liftTarget(
  spec: EffectSpec,
  resolved: ResolvedEffect,
  warnings: string[],
): { spec: EffectSpec; target?: string; scope?: TargetScope; mountTargets?: CompiledTarget['mountTargets'] } {
  const generator = resolved.preset.generatedTargets
  const values = spec.params.values
  if (generator && values !== undefined) {
    const params = { ...spec.params }
    delete params.values
    delete params.target
    delete params.scope
    return {
      spec: { ...spec, params, split: undefined },
      target: generator.selector,
      scope: 'self',
      mountTargets: (host, warn) => generator.mount(host, values, warn),
    }
  }
  if (Object.hasOwn(resolved.primitive.parameters, 'target')) return { spec }
  const target = spec.params.target
  if (!target) return { spec }

  // Copy-and-delete rather than a rest destructure (`const { target: _target, ...rest }`): that
  // form needs a named binding for every key it drops, and a binding whose only purpose is to be
  // thrown away is exactly what the unused-variable rules exist to catch. This spells the same
  // strip with nothing left over.
  const rest = { ...spec.params }
  const authoredScope = rest.scope
  delete rest.target
  delete rest.scope
  const stripped: EffectSpec = { ...spec, params: rest }

  if (resolved.preset.requiresOwnSubtree) {
    warnings.push(
      `"${resolved.preset.name}" cannot be retargeted — its CSS reaches past the animated ` +
        `element itself, so "target:${target}" is dropped and it stays on the host`,
    )
    return { spec: stripped }
  }

  const scope: TargetScope = authoredScope === 'page' ? 'page' : 'self'
  return { spec: stripped, target, scope }
}

/**
 * Strip a container gate (`wide:`/`narrow:`) off a JavaScript-rendered entry, warning by name.
 *
 * `wide:`/`narrow:` compile to the same kind of CSS custom-property switch `above:`/`below:` do
 * (`gatedAnimationName`), and a `css-keyframes` primitive's `animation-name` reads it for free —
 * no runtime involved, same as the viewport half. A `renderer: 'javascript'` primitive emits no
 * `animation-name` at all, so there is nothing for that switch to neutralise. `above:`/`below:`
 * already has a fallback for this gap — `gateMatches`/`createGateWatcher` mirror the media query in
 * JS — but there is no `matchContainer()` to write the container equivalent with: it would need a
 * `ResizeObserver` per container plus a re-entrancy-safe notify path, for one attribute, in v1.
 *
 * Refusing is the same fail-open the rest of the gate grammar uses (`parse.ts`'s `applyGate`,
 * `breakpoints.ts`'s `gateMatches`): warn and run unconditionally, never warn and silently do
 * nothing. `above:`/`below:` on the same segment are left alone — those still work.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function refuseContainerGate(entry: Entry, warnings: string[]): Entry {
  const { spec, resolved } = entry
  if (resolved.primitive.renderer === 'css-keyframes') return entry
  if (!spec.gate?.wide && !spec.gate?.narrow) return entry

  warnings.push(
    `"${spec.name}" ignores "wide:"/"narrow:" — container gates are not supported on ` +
      `JavaScript-rendered effects yet, so it runs unconditionally`,
  )
  const { above, below } = spec.gate
  const gate: EffectGate | undefined = above || below ? { above, below } : undefined
  return { ...entry, spec: { ...spec, gate } }
}

/**
 * The reduced-motion policy one entry asks for.
 *
 * An authored `repeat:infinite` is ambient motion, and `shorten` would turn it into a 1ms loop (a
 * strobe), so it is treated as `disable`, which is what every ambient preset already declares.
 * Reads the post-`refusePlayback` spec: a refused repeat must not escalate.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function entryPolicy(entry: Entry): ReducedMotionPolicy {
  const declared = entry.variant?.reducedMotion ?? entry.resolved.primitive.reducedMotion
  return loopPolicy(declared, entry.spec.repeat)
}

/**
 * Strip a `repeat:`/`yoyo:` the compiled output cannot honour, warning by name.
 *
 * Deliberately the same shape as {@link refuseContainerGate} above it, and mapped in the same pass:
 * both are "this modifier is unusable here, so run without it and say so". `core/repeat.ts` owns
 * every rule and every sentence; this only rebuilds the spec around the answer.
 *
 * The rebuild is a copy, never a mutation — `compile` is pure and the same parsed value is compiled
 * again on every rescan, so writing back onto `spec` would make the second compile of an element
 * see a repeat the first one had already dropped.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function refusePlayback(
  entry: Entry,
  timeline: Timeline,
  repeatDelaySupport: boolean | 'reduced',
  warnings: string[],
): Entry {
  const { spec, resolved } = entry
  if (spec.repeat === undefined && spec.yoyo === undefined && spec.repeatDelay === undefined) return entry

  const { repeat, yoyo, warnings: raised } = resolvePlayback({
    name: resolved.preset.name,
    renderer: resolved.primitive.renderer,
    cloak: resolved.preset.cloak,
    timeline,
    repeat: spec.repeat,
    yoyo: spec.yoyo,
    repeatable: resolved.primitive.repeatable === true,
  })
  warnings.push(...raised)
  if (!spec.repeatDelay) return { ...entry, spec: { ...spec, repeat, yoyo } }
  const gap = resolveRepeatGap({
    name: spec.name,
    repeat,
    repeatDelay: spec.repeatDelay,
    timeline,
    keyframeTrack: resolved.primitive.renderer === 'css-keyframes' && entry.variant?.keyframes?.length !== 0,
    support: repeatDelaySupport,
  })
  warnings.push(...gap.warnings)
  const { repeatDelay } = gap
  return { ...entry, spec: { ...spec, repeat, yoyo, repeatDelay } }
}

/**
 * When one entry holds the channels it claims.
 *
 * Three sources, in a fixed order, and the order is the whole design:
 *
 * 1. **An authored `repeat:infinite` wins outright.** `repeat` is per effect segment, so
 *    `data-kui="fade-up repeat:infinite"` turns a finite entrance into an unbounded loop at
 *    authoring time — the preset's own declaration is describing a name, not this segment. A loop
 *    never yields its channel back, which is exactly what `idle` means, so the promotion happens
 *    here rather than leaving the detector to reason about a preset that no longer describes what
 *    will run. Read *after* `refusePlayback` has had its say (see `compileTargets`'s ordering), so
 *    a `repeat:infinite` the renderer or timeline refused does not promote anything.
 * 2. **The preset's own declaration**, which is the source of truth — see {@link EffectPhase}.
 * 3. **One derived signal, and only one.** `transitions` means the preset's motion is a CSS state
 *    rule easing between two normal declarations, which is `state` by construction — a transition
 *    has no clock of its own and emits no animation track, so it cannot be an entrance or a loop.
 *    That saves the seventeen presets carrying it from needing a declaration at all.
 *
 * `cloak` is deliberately **not** a second signal, and that was measured rather than assumed. It
 * looks like a perfect proxy — it means "begins from a state the visitor must not see", every
 * entrance in the catalog carries it and no exit does — but the exemption is not really about
 * *starting* hidden, it is about *ending* released: an entrance may hand its channel back only
 * because its keyframes name no endpoint, so CSS resolves the missing one against the underlying
 * value. Fifteen of the catalog's `cloak: true` entrances (ninety-six presets carry the flag in all,
 * counted from the registry) close their block anyway (`wipe-up`,
 * `blur-up`, `slat-assemble` and the rest), and eleven of those share a channel with a preset the
 * derivation calls `state`. Deriving from `cloak` would have composed those eleven into a fill that
 * pins the property and a hover that silently does nothing — a loud drop traded for a quiet clobber,
 * which is the one trade this whole change exists to avoid. So an entrance says so itself.
 *
 * `undefined` is the honest fourth answer and not a default: an unphased claim collides with
 * everything, which is how every claim behaved before phases existed.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function phaseOf(entry: Entry): EffectPhase | undefined {
  const { preset } = entry.resolved
  return derivePhase({
    repeat: entry.spec.repeat,
    declared: preset.phase,
    transitions: !!preset.transitions?.length,
  })
}

/**
 * Whether this entry's tracks could carry `animation-composition: add` without lying about what
 * they animate.
 *
 * Three conditions, and each of them has already cost someone a debugging session somewhere:
 *
 * - **It must render through CSS keyframes.** `animation-composition` is a property of an animation
 *   track. `lift` has none — its motion is a `:hover` normal declaration plus a transition — so
 *   there is nothing on it to make additive.
 * - **It must compile exactly one keyframe block.** A variant naming several (the generic tween)
 *   splits its channels across them and records nowhere which block writes which, so there is no
 *   honest way to mark only the additive half.
 * - **Every channel it claims must be additive.** See `shared/composition/channels.ts`'s `additiveChannels`: one block
 *   writes all of the preset's channels, so rescuing `fade-up`'s `translate` this way would also
 *   add its `opacity` to the underlying 1 and delete the fade.
 *
 * @complexity O(c) time in the entry's channel count; O(1) space.
 * @overallScore 100
 */
function additivelyComposable(entry: Entry): boolean {
  return canBeAdditive({
    renderer: entry.resolved.primitive.renderer,
    variantKeyframes: !!entry.variant?.keyframes,
    channels: channelsFor(entry),
  })
}

/**
 * Decide whether a comma list may compose.
 *
 * An unresolved collision falls back to the first effect and always warns. A registered combo
 * can suggest a single-keyframe declaration that combines the two motions with shared timing.
 *
 * Each segment reaches the detector with three facts about it, not one, because "these two write
 * the same property" is only the first of three questions:
 *
 * - **its channels** — what it writes at all;
 * - **its viewport gate** — two effects that can never be live at the same width cannot collide,
 *   and `fade-up below:md, parallax-y above:md` is the case the gate exists for;
 * - **its {@link phaseOf phase}** — two effects that hold the channel at different times are not
 *   fighting over it. `fade-up, lift` is that case, and it is the one this whole axis was added
 *   for: the compiler used to drop `lift` outright and tell the author their hover had been
 *   removed, for a pair the browser composes correctly on its own.
 *
 * A clash that survives all three gets one last chance at `channels.ts`'s `additiveResolution`
 * before the list is cut down to its first effect.
 *
 * A fourth question runs beside those three and is not asked of the detector at all, because it is
 * not about channels: {@link deliveryClobbers} asks whether one effect's motion can physically
 * survive being composed with another's, whatever either of them writes. It has no rescue — an
 * inline declaration outranking an author rule is a cascade fact, not a blend the browser can be
 * asked to perform — so a clobber refuses the list outright and `additiveResolution` is skipped
 * rather than consulted. Marking a track additive answers "these two both write `translate`"; it
 * has nothing to say about a rule that never becomes active.
 *
 * @returns The entries to compile — the original list, the same list marked additive, or its first effect.
 * @complexity O(e * c) time in effects and their channels; O(c) space.
 * @overallScore 100
 */
function resolveComposition(
  entries: Entry[], registry: Registry, warnings: string[], timeline: Timeline,
): Entry[] {
  if (entries.length <= 1) return entries

  const claims: ChannelClaim[] = entries.map((e) => ({
    name: e.spec.name,
    channels: channelsFor(e),
    gate: e.spec.gate,
    phase: phaseOf(e),
    additive: additivelyComposable(e),
    delivery: e.resolved.preset.delivery,
    // "Writes `animation-name` inline" needs no declaration of its own: `buildPlan` sends exactly
    // the `css-keyframes` entries to `pushTrack`, and `declarations.ts` emits the longhands from
    // the tracks. Only the losing side of a delivery clobber has to say what it is.
    inlineAnimation: e.resolved.primitive.renderer === 'css-keyframes',
  }))
  const shared = timeline === 'time' ? resolveHandoffs(entries, claims) : []
  const conflicts = findConflicts(claims)
  const clobbers = [...deliveryClobbers(claims), ...shared]
  if (conflicts.length === 0 && clobbers.length === 0) return orderHandoffs(entries, claims)

  if (clobbers.length === 0) {
    const additive = additiveResolution(claims, conflicts)
    if (additive) return orderHandoffs(entries.map((e, i) => (additive.has(i) ? { ...e, composite: 'add' } : e)), claims)
  }

  const combo = registry.findCombo(entries.map((e) => e.spec.name))
  const remedy = combo
    ? `Use the "${combo.preset.name}" effect instead.`
    : 'Apply them to nested elements, or register a combined effect.'
  /*
   * Name what was dropped, not just what clashed.
   *
   * The old sentence said two effects both animate a channel and then stopped, which describes the
   * *diagnosis* and hides the *consequence*: everything after the first entry is discarded on the
   * next line, so an author who wrote `fade-up, lift` gets a page with no lift and a message that
   * never uses the word. That is the whole reason this read as "the attribute silently did nothing"
   * rather than "the library removed an effect" — the removal was the one fact left out.
   */
  warnings.push(refusalWarning(entries.map((e) => e.spec.name), conflicts, clobbers, remedy))
  return [entries[0]!]
}

function resolveHandoffs(entries: Entry[], claims: ChannelClaim[]): string[] {
  const candidates: HandoffClaim[] = entries.map((entry, i) => ({
    entry,
    claim: claims[i]!,
    window: { step: entry.step!, member: memberFor(entry), stagger: entry.trackCascadeStep },
  }))
  const shared: string[] = []
  candidates.forEach((second, i) => {
    const { claim } = second
    if (!claim.inlineAnimation) return
    for (let j = 0; j < i; j++) {
      const first = candidates[j]!
      const other = first.claim
      if (!other.inlineAnimation || !claimsOverlap(other, claim)) continue
      if (!other.channels.some((channel) => claim.channels.includes(channel))) continue
      const diagnosis = recordHandoff(first, second)
      if (diagnosis) shared.push(diagnosis)
    }
  })
  return shared
}

interface HandoffClaim {
  entry: Entry
  claim: ChannelClaim
  window: { step: SequenceStep; member: SequenceMember; stagger?: string }
}

function recordHandoff(first: HandoffClaim, second: HandoffClaim): string | undefined {
  const forward = startsAfter(first.window, second.window)
  if (!forward && !startsAfter(second.window, first.window)) return
  const before = forward ? first : second
  const after = forward ? second : first
  after.claim.follows ??= new Set()
  after.claim.follows.add(before.claim)
  const earlier = keyframeInputs(before.entry)
  const later = keyframeInputs(after.entry)
  const clobbered = [...earlier].find(([key, value]) => later.has(key) && later.get(key) !== value)
  if (clobbered) return `"${first.claim.name}" and "${second.claim.name}" have disjoint playback but share the keyframe input ${clobbered[0]}`
  const sharedRuntime = sharedRuntimeSlot(before.entry, after.entry)
  if (sharedRuntime) return `"${first.claim.name}" and "${second.claim.name}" have disjoint playback but share the runtime slot ${sharedRuntime}`
}

/**
 * Runtime slots collide on identity alone: two relative endpoints, even equal deltas, are both
 * written into the one slot before either step plays, so the value check can never see it.
 */
function sharedRuntimeSlot(before: Entry, after: Entry): string | undefined {
  const earlier = new Set(before.variant?.runtimeSlots ?? [])
  return (after.variant?.runtimeSlots ?? []).find((slot) => earlier.has(slot))
}

function keyframeInputs(entry: Entry): Map<string, string> {
  const authored = authoredParams(entry)
  const isTween = entry.spec.name === 'tween' || entry.spec.name === 'tween-from'
  const schema = schemaFor(entry)
  const gatedSlots = entry.variant?.gatedVars ?? {}
  const keys = isTween ? [...new Set([...Object.keys(entry.variant?.schema ?? {}), ...Object.keys(authored)])] : Object.keys(schema)
  return new Map(keys.flatMap((key) => {
    const param = Object.hasOwn(schema, key) ? schema[key] : undefined
    if (!param?.cssProperty) return []
    const fallback = isTween ? '' : param.default
    const slot = gatedSlots[param.cssProperty] ?? param.cssProperty
    return [[slot, authored[key] ?? entry.resolved.preset.params?.[key] ?? fallback]]
  }))
}

/** The `-value` flags a gate reads: whitespace inside its band, invalid outside it. */
function gateFlags(gate: EffectGate): string {
  return (Object.entries(gate) as [GateDirection, NonNullable<EffectGate[GateDirection]>][])
    .map(([direction, bp]) => `var(${gateProperty(direction, bp)}-value)`).join(' ')
}

/** Gate-specific inputs are invalid outside their band, so the static slot picks the live input. */
function bindGatedVars(vars: Record<string, string>, entry: Entry): void {
  if (!entry.variant?.gatedVars || !entry.spec.gate) return
  const flags = gateFlags(entry.spec.gate)
  for (const [source, target] of Object.entries(entry.variant.gatedVars)) {
    const value = vars[source]
    if (value === undefined) continue
    vars[source] = `${flags} ${value}`
    const fallback = vars[target]
    vars[target] = fallback === undefined ? `var(${source})` : `var(${source}, ${fallback})`
  }
}

/**
 * Write one entry's resolved parameters, keeping a value two gated variants both author apart.
 *
 * `data-kui="fade-up distance:20px below:md, fade-up distance:60px above:md"` is two live entries
 * writing one custom property. Written last-wins, the 60px also applies below md, where the second
 * effect is gated off and the first is not. Each gated write instead lands in its own band-suffixed
 * slot and the plain name chains them, the same fallback shape {@link bindGatedVars} builds for a
 * variant's own gate-specific slots: outside a band its `-value` flag is the guaranteed-invalid
 * value, so that slot drops out of the chain and the next one answers. Author order is kept, so
 * when two bands overlap the later declaration still wins, exactly as ordinary CSS would.
 *
 * Only names written by two or more gated entries are split; a lone gated write keeps its plain
 * name, so nothing that already compiled changes shape.
 *
 * @complexity O(p) time in the entry's parameter count; O(p) space for the banded slots.
 * @overallScore 100
 */
function writeEntryVars(
  vars: Record<string, string>,
  entry: Entry,
  resolved: Record<string, string>,
  gatedCounts: Map<string, number>,
): void {
  for (const [name, value] of Object.entries(resolved)) {
    const gate = entry.spec.gate
    if (!gate || gatedCounts.get(name)! < 2) {
      vars[name] = value
      continue
    }
    const slot = `${name}-${gateBand(gate)}`
    vars[slot] = `${gateFlags(gate)} ${value}`
    const fallback = vars[name]
    vars[name] = fallback === undefined ? `var(${slot})` : `var(${slot}, ${fallback})`
  }
}

/** How many gated entries author each parameter name. */
function countGatedWrites(resolvedVars: Map<Entry, Record<string, string>>): Map<string, number> {
  const counts = new Map<string, number>()
  for (const [entry, resolved] of resolvedVars) {
    if (!entry.spec.gate) continue
    for (const name of Object.keys(resolved)) counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return counts
}

function orderHandoffs(entries: Entry[], claims: ChannelClaim[]): Entry[] {
  const remaining = new Map(claims.map((claim, i) => [claim, entries[i]!] as const))
  const earlier = new Set(claims.flatMap((claim) => [...(claim.follows ?? [])]))
  if (earlier.size === 0) return entries
  const ordered: Entry[] = []
  for (const claim of claims) append(claim)
  return ordered

  function append(claim: ChannelClaim): void {
    const entry = remaining.get(claim)
    if (!entry) return
    remaining.delete(claim)
    const handoffChannels = new Set<Channel>()
    for (const previous of claim.follows ?? []) {
      append(previous)
      for (const channel of previous.channels) if (claim.channels.includes(channel)) handoffChannels.add(channel)
    }
    ordered.push({ ...entry, handoffChannels, handoffPredecessor: earlier.has(claim) })
  }
}

/**
 * Build the plan for an already-validated set of entries.
 *
 * @complexity O(e * p) time in effects and parameters; O(e) space.
 * @overallScore 100
 */
function buildPlan(
  entries: Entry[],
  timeline: Timeline,
  unknown: string[],
  warnings: string[],
): CompiledPlan {
  const plan = emptyPlan(unknown, warnings)
  const tracks: AnimationTracks = emptyTracks()
  const channels = new Set<Channel>()
  // One comma-separated `transition:` segment per declared `TransitionSegment`, in authoring
  // order — the same parallel-list shape `tracks` builds for `animation`, and for the same reason:
  // a bare `transition:` on two separate rules cannot both apply, so composition has to happen
  // here instead. `transitionOwners` is who most recently claimed a given property, purely to name
  // both presets in the duplicate-property warning below; it carries no other weight; a browser
  // that is handed the same property twice in one shorthand already resolves it last-wins.
  const transitionSegments: string[] = []
  const transitionOwners = new Map<string, string>()
  // Accumulated outside `plan` so `undefined` (no effect has contributed yet) stays distinct from
  // `[]` (the composed effects genuinely share nothing) — see `intersect`.
  let activations: NamedActivation[] | undefined
  let timelines: Timeline[] | undefined
  // Resolved up front rather than inline: whether a parameter needs a per-band slot depends on
  // every entry that authors it, and that is only knowable after the whole list is read.
  const resolvedVars = new Map(entries.map((entry) => [
    entry,
    resolveParams(authoredParams(entry), schemaFor(entry), (message) => warnings.push(message)),
  ] as const))
  const gatedCounts = countGatedWrites(resolvedVars)

  for (const entry of entries) {
    const { preset, primitive } = entry.resolved
    // Resolved once for the *whole authored comma list*, before `compileTargets` ever partitions
    // or composes it — see that function's own comment for why. `entry.step` is always present by
    // the time an entry reaches here: every caller of `buildPlan` sequences first.
    const step = entry.step!
    plan.fxNames.push(preset.name)
    // See `entryPolicy`: an authored infinite repeat counts as `disable`, never `shorten`.
    plan.reducedMotion = strictestPolicy(plan.reducedMotion, entryPolicy(entry))
    // `defaultActivation` is deliberately absent from this loop. It is the one element-scoped fact
    // that cannot be folded per group and then merged — see `resolveDefaultActivation`, which
    // decides it once over every group's composed entries, and `mergeHostFacts`, which writes the
    // answer onto every plan including this one.
    activations = intersect(activations, primitive.supportedActivations)
    plan.activationClaims.push({
      supported: primitive.supportedActivations,
      entrance: phaseOf(entry) === 'entrance',
    })
    timelines = intersect(timelines, primitive.supportedTimelines)
    for (const channel of channelsFor(entry)) channels.add(channel)
    warnUnsupportedTimeline(preset.name, primitive.supportedTimelines, timeline, warnings)

    // Only the author's own overrides go inline. Preset defaults are emitted as cascade rules by
    // `scripts/generate-preset-css.mjs`; writing them to element.style made them unoverridable by
    // any consumer stylesheet, which contradicts the library's whole cascade promise.
    writeEntryVars(plan.vars, entry, resolvedVars.get(entry)!, gatedCounts)
    bindGatedVars(plan.vars, entry)

    if (primitive.renderer === 'css-keyframes') pushTrack(tracks, entry, step)
    if (primitive.renderer !== 'css-keyframes' || entry.variant?.prepare) plan.jsEffects.push(positioned(entry, step))
    pushTransitions(transitionSegments, transitionOwners, entry, warnings)
  }

  Object.assign(plan.declarations, declarationsFor(tracks, timeline))
  plan.keyframeNames = tracks.keyframes
  if (entries.some(({ variant }) => variant?.keyframePerfClasses)) plan.keyframePerfClasses = tracks.perfClasses
  if (tracks.repeatDelays) plan.repeatDelays = tracks.repeatDelays
  if (transitionSegments.length > 0) plan.transition = transitionSegments.join(', ')
  // `activations`/`timelines` start `undefined` only until the loop's first iteration; `compile`
  // already returns `emptyPlan` before `buildPlan` is ever called with zero entries, so the loop
  // above always runs at least once and both are real arrays (possibly empty) by here.
  plan.supportedActivations = activations!
  plan.supportedTimelines = timelines!
  plan.channels = [...channels]
  return plan
}

/**
 * Describe one entry to the sequencer.
 *
 * The sequencer is deliberately given a flat description rather than the `Entry` itself: it does
 * arithmetic on times and has no business reaching into a registry, and a structural input is what
 * lets its whole grammar be tested without building a catalog.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function memberFor(entry: Entry): SequenceMember {
  const { spec, resolved } = entry
  const { preset, primitive } = resolved
  const authored = authoredParams(entry)
  return {
    name: preset.name,
    primitiveId: primitive.id,
    at: spec.at,
    delay: spec.delay,
    duration: spec.duration,
    cascadeDelay: cascadeValue(authored, preset, primitive.parameters, 'delay'),
    cascadeDuration: cascadeValue(authored, preset, primitive.parameters, 'duration'),
    repeat: memberRepeat(spec.repeat, primitive.renderer === 'css-keyframes', preset.phase === 'idle'),
    repeatDelay: spec.repeatDelay,
    // A `css-keyframes` segment is always positionable — it compiles to an `animation-delay` and
    // the browser honours it. A JavaScript-rendered one is positionable only if it declares the
    // parameter, which is the single compile-time signal that it reads a delay at all.
    positionable: isPositionable(
      primitive.renderer === 'css-keyframes',
      Object.hasOwn(primitive.parameters, 'delay'),
    ),
  }
}

/**
 * What a timing custom property is expected to resolve to, following the same precedence
 * `scripts/generate-preset-css.mjs` writes it with: the author's named key, then the preset's own
 * override, then the primitive's declared default.
 *
 * The generated stylesheet is built from these very values, which is what makes the sequencer's
 * numeric mirror agree with its symbolic half for everything the library ships.
 *
 * The first *readable* candidate rather than simply the first, because that is what the cascade
 * itself does: `resolveParams` drops a value the validator rejected, so `duration:banana` never
 * reaches `--kui-reveal-duration` and CSS lands on the preset default. Taking the authored string
 * regardless would leave the two halves of a sequence built from different durations — the symbolic
 * one positioned off the preset default, the numeric one off nothing at all.
 *
 * @complexity O(1) time and space — three candidates, each a short-string time match.
 * @overallScore 100
 */
function cascadeValue(
  authored: Record<string, string>,
  preset: Preset,
  schema: ParameterSchema,
  name: 'delay' | 'duration',
): string | undefined {
  return cascadeTime([authored[name], preset.params?.[name], schema[name]?.default])
}

/**
 * Carry a resolved `at:` position onto a JS-rendered entry.
 *
 * Unconditional once the step is sequenced: `SequenceStep.delayMs` is always a real number, because
 * the sequencer refuses a duration it cannot read at the point it would have been added rather than
 * threading an unknown down the chain. There is deliberately no "could not resolve" branch here —
 * it would be unreachable code pretending to be caution.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function positioned(entry: Entry, step: SequenceStep): Entry {
  if (!step.sequenced) return entry
  return { ...entry, sequencedDelayMs: step.delayMs }
}

function warnUnsupportedTimeline(
  name: string,
  supported: Timeline[],
  timeline: Timeline,
  warnings: string[],
): void {
  if (supported.includes(timeline)) return
  warnings.push(
    `"${name}" does not support timeline "${timeline}" (supports: ${supported.join(', ')})`,
  )
}
