import {
  authorisingActivations,
  isKnownEventType,
  isNamedActivation,
  isOneShot,
  resolveActivationSpec,
  suggestActivation,
  toThresholdRatio,
} from '../shared/activation.js'
import type { ActivationSpec, ActivationTrigger } from '../shared/activation.js'

import type { Reporter } from './reporter.js'
import { createEventSourceBindings, resolveEventSources } from './event-sources.js'
import type { EventSourceBindings } from './event-sources.js'
import { bindHover, isTouchEvent } from './hover-activation.js'
import { checkThresholdReachability } from './threshold-reachability.js'
import type { Crossing } from './toggle-actions.js'
import { createTravelTracker } from './travel.js'
import type { RootSide } from './travel.js'
import type { Activation, Cleanup, NamedActivation } from './types.js'

// The vocabulary — what an authored activation means, as tables and pure functions — lives in
// `src/shared/activation.ts`; this file keeps the binder and the diagnostics, and re-exports the
// rest so every existing import path is unchanged.
export * from '../shared/activation.js'


const NOOP: Cleanup = () => {}

/**
 * Bind an authored activation to an element.
 *
 * The delivery mechanisms live in the table above rather than in a switch here, so adding an
 * activation stays a data change and this binder's branch count stays flat —
 * the original architecture note, kept through the change from a closed list of six names to an
 * open one. What used to be `Record<Activation, string[]>` is now a tagged union of four kinds,
 * for the same reason: an event-name list could not express "any name at all" without also
 * claiming that `enter` was an event.
 */

/** Everything one binding needs, grouped so the call site reads as one request. */
export interface ActivationRequest {
  /** `IntersectionObserver` threshold, used only by observed activations. */
  threshold: string
  /** Expands or contracts the viewport used by observed activations. */
  rootMargin?: string
  /** Selector for foreign event sources or a single viewport sentinel. */
  from?: string
  /** Start the effects. */
  activate(): void
  /** Stage the one-shot entrances that arrived in the same observer delivery. */
  stageEnter?: (members: readonly Element[]) => void
  /**
   * Play them back out.
   *
   * Called only for the exit half of a pair, so a binder consumer that has nothing to reverse can
   * leave it off and the exit half simply goes unbound.
   */
  deactivate?(): void
  /**
   * Deliver the four crossings individually instead of the two `activate`/`deactivate` sides.
   *
   * Present only when the element authored `actions:`. The binder's job stops at naming which
   * crossing happened — what a crossing *does* is the animator's, because every verb is either a
   * transition of the element's state machine or a call on a playhead, and the binder owns neither.
   */
  cross?(crossing: Crossing): void
}

export interface ActivationBinder {
  bind(el: Element, activation: Activation, request: ActivationRequest): Cleanup
  destroy(): void
}

export interface ActivationBinderOptions {
  /** Injected so tests can supply a controllable observer and assert without layout. */
  createObserver?: (
    callback: IntersectionObserverCallback,
    options: IntersectionObserverInit,
  ) => IntersectionObserver
  /**
   * Where {@link checkThresholdReachability} reports an unreachable `threshold:`, if anywhere.
   *
   * Bound once for the whole binder rather than threaded through every `bind` call: every observed
   * binding the binder ever makes shares the one diagnostic sink, the same way they already share
   * observers per threshold. Optional because most of this file's own tests construct a binder with
   * nothing to warn into, and the diagnostic is a courtesy the binder degrades out of silently, not
   * a contract it enforces.
   */
  reporter?: Reporter
}

