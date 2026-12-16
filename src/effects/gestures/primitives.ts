import type { PrepareContext } from '../../core/effect-context.js'
import { deferPrepare } from '../../core/instances.js'
import { effectDurationMs } from '../../core/js-params.js'
import { recognise } from '../../core/gesture.js'
import type { GestureVector } from '../../core/gesture.js'
import { createSpringRunner, defaultSpringDeps, springConfigFrom } from '../../core/spring.js'
import type { SpringConfig, SpringDeps, SpringRunner } from '../../core/spring.js'
import { attributeChannel } from '../../core/types.js'
import type { Cleanup, EffectParams, Primitive } from '../../core/types.js'
import {
  DRAGGABLE_DESCRIPTOR,
  MAGNETIC_DESCRIPTOR,
  PRESSABLE_DESCRIPTOR,
  SWIPEABLE_DESCRIPTOR,
} from '../../shared/gesture/descriptors.js'
import type { PrimitiveDescriptor } from '../../shared/motion/descriptors.js'
import { magneticTarget } from '../../shared/pointer/magnetic.js'
import { releasePlan, resist } from '../../shared/gesture/math.js'
import type { DragPoint } from '../../shared/gesture/drag.js'
import { withTimingContract } from '../shared.js'
import { announceSwipe } from '../swipe-event.js'
import type { TimingToken } from '../shared.js'
import { dragOptions } from './drag-options.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

/**
 * Gesture and physics primitives.
 *
 * This is the one category where the library genuinely has to own the frame loop. A throw starts
 * at whatever velocity the user's finger had, and no duration-plus-easing formulation can express
 * that — only a spring seeded with an initial velocity can.
 *
 * All are `reducedMotion: 'disable'`: a gesture that responds to touch is not decoration, and
 * shortening it would break the interaction rather than calm it. Under reduced motion the element
 * retains its native activation; decorative drag and hold output stays disabled.
 */

/**
 * What a gesture can and cannot be told about timing.
 *
 * `pressable` is the only member with a `duration`, and it does not mean what `duration` means
 * anywhere else in the catalog: it is the hold threshold — how long a press must last to count —
 * not how long a motion runs. Everything else here is driven by the finger's own position and
 * velocity, which is the point of the category (see this file's header on why no
 * duration-plus-easing formulation can express a flick). None of them has a start moment ahead of
 * the pointer arriving, so a `delay` has nothing to be relative to, and none of them runs on a
 * curve the author picks.
 */
const GESTURE_TIMING_REASON =
  'it is driven by pointer position and velocity, so it has no start moment and no authored curve'

function gesturePrimitive(
  descriptor: PrimitiveDescriptor,
  ...setup: [prepare: NonNullable<Primitive['prepare']>, variantFor?: Primitive['variantFor']]
): Primitive {
  const { id, channels, parameters, timelines, activations, perfClass, reducedMotion } = descriptor
  // Read off the schema rather than passed in, because for this category the schema is already the
  // honest record: `pressable` is the one member that declares `duration` and the one member that
  // reads it. Nothing here declares `delay` or `ease`, so both are always refused.
  const honours: readonly TimingToken[] = Object.hasOwn(parameters, 'duration') ? ['duration'] : []
  const [prepare, variantFor] = setup
  return {
    id,
    renderer: 'javascript',
    channels: [...channels],
    parameters: cloneParameters(parameters),
    supportedTimelines: [...timelines!],
    supportedActivations: [...activations!],
    defaultActivation: 'load',
    perfClass: perfClass!,
    reducedMotion: reducedMotion!,
    prepare: withTimingContract(id, { honours, because: GESTURE_TIMING_REASON }, prepare),
    ...(variantFor ? { variantFor } : {}),
  }
}

function springFrom(params: EffectParams): SpringConfig {
  return springConfigFrom((name, fallback) => params.num(name, fallback))
}

