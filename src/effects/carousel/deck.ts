import { ATTR } from '../../core/attrs.js'
import { attributeChannel, SUBTREE_CHANNEL } from '../../core/types.js'
import type { Cleanup, EffectParams, ParameterSchema } from '../../core/types.js'
import { DECK_LIGHTBOX_PARAM, deckLightbox } from '../../core/deck-viewer.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { effectDurationMs } from '../../core/js-params.js'
import { waapiEasingValue } from '../../core/easing.js'
import { createAttributeLedger, createStyleLedger } from '../../core/owned-styles.js'
import type { StyleLedger } from '../../core/owned-styles.js'
import { queryScoped, resolveTarget, SCOPE_PARAM, scopeParam } from '../../core/target.js'
import { createStepMarker } from '../step-marking.js'
import { bindControl, clampStep, countSteps, createDeckControls, DECK_CONTROLS_ATTR, DECK_CONTROLS_PARAM, delegateControls, queryDeckControls, suppressSlideImageDrag } from '../step-index.js'
import type { ControlGroup } from '../step-index.js'
import { ALL_TIMING_TOKENS, effectEasing, mirrorTimingToCss, TRIGGER_DELAY_PARAM } from '../shared.js'
import { createRingDrag, nearestPlace, wrapPlace } from './drag.js'
import { AUTOPLAY_PARAM, createDeckMotion, HOVER_PARAM, PAUSE_PARAM } from '../auto-motion.js'
import { createDeckSpeed, deckMotionParams, trackDeckScroll } from './sources.js'
import { distanceParam } from '../scroll-mechanics/params.js'
import { claimDeckArrival, GLIDE_ATTR, recordDeckPoses } from './glide.js'
import { RING_COPY_ATTR, ROW_COPY_ATTR } from './row-copies.js'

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

/** Attribute this module owns on the host while a pointer is dragging the deck. */
export const DRAGGING_ATTR = 'data-kui-ring-dragging'

/**
 * The composition channels for what {@link prepareSpatialDeck} writes on the host, whichever
 * layout it is handed: the children it takes as cards, the step index, the drag flag, and the
 * `tabindex` the drag grants a host that had none. Each spatial primitive spreads this beside its
 * own geometry's channels, so a second writer of any of them is refused rather than overwritten.
 */
export const SPATIAL_DECK_CHANNELS: readonly string[] = [
  SUBTREE_CHANNEL,
  attributeChannel('data-kui-step'),
  attributeChannel(DRAGGING_ATTR),
  attributeChannel('tabindex'),
  attributeChannel(GLIDE_ATTR),
]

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
export const WRAP_ATTR = 'data-kui-ring-wrap'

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

/**
 * Which way a deck's cards travel across the screen as its position grows, as the sign a drag's
 * pixels are multiplied by: `1` when the next card sits to the right of the live one (so advancing
 * pulls the cards left, and a leftward drag advances), `-1` when it sits to the left.
 *
 * Read off the rendered geometry rather than off a name or a parameter, because no one parameter
 * owns it. Outside a ring (`translateZ(+r)`) the next card is on the right; from the centre of one
 * (`carousel-3d-inside`, `translateZ(-r)`) the same angle puts it on the left, and a drag that
 * ignored that moved the cards against the finger. A flat ring's next card is clockwise of twelve,
 * so right; a stack's is wherever `shift:` steps it. The one rule that is right for all of them is
 * "the card under the pointer follows the pointer", and that is a question about where the cards
 * are on screen.
 *
 * Pure and exported so the rule is assertable without a layout engine. `null` for a side that has
 * no card (a one-card deck) and a tie (a realm with no layout, where every box is at 0) both answer
 * `1`, the outside ring's long-standing direction.
 *
 * @param liveX - Screen x of the live card's centre.
 * @param nextX - Screen x of the next card's centre, or `null` if there is none.
 * @param previousX - Screen x of the previous card's centre, consulted only without a next card.
 * @complexity O(1) time and space.
 */
export function travelSign(liveX: number, nextX: number | null, previousX: number | null): 1 | -1 {
  if (nextX !== null) return nextX < liveX ? -1 : 1
  if (previousX !== null) return previousX > liveX ? -1 : 1
  return 1
}