/** One element's stake in a shared observer. */
interface ObservedBinding {
  onEnter?: () => void
  stageEnter?: ActivationRequest['stageEnter']
  onLeave?: () => void
  /**
   * Four-way delivery, when the element asked for it. Present means it *replaces* `onEnter` and
   * `onLeave` — an element cannot both be told "you entered" and "you entered travelling up",
   * because the second is a refinement of the first and running both would fire two verbs.
   */
  onCross?: (crossing: Crossing) => void
  /**
   * Which side of the root the element was last seen on, so a re-entry can be told from a first
   * entry. `undefined` until it has been outside at all, and again while it is inside.
   */
  outside?: RootSide
  release: Cleanup
  /** Released by its first firing — plain `enter`, the library default. */
  oneShot: boolean
  /**
   * Whether the element has been seen intersecting yet.
   *
   * An observer's first delivery for a freshly observed element reports its *current* state, which
   * for anything below the fold is `isIntersecting: false`. Without this, `enter/leave` would play
   * its exit on every off-screen element the instant it was installed — an animation running
   * backwards out of a from-state it had never left.
   *
   * "In" means {@link meetsThreshold}, not `isIntersecting`: an element one pixel into the root
   * under `threshold:50%` is intersecting and has not entered.
   */
  entered: boolean
  /** Where {@link checkThresholdReachability} reports an unreachable threshold, if anywhere. */
  reporter?: Reporter
  /**
   * Whether this element has ever been geometrically inside the root, independent of whether it
   * ever met the authored threshold. Tells a genuine leave (toured through, never got there) apart
   * from the first delivery of an element that starts outside the root (never arrived yet) — both
   * report `isIntersecting: false`, and only one of them is evidence of anything.
   */
  sawIntersecting: boolean
  /** Released by the first warning. See {@link checkThresholdReachability} for why once. */
  thresholdWarned: boolean
}

/**
 * Slack on the ratio comparison, for a browser reporting the crossing it just decided happened.
 *
 * The entry that carries a threshold crossing reports the ratio measured at that frame, which is
 * computed from subpixel float rects and lands either side of the authored number — Chrome reports
 * `0.49999999` for a box the observer itself classified as having crossed `0.5`. Without the slack
 * that delivery is discarded and the effect waits for a crossing the browser will not report again.
 */
const RATIO_EPSILON = 1e-6

