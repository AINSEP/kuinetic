import { DEFAULT_DECK_EASE, DRAGGING_ATTR, WRAP_ATTR } from '../../shared/carousel/descriptors.js'
import { ATTR } from '../../core/attrs.js'
import type { Cleanup, EffectParams } from '../../core/types.js'
import { deckLightbox } from '../../core/deck-viewer.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { effectDurationMs } from '../../core/js-params.js'
import { waapiEasingValue } from '../../core/easing.js'
import { createAttributeLedger, createStyleLedger } from '../../core/owned-styles.js'
import type { StyleLedger } from '../../core/owned-styles.js'
import { queryScoped, resolveTarget, scopeParam } from '../../core/target.js'
import { createStepMarker } from '../step-marking.js'
import { bindControl, clampStep, countSteps, createDeckControls, DECK_CONTROLS_ATTR, delegateControls, queryDeckControls, suppressSlideImageDrag } from '../step-index.js'
import type { ControlGroup } from '../step-index.js'
import { ALL_TIMING_TOKENS, effectEasing, mirrorTimingToCss } from '../shared.js'
import { createRingDrag, nearestPlace, wrapPlace } from './drag.js'
import { createDeckMotion } from '../auto-motion.js'
import { createDeckSpeed, deckMotionParams, trackDeckScroll } from './sources.js'
import { claimDeckArrival, recordDeckPoses } from './glide.js'
import { RING_COPY_ATTR, ROW_COPY_ATTR } from './row-copies.js'
import { snapPosition } from '../../shared/carousel/place.js'
import { offsetWrapped, travelSign } from '../../shared/geometry/three-d/ring.js'

/**
 * The spatial deck: the index, the continuous position, the controls, the grab and the auto-motion
 * that every carousel in this folder shares, whatever shape it lays its slides out in.
 *
 * Extracted from what was `prepareSpatialRing` when a second shape arrived. The ring (`index.ts`)
 * and the depth stack (`stack.ts`) differ in exactly two things — the stylesheet that turns
 * `--kui-offset` and `--kui-step-position` into places, and which slots count as presented to the
 * viewer — and agree on everything else: one real-valued position both a drag and a click move,
 * the integer step derived from it, the marking, `next:`/`prev:`/`jump:`/`pause:`, the keyboard,
 * `spin:` and `autoplay:`. Two primitives each owning a copy of that would be two answers to "where
 * is the deck" that could drift apart, which is the bug this file's single `position` exists to
 * make impossible. So the shape is a {@link DeckLayout} handed in, and the rest lives here once.
 */

export { DRAGGING_ATTR, WRAP_ATTR } from '../../shared/carousel/descriptors.js'
/**
 * Attribute this module owns on the host while frames — not the stylesheet — are moving the deck.
 *
 * The CSS transition that eases a click from one place to the next is exactly wrong under a spin:
 * each frame retargets it, so the deck trails its own position by the transition's length and
 * visibly accelerates out of every pause. Same reason, same fix, as {@link DRAGGING_ATTR}: while it
 * is `true` the stylesheet suspends the transition, and the moment a person takes over it comes
 * back, so their click still travels.
 */
export const SPINNING_ATTR = 'data-kui-ring-spinning'

/**
 * Attribute this module owns on each slot: whether the layout currently presents it to the viewer.
 *
 * A published fact rather than a CSS derivation, because it is a branch on the sign or magnitude of
 * a `calc()`, which CSS cannot take. The ring answers it with "is this slot's plane turned more
 * than a quarter turn away" (`faceAt`); the stack with "has it left the visible depth". The
 * stylesheet hangs `pointer-events` on it for every shape; `inert` also takes back-facing slots
 * and their descendants out of the tab order without hiding the outward ring.
 *
 * That matters for more than tidiness. A card turned away from the viewer still occupies its
 * projected screen rectangle for hit-testing purposes — `backface-visibility: hidden` stops it
 * *painting* but is not reliably a hit-testing rule, WebKit in particular — so the back of a ring
 * swallows clicks meant for the front of it. Publishing the fact is what lets one stylesheet rule
 * fix that at any deck size.
 */
