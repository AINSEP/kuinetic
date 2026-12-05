import type { PrepareContext } from '../../core/effect-context.js'
import { createJsInstance, deferPrepare } from '../../core/instances.js'
import { departures, interruptedSnapshot, LEAVING } from './departures.js'
import { effectDurationMs } from '../../core/js-params.js'
import { timeScaleOf } from '../../core/time-scale.js'
import { frameScheduler, watchElementSize } from '../../core/element-size.js'
import { createFlipEngine, domMeasure, measureWithin, mutationWatcher, observeLayout, trackFlipRuns } from '../../core/flip.js'
import type { FlipSnapshot } from '../../core/flip.js'
import {
  FLIP_CONTAINER_DESCRIPTOR,
  FLIP_CONTAINER_PARAMETERS,
  flipVariantPlan,
  LAYOUT_TIMING_PARAMETERS,
  rebaseBox,
  sameChain,
  scrollStableBox,
  shuffledOrder,
  sumScroll,
} from '../../shared/layout/flip.js'
import type { Box } from '../../shared/layout/flip.js'
import { FLIP_INDICATOR_DESCRIPTOR, indicatorOrigin, indicatorPlacement, INDICATOR_PARAMETERS } from '../../shared/layout/indicator.js'
import {
  AUTO_HEIGHT_CLOSED_SCHEMA,
  AUTO_HEIGHT_DESCRIPTOR,
  AUTO_HEIGHT_PARAMETERS,
  autoHeightVariantPlan,
  sizeAxisFor,
  sizeEndpoints as sizeBetween,
  sizeFill,
  sizeKeyframes,
} from '../../shared/layout/size.js'
import type { SizeAxis } from '../../shared/layout/size.js'
import { waapiEasingValue } from '../../core/easing.js'
import type { Cleanup, EffectParams, EffectSpec, EffectVariant, ParameterSchema, Primitive } from '../../core/types.js'
import { effectDelayMs, effectEasing } from '../shared.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

/**
 * Layout-transition primitives.
 *
 * All three are FLIP. Reordering, filtering, sorting, grid↔list, and masonry reflow are the same
 * operation — "the children moved" — and none of them are expressible as keyframes, which is why
 * the whole group needs a measure/invert/play engine rather than more CSS.
 *
 * These are `perfClass: 'layout'` and honest about it: FLIP reads geometry by definition. The
 * mitigation is batching every read before any write, which `flip.ts` does.
 */

/*
 * All three of these have a definite start moment even though they default to `on:load`: the
 * children moved, the watched attribute flipped, the indicator's target changed. `'load'` here
 * means "install the observer now", not "play now" — so "hold everything in place for 200ms,
 * then move" is a coherent thing to ask for, and it is what a sequence needs in order to
 * position a FLIP after something else.
 *
 * Spent as the Web Animations `delay` on the invert-to-identity keyframes (`core/flip.ts`) and
 * on the height tween, both with `fill: 'backwards'`, so the wait is spent looking *un-moved*
 * rather than looking finished. Symmetric, unlike the hover family's: a reorder has no
 * "leaving" direction to treat differently.
 */
const timing: ParameterSchema = LAYOUT_TIMING_PARAMETERS

function layoutPrimitive(
  id: string,
  channels: string[],
  parameters: ParameterSchema,
  prepare: Primitive['prepare'],
): Primitive {
  return {
    id,
    renderer: 'javascript',
    channels,
    parameters: cloneParameters({ ...timing, ...parameters }),
    supportedTimelines: ['time'],
    supportedActivations: ['load', 'manual', 'click'],
    defaultActivation: 'load',
    perfClass: 'layout',
    // A layout transition that is merely faster is still a layout transition; under reduced
    // motion the correct behaviour is for elements to appear in place.
    reducedMotion: 'disable',
    prepare,
  }
}

/** A fixed box ends the scroll chain; an absolute box skips intervening static scrollers. */
function scrollChain(node: Element, win: Window): Element[] {
  const chain: Element[] = []
  let at: Element | null = node
  while (at) {
    const { position } = win.getComputedStyle(at)
    if (position === 'fixed') break
    at = (position === 'absolute' ? (at as HTMLElement).offsetParent : null) ?? at.parentElement
    if (at) chain.push(at)
  }
  return chain
}

function scrolled(chain: Element[]): { x: number; y: number } {
  return sumScroll(chain.map((el) => ({ x: el.scrollLeft, y: el.scrollTop })))
}