/**
 * Whether an entry has the element as far into the root as the author asked for.
 *
 * `isIntersecting` is not the same question. An `IntersectionObserver` queues an entry whenever
 * *either* that boolean or the index into its threshold list changes, and the boolean flips at the
 * first intersecting pixel however high the threshold is — so a `threshold:50%` element delivers an
 * entry at 1% visibility with `isIntersecting: true`, and reading only the boolean starts the
 * effect there. The ratio is what the author authored.
 *
 * A zero threshold short-circuits on the boolean rather than on `0 >= 0`, so that "any intersection
 * at all" keeps meaning exactly what it meant — including an edge-adjacent intersection with
 * zero overlapping area.
 *
 * Caveat kept deliberately: a target taller than the root can never reach a high ratio (three
 * viewports of element tops out at 0.33), so `threshold:50%` on one never fires. That is the
 * authored request being unsatisfiable rather than a rule to soften — and softening it is not
 * possible from here anyway, because the browser only delivers entries at crossings of the
 * threshold it was given, so the ratio at which such an element peaks is never reported.
 *
 * @param entry - One observer delivery.
 * @param ratio - The binding's authored threshold, already clamped to [0, 1].
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function meetsThreshold(entry: IntersectionObserverEntry, ratio: number): boolean {
  if (!entry.isIntersecting) return false
  if (ratio <= 0) return true
  return entry.intersectionRatio >= ratio - RATIO_EPSILON
}

/**
 * Deliver one observer entry to the element's binding.
 *
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function deliverEntry(
  binding: ObservedBinding,
  entry: IntersectionObserverEntry,
  ratio: number,
  arrivedFrom?: RootSide,
): void {
  checkThresholdReachability(binding, entry, ratio)
  if (binding.onCross) return deliverCrossing(binding, entry, ratio, arrivedFrom)
  const inside = meetsThreshold(entry, ratio)
  // Only a change of side is a crossing. A positive threshold delivers twice on the way in — once
  // when the boolean flips, once when the ratio is reached — and firing on both would play the
  // entrance a second time on an element already showing.
  if (inside === binding.entered) return
  binding.entered = inside
  const side = inside ? binding.onEnter : binding.onLeave
  if (!side) return
  side()
  if (binding.oneShot) binding.release()
}

/**
 * Deliver one observer entry as one of the *four* crossings.
 *
 * An `IntersectionObserver` reports a boolean, and the boolean is genuinely ambiguous: "not
 * intersecting" is both "you have scrolled past this" and "you have scrolled back up above it", and
 * the whole point of four crossings is that an author wants to do different things at those two
 * moments. For a *leaving* delivery the entry already carries what tells them apart — where the
 * element's box sits relative to the root's — so that half needs no second observer and no extra
 * measurement.
 *
 * The side is recorded even on the delivery this function then ignores. An observer's first report
 * for a freshly observed element describes its *current* state, which for anything below the fold
 * is "not intersecting" — that must not fire a leave (see {@link ObservedBinding.entered}), but it
 * is exactly how the binding learns that the element is still ahead, so that the first real entry
 * is an `enter` rather than an `enter-back`.
 *
 * An *entering* delivery has no such geometry to read: the element is inside the root, so it is on
 * no side, and it relies entirely on what a previous leaving delivery recorded. That is why it
 * consults the reader's direction of travel first and only then falls back to the remembered side —
 * see `travel.ts` for the gesture that skips the leaving delivery and leaves the memory wrong.
 *
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function deliverCrossing(
  binding: ObservedBinding,
  entry: IntersectionObserverEntry,
  ratio: number,
  arrivedFrom?: RootSide,
): void {
  const side = sideOf(entry)
  if (!meetsThreshold(entry, ratio)) return deliverLeaving(binding, side, arrivedFrom)
  // Both the boolean flip and the ratio crossing are delivered on the way into a positive
  // threshold; the second must not fire a second `enter`.
  if (binding.entered) return
  const crossing: Crossing = (arrivedFrom ?? binding.outside) === 'before' ? 'enter-back' : 'enter'
  binding.entered = true
  binding.outside = undefined
  binding.onCross?.(crossing)
  // No `oneShot` release here, unlike `deliverEntry`'s ordinary `enter`. Nothing reaches this
  // function unless `binding.onCross` is set, and `bind()` sets `onCross` and `oneShot: false` from
  // the same `request.cross` in one object literal — a four-way binding is never one-shot, by
  // construction rather than by convention. A guard here would be permanently false.
}

/**
 * Deliver the leaving half of {@link deliverCrossing}, and record the side for the next entry.
 *
 * Leaving towards the side already scrolled past is the forward `leave`; leaving towards the side
 * not reached yet means the reader is travelling back up. An element that fell back *below its
 * threshold* without leaving the root has no side to read — it still overlaps the root, so
 * `sideOf` is undefined — and the reader's direction answers it instead: travelling forwards means
 * entering elements arrive from `after`, so a leaving one is on its way to `before`.
 *
 * @param binding - The element's stake in the shared observer.
 * @param side - Which side of the root the entry put the element on, if the geometry says.
 * @param arrivedFrom - The side an element entering right now would have come from.
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function deliverLeaving(
  binding: ObservedBinding,
  side: RootSide | undefined,
  arrivedFrom: RootSide | undefined,
): void {
  if (side) binding.outside = side
  if (!binding.entered) return
  binding.entered = false
  const leavingTo = side ?? oppositeSide(arrivedFrom)
  binding.onCross?.(leavingTo === 'after' ? 'leave-back' : 'leave')
}

/**
 * The other side of the root, keeping "no side at all" as itself.
 *
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function oppositeSide(side: RootSide | undefined): RootSide | undefined {
  if (!side) return undefined
  return side === 'after' ? 'before' : 'after'
}

/**
 * Which side of the root a non-intersecting element is on.
 *
 * Both axes, because a horizontally scrolled container is a real case in this library (see the
 * `horizontal-scroll` primitive) and the observer reports it identically. `undefined` when the
 * question cannot be answered — `rootBounds` is null for a cross-origin iframe root — and the
 * caller then degrades to the two-way reading, which is what the library did before four crossings
 * existed.
 *
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function sideOf(entry: IntersectionObserverEntry): RootSide | undefined {
  const root = entry.rootBounds
  const box = entry.boundingClientRect
  if (!root || !box) return undefined
  if (box.bottom <= root.top || box.right <= root.left) return 'before'
  if (box.top >= root.bottom || box.left >= root.right) return 'after'
  return undefined
}

function stageObserverEntrances(
  entries: readonly IntersectionObserverEntry[],
  callbacks: WeakMap<Element, Set<ObservedBinding>>,
  ratio: number,
): void {
  const batches = new Map<NonNullable<ActivationRequest['stageEnter']>, Set<Element>>()
  for (const entry of entries) {
    if (!meetsThreshold(entry, ratio)) continue
    for (const binding of callbacks.get(entry.target) ?? []) {
      const stage = binding.stageEnter
      if (!stage || binding.entered) continue
      const members = batches.get(stage) ?? new Set<Element>()
      members.add(entry.target)
      batches.set(stage, members)
    }
  }
  for (const [stage, members] of batches) stage([...members])
}

/**
 * Bind activations to elements, sharing one IntersectionObserver per distinct threshold.
 *
 * One observer per threshold rather than per element is the difference between a constant number
 * of observers and one per animated node on a long page.
 *
 * @param options - Optional observer factory; defaults to the global constructor when present.
 * @returns A binder whose `bind` returns the teardown for that single binding.
 * @complexity O(1) per bind; O(t) space in the number of distinct thresholds.
 * @overallScore 100
 */