export const FACE_ATTR = 'data-kui-ring-face'

export type Face = 'front' | 'back'

/**
 * Attribute this module sets on a slot for exactly one style resolution, when its offset wrapped.
 *
 * `--kui-offset` is circular, so on every step one slot is re-numbered from one end of the deck to
 * the other: on a full ring its angle jumps by a whole turn (`-180deg` to `+180deg`) while its place
 * on screen does not move at all. A transition interpolates the number, not the place, so that card
 * would sweep the long way round, across the front of every other card, on every click. The flag
 * suspends its transition (`carousel.css`), the style is resolved once with it present so the jump
 * is committed without a transition, and the flag is removed in the same task — nothing ever sees
 * it, and the next change to that slot transitions normally.
 */
/**
 * Force a style resolution of `node` and return what it resolved to.
 *
 * Returned rather than discarded so the read is a value the caller could use, not a statement with
 * no effect — the same shape as `showcase/modal-shell.ts`'s `forceReflow`. Optional-chained for a
 * realm with no layout, where it returns `undefined` and commits nothing.
 *
 * @complexity O(1) calls; the style recalculation it triggers is the browser's.
 */
function commitStyle(win: Window, node: Element): string | undefined {
  return win.getComputedStyle?.(node).transform
}

/** Commit a layout change while its transitions are suspended, then restore the author's flag. */
export function commitWithoutTransition(win: Window, node: Element, write: () => void = () => {}): void {
  const flag = createAttributeLedger(node)
  flag.set(WRAP_ATTR, 'true')
  write()
  commitStyle(win, node)
  flag.restore()
}

export { offsetWrapped, travelSign }

export { snapPosition }

/** What a deck's shape contributes; everything else is shared. */
export interface DeckLayout {
  coastSpeed?(spinMs: number): number
  unwrapped?: boolean
  advanceBoth?: boolean
  /** Optional shape-specific pointer travel in pixels per card. */
  travelPx?: number
  minAutoplayMs?: number
  /** The primitive's id: names the mirrored timing properties (`--kui-<id>-duration`). */
  id: string
  /** Prefix for warnings, the word an author would recognise. */
  label: string
  /** Whether a slot at this place is presented to the viewer. `place` is `offset - drift`. */
  faceOf(place: number, offset: number, count: number): Face
  /** A depth ring's cached view through author transforms; absent for other layouts. */
  view?: {
    measure(nodes: readonly Element[]): void
    faceOf(place: number, count: number, index: number): Face | undefined
    travelSign(): 1 | -1 | undefined
    keyboardSign?(): 1 | -1
    pixelPosition?(): number
    pickup?(position: number): number | undefined
    watch(refresh: () => void, goTo: (position: number) => void, hold: (holding: boolean) => void): Cleanup
    render?(position: number): void
    positionAt?(from: number, dx: number, dy?: number): number
    /** A shape with real ends clamps a place; `undefined` means it is circular right now. */
    bound?(position: number): number | undefined
  }
  /** A second drag axis, for a shape that has one. */
  pitch?: { begin(): void; move(turns: number): void }
  /** `'y'` when the ring is a drum (`axis:x`) and a vertical drag turns it. */
  dragAxis?: 'x' | 'y'
  /**
   * The shape's own reading of a circular offset, when it is not the offset itself.
   *
   * Only used to spot a wrap ({@link WRAP_ATTR}): a slot wraps where *its shape's* numbering jumps,
   * which for a ring is at the circular seam and for a stack is between "just left" and "at the
   * back". Omitted means the circular offset is the shape's numbering.
   */
  placeOf?(offset: number, count: number): number
  /** Whether to publish the first slot's measured size for a stylesheet that derives from it. */
  measure: boolean
  repeat?(originals: readonly Element[]): Element[]
  /** Attributes the shape publishes on the host, so its selectors can branch on parameters. */
  hostAttributes?: Record<string, string>
  /**
   * Anything else the shape keeps current on the host, handed the deck's own host style ledger.
   *
   * The ledger rather than a second one of the shape's own: a second ledger over the host would
   * snapshot the deck's writes as the author's and "restore" to them (`LedgerSet` in
   * `core/owned-styles.ts`). `render` runs after every full render — never per spin frame — with
   * the slides it rendered; `release` runs before the host's styles are given back.
   */
  attach?(styles: StyleLedger): DeckAttachment
}