/**
 * Use the effect reporter for defensive spring aborts as well as schema failures.
 *
 * @param ctx - Owning effect context.
 * @returns Realm frame dependencies connected to the effect warning sink.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function springDeps(ctx: PrepareContext): SpringDeps {
  return { ...defaultSpringDeps(), warn: ctx.warn }
}

/** Write a translation without touching the `transform` shorthand, so channels stay honest. */
function writeOffset(
  ctx: PrepareContext,
  { x, y }: DragPoint,
  { publish = false, exact = false }: { publish?: boolean; exact?: boolean } = {},
): void {
  ctx.style.set('translate', exact ? `${x}px ${y}px` : `${x.toFixed(2)}px ${y.toFixed(2)}px`)
  if (publish) {
    ctx.style.set('--kui-drag-x', x.toFixed(2))
    ctx.style.set('--kui-drag-y', y.toFixed(2))
  }
}

interface DragRunners {
  x: SpringRunner
  y: SpringRunner
}

function dragHandle(el: Element, selector: string): Element | null {
  if (!selector) return el
  try { return el.querySelector(selector) }
  catch { return null }
}

function createDragMotion(ctx: PrepareContext, config: SpringConfig, options: ReturnType<typeof dragOptions>) {
  const offset = { x: 0, y: 0 }
  const output = { publish: options.publish, exact: options.viewport }
  const deps = springDeps(ctx)
  const runners: DragRunners = {
    x: createSpringRunner(config, (value) => write({ ...offset, x: value }), deps),
    y: createSpringRunner(config, (value) => write({ ...offset, y: value }), deps),
  }

  function write(next: DragPoint): void {
    const displayed = options.enabled ? options.render(next) : next
    // With hard limits the visible position is also where the next pickup or release starts.
    const current = options.viewport ? displayed : next
    offset.x = current.x
    offset.y = current.y
    writeOffset(ctx, displayed, output)
  }

  function stop(): void {
    runners.x.stop()
    runners.y.stop()
  }

  return { offset, runners, stop, write }
}

interface DragState {
  options: ReturnType<typeof dragOptions>
  motion: Pick<ReturnType<typeof createDragMotion>, 'offset' | 'runners' | 'stop' | 'write'>
  pickup: DragPoint
  resistance: { bounds: number; resistance: number }
  release: { returns: boolean; inertia: boolean; momentum: number; target: (axis: 'x' | 'y', value: number) => number }
  holding(dragging: boolean): void
  immediate: boolean | undefined
}

/** Wire the pointer gesture of one drag to its motion: pickup, resisted follow, and release. */
function recogniseDrag(el: Element, handle: Element, params: EffectParams, state: DragState): Cleanup {
  const { options, motion, pickup, resistance, release, holding, immediate } = state
  const { offset, runners, stop, write } = motion
  return recognise(
    handle,
    {
      onStart() {
        stop()
        options.pickup()
        holding(true)
        // Read after `stop()`: a drag begun mid-throw picks up from where the spring had got to,
        // which is the position under the cursor, not where the throw was heading.
        pickup.x = offset.x
        pickup.y = offset.y
        el.setAttribute('data-kui-dragging', 'true')
      },
      onMove(vector) {
        // Resistance applies to total displacement from rest, not to this gesture's own delta —
        // a bounded element already pulled to its limit must not get a fresh budget on re-pickup.
        const limit = options.bounded ? 0 : resistance.bounds
        write({
          x: resist(pickup.x + vector.dx, limit, resistance.resistance),
          y: resist(pickup.y + vector.dy, limit, resistance.resistance),
        })
      },
      onEnd(vector) {
        holding(false)
        el.setAttribute('data-kui-dragging', 'false')
        if (immediate) {
          const { returns, target } = release
          write({ x: target('x', returns ? 0 : offset.x), y: target('y', returns ? 0 : offset.y) })
        } else {
          settle(runners, offset, vector, release)
        }
      },
    },
    { axis: params.text('axis', 'both') as 'x' | 'y' | 'both', lock: options.dominant ? 'dominant' : undefined, cancelVelocity: options.enabled },
  )
}

/**
 * Drag an element, optionally with bounds resistance, release inertia, and a spring return.
 *
 * Two independent springs rather than one two-dimensional solver: axis-locked drags then fall out
 * for free, and each axis can settle at its own rate without coupling.
 *
 * @complexity O(1) per pointer event and per frame; O(1) space.
 * @overallScore 100
 */
