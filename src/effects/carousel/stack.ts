import { javascriptFromDescriptor } from '../../core/descriptor-bindings.js'
import { SPATIAL_STACK_DESCRIPTOR, STACK_PRESET_DESCRIPTORS } from '../../shared/carousel/descriptors.js'
import { attributeChannel } from '../../core/types.js'
import type { Cleanup, EffectParams, Preset, Primitive } from '../../core/types.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { deferPrepare } from '../../core/instances.js'
import { prepareSpatialDeck } from './deck.js'
import { deckSourceVariant } from './sources.js'
import { stackFace, stackPlace } from '../../shared/carousel/stack.js'
import { repeatDirectImages } from './row-copies.js'

/**
 * A deck of cards receding diagonally into depth — the front card large and sharp, each one behind
 * it stepped up and to the side, smaller, softer and fainter — that cycles forward: the front card
 * leaves toward the viewer and the next one comes up to take its place.
 *
 * ## Why a primitive of its own, sharing the ring's deck
 *
 * The *index* is the ring's exactly: N slots, a live one, a signed place for every other, a real-
 * valued position a drag moves between two places, `next:`/`prev:`/`jump:`, the keyboard, `spin:`
 * and `autoplay:`. All of that is `deck.ts`, shared, so the two can never disagree about where a
 * deck is. What differs is not a parameter of the ring's shape but a different shape:
 *
 * - **It is linear, not circular.** A ring spaces its slots by `arc / count` and has no front or
 *   back in the index; a stack has a front, and the slots behind it are *further*, not *around*.
 *   Not one of the ring's seven geometry parameters (`tilt`, `arc`, `radius`, `gap`, `perspective`,
 *   `facing`, `plane`) means anything for it, and none of its six means anything for a ring.
 * - **It paints more channels.** Receding cards blur and fade, so a stack writes `filter` and
 *   `opacity` on its slots as well as `transform`. Declaring those on the ring primitive would have
 *   made every existing `carousel-3d` start colliding with any opacity or filter effect composed
 *   beside it — a behaviour change to four shipped names in order to add a fifth.
 *
 * So: one deck, two primitives, each declaring only its own geometry and its own channels.
 *
 * ## Which cards are showing
 *
 * The marker publishes circular offsets (`-N/2 … N/2`), which suits a ring. A stack reads them
 * shifted — `mod(offset + 1, N) - 1`, in `carousel.css` — onto `-1 … N-2`: the live card at 0,
 * `depth` cards visible behind it, and exactly one place *in front*, for the card that has just
 * left. The wrap from the front to the back therefore happens between `-1` (faded out in front)
 * and `N-2` (faded out behind), so a card being recycled never crosses the visible stack. With
 * fewer than `depth + 3` cards the back slot is still visible when it arrives, and the recycled card
 * fades in there as it lands, which is the honest limit of a short deck.
 */

export { stackFace, stackPlace }

const MIN_STACK_AUTOPLAY_MS = 500

function prepareFan(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  if (params.is('travel', 'auto')) ctx.warn('carousel-stack travel:auto is not available on shape:fan — using 220')
  return prepareSpatialDeck(el, params, ctx, {
    id: 'spatial-stack', label: 'carousel-stack', measure: false, minAutoplayMs: MIN_STACK_AUTOPLAY_MS,
    hostAttributes: { 'data-kui-stack-shape': 'fan' },
    // Match the opacity ramp in CSS. On short decks only the inner pair splays out.
    faceOf(...[place, , count]) {
      return Math.abs(place) < Math.min(2.5, Math.max(1.5, count - 2.5)) ? 'front' : 'back'
    },
    repeat: originals => repeatDirectImages(el, originals, params.num('copies', 1), ctx.warn),
  })
}

/**
 * Drive a stack. All of the index is `deck.ts`'s; the layout contributes its face test.
 *
 * @complexity O(n) per flip and per frame in the slot count; O(n) space in slots ever touched.
 */
function prepareSpatialStack(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  if (params.is('shape', 'fan')) return prepareFan(el, params, ctx)
  const depth = params.num('depth', 3)
  const swipe = params.is('leave', 'swipe')
  let travelPx: number | undefined
  if (params.is('travel', 'auto')) {
    const leaveX = params.text('leave-x', '300px').toLowerCase()
    const pixels = leaveX.endsWith('px') ? Math.abs(Number(leaveX.slice(0, -2))) : NaN
    if (swipe && Number.isFinite(pixels) && pixels >= 1) travelPx = pixels
    else ctx.warn('carousel-stack travel:auto requires leave:swipe and a pixel leave-x: of at least 1px in magnitude — using 220')
  }
  return prepareSpatialDeck(el, params, ctx, {
    id: 'spatial-stack',
    label: 'carousel-stack',
    minAutoplayMs: MIN_STACK_AUTOPLAY_MS,
    faceOf: (place, offset, count) => {
      if (!swipe) return stackFace(offset, offset - place, count, depth)
      const ahead = stackPlace(offset, count) - (offset - place)
      return ahead > -1 && ahead < depth + 1 ? 'front' : 'back'
    },
    advanceBoth: swipe,
    travelPx,
    hostAttributes: {
      ...(swipe ? { 'data-kui-stack-leave': 'swipe' } : {}),
      ...(params.is('pile', 'flat') ? { 'data-kui-stack-pile': 'flat' } : {}),
    },
    placeOf: stackPlace,
    measure: false,
  })
}

/**
 * The stack primitive.
 *
 * `skew` for the `transform` shorthand (the scale and the diagonal step compose in one function
 * list), `opacity` and `filter` for the recession, `discrete` for the host's `display: grid` — the
 * same reasoning `SPATIAL_RING_PRIMITIVE` gives for its own pair, widened by what a stack paints.
 * `reducedMotion: 'shorten'` for the same reason as the ring: the deck must keep working, and the
 * base.css policy shortens the marked host's slot transitions, while `deck.ts` starts any
 * auto-motion paused.
 */
export const SPATIAL_STACK_PRIMITIVE: Primitive = {
  ...javascriptFromDescriptor(SPATIAL_STACK_DESCRIPTOR, deferPrepare(prepareSpatialStack)),
  variantFor: spec => ({ channels: [...(deckSourceVariant(spec).channels ?? []),
    ...(spec.params.shape === 'fan' ? [attributeChannel('data-kui-stack-shape'), 'transform-origin'] : [
      ...(spec.params.leave === 'swipe' ? [attributeChannel('data-kui-stack-leave'), '--kui-stack-swipe-sign'] : []),
      ...(spec.params.pile === 'flat' ? [attributeChannel('data-kui-stack-pile')] : []),
    ])] }),
}

/**
 * `carousel-stack` — the family name first, the shape second, as `carousel-fade`/`carousel-slide`/
 * `carousel-3d` already read. One name: the diagonal's direction is two signed lengths (`shift:`,
 * `rise:`), so a left-hand or downward stack is a parameter, not a catalogue entry. `requiresOwnSubtree`,
 * `phase: 'idle'` and `cloak: true` for the reasons `CAROUSEL_PRESETS` gives for the ring.
 */
export const STACK_PRESETS: Preset[] = STACK_PRESET_DESCRIPTORS.map((preset) => ({ ...preset }))