/** What {@link DeckLayout.attach} returns. */
export interface DeckAttachment {
  render(nodes: readonly Element[], count: number): void
  release: Cleanup
}

/** Every per-slot ledger this instance has ever written, so teardown gives each element back. */
interface SlotLedgers {
  attributes: Map<Element, ReturnType<typeof createAttributeLedger>>
}

function dragCoordinates(layout: DeckLayout) {
  return { positionAt: layout.view?.positionAt, keyboardSign: layout.view?.keyboardSign, pitch: layout.pitch,
    bound: layout.view?.bound, dragAxis: layout.dragAxis }
}

/** The view of a shape that places its cards frame by frame, rather than leaving that to CSS. */
function frameViewOf(layout: DeckLayout) {
  return layout.view?.render ? layout.view : undefined
}

/**
 * The attribute ledger for one slot, created on first write.
 *
 * Memoised per element for the reason `LedgerSet` is (`core/owned-styles.ts`): a second ledger over
 * an element the first has already written to would snapshot *this instance's* values as the
 * author's own and "restore" to them.
 *
 * @complexity O(1) amortised time; O(n) space in slots ever touched.
 */
function ledgerFor(store: SlotLedgers, node: Element): ReturnType<typeof createAttributeLedger> {
  let ledger = store.attributes.get(node)
  if (!ledger) {
    ledger = createAttributeLedger(node)
    store.attributes.set(node, ledger)
  }
  return ledger
}

/**
 * Publish the first slot's laid-out size for a stylesheet that derives geometry from it.
 *
 * The one thing in the geometry that cannot be a stylesheet: CSS can spend a measurement
 * (`var(--kui-item-width)`) but cannot take one. Measured on the first slot rather than the widest,
 * because a deck of differently-sized cards has no single size anyway and the number is only ever
 * an input to a default an explicit parameter overrides. A zero (not laid out yet, `display:none`)
 * is not published: `0px` would collapse a derived radius and stack every card on one point.
 *
 * Called on a full render only — never per spin frame. Reading `offsetWidth` right after a style
 * write forces a synchronous layout, and doing that sixty times a second for a value that has not
 * changed would be the single most expensive line in the deck.
 *
 * @complexity O(1) time; one forced layout read per call.
 */
function measureItem(styles: StyleLedger, slots: readonly Element[]): void {
  const first = slots[0] as HTMLElement | undefined
  if (!first) return
  if (first.offsetWidth > 0) styles.set('--kui-item-width', `${first.offsetWidth}px`)
  if (first.offsetHeight > 0) styles.set('--kui-item-height', `${first.offsetHeight}px`)
}

interface SpatialDeck {
  el: Element
  params: EffectParams
  ctx: PrepareContext
  layout: DeckLayout
  label: string
  travelPx: number
}

function collectDeckSlots({ el, params, ctx, layout, label }: SpatialDeck) {
  const selector = resolveTarget(params.text('target'), ctx, label)
  const scope = scopeParam(params, 'self')
  const resolveOriginals = (): Element[] => {
    const nodes = selector ? queryScoped(el, ctx, selector, scope) : el.children
    // Any deck, not only a row: copies leaving after a switch are still in the host (`glide.ts`).
    return [...nodes].filter(node => !node.hasAttribute(ROW_COPY_ATTR) && !node.hasAttribute(RING_COPY_ATTR)
      && !node.closest(`[${DECK_CONTROLS_ATTR}]`))
  }
  const originals = resolveOriginals()
  const restoreDrag = suppressSlideImageDrag(originals)
  const copies = layout.repeat?.(originals) ?? []
  const resolveSlots = (): Element[] => copies.length ? [...resolveOriginals(), ...copies] : resolveOriginals()
  const marker = createStepMarker(resolveSlots, (message) => ctx.warn(`${label} ${message}`))
  const total = (): number => countSteps(params, resolveSlots)

  return { originals, copies, resolveOriginals, resolveSlots, marker, total, restoreDrag }
}