/** Preserve viewport movement except scrolling, converting old boxes when the scroll chain changes. */
function flipCoordinates(host: Element, win: Window): { measure(el: Element): Box; rebase(before: FlipSnapshot): FlipSnapshot } {
  const inHost = measureWithin(host)
  let chain = scrollChain(host, win)
  const pinned = [host, ...chain].some((node) => win.getComputedStyle(node).position === 'sticky')
  let batch = scrolled(chain)
  return {
    measure(el) {
      if (pinned && el !== host) return inHost(el)
      return scrollStableBox(domMeasure(el), batch, { x: host.scrollLeft, y: host.scrollTop }, el === host)
    },
    rebase(before) {
      const next = scrollChain(host, win)
      const from = sameChain(next, chain) ? null : scrolled(chain)
      chain = next
      batch = scrolled(chain)
      if (!from) return before
      const boxes = new Map<Element, Box>()
      for (const [el, box] of before.boxes) boxes.set(el, rebaseBox(box, from, batch))
      return { boxes }
    },
  }
}

function hostSizeWatcher(el: Element, win: Window): (refresh: () => void) => Cleanup {
  return (refresh) => {
    const size = watchElementSize(win, refresh)
    size.observe(el)
    if (el.parentElement) size.observe(el.parentElement)
    size.observe(win.document.documentElement)
    return size.disconnect
  }
}

/**
 * FLIP a container's children whenever its child list or their visibility changes.
 *
 * @complexity O(n) per mutation batch in the number of children; O(n) space for the snapshot.
 * @overallScore 100
 */
function prepareFlipContainer(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const attribute = params.text('attribute')
  const nested = params.is('nested')
  const { measure, rebase } = flipCoordinates(el, ctx.win)
  const engine = createFlipEngine({ measure, ...(ctx.reducedMotion ? { animate: () => null } : {}) })
  const timing = {
    durationMs: effectDurationMs(params, 400),
    delayMs: effectDelayMs(params),
    easing: waapiEasingValue(effectEasing(params), el, ctx.warn),
  }
  const leave = params.is('leave', 'fade') && !nested ? departures(el as HTMLElement, ctx, timing) : undefined
  leave?.update()
  const stop = observeLayout(
    el,
    engine,
    {
      ...timing,
      scale: params.is('scale'),
      nested,
      attribute,
      rebase,
      watchRest: hostSizeWatcher(el, ctx.win),
      ...(leave ? {
        interrupt: (before: FlipSnapshot) => { leave.hold(); return interruptedSnapshot(before, ctx.win) },
        prepareChange: leave.update,
        exclude: leave.excludes,
      } : {}),
    },
    mutationWatcher(el, attribute, leave ? [LEAVING] : []),
  )
  return () => { stop(); leave?.destroy() }
}

function flipVariant(spec: EffectSpec, warn: (message: string) => void): EffectVariant {
  const nested = spec.params.nested === 'true'
  const leaving = spec.params.leave === 'fade'
  const { channels, warning } = flipVariantPlan(nested, leaving)
  if (warning) warn(warning)
  return {
    // A plain host claims nothing: no `channels` key at all, not an empty list.
    ...(channels ? { channels } : {}),
    // App signals must complete even while activation is gated, including reduced motion.
    ...(leaving && !nested ? { prepare: (el, params, ctx) => {
      const stop = prepareFlipContainer(el, params, ctx)
      return createJsInstance({ activate() {}, destroy: stop })
    } } : {}),
  }
}

/**
 * Animate a measured dimension when the author's watched attribute changes.
 *
 * `height: auto` is not interpolable, so the natural height is measured and used as an explicit
 * endpoint. This is the accordion mechanism, and nothing more: it does not own `aria-expanded`,
 * focus, or keyboard handling. Those belong to the component, not to an animation library.
 *
 * @complexity O(1) per toggle, but forces a layout read on activation and on every toggle.
 * @overallScore 100
 */