/**
 * Whether a slot's offset moved further than any real step can: it wrapped round the deck.
 *
 * A step moves every offset by one place (a jump by at most half the deck, because offsets are
 * circular); only a re-numbering from one end to the other moves one by more than half. Pure and
 * exported so the threshold is assertable without a DOM.
 *
 * @complexity O(1) time and space.
 */
export function offsetWrapped(previous: number, next: number, count: number): boolean {
  return Math.abs(next - previous) > count / 2
}

/**
 * Where the deck's continuous position rounds to, and how far past it the deck currently sits.
 *
 * The pair the stylesheet needs and the reason both tokens are published rather than one: the
 * integer decides which slot is *live* (and therefore what `--kui-offset` means for every other
 * slot), and the remainder is the sub-step motion on top of it. Re-snapping the integer whenever
 * the remainder passes a half step is what keeps the remainder inside ±0.5, so the deck never has
 * to travel back across the whole strip to wrap from the last slide to the first — the same
 * property `circularOffset` gives the discrete case.
 *
 * @param position - Continuous position, in places. May be negative or beyond the count.
 * @param total - How many places the deck has.
 * @returns The live integer step, wrapped into range, and the signed remainder in `[-0.5, 0.5)`.
 * @complexity O(1) time and space.
 */
export function snapPosition(position: number, total: number): { step: number; drift: number } {
  if (total <= 0) return { step: 0, drift: 0 }
  const nearest = Math.round(position)
  return { step: ((nearest % total) + total) % total, drift: position - nearest }
}

const DEFAULT_DECK_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

/**
 * The parameters every spatial deck takes, whatever its shape.
 *
 * Spread into each primitive's schema so the controls, the grab and the motion are spelled — and
 * documented — once.
 */
export const DECK_PARAMETERS: ParameterSchema = {
  ...distanceParam,
  speed: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-speed' },
  duration: { type: 'time', default: '620ms', cssProperty: '--kui-duration' },
  ...TRIGGER_DELAY_PARAM,
  ease: { type: 'easing', default: DEFAULT_DECK_EASE, cssProperty: '--kui-ease' },
  /** Whether a pointer can move the deck by hand. */
  grab: { type: 'keyword', default: 'true', cssProperty: '--kui-grab', keywords: ['true', 'false'] },
  /*
   * How far the pointer travels, in pixels, to move the deck one place.
   *
   * A pixels-per-step mapping rather than pixels-per-degree, because a step is the unit everything
   * else here is in — the index, the offset, the snap — and a degree is not: the same drag would
   * move a six-item ring one place and a sixty-item ring ten, purely because the spacing changed.
   */
  travel: { type: 'number', default: '220', cssProperty: '--kui-travel', finite: true, minimum: 1 },
  /** Which elements are the slides. Unset means this element's own children. */
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
  /** Optional controls, resolved exactly as `step-progress` resolves its own. */
  controls: DECK_CONTROLS_PARAM,
  next: { type: 'text', default: '', cssProperty: '--kui-next' },
  prev: { type: 'text', default: '', cssProperty: '--kui-prev' },
  jump: { type: 'text', default: '', cssProperty: '--kui-jump' },
  /** A control that pauses and resumes `spin:`/`autoplay:`. See `PAUSE_PARAM` (`auto-motion.ts`). */
  pause: PAUSE_PARAM,
  /** `hover:none`: a resting pointer no longer pauses `spin:`/`autoplay:`. See `HOVER_PARAM`. */
  hover: HOVER_PARAM,
  /*
   * Continuous rotation: how long one full cycle of the deck takes. `0s` is off.
   *
   * A period rather than a speed because a period is what a designer can picture ("one turn every
   * forty seconds") and it is a `time`, which the attribute grammar already reads, clamps and
   * documents. A full cycle is every slide passing once — one revolution of a full ring — so adding a
   * card does not change how fast the ring turns. **Negative runs the other way**: `spin:-40s`. A
   * signed value rather than a `direction:` keyword so one row can say everything about its motion
   * in one token, which is what three rows at three speeds on one page want.
   */
  spin: { type: 'time', default: '0s', cssProperty: '--kui-spin' },
  /*
   * Stepped motion: how long the deck rests on each slide. When both are set `spin:` wins, because a
   * deck cannot be both gliding and resting. See `AUTOPLAY_PARAM` (`auto-motion.ts`).
   */
  autoplay: AUTOPLAY_PARAM,
  timer: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-timer' },
  /*
   * `lightbox:true`: a click on a card opens every card of this deck in the shared lightbox gallery,
   * at the card clicked. A drag still only moves the deck — its click is swallowed before it can
   * reach a card (`drag.ts`). The gallery itself lives in the showcase module; see
   * `core/deck-viewer.ts` for how a deck reaches it without importing it.
   */
  lightbox: DECK_LIGHTBOX_PARAM,
  scope: SCOPE_PARAM,
}