function createDeckHost({ el, params, ctx, layout }: SpatialDeck) {
  const hostAttributes = createAttributeLedger(el)
  const hostStyles = createStyleLedger(el)
  for (const [name, value] of Object.entries(layout.hostAttributes ?? {})) hostAttributes.set(name, value)
  const attachment = layout.attach?.(hostStyles)
  const speed = params.is('speed') ? createDeckSpeed(ctx, hostStyles) : undefined
  return { hostAttributes, hostStyles, attachment, speed }
}

function createSlotPose({ ctx, layout }: SpatialDeck) {
  const slots: SlotLedgers = { attributes: new Map() }
  const ownedInert = new WeakSet<Element>()
  /** Each slot's place (in the shape's own numbering) at the last full render, to spot a wrap. */
  const lastOffsets = new WeakMap<Element, number>()

  /** Commit a wrapped slot's jump without a transition. See {@link WRAP_ATTR}. */
  const settleWrapped = (nodes: readonly Element[], count: number): void => {
    if (layout.view?.render) return
    for (const node of nodes) {
      const raw = Number(node.getAttribute('data-kui-step-offset'))
      const offset = layout.placeOf ? layout.placeOf(raw, count) : raw
      const previous = lastOffsets.get(node)
      lastOffsets.set(node, offset)
      if (previous === undefined || !offsetWrapped(previous, offset, count)) continue
      commitWithoutTransition(ctx.win, node)
    }
  }

  const markFaces = (nodes: readonly Element[], count: number, drift: number): void => {
    nodes.forEach((node, index) => {
      // Read back off the marker's own output rather than recomputed from each node's position:
      // the marker numbers per parent group and wraps per group, and a second numbering here would
      // be a second answer to "which place is this" that could disagree with the one CSS is placing
      // from. `Number(null)` is `0`, so a slide appended between the mark and this read (a custom
      // element reacting to `data-kui-step-state`) is treated as the live place rather than NaN.
      const offset = Number(node.getAttribute('data-kui-step-offset'))
      const face = layout.view?.faceOf(offset - drift, count, index) ?? layout.faceOf(offset - drift, offset, count)
      // Skipped when unchanged: this runs every spin frame, and re-setting an attribute to the value
      // it already holds still invalidates style for every selector that mentions it.
      if (node.getAttribute(FACE_ATTR) !== face) ledgerFor(slots, node).set(FACE_ATTR, face)
      if (face === 'back' && !node.hasAttribute('inert')) {
        ownedInert.add(node)
        ledgerFor(slots, node).set('inert', '')
      } else if (face === 'front' && ownedInert.has(node)) {
        ledgerFor(slots, node).remove('inert')
        ownedInert.delete(node)
      }
    })
  }

  const release = (): void => {
    for (const ledger of slots.attributes.values()) ledger.restore()
    slots.attributes.clear()
  }
  return { markFaces, settleWrapped, release }
}

type DeckSlots = ReturnType<typeof collectDeckSlots>
type DeckHost = ReturnType<typeof createDeckHost>
type DeckState = ReturnType<typeof createDeckState>
type DeckPose = ReturnType<typeof createDeckPose>
type GeneratedControls = ReturnType<typeof createDeckControls>
type JumpMarker = ReturnType<typeof createStepMarker>

function createDeckState() {
  /*
   * The deck's position, in places, as a real number. The integer index everything else keys off is
   * derived from it rather than stored beside it — two numbers that must agree is a bug waiting for
   * a drag to interrupt a click, and `snapPosition` is the one place that relationship lives. The
   * spin writes this same number, which is why a drag hands back to it with no snap.
   */
  const position = 0
  /** What the last full render saw, so a spin frame can skip re-resolving and re-marking. */
  const rendered = { step: -1, count: 1, nodes: [] as Element[] }
  return { position, rendered, discrete: false }
}