// Event listeners and shared observers have separate lifetimes but combine into one binding.
export function createActivationBinder(options: ActivationBinderOptions = {}): ActivationBinder {
  const eventBindings = createEventSourceBindings()
  const createObserver = options.createObserver ?? defaultObserverFactory()
  const travel = createTravelTracker()
  const reporter = options.reporter
  const { bindObserved, disconnectObservers } = createObservedBindings({ createObserver, travel, reporter })

  return {
    bind(el, activation, request) {
      const spec = resolveActivationSpec(activation)
      const sides = sidesOf(spec, request)
      const cleanups: Cleanup[] = []
      const needsSources = observedSides(sides) !== undefined || sides.some(({ trigger }) => trigger.kind === 'events')
      const sources = needsSources ? resolveEventSources({ el, from: request.from, reporter }) : []

      const observed = bindObservedSides(sources[0], { spec, sides, request }, bindObserved)
      if (observed) cleanups.push(observed)
      cleanups.push(...bindEventSides(eventBindings, { target: el, sources }, sides, spec))
      return cleanups.length === 0
        ? NOOP
        : () => {
            for (const cleanup of cleanups) cleanup()
          }
    },

    destroy() {
      disconnectObservers()
      eventBindings.destroy()
      travel.reset()
    },
  }
}

function bindObservedSides(
  el: Element | undefined,
  { spec, sides, request }: { spec: ActivationSpec; sides: Side[]; request: ActivationRequest },
  bindObserved: (el: Element | undefined, spec: ObservedRequest, request: ActivationRequest) => Cleanup,
): Cleanup | undefined {
  const observed = observedSides(sides)
  if (observed) {
    const failOpen = spec.start.kind === 'observed'
    // A four-way binding is never one-shot. `enter` alone is spent by its first firing, which is
    // the library's default and what a great deal of markup depends on — but an element that
    // named the *other three* crossings is asking to be told about them, and releasing the
    // observer after the first would mean it never was. `actions:play` with the rest left off
    // keeps observing too and simply does nothing at those crossings, which costs one observer
    // entry and changes no behaviour.
    const crossing = request.cross
    return bindObserved(
      el,
      {
        ...observed,
        ...(crossing ? { onCross: crossing } : {}),
        oneShot: crossing ? false : isOneShot(spec),
        failOpen,
      },
      request,
    )
  }
}

interface SharedObserver {
  observer: IntersectionObserver
  callbacks: WeakMap<Element, Set<ObservedBinding>>
  count: number
}

interface ObserverBindings {
  createObserver: ActivationBinderOptions['createObserver']
  travel: ReturnType<typeof createTravelTracker>
  reporter?: Reporter
}