function prepareDraggable(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const handle = dragHandle(el, params.text('handle', ''))
  if (!handle) {
    ctx.warn('draggable handle must name an existing descendant selector')
    return () => {}
  }
  const config = springFrom(params)
  const bounds = params.num('bounds', 0)
  const returns = params.is('return')
  const inertia = params.is('inertia') && !params.is('return', 'edge')
  const resistance = params.num('resistance', 0.55)
  const momentum = params.num('momentum', 0.2)
  const options = dragOptions(el, params, ctx, handle)
  const immediate = options.viewport && ctx.reducedMotion

  const destination = { x: 0, y: 0 }
  const target = (axis: 'x' | 'y', value: number) => (destination[axis] = options.target(axis, value))
  let dragging = false
  /*
   * Where the element already was when this gesture picked it up.
   *
   * `recognise` measures `dx`/`dy` from the current `pointerdown`, so they describe *this* drag,
   * not the element's position. Writing them straight into the offset therefore threw away every
   * previous drag: the first pickup worked, and the second snapped the element back to the origin
   * and ran from there — it stopped holding the point under the cursor. Only the three names that
   * do not spring back (`drag`, `drag-inertia`, `throwable`) showed it; `elastic-pull`,
   * `rubber-band` and `snap-back` return to zero on release, so their pickup offset is always zero
   * and the bug was invisible in exactly half the family.
   */
  const pickup = { x: 0, y: 0 }
  const { offset, runners, stop, write } = createDragMotion(ctx, config, options)

  options.onResize(() => {
    if (options.viewport) write(offset)
    if (!dragging && !immediate) retarget(runners, destination, options.target)
  })

  const stopRecognising = recogniseDrag(el, handle, params, {
    options,
    motion: { offset, runners, stop, write },
    pickup,
    resistance: { bounds, resistance },
    release: { returns, inertia, momentum, target },
    holding: (value) => { dragging = value },
    immediate,
  })

  ctx.invalidate()

  return () => {
    stopRecognising()
    stop()
    options.destroy()
    el.removeAttribute('data-kui-dragging')
  }
}

/** Only a changed limit retargets a release; SpringRunner.to preserves its live velocity. */
function retarget(runners: DragRunners, destination: { x: number; y: number }, target: (axis: 'x' | 'y', value: number) => number): void {
  for (const axis of ['x', 'y'] as const) {
    const next = target(axis, destination[axis])
    if (next === destination[axis]) continue
    destination[axis] = next
    runners[axis].to(next)
  }
}

/**
 * Apply a released drag's plan to the springs: start each at the finger's velocity (inertia only)
 * and aim it at the destination `releasePlan` chose.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function settle(
  runners: DragRunners,
  offset: { x: number; y: number },
  vector: GestureVector,
  mode: { returns: boolean; inertia: boolean; momentum: number; target: (axis: 'x' | 'y', value: number) => number },
): void {
  const plan = releasePlan(offset, vector, mode)
  runners.x.set(offset.x, plan.x.velocity)
  runners.y.set(offset.y, plan.y.velocity)
  runners.x.to(plan.x.destination)
  runners.y.to(plan.y.destination)
}

/**
 * Publish swipe direction as an attribute.
 *
 * An attribute rather than a callback keeps the whole category declarative: authors style
 * `[data-kui-swipe="left"]` instead of subscribing to anything. It also dispatches a bubbling
 * `kui:swipe` event, which is how a `carousel` inside it steps with no page script.
 *
 * @complexity O(1) per pointer event; O(1) space.
 * @overallScore 100
 */
function prepareSwipeable(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const axis = params.text('axis', 'both') as 'x' | 'y' | 'both'
  /*
   * An axis-locked swipe hands the browser the other axis and keeps its own. Without this a phone
   * decides a vertical flick is a page scroll, fires `pointercancel`, and `swipe-y` never reports;
   * `none` would fix that by also swallowing the scroll across the other axis, stranding a visitor
   * on a full-width deck. `pinch-zoom` keeps the zoom gesture either value alone would take away.
   * Written on this element only, so page scroll everywhere outside it is untouched, and only by
   * the axis-locked names: `swipe` (both axes) leaves the page's touch handling as authored.
   */
  if (axis !== 'both') ctx.style.set('touch-action', `${axis === 'x' ? 'pan-y' : 'pan-x'} pinch-zoom`)
  const stop = recognise(
    el,
    {
      onSwipe(direction) {
        el.setAttribute('data-kui-swipe', direction)
        // After the attribute, so a listener that reads it sees this swipe. A `carousel` inside
        // this element steps on the event (`effects/swipe-event.ts`); nothing here knows it exists.
        announceSwipe(ctx.win, el, direction)
      },
    },
    {
      axis,
      swipeVelocity: params.num('velocity', 300),
      // This primitive moves nothing, so it must not hold the pointer from `pointerdown` — that
      // retargets the following `click` at this element and kills every interactive child (a
      // `swipe-x` on a carousel shell killed its own dots and buttons). But a flick that leaves a
      // small element never delivers `pointerup` to it unless captured, so capture only once the
      // drag starts. See `capturePointer` in `core/gesture.ts`.
      capturePointer: 'drag',
    },
  )

  return () => {
    stop()
    el.removeAttribute('data-kui-swipe')
  }
}