function createPositionPublisher({ layout, travelPx }: SpatialDeck, { hostStyles, speed }: DeckHost, state: DeckState) {
  let sampledPlace = 0
  let sampledPixel = 0
  const publishPosition = (step: number, drift: number): void => {
    /*
     * The continuous position is published *relative to the live step*, not as the raw running
     * total: `position` grows without bound across a long drag, and a deck at place 41.4 of six
     * slides is at the same place as one at 5.4. Rebasing here is what keeps the number a fact
     * about the deck rather than about how long someone has been spinning it, and it keeps the
     * value CSS subtracts (`--kui-step-position - --kui-step`) inside half a place either way.
     */
    hostStyles.set('--kui-step-position', (step + drift).toFixed(4))
    layout.view?.render?.(state.position)
    speed?.sample(layout.view?.pixelPosition?.() ?? physicalPosition(), state.discrete)
  }

  const physicalPosition = (): number => {
    const { position, rendered } = state
    const delta = position - sampledPlace
    sampledPixel -= (delta - Math.round(delta / rendered.count) * rendered.count) * travelPx
    sampledPlace = position
    return sampledPixel
  }

  return publishPosition
}

function measureFrameSlots(view: NonNullable<DeckLayout['view']>, nodes: Element[], previous: Element[]): void {
  if (nodes.length !== previous.length || nodes.some((node, i) => node !== previous[i])) view.measure(nodes)
}

function createDeckPose(deck: SpatialDeck, slots: DeckSlots, host: DeckHost, frameView: DeckLayout['view']) {
  const { layout } = deck
  const { marker, resolveSlots, total } = slots
  const { hostAttributes, hostStyles, attachment } = host
  const { markFaces, settleWrapped, release } = createSlotPose(deck)
  const state = createDeckState()
  const publishPosition = createPositionPublisher(deck, host, state)
  const controls: {
    jump?: JumpMarker | null
    generated?: GeneratedControls
    /** Controls that cache a live distance; filled once the jump marker and generated controls exist. */
    distances: ReadonlyArray<{ updateDistance(drift: number): void }>
  } = { distances: [] }
  const setControls = (generated: GeneratedControls, jump: JumpMarker | null): void => {
    controls.generated = generated
    controls.jump = jump
    controls.distances = [jump, generated].filter(marker => marker != null)
  }

  const render = (): void => {
    if (frameView) measureFrameSlots(frameView, [...resolveSlots()], state.rendered.nodes)
    // No `count > 0` guard anywhere below: `countSteps` floors its answer at 1, so a deck with no
    // slots at all still counts one place and nothing divides by zero.
    const count = total()
    const { step, drift } = snapPosition(state.position, count)
    hostAttributes.set('data-kui-step', String(step))
    hostStyles.set('--kui-step', String(step))
    // On the host as well as each slot (where the marker writes its own group's size), for a layout
    // whose *host* has to size itself from how many slides there are — a flat ring reserves a box
    // as wide as its own circle, and the slots cannot tell their parent that.
    hostStyles.set('--kui-item-count', String(count))
    if (!frameView) publishPosition(step, drift)
    marker.mark(step)
    if (frameView) publishPosition(step, drift)
    controls.jump?.mark(step, drift)
    controls.generated?.mark(step, drift)
    const nodes = [...resolveSlots()]
    if (layout.measure) measureItem(hostStyles, nodes)
    markFaces(nodes, count, drift)
    settleWrapped(nodes, count)
    attachment?.render(nodes, count)
    state.rendered = { step, count, nodes }
  }

  /**
   * Between step changes, update position, faces and cached control distances only. A step change
   * defers to the full render, which resolves controls and re-marks every slot's offset.
   */
  const renderFrame = (): void => {
    const { step, drift } = snapPosition(state.position, state.rendered.count)
    if (step !== state.rendered.step) {
      render()
      return
    }
    publishPosition(step, drift)
    for (const distanceMarker of controls.distances) distanceMarker.updateDistance(drift)
    markFaces(state.rendered.nodes, state.rendered.count, drift)
  }

  return { state, render, renderFrame, markFaces, setControls, release }
}