/** What a deck's shape contributes; everything else is shared. */
export interface DeckLayout {
  coastSpeed?(spinMs: number): number
  unwrapped?: boolean
  advanceBoth?: boolean
  /** Optional shape-specific pointer travel in pixels per card. */
  travelPx?: number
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
// eslint-disable-next-line max-lines-per-function, complexity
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

  const hostAttributes = createAttributeLedger(el)
  const hostStyles = createStyleLedger(el)
  for (const [name, value] of Object.entries(layout.hostAttributes ?? {})) hostAttributes.set(name, value)
  const slots: SlotLedgers = { attributes: new Map() }
  const ownedInert = new WeakSet<Element>()
  const attachment = layout.attach?.(hostStyles)
  const speed = params.is('speed') ? createDeckSpeed(ctx, hostStyles) : undefined
  let dragging = false
  let discrete = false
  let sampledPlace = 0
  let sampledPixel = 0

  /*
   * The deck's position, in places, as a real number. The integer index everything else keys off is
   * derived from it rather than stored beside it — two numbers that must agree is a bug waiting for
   * a drag to interrupt a click, and `snapPosition` is the one place that relationship lives. The
   * spin writes this same number, which is why a drag hands back to it with no snap.
   */
  let position = 0
  /** What the last full render saw, so a spin frame can skip re-resolving and re-marking. */
  let rendered = { step: -1, count: 1, nodes: [] as Element[] }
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

  const publishPosition = (step: number, drift: number): void => {
    /*
     * The continuous position is published *relative to the live step*, not as the raw running
     * total: `position` grows without bound across a long drag, and a deck at place 41.4 of six
     * slides is at the same place as one at 5.4. Rebasing here is what keeps the number a fact
     * about the deck rather than about how long someone has been spinning it, and it keeps the
     * value CSS subtracts (`--kui-step-position - --kui-step`) inside half a place either way.
     */
    hostStyles.set('--kui-step-position', (step + drift).toFixed(4))
    layout.view?.render?.(position)
    speed?.sample(layout.view?.pixelPosition?.() ?? physicalPosition(), discrete)
  }

  const physicalPosition = (): number => {
    const delta = position - sampledPlace
    sampledPixel -= (delta - Math.round(delta / rendered.count) * rendered.count) * travelPx
    sampledPlace = position
    return sampledPixel
  }

  const render = (): void => {
    if (frameView) {
      const nodes = [...resolveSlots()]
      if (nodes.length !== rendered.nodes.length || nodes.some((node, i) => node !== rendered.nodes[i])) {
        frameView.measure(nodes)
      }
    }
    // No `count > 0` guard anywhere below: `countSteps` floors its answer at 1, so a deck with no
    // slots at all still counts one place and nothing divides by zero.
    const count = total()
    const { step, drift } = snapPosition(position, count)
    hostAttributes.set('data-kui-step', String(step))
    hostStyles.set('--kui-step', String(step))
    // On the host as well as each slot (where the marker writes its own group's size), for a layout
    // whose *host* has to size itself from how many slides there are — a flat ring reserves a box
    // as wide as its own circle, and the slots cannot tell their parent that.
    hostStyles.set('--kui-item-count', String(count))
    if (!frameView) publishPosition(step, drift)
    marker.mark(step)
    if (frameView) publishPosition(step, drift)
    jumpMarker?.mark(step, drift)
    generated?.mark(step, drift)
    const nodes = [...resolveSlots()]
    if (layout.measure) measureItem(hostStyles, nodes)
    markFaces(nodes, count, drift)
    settleWrapped(nodes, count)
    attachment?.render(nodes, count)
    rendered = { step, count, nodes }
  }