function prepareAutoHeight(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const node = el as HTMLElement
  const axis = sizeAxisFor(params.is('axis', 'width'))
  ctx.style.set('overflow', 'hidden')
  if (axis === 'width') ctx.style.set('white-space', 'nowrap')
  // Claim the dimension before clearing it to measure the stylesheet's destination.
  ctx.style.claim(axis)

  const duration = effectDurationMs(params, 400)
  const delay = effectDelayMs(params)
  // Resolved once, here, rather than per toggle: `waapiEasingValue` reads a custom property off
  // the element, and the answer cannot change between toggles without the stylesheet changing.
  const easing = waapiEasingValue(effectEasing(params), el, ctx.warn)
  let animation: Animation | null = null

  // Without a live animation the mutation has already changed layout; retain the old endpoint.
  let previous: number = node.getBoundingClientRect()[axis]

  const observer = watchAttribute(node, params.text('attribute'), () => {
    const from = animation && ['running', 'paused'].includes(animation.playState) ? node.getBoundingClientRect()[axis] : previous
    animation?.cancel()
    const endpoints = sizeEndpoints(node, from, axis)
    previous = endpoints.to
    animation = animateSize(node, endpoints, { duration, delay, easing }, axis)
  })

  ctx.invalidate()

  return () => {
    observer()
    animation?.cancel()
  }
}

/**
 * Measure the stylesheet's destination on the selected axis after cancelling the old animation.
 * The caller supplies the displayed size captured before cancellation when interrupted,
 * otherwise the previous destination, since the attribute mutation already changed layout.
 *
 * @returns The `from` and `to` dimensions in pixels.
 * @complexity O(1) time; forces one layout read.
 * @overallScore 100
 */
function sizeEndpoints(node: HTMLElement, previous: number, axis: SizeAxis): { from: number; to: number } {
  // Removed rather than written, so the dimension reports what the stylesheet actually wants
  // rather than a stale inline value. `prepareAutoHeight` claims the property, which makes this
  // removal restorable.
  node.style.removeProperty(axis)
  const to = node.getBoundingClientRect()[axis]
  return sizeBetween(previous, to)
}

/**
 * Animate the selected dimension between two measured endpoints.
 *
 * `fill: 'none'` on purpose: the stylesheet owns the resting height at both ends, so the animation
 * hands it straight back instead of pinning an inline pixel value over `height: auto`. An authored
 * delay upgrades that to `'backwards'`, which fills only the *before* phase and so leaves that
 * hand-back at the end untouched.
 *
 * @returns The running animation, or `null` where the Web Animations API is unavailable.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function animateSize(
  node: HTMLElement,
  endpoints: { from: number; to: number },
  timing: { duration: number; delay: number; easing: string | undefined },
  axis: SizeAxis,
): Animation | null {
  const animate = (node as HTMLElement & { animate?: Element['animate'] }).animate
  if (typeof animate !== 'function') return null
  const animation = animate.call(
    node,
    sizeKeyframes(axis, endpoints),
    // `fill: 'backwards'` only when there is a delay to fill, so the undelayed path stays exactly
    // as it was. It has to be there when there is one: by the time this runs the stylesheet has
    // already repainted at the destination size (see `sizeEndpoints`), so an unfilled delay
    // would show the panel already open for the wait and then snap shut to animate.
    { ...timing, fill: sizeFill(timing.delay) },
  )
  const scale = timeScaleOf(node)
  if (scale !== 1) animation.playbackRate = scale
  return animation
}

function measureIndicatorPlacement(node: HTMLElement, target: Element, currentShift: number): ReturnType<typeof indicatorPlacement> {
  const box = target.getBoundingClientRect()
  // Measure against the indicator's untransformed layout slot, never its live rect. The live rect
  // includes the in-flight FLIP (which starts inverted at the old spot), so a second `move()` during
  // a slide — a tab switch fires several attribute mutations — added the delta again and the bar
  // overshot further on every click. `offsetLeft` and the offset parent's box ignore transforms.
  const parent = node.offsetParent instanceof Element
    ? { left: node.offsetParent.getBoundingClientRect().left, clientLeft: node.offsetParent.clientLeft }
    : null
  const origin = indicatorOrigin(parent, node.offsetLeft, node.getBoundingClientRect().left, currentShift)
  return indicatorPlacement(box, origin)
}

/**
 * Slide a single element to whichever target currently carries the active marker.
 *
 * The tab-indicator case: one element follows a moving target, so it is FLIP with a snapshot of
 * one and a layout change it does not cause.
 *
 * @complexity O(1) per change; forces one layout read.
 * @overallScore 100
 */