function placed(layout: DeckLayout, next: number, count: number): number {
  return layout.view?.bound?.(next) ?? (layout.unwrapped ? next : wrapPlace(next, count))
}

function startDeckMotion(deck: SpatialDeck, pose: DeckPose, total: DeckSlots['total'], options: {
  host: DeckHost; motionParams: EffectParams; generatedPause?: HTMLButtonElement
}) {
  const { el, ctx, params, layout, label } = deck
  const { hostAttributes, hostStyles } = options.host
  const { state, render, renderFrame } = pose
  return createDeckMotion({
    el,
    ctx,
    params: options.motionParams,
    label,
    generatedPause: options.generatedPause,
    settleMs: effectDurationMs(params, 620),
    minAutoplayMs: layout.minAutoplayMs,
    onAutoplayProgress: params.is('timer')
      ? (progress) => hostStyles.set('--kui-autoplay-progress', progress.toFixed(4)) : undefined,
    step(direction) {
      state.position = placed(layout, Math.round(state.position) + direction, total())
      render()
    },
    spin: {
      advance(cycles) {
        const { count } = state.rendered
        state.position = placed(layout, state.position + cycles * count, count)
        renderFrame()
      },
      setSpinning: (spinning) => hostAttributes.set(SPINNING_ATTR, String(spinning)),
    },
  })
}

/*
 * Unlike `step-progress` there is no click-the-container fallback for naming a control to retire.
 * This container is *grabbable*: a press on it is the opening of a possible drag, and advancing
 * the deck on that press as well would mean every abandoned drag also stepped it.
 */
function bindNamedControls(deck: SpatialDeck, total: DeckSlots['total'], pause: ControlGroup | null, actions: {
  stepTo(direction: number): void; jumpTo(at: number): void; attachJump(marker: JumpMarker | null): void
}) {
  const { el, ctx, params, label } = deck
  const request = { el, ctx, params, label }
  const { stepTo, jumpTo, attachJump } = actions
  const jump = bindControl(request, 'jump', (_node, at) => { if (at >= 0) jumpTo(at) })
  const jumpMarker = jump ? createStepMarker(() => queryDeckControls(el, ctx, jump.selector), undefined, total) : null
  attachJump(jumpMarker)
  const groups = [
    bindControl(request, 'next', () => stepTo(1)),
    bindControl(request, 'prev', () => stepTo(-1)),
    jump,
    pause,
  ].filter((group): group is ControlGroup => group !== null)
  const release = delegateControls({ el, ctx, groups })
  return { jumpMarker, release }
}

/** Fresh screen travel at drag start; layouts without a view retain the rect comparison. */
function screenTravel(layout: DeckLayout, { state, markFaces }: DeckPose): 1 | -1 {
  // The gesture holds this answer until release. Never measure cards in the spin/drag loop.
  layout.view?.measure(state.rendered.nodes)
  const measured = layout.view?.travelSign()
  if (measured !== undefined) {
    markFaces(state.rendered.nodes, state.rendered.count, snapPosition(state.position, state.rendered.count).drift)
    return measured
  }
  const centres = new Map<number, number>()
  for (const node of state.rendered.nodes) {
    const offset = Number(node.getAttribute('data-kui-step-offset'))
    if (Math.abs(offset) > 1) continue
    const box = node.getBoundingClientRect()
    centres.set(offset, box.left + box.width / 2)
  }
  return travelSign(centres.get(0) ?? 0, centres.get(1) ?? null, centres.get(-1) ?? null)
}

function bindDeckDrag(deck: SpatialDeck, pose: DeckPose, total: DeckSlots['total'], options: {
  motionParams: EffectParams; goTo(next: number): void; setDragging(active: boolean): void
}) {
  const { el, ctx, params, layout, travelPx } = deck
  const { state, renderFrame } = pose
  return createRingDrag({
    unwrapped: layout.unwrapped,
    pickup: () => {
      const next = layout.view?.pickup?.(state.position)
      if (next !== undefined) { state.position = next; renderFrame() }
    },
    free: params.is('release', 'free'),
    coastSpeed: () => layout.coastSpeed!(options.motionParams.ms('spin')),
    moveFree: next => { state.position = next; renderFrame() },
    el,
    ctx,
    enabled: params.is('grab'),
    travelPx,
    total,
    positionOf: () => state.position,
    travelSign: () => screenTravel(layout, pose),
    ...dragCoordinates(layout),
    advanceBoth: layout.advanceBoth,
    moveTo: options.goTo,
    setDragging: options.setDragging,
  })
}