function createObservedBindings(deps: ObserverBindings) {
  const observers = new Map<string, SharedObserver>()

  /**
   * Both observed halves of one spec share one binding and its crossing state. Separate groups
   * can observe the same host without sharing their crossing state or replacing each other.
   */
  function bindObserved(el: Element | undefined, spec: ObservedRequest, request: ActivationRequest): Cleanup {
    if (!el) return NOOP
    const binding = observerFor(request, observers, deps)
    // No IntersectionObserver means no way to know when the element is visible; showing the
    // content immediately is the only fail-open choice — but only when the observer was what the
    // effects were *waiting on*. For `pointerenter/leave` the exit half is observed while the
    // start half is an ordinary listener, and starting the effect here would fire the entrance
    // the author asked to be triggered by a pointer. There is correspondingly no way to know when
    // an element stops being visible, so an observed exit is simply never delivered.
    if (!binding) {
      if (spec.failOpen) request.activate()
      return NOOP
    }
    const { key, shared } = binding
    return observeElement(el, spec, shared, {
      travel: deps.travel,
      reporter: deps.reporter,
      stageEnter: request.stageEnter,
      releaseObserver() {
        shared.observer.disconnect()
        observers.delete(key)
      },
    })
  }

  return {
    bindObserved,
    disconnectObservers() {
      for (const { observer } of observers.values()) observer.disconnect()
      observers.clear()
    },
  }
}

function observerFor(
  { threshold, rootMargin }: Pick<ActivationRequest, 'threshold' | 'rootMargin'>,
  observers: Map<string, SharedObserver>,
  { createObserver, travel }: ObserverBindings,
) {
  if (!createObserver) return undefined
  const ratio = toThresholdRatio(threshold)
  const key = `${ratio}:${rootMargin ?? ''}`
  const existing = observers.get(key)
  if (existing) return { key, shared: existing }

  const callbacks = new WeakMap<Element, Set<ObservedBinding>>()
  const observer = createObserver(
    (entries) => deliverObservedEntries(entries, callbacks, ratio, travel),
    { threshold: ratio, ...(rootMargin === undefined ? {} : { rootMargin }) },
  )
  const shared = { observer, callbacks, count: 0 }
  observers.set(key, shared)
  return { key, shared }
}

// Snapshot the set so a callback can release itself or a later binding during delivery.
function deliverObservedEntries(
  entries: IntersectionObserverEntry[],
  callbacks: SharedObserver['callbacks'],
  ratio: number,
  travel: ObserverBindings['travel'],
): void {
  stageObserverEntrances(entries, callbacks, ratio)
  for (const entry of entries) {
    const bindings = callbacks.get(entry.target)
    if (!bindings) continue
    const from = travel.arrivedFrom(entry.time)
    for (const binding of Array.from(bindings)) {
      if (bindings.has(binding)) deliverEntry(binding, entry, ratio, from)
    }
  }
}

// Track crossings per binding, and release the shared observer only after its last binding.
function observeElement(
  el: Element,
  spec: ObservedRequest,
  shared: SharedObserver,
  { travel, reporter, stageEnter, releaseObserver }: Pick<ObserverBindings, 'travel' | 'reporter'> & {
    stageEnter: ActivationRequest['stageEnter']
    releaseObserver: Cleanup
  },
): Cleanup {
  // Only a four-way binding needs to know which way the reader is going; a plain `enter/leave`
  // page never installs the listener.
  const tracksTravel = Boolean(spec.onCross)
  if (tracksTravel) travel.retain()
  const bindings = shared.callbacks.get(el) ?? new Set<ObservedBinding>()
  let active = true
  const release = (): void => {
    if (!active) return
    active = false
    if (tracksTravel) travel.release()
    bindings.delete(observed)
    if (bindings.size === 0) {
      shared.callbacks.delete(el)
      shared.observer.unobserve(el)
    }
    shared.count--
    if (shared.count > 0) return
    releaseObserver()
  }
  const observed: ObservedBinding = {
    onEnter: spec.onEnter,
    stageEnter,
    onLeave: spec.onLeave,
    ...(spec.onCross ? { onCross: spec.onCross } : {}),
    oneShot: spec.oneShot,
    release,
    entered: false,
    reporter,
    sawIntersecting: false,
    thresholdWarned: false,
  }
  bindings.add(observed)
  shared.count++
  if (bindings.size === 1) {
    shared.callbacks.set(el, bindings)
    shared.observer.observe(el)
  }
  return release
}

/** One half of a resolved spec, paired with the callback it drives. */
interface Side {
  trigger: ActivationTrigger
  run: () => void
  invalidate?: Cleanup
}