  /**
   * Between step changes, update position, faces and cached control distances only. A step change
   * defers to the full render, which resolves controls and re-marks every slot's offset.
   */
  /** Controls that cache a live distance; filled once the jump marker and generated controls exist. */
  let distanceMarkers: ReadonlyArray<{ updateDistance(drift: number): void }> = []
  const renderFrame = (): void => {
    const { step, drift } = snapPosition(position, rendered.count)
    if (step !== rendered.step) {
      render()
      return
    }
    publishPosition(step, drift)
    for (const distanceMarker of distanceMarkers) distanceMarker.updateDistance(drift)
    markFaces(rendered.nodes, rendered.count, drift)
  }

  const placed = (next: number, count: number): number =>
    layout.view?.bound?.(next) ?? (layout.unwrapped ? next : wrapPlace(next, count))

  const motionParams = deckMotionParams(params, ctx, label)
  const generated = createDeckControls({
    el, params: motionParams, slides: originals, spatial: true,
    step: direction => stepTo(direction),
    jump: at => goTo(copies.length ? nearestPlace(at, position, originals.length) : atPlace(at)),
  })
  const { motion, pause, release: releaseMotion } = createDeckMotion({
    el,
    ctx,
    params: motionParams,
    label,
    generatedPause: generated?.pause,
    settleMs: effectDurationMs(params, 620),
    onAutoplayProgress: params.is('timer')
      ? (progress) => hostStyles.set('--kui-autoplay-progress', progress.toFixed(4)) : undefined,
    step(direction) {
      position = placed(Math.round(position) + direction, total())
      render()
    },
    spin: {
      advance(cycles) {
        position = placed(position + cycles * rendered.count, rendered.count)
        renderFrame()
      },
      setSpinning: (spinning) => hostAttributes.set(SPINNING_ATTR, String(spinning)),
    },
  })

  /** A person moved the deck. The motion yields first, so the stylesheet's transition is back. */
  const goTo = (next: number): void => {
    releaseDrag.interrupt()
    motion.interrupt()
    discrete = !dragging
    if (ctx.timeline === 'scroll' && discrete) hostAttributes.set(SPINNING_ATTR, 'false')
    position = layout.view?.bound?.(next) ?? next
    if (layout.view?.render && total() === rendered.count) renderFrame()
    else render()
    discrete = false
  }

  /*
   * Unlike `step-progress` there is no click-the-container fallback for naming a control to retire.
   * This container is *grabbable*: a press on it is the opening of a possible drag, and advancing
   * the deck on that press as well would mean every abandoned drag also stepped it.
   */
  const request = { el, ctx, params, label }
  const atPlace = (at: number): number => layout.unwrapped ? nearestPlace(at, position, total()) : at
  const stepTo = (direction: number): void => {
    goTo(placed(Math.round(position) + direction, total()))
  }
  const jump = bindControl(request, 'jump', (_node, at) => { if (at >= 0) goTo(atPlace(at)) })
  const jumpMarker = jump ? createStepMarker(() => queryDeckControls(el, ctx, jump.selector), undefined, total) : null
  distanceMarkers = [jumpMarker, generated].filter((distanceMarker) => distanceMarker != null)
  const groups = [
    bindControl(request, 'next', () => stepTo(1)),
    bindControl(request, 'prev', () => stepTo(-1)),
    jump,
    pause,
  ].filter((group): group is ControlGroup => group !== null)
  const releaseControls = delegateControls({ el, ctx, groups })