// Install the generated controls before resolving authored selectors, as they can change the markup.
function bindDeckInput(deck: SpatialDeck, slots: DeckSlots, host: DeckHost, pose: DeckPose) {
  const { el, params, ctx, layout, label } = deck
  const { originals, copies, total } = slots
  const { hostAttributes } = host
  const { state, render, renderFrame } = pose
  let dragging = false
  const motionParams = deckMotionParams(params, ctx, label)
  const generated = createDeckControls({
    el, params: motionParams, slides: originals, spatial: true,
    step: direction => stepTo(direction),
    jump: at => goTo(copies.length ? nearestPlace(at, state.position, originals.length) : atPlace(at)),
  })
  const { motion, pause, release: releaseMotion } = startDeckMotion(deck, pose, total, { host, motionParams, generatedPause: generated?.pause })
  /** A person moved the deck. The motion yields first, so the stylesheet's transition is back. */
  const goTo = (next: number): void => {
    releaseDrag.interrupt()
    motion.interrupt()
    state.discrete = !dragging
    if (ctx.timeline === 'scroll' && state.discrete) hostAttributes.set(SPINNING_ATTR, 'false')
    state.position = layout.view?.bound?.(next) ?? next
    if (layout.view?.render && total() === state.rendered.count) renderFrame()
    else render()
    state.discrete = false
  }
  const atPlace = (at: number): number => layout.unwrapped ? nearestPlace(at, state.position, total()) : at
  const stepTo = (direction: number): void => goTo(placed(layout, Math.round(state.position) + direction, total()))
  const named = bindNamedControls(deck, total, pause, {
    stepTo,
    jumpTo: at => goTo(atPlace(at)),
    attachJump: jumpMarker => pose.setControls(generated, jumpMarker),
  })
  const releaseDrag = bindDeckDrag(deck, pose, total, {
    motionParams, goTo,
    setDragging(active) {
      dragging = active
      hostAttributes.set(DRAGGING_ATTR, String(active))
      motion.hold(active)
    },
  })
  return {
    goTo, atPlace, motion, dragging: () => dragging, releaseDrag,
    release() {
      releaseMotion()
      named.release()
      generated?.release()
      named.jumpMarker?.restore()
    },
  }
}

function bindDeckViewer({ el, params, ctx, label }: SpatialDeck, { resolveOriginals, copies }: DeckSlots, { state }: DeckPose): Cleanup {
  return deckLightbox(
    params.is('lightbox'),
    { host: el, cards: resolveOriginals, doc: ctx.doc, reducedMotion: ctx.reducedMotion,
      activeCard: copies.length ? () => {
        const cards = resolveOriginals()
        return cards[clampStep(state.rendered.step, cards.length)]
      } : undefined },
    (message) => ctx.warn(`${label} ${message}`),
  )
}