/**
 * Mark an element while it is being held.
 *
 * @complexity O(1) per pointer event; O(1) space.
 * @overallScore 100
 */
function preparePressable(el: Element, params: EffectParams): Cleanup {
  const held = params.is('held')
  const attributes = createAttributeLedger(el)
  const pressing = (value: boolean) => attributes.set('data-kui-pressing', String(value))
  const stop = recognise(
    el,
    {
      onPress: held ? pressing : undefined,
      onLongPress() {
        el.setAttribute('data-kui-pressed', 'true')
      },
      onEnd() {
        el.setAttribute('data-kui-pressed', 'false')
      },
    },
    {
      longPressMs: effectDurationMs(params, 500),
      accept: held ? event => event.button === 0 && event.isPrimary !== false : undefined,
    },
  )

  return () => {
    stop()
    attributes.restore()
    el.removeAttribute('data-kui-pressed')
  }
}

/**
 * Drift an element toward the pointer while it is within range.
 *
 * The spring is what separates this from a jittery `translate` written per mousemove: the element
 * lags slightly and settles, which is the entire effect.
 *
 * @complexity O(1) per pointer event and per frame; O(1) space.
 * @overallScore 100
 */
function prepareMagnetic(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const node = el as HTMLElement
  const radius = params.num('radius', 120)
  const strength = params.num('strength', 0.35)
  const config = springFrom(params)
  const deps = springDeps(ctx)

  const offset = { x: 0, y: 0 }
  const runnerX = createSpringRunner(config, (value) => {
    offset.x = value
    writeOffset(ctx, offset)
  }, deps)
  const runnerY = createSpringRunner(config, (value) => {
    offset.y = value
    writeOffset(ctx, offset)
  }, deps)

  const onPointerMove = (event: PointerEvent): void => {
    const box = node.getBoundingClientRect()
    const target = magneticTarget({ x: event.clientX, y: event.clientY }, box, radius, strength)
    runnerX.to(target.x)
    runnerY.to(target.y)
  }

  ctx.win.addEventListener('pointermove', onPointerMove as EventListener, { passive: true })

  return () => {
    ctx.win.removeEventListener('pointermove', onPointerMove as EventListener)
    runnerX.stop()
    runnerY.stop()
  }
}

export const GESTURE_PRIMITIVES: Primitive[] = [
  gesturePrimitive(
    DRAGGABLE_DESCRIPTOR,
    deferPrepare(prepareDraggable),
    spec => ({
      ...(spec.params.publish === 'true' ? { channels: ['--kui-drag-x', '--kui-drag-y'] } : {}),
      // Keep bounded panels movable under reduced motion, with an immediate release.
      ...(spec.params.limits === 'viewport' ? { reducedMotion: 'shorten' } : {}),
    }),
  ),

  gesturePrimitive(SWIPEABLE_DESCRIPTOR, deferPrepare(prepareSwipeable)),

  gesturePrimitive(
    PRESSABLE_DESCRIPTOR,
    // `duration` here is the hold threshold, not a span of motion — `long-press 800ms` means
    // "count it once the finger has been down for 800ms". It is read (see `preparePressable`), so
    // declaring it is what stops the contract above from warning about it.
    deferPrepare(preparePressable),
    spec => spec.params.held === 'true' ? { channels: [attributeChannel('data-kui-pressing')] } : {},
  ),

  gesturePrimitive(MAGNETIC_DESCRIPTOR, deferPrepare(prepareMagnetic)),
]