  /** Fresh screen travel at drag start; layouts without a view retain the rect comparison. */
  const screenTravel = (): 1 | -1 => {
    // The gesture holds this answer until release. Never measure cards in the spin/drag loop.
    layout.view?.measure(rendered.nodes)
    const measured = layout.view?.travelSign()
    if (measured !== undefined) {
      markFaces(rendered.nodes, rendered.count, snapPosition(position, rendered.count).drift)
      return measured
    }
    const centres = new Map<number, number>()
    for (const node of rendered.nodes) {
      const offset = Number(node.getAttribute('data-kui-step-offset'))
      if (Math.abs(offset) > 1) continue
      const box = node.getBoundingClientRect()
      centres.set(offset, box.left + box.width / 2)
    }
    return travelSign(centres.get(0) ?? 0, centres.get(1) ?? null, centres.get(-1) ?? null)
  }

  const releaseDrag = createRingDrag({
    unwrapped: layout.unwrapped,
    pickup: () => {
      const next = layout.view?.pickup?.(position)
      if (next !== undefined) { position = next; renderFrame() }
    },
    free: params.is('release', 'free'),
    coastSpeed: () => layout.coastSpeed!(motionParams.ms('spin')),
    moveFree: next => { position = next; renderFrame() },
    el,
    ctx,
    enabled: params.is('grab'),
    travelPx,
    total,
    positionOf: () => position,
    travelSign: screenTravel,
    ...dragCoordinates(layout),
    advanceBoth: layout.advanceBoth,
    moveTo: goTo,
    setDragging: (active) => {
      dragging = active
      hostAttributes.set(DRAGGING_ATTR, String(active))
      motion.hold(active)
    },
  })

  const releaseViewer = deckLightbox(
    params.is('lightbox'),
    { host: el, cards: resolveOriginals, doc: ctx.doc, reducedMotion: ctx.reducedMotion,
      activeCard: copies.length ? () => {
        const cards = resolveOriginals()
        return cards[clampStep(rendered.step, cards.length)]
      } : undefined },
    (message) => ctx.warn(`${label} ${message}`),
  )

  render()
  const releaseView = layout.view?.watch(() => {
    speed?.reset()
    if (layout.view?.render) {
      rendered.nodes = [...resolveSlots()]
      layout.view.measure(rendered.nodes)
      render()
      return
    }
    layout.view!.measure(rendered.nodes)
    markFaces(rendered.nodes, rendered.count, snapPosition(position, rendered.count).drift)
  // `motion.hold` is one boolean, so a flight that ends under a drag must not lift the drag's own.
  }, next => goTo(atPlace(next)), holding => motion.hold(holding || dragging))
  const releaseScroll = trackDeckScroll({ el, ctx, params, position: () => position,
    // A shape with real ends has n-1 places to cross, so the whole distance ends on its last card.
    count: () => layout.view?.bound?.(Infinity) ?? total(),
    dragging: () => dragging, resetSpeed: () => speed?.reset(),
    driving: active => hostAttributes.set(SPINNING_ATTR, String(active)),
    move: next => {
      releaseDrag.interrupt()
      hostAttributes.set(SPINNING_ATTR, 'true')
      position = layout.view?.bound?.(next) ?? next
      renderFrame()
    },
  })
  const glideNodes = (): Element[] => copies.length ? rendered.nodes.filter(node => !node.hasAttribute(RING_COPY_ATTR)) : rendered.nodes
  const releaseGlide = arrival?.(glideNodes(), {
    durationMs: effectDurationMs(params, 620),
    easing: waapiEasingValue(effectEasing(params, DEFAULT_DECK_EASE), el, ctx.warn)!,
    reducedMotion: ctx.reducedMotion,
  }, ctx.win)

  return () => {
    // While every card still stands where the viewer sees it, and before the glide lets go of it.
    if (el.getAttribute(ATTR.source) !== authored) recordDeckPoses(el as HTMLElement, glideNodes(), ctx.win)
    releaseGlide?.()
    releaseScroll()
    speed?.release()
    releaseView?.()
    releaseViewer()
    releaseDrag()
    releaseMotion()
    releaseControls()
    generated?.release()
    jumpMarker?.restore()
    marker.restore()
    for (const ledger of slots.attributes.values()) ledger.restore()
    slots.attributes.clear()
    restoreDrag()
    copies.forEach(node => node.remove())
    attachment?.release()
    hostAttributes.restore()
    hostStyles.restore()
  }
}