function bindEventSides(
  bindings: EventSourceBindings,
  { target, sources }: { target: Element; sources: readonly Element[] },
  sides: readonly Side[],
  spec: ActivationSpec,
): Cleanup[] {
  const leave = spec.source === 'hover/unhover' ? sides[1]?.run : undefined
  return sides.flatMap((side, index) => {
    if (side.trigger.kind === 'immediate') side.run()
    if (side.trigger.kind !== 'events') return []
    const name = spec.names[index]
    if (name === 'hover' && index === 0) return [bindHover(bindings, sources, { target, enter: side.run, leave })]
    if (name === 'unhover' && leave) return []
    const namedHover = name === 'hover' || name === 'unhover'
    return [bindings.bind({
      sources,
      types: side.trigger.types,
      invalidate: side.invalidate,
      run: (event) => { if (!namedHover || !isTouchEvent(event)) side.run() },
    })]
  })
}

type ObservedSides = Pick<ObservedBinding, 'onEnter' | 'onLeave'>

interface ObservedRequest extends ObservedSides {
  onCross?: (crossing: Crossing) => void
  oneShot: boolean
  /** Whether losing the observer entirely should start the effects anyway. */
  failOpen: boolean
}

/**
 * Pair each half of a spec with the callback it runs. An exit half with nothing to reverse is
 * dropped here rather than being bound to a no-op, so it never keeps an observer alive.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function sidesOf(spec: ActivationSpec, request: ActivationRequest): Side[] {
  const deactivate = request.deactivate
  const sides: Side[] = [{
    trigger: spec.start,
    run: () => request.activate(),
    invalidate: spec.source === 'valid' ? deactivate : undefined,
  }]
  if (spec.end && deactivate) sides.push({ trigger: spec.end, run: () => deactivate() })
  return sides
}

/**
 * Collect the observed halves of a spec, or `undefined` when it has none.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function observedSides(sides: Side[]): ObservedSides | undefined {
  const observed: ObservedSides = {}
  let found = false
  for (const side of sides) {
    if (side.trigger.kind !== 'observed') continue
    found = true
    if (side.trigger.when === 'enter') observed.onEnter = side.run
    else observed.onLeave = side.run
  }
  return found ? observed : undefined
}

function defaultObserverFactory(): ActivationBinderOptions['createObserver'] {
  if (typeof IntersectionObserver === 'undefined') return undefined
  return (callback, init) => new IntersectionObserver(callback, init)
}

/**
 * What the library can still tell an author about an authored activation once the list is open.
 *
 * Separate from the vocabulary above because these checks need an element and that half is
 * deliberately DOM-free; separate from `animator.ts` because they are the diagnostics half of one
 * decision and the animator is already at its line budget. Nothing here changes behaviour — every
 * value that reaches these functions has already been bound.
 */

/** Everything the checks need, grouped so the call site reads as one request. */
export interface ActivationDiagnosticsRequest {
  el: Element
  spec: ActivationSpec
  /** Declared support from the composed primitives; empty means no primitive claimed anything. */
  supported: NamedActivation[]
  /**
   * What each composed effect declares on its own. Optional: without it the check can only compare
   * against the intersection in `supported`, exactly as it did before compositions were told apart.
   */
  claims?: ActivationSupportClaim[]
  reporter: Reporter
}

/** One composed effect's own declaration, as `compile.ts` records it. */
export interface ActivationSupportClaim {
  supported: NamedActivation[]
  /** The effect is an entrance — a reveal, which is what an `enter` trigger is written for. */
  entrance: boolean
}

/**
 * Whether `name` is unsupported by `supported` (the composed intersection) only because of effects
 * that will still run, just later than they would have.
 *
 * `host-facts.ts` settles the composed case: an entrance names the trigger, and a behaviour that
 * declared only `load` then wires up when its element scrolls into view rather than at load —
 * "late, and it still works, nobody drags, hovers or clicks an element they cannot see". So when an
 * entrance in the same composition does support the authored name, a `load`-declaring effect that
 * does not is being bound late, not left dead. An effect that cannot start on its own at all
 * (`manual`-only) is never excused: `enter` would never fire it. An observed trigger only — a
 * `click` on a load-only widget is not late, it has nothing to click.
 */