function prepareIndicator(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const node = el as HTMLElement
  const engine = createFlipEngine()
  const easing = waapiEasingValue(effectEasing(params), el, ctx.warn)
  const selector = params.text('follow')
  const runs = trackFlipRuns()
  let currentShift = 0
  let followed: Element | null = null

  const move = (): void => {
    if (!selector) return
    const target = ctx.doc.querySelector(selector)
    if (!(target instanceof Element)) return

    const before = engine.snapshot([node])
    const placement = measureIndicatorPlacement(node, target, currentShift)
    currentShift = placement.shift
    ctx.style.set('width', placement.width)
    ctx.style.set('translate', placement.translate)
    // Held rather than dropped: the slide is a live Web Animation that outlives this call, and an
    // indicator that keeps travelling after the effect is torn down is writing to an element the
    // animator has already handed back. Tab switches also land faster than a 400ms slide finishes,
    // so more than one can be in the air at once.
    runs.track(
      engine.play(before, [node], {
        durationMs: effectDurationMs(params, 400),
        delayMs: effectDelayMs(params),
        easing,
        scale: true,
      }),
    )
    followed = target
  }

  // `move()` is fallible — a malformed `follow` selector reaches `querySelector` directly — so it
  // runs before `watchAttribute` subscribes, not after. A throw here must never leave a live
  // MutationObserver that this function has already stopped being able to hand back as cleanup.
  move()
  const update = (): void => {
    const previous = followed
    move()
    if (previous === followed) return
    if (previous) sizeWatch.unobserve(previous)
    if (followed) sizeWatch.observe(followed)
  }
  const frame = frameScheduler(ctx.win, update)
  const sizeWatch = watchElementSize(ctx.win, frame.request)
  sizeWatch.observe(el.parentElement ?? el)
  if (followed) sizeWatch.observe(followed)
  const unwatch = watchAttribute(ctx.doc.documentElement, params.text('attribute'), update)
  return () => {
    unwatch()
    sizeWatch.disconnect()
    frame.cancel()
    runs.cancelAll()
  }
}

/**
 * Call `onChange` whenever the named attribute changes anywhere in the subtree.
 *
 * @complexity O(1) to install; callback cost is the caller's.
 * @overallScore 100
 */
function watchAttribute(root: Element, attribute: string, onChange: () => void): Cleanup {
  if (typeof MutationObserver === 'undefined' || !attribute) return () => {}
  const observer = new MutationObserver(onChange)
  observer.observe(root, { subtree: true, attributes: true, attributeFilter: [attribute] })
  return () => observer.disconnect()
}

/**
 * One `every:` demonstration step of `flip-container`: permute the host's element children and
 * re-append them in the new order — the same DOM write an author's own shuffle makes, which the
 * FLIP watcher then animates. Prefers a derangement (never leaves the order unchanged when there
 * are two or more children). `Math.random` on purpose: a demo, not layout. Nothing is restored;
 * `reset()` does not undo a cycle.
 */
function cycleFlipContainer(el: Element): void {
  const kids = Array.from(el.children)
  if (kids.length < 2) return
  // `Math.random` on purpose: a demo shuffle, not security or layout.
  for (const index of shuffledOrder(kids.length, Math.random)) el.appendChild(kids[index] as Element)
}

/** One `every:` step of `auto-height`: toggle the watched attribute (default `data-open`). Not undone by reset. */
function cycleAutoHeight(el: Element, params: EffectParams): void {
  const attribute = params.text('attribute', 'data-open')
  if (attribute) el.toggleAttribute(attribute)
}

export const LAYOUT_PRIMITIVES: Primitive[] = [
  { ...layoutPrimitive(
    FLIP_CONTAINER_DESCRIPTOR.id,
    [...FLIP_CONTAINER_DESCRIPTOR.channels],
    FLIP_CONTAINER_PARAMETERS,
    deferPrepare(prepareFlipContainer),
  ), variantFor: flipVariant, cycle: cycleFlipContainer },

  { ...layoutPrimitive(
    AUTO_HEIGHT_DESCRIPTOR.id,
    [...AUTO_HEIGHT_DESCRIPTOR.channels],
    AUTO_HEIGHT_PARAMETERS,
    deferPrepare(prepareAutoHeight),
  ), cycle: cycleAutoHeight, variantFor: (spec) => {
    const plan = autoHeightVariantPlan(spec.params.axis)
    return plan.closed
      ? { channels: plan.channels, params: { ...spec.params, 'closed[width]': 'auto' }, schema: AUTO_HEIGHT_CLOSED_SCHEMA }
      : { channels: plan.channels }
  } },

  layoutPrimitive(
    FLIP_INDICATOR_DESCRIPTOR.id,
    [...FLIP_INDICATOR_DESCRIPTOR.channels],
    INDICATOR_PARAMETERS,
    deferPrepare(prepareIndicator),
  ),
]