function watchDeck(deck: SpatialDeck, slots: DeckSlots, pose: DeckPose, { input, host }: {
  input: ReturnType<typeof bindDeckInput>; host: DeckHost
}) {
  const { el, ctx, params, layout } = deck
  const { state, render, renderFrame, markFaces } = pose
  const { resolveSlots, total } = slots
  const { speed, hostAttributes } = host
  const { dragging, goTo, atPlace, motion, releaseDrag } = input
  const releaseView = layout.view?.watch(() => {
    speed?.reset()
    if (layout.view?.render) {
      state.rendered.nodes = [...resolveSlots()]
      layout.view.measure(state.rendered.nodes)
      render()
      return
    }
    layout.view!.measure(state.rendered.nodes)
    markFaces(state.rendered.nodes, state.rendered.count, snapPosition(state.position, state.rendered.count).drift)
  // `motion.hold` is one boolean, so a flight that ends under a drag must not lift the drag's own.
  }, next => goTo(atPlace(next)), holding => motion.hold(holding || dragging()))
  const releaseScroll = trackDeckScroll({ el, ctx, params, position: () => state.position,
    // A shape with real ends has n-1 places to cross, so the whole distance ends on its last card.
    count: () => layout.view?.bound?.(Infinity) ?? total(),
    dragging, resetSpeed: () => speed?.reset(),
    driving: active => hostAttributes.set(SPINNING_ATTR, String(active)),
    move: next => {
      releaseDrag.interrupt()
      hostAttributes.set(SPINNING_ATTR, 'true')
      state.position = layout.view?.bound?.(next) ?? next
      renderFrame()
    },
  })
  return () => {
    releaseScroll()
    speed?.release()
    releaseView?.()
  }
}

/**
 * Drive a deck of slides from one continuous position.
 *
 * Reuses `step-progress`'s marking, counting and control delegation wholesale — the index half of a
 * carousel is the same problem whether the slides sit in a row, on a ring or in a stack, and
 * `createStepMarker` was extracted precisely so a second consumer would not re-derive it. What is
 * new here is the continuous position, the measurement, the face marking, the grab and the motion.
 *
 * @complexity O(n) per flip and per drag frame in the slot count; O(n) per spin frame for the face
 *   marks only; O(n) space in slots ever touched.
 */
// One lifecycle for the index, the generated controls, and the original/copy slot sets keeps
// rendering and teardown on the same state.
export function prepareSpatialDeck(
  el: Element,
  params: EffectParams,
  ctx: PrepareContext,
  layout: DeckLayout,
): Cleanup {
  const { label } = layout
  const travelPx = layout.travelPx ?? params.num('travel', 220)
  // First, before this deck writes anything: see `glide.ts`. The attribute is read here so that
  // teardown can tell a switch of effect (it changed) from the deck going away or replaying.
  const arrival = claimDeckArrival(el as HTMLElement)
  const authored = el.getAttribute(ATTR.source)
  const frameView = frameViewOf(layout)
  // Only the `key:value` spelling of a timing token reaches CSS on its own — `pushTrack` writes the
  // positional tokens for `css-keyframes` primitives and no others, and these render through
  // JavaScript. Without this, `carousel-3d 900ms` would travel at the 620ms default while
  // `carousel-3d duration:900ms` worked, which is the failure `mirrorTimingToCss` exists for.
  mirrorTimingToCss(layout.id, ALL_TIMING_TOKENS, params, ctx)

  const deck = { el, params, ctx, layout, label, travelPx }
  const slots = collectDeckSlots(deck)
  const host = createDeckHost(deck)
  const pose = createDeckPose(deck, slots, host, frameView)
  const input = bindDeckInput(deck, slots, host, pose)
  const releaseViewer = bindDeckViewer(deck, slots, pose)
  pose.render()
  const releaseWatch = watchDeck(deck, slots, pose, { input, host })
  const glideNodes = (): Element[] => slots.copies.length
    ? pose.state.rendered.nodes.filter(node => !node.hasAttribute(RING_COPY_ATTR)) : pose.state.rendered.nodes
  const releaseGlide = arrival?.(glideNodes(), {
    durationMs: effectDurationMs(params, 620),
    easing: waapiEasingValue(effectEasing(params, DEFAULT_DECK_EASE), el, ctx.warn)!,
    reducedMotion: ctx.reducedMotion,
  }, ctx.win)

  return () => {
    // While every card still stands where the viewer sees it, and before the glide lets go of it.
    if (el.getAttribute(ATTR.source) !== authored) recordDeckPoses(el as HTMLElement, glideNodes(), ctx.win)
    releaseGlide?.()
    releaseWatch()
    releaseViewer()
    input.releaseDrag()
    input.release()
    slots.marker.restore()
    pose.release()
    slots.restoreDrag()
    slots.copies.forEach(node => node.remove())
    host.attachment?.release()
    host.hostAttributes.restore()
    host.hostStyles.restore()
  }
}