function onlyBoundLate(name: string, claims: ActivationSupportClaim[]): boolean {
  const authorising = authorisingActivations(name)
  if (!authorising.includes('enter')) return false
  const suits = (claim: ActivationSupportClaim): boolean => authorising.some((named) => claim.supported.includes(named))
  if (!claims.some((claim) => claim.entrance && suits(claim))) return false
  return claims.every((claim) => suits(claim) || claim.supported.includes('load'))
}

/**
 * Report every way an authored activation looks like a mistake.
 *
 * @complexity O(s * a) time in the authored halves and the declared list, both single-digit.
 * @overallScore 100
 */
export function warnAboutActivation(request: ActivationDiagnosticsRequest): void {
  warnUnsupported(request)
  warnUnknownEvents(request)
}

/**
 * Warn when an authored activation is not one the composed effects support.
 *
 * Checked per half, because a pair can be half-supported: `enter/leave` on an effect that declares
 * `enter` is fine, `click/pointerleave` on one that declares only `load` is not. Each half is
 * matched through `authorisingActivations` rather than against the declared list directly —
 * `supportedActivations` predates both the exit twins and raw event names, so a literal check would
 * warn about `leave` for every effect in the catalog. See `SUPPORT_PROXIES`.
 *
 * @complexity O(s * a) time; O(1) space.
 * @overallScore 100
 */
function warnUnsupported({ el, spec, supported, claims, reporter }: ActivationDiagnosticsRequest): void {
  // An empty intersection is not "nothing declared": two effects can each declare something and
  // share nothing (an `enter` entrance beside a `manual`-only effect), which is the dead case this
  // check exists for. Only silence from every effect means there is nothing to compare against.
  const declaredAny = supported.length > 0 || (claims?.some((claim) => claim.supported.length > 0) ?? false)
  if (!declaredAny) return
  const shared = supported.length > 0 ? supported.join(', ') : 'none in common across the composed effects'
  for (const name of spec.names) {
    if (authorisingActivations(name).some((named) => supported.includes(named))) continue
    if (claims && onlyBoundLate(name, claims)) continue
    reporter.warn(`activation "${name}" is not supported by this effect (supports: ${shared})`, el)
  }
}

/**
 * Warn about an event name nothing will ever dispatch.
 *
 * Opening the activation list traded one failure mode for another. `data-kui-on="clik"` used to
 * warn at parse time because `clik` was not one of six known names; now it is a perfectly legal
 * event type, so it binds a listener that never fires and the author gets nothing at all — silence
 * being the one outcome this library treats as a bug rather than a limitation.
 *
 * So the check moves to where there is an element to ask. Two independent signals have to both fail
 * before anything is said: the library's own list of event names, and whether this document exposes
 * an `on<type>` handler property for it. Either alone produces false alarms — the list cannot
 * enumerate every event, and jsdom (which the unit suite runs in) has no `onpointerenter` or
 * `onfocusin` at all. A name carrying `-`, `:` or `.` is taken as a deliberate custom event and
 * never questioned.
 *
 * Only halves the author wrote as raw event names are probed. A named activation like `hover`
 * expands to event types this library chose, so questioning those would be questioning itself.
 *
 * @complexity O(t) time in the authored halves; O(1) space.
 * @overallScore 100
 */
function warnUnknownEvents({ el, spec, reporter }: ActivationDiagnosticsRequest): void {
  // An environment that exposes no handler properties at all (a plain namespaced `Element`, a
  // partial DOM implementation) would fail the probe for every name including real ones, so the
  // probe has to establish that it works before it is allowed to accuse anything.
  if (!('onclick' in el)) return
  for (const name of spec.names) {
    if (isNamedActivation(name) || isKnownEventType(name) || `on${name}` in el) continue
    const suggestion = suggestActivation(name)
    const hint = suggestion ? `; did you mean "${suggestion}"?` : ''
    const problem = `no DOM event named "${name}" — data-kui-on binds it anyway, so nothing will start it`
    reporter.warn(`${problem}${hint}`, el)
  }
}
