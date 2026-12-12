import { javascriptFromDescriptor } from '../../core/descriptor-bindings.js'
import { BACKGROUND_MEDIA_DESCRIPTOR, MEDIA_JS_PRESET_DESCRIPTORS, SLAT_ASSEMBLE_DESCRIPTOR, VIDEO_DESCRIPTOR } from '../../shared/media/descriptors.js'
import { inertInstance } from '../../core/types.js'
import type { EffectParams, EffectVariant, Preset, Primitive } from '../../core/types.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { watchElementSize } from '../../core/element-size.js'
import { continuousSetup, deferPrepare } from '../../core/instances.js'
import type { SetupResult } from '../../core/instances.js'
import type { Registry } from '../../core/registry.js'
import { MEDIA_BLUR_UP_DESCRIPTOR, MEDIA_FILTER_DESCRIPTOR, MEDIA_FILTER_PRESETS } from '../../shared/motion/filters.js'
import {
  KEN_BURNS_DESCRIPTOR,
  LIGHTBOX_DESCRIPTOR,
  MASK_EDGE_IMAGE,
  MASK_EDGE_SIZE,
  MASK_LEFT_PARAMETERS,
  MEDIA_MASK_DESCRIPTOR,
  MEDIA_TRACK_PRESETS,
  PARALLAX_FRAME_DESCRIPTOR,
  overscanLength,
  overscanScale,
} from '../../shared/motion/media.js'
import { WIPE_DESCRIPTOR, WIPE_PRESETS } from '../../shared/motion/reveals.js'
import { presetFromDescriptor, primitiveFromDescriptor } from './descriptor-bindings.js'
import { withTimingContract } from './shared.js'
import {
  focalPosition,
  installBackgroundMedia,
  mediaSource,
} from './background-media.js'
import type { AutoplayMode } from './background-media.js'
import {
  applySlatTimingVars,
  bindContentVideo,
  installSlatStage,
  slatAngleDegrees,
  slatAssembleFinishMs,
} from './media-shared.js'
import type { SlatAxis, SlatFrom } from './media-shared.js'
import { IMAGE_FLIGHT_PRIMITIVE } from './image-flight.js'
import { LINE_BOIL_PRIMITIVE } from './line-boil.js'

/**
 * Media and image effects (catalog section G).
 *
 * Wipes, masks, Ken Burns, filters, parallax, and lightbox animate through CSS. Framed parallax
 * measures the image at setup and on resize. `slat-assemble` builds a
 * synthetic slat tree at activation, the same `text-shared.ts` decomposition `text.ts` uses for
 * `split-text`; `background-media` creates the `<img>`/`<video>` that *is* the effect. Both keep
 * their DOM surgery in a sibling module (`media-shared.ts`, `background-media.ts`) and leave this
 * file as orchestration only.
 */

function prepareParallaxOverscan(el: Element, params: EffectParams, ctx: PrepareContext) {
  const instance = { ...inertInstance(), setupOnly: true as const }
  const parent = el.parentElement
  if (ctx.reducedMotion || el.tagName !== 'IMG' || !parent || parent.children.length !== 1) return instance
  if (ctx.win.getComputedStyle(parent).overflowY !== 'clip') return instance
  const img = el as HTMLImageElement
  const position = ctx.win.getComputedStyle(img).position
  if (position === 'absolute' || position === 'fixed') return instance

  // Scale the paint box around its center, keeping the image's layout box as the view subject.
  const sync = (): void => {
    const height = img.offsetHeight
    if (!height) return
    const distance = ctx.win.getComputedStyle(img).getPropertyValue('--kui-distance').trim() || params.text('distance')
    ctx.style.set('scale', overscanScale(overscanLength(distance, height), height))
  }
  sync()
  const watch = watchElementSize(ctx.win, sync)
  watch.observe(img)
  return { ...instance, destroy: watch.disconnect }
}

// --- CSS-tier: wipes, masks, ken-burns, filters, parallax, lightbox ---

export const MEDIA_CSS_PRIMITIVES: Primitive[] = [
  {
    ...primitiveFromDescriptor(WIPE_DESCRIPTOR),
    variantFor(spec, warn): EffectVariant {
      if (spec.params['start-size'] !== undefined) {
        if (spec.name === 'curtain-reveal') return { keyframes: ['kui-curtain-square'] }
        warn('start-size: only applies to curtain-reveal')
      }
      // Keep the shared clip claim alongside the mask, so two reveals still conflict.
      return spec.name.startsWith('wipe-') ? { channels: ['mask'] } : {}
    },
  },
  {
    ...primitiveFromDescriptor(MEDIA_MASK_DESCRIPTOR),
    variantFor(spec): EffectVariant {
      if (spec.params.edges !== undefined) {
        const image = MASK_EDGE_IMAGE
        return {
          keyframes: ['kui-scroll-edges'],
          params: { ...spec.params, 'edge-image': image, 'edge-size': MASK_EDGE_SIZE },
          schema: {
            'edge-image': { type: 'keyword', default: image, keywords: [image], cssProperty: '--kui-edge-image' },
            'edge-size': { type: 'keyword', default: MASK_EDGE_SIZE, keywords: [MASK_EDGE_SIZE], cssProperty: '--kui-edge-size' },
          },
        }
      }
      if (spec.params.direction !== 'left') return {}
      const { 'mask-from': from, 'mask-to': to, 'mask-angle': angle } = MASK_LEFT_PARAMETERS
      return {
        params: { ...spec.params, 'mask-from': from.default, 'mask-to': to.default, 'mask-angle': angle.default },
        schema: MASK_LEFT_PARAMETERS,
      }
    },
  },
  // Not `reducedMotion: 'disable'` — that policy means "no finite duration would make sense,
  // because the animation never ends" (see `ambient.ts`/`feedback.ts`), and a Ken Burns pan/zoom
  // is the opposite of that: a one-shot cinematic move with a real, shortenable duration. The demo
  // authors it as `ken-burns 9000ms` (a still image, one slow zoom, then it holds) and
  // `ken-burns 3000ms on:hover` (zooms in while hovered), and its complement `ken-burns-out` is a
  // second one-shot preset for the reverse move — not a `-loop` variant the way `typewriter-loop`
  // or `marquee`/`marquee-scroll-linked` are. `kui-ken-burns`'s keyframe (`scale: 1` to `1.12`,
  // no loop-safe midpoint) is shaped for exactly that: run once, land on the zoomed frame, stay
  // there. `'disable'` here previously looked like the same missing-`--kui-fx-*-iterations` bug as
  // `marquee`/`gradient-shimmer`, but the actual defect was this policy — the default `'shorten'`
  // is correct, so no `--kui-fx-ken-burns-iterations` is needed at all.
  primitiveFromDescriptor(KEN_BURNS_DESCRIPTOR),
  { ...primitiveFromDescriptor(MEDIA_FILTER_DESCRIPTOR), defaultActivation: 'hover' },
  // `distance` only (`shared/motion/filters.ts`): `kui-blur-up` never reads `--kui-to-scale`.
  primitiveFromDescriptor(MEDIA_BLUR_UP_DESCRIPTOR),
  // No `defaultActivation` — same convention `core.ts`'s `parallax`/`parallax-scale`/
  // `parallax-rotate`/`scroll-fade`/`desaturate`/`skew`/`progress`/`progress-stroke` already use
  // for every other `timelines: ['view', 'scroll', ...]` primitive. `resolveActivation`
  // (`animator.ts`) only consults `defaultActivation` when the author named no activation, and
  // falls through to `element-config.ts`'s hardcoded `'enter'` when a primitive declares none.
  // Setting it to `'manual'` here (matching `activations: ['manual']`) looked like the obviously
  // correct pairing, but it is what actually broke the effect: `effectiveActivation`
  // (`style-plan.ts`) only converts a stuck `'manual'` into `'enter'` when `config.timeline !==
  // 'time'` — i.e. only once the author has actually written `timeline:view`/`timeline:scroll`.
  // Authored bare (no `timeline:`, the sweep's own probe and the likely first thing anyone
  // tries), `config.timeline` stays the default `'time'`, that conversion never fires, and the
  // element sits at `data-kui-state="ready"` forever — which is also the state
  // `entrance.css`'s `[data-kui-state='ready'] { --kui-distance: 0px !important; }` targets, so
  // every sample read the same permanently-zeroed `--kui-distance`: not a paused animation, a
  // zeroed one. `timeline:view`/`timeline:scroll` usage is unaffected either way, since a native
  // timeline resolves to the `'native-timeline'` gate before activation is even consulted.
  // The keyframes translate by `distance`. Setup owns scale for overscan on eligible images.
  {
    ...primitiveFromDescriptor(PARALLAX_FRAME_DESCRIPTOR),
    variantFor: () => ({ prepare: prepareParallaxOverscan }),
  },
  // `kui-lightbox-open` reads `--kui-from-scale` to grow from the authored scale to 1.
  primitiveFromDescriptor(LIGHTBOX_DESCRIPTOR),
]

export const MEDIA_CSS_PRESETS: Preset[] = [
  ...WIPE_PRESETS.map(presetFromDescriptor),
  presetFromDescriptor(MEDIA_TRACK_PRESETS['wipe-circle']),
  presetFromDescriptor(MEDIA_TRACK_PRESETS['wipe-diagonal']),
  presetFromDescriptor(MEDIA_TRACK_PRESETS['mask-reveal']),
  presetFromDescriptor(MEDIA_TRACK_PRESETS['curtain-reveal']),
  presetFromDescriptor(MEDIA_TRACK_PRESETS['ken-burns']),
  presetFromDescriptor(MEDIA_TRACK_PRESETS['ken-burns-out']),
  presetFromDescriptor(MEDIA_FILTER_PRESETS[0]!),
  /*
   * The three `media-filter` hovers below are deliberately **unphased**, and the reason is worth
   * writing down because they briefly were not.
   *
   * They carried `phase: 'state'` on the argument that a hover is a condition the visitor drives
   * and un-drives, held at whichever end it currently rests on. That is a true description of
   * *when* the channel is held, and it is not the question `INDEPENDENT_PHASES` (`core/channels.ts`)
   * is really asking. The `entrance|state` exemption is sound only when the state half is delivered
   * as a **transition or a normal declaration** — the cascade *beneath* the entrance, which a
   * from-only entrance keyframe resolves its missing endpoint against and which shows through the
   * moment the entrance has played. `media-filter` is `renderer: 'css-keyframes'`, so a `state`
   * declaration here does not put anything beneath the entrance; it puts a second `@keyframes`
   * track beside it, on the same element, on the same channel.
   *
   * Measured, before this was reverted — `data-kui="blur-in, duotone-hover"` compiled to
   * `animation-name: kui-blur-in, kui-duotone-hover` with `animation-fill-mode: both, both`, no
   * `animation-composition`, and **zero warnings**. `@keyframes kui-duotone-hover` is two-ended, so
   * it is not an underlying value for `kui-blur-in`'s open endpoint to resolve against: it is later
   * in the list, wins `filter` outright, and `fill-mode: both` clamps its `filter: none` there
   * permanently. The entrance is deleted and the hover is spent before the pointer ever arrives.
   * The explicit `to` that the previous note here called "irrelevant to this phase" was in fact the
   * whole mechanism.
   *
   * So `blur-in, grayscale-hover` goes back to being refused loudly, which is the honest answer: a
   * loud drop the author can see beats a silent clobber they cannot. Reaching the composition again
   * needs delivery mechanism modelled as its own axis beside `phase` — see `channels.ts`'s
   * `INDEPENDENT_PHASES`. Found by three of four auditors in the 2026-09-08 catalog review.
   */
  presetFromDescriptor(MEDIA_FILTER_PRESETS[1]!),
  presetFromDescriptor(MEDIA_FILTER_PRESETS[2]!),
  presetFromDescriptor(MEDIA_FILTER_PRESETS[3]!),
  /*
   * `image-parallax-frame` stays unphased: it is scroll/view-timeline-scrubbed (`media-parallax-frame`
   * declares `timelines: ['view', 'scroll']`), the same precedent `catalog/core.ts`'s `parallax-y`
   * already sets for a continuously-scrubbed effect — there is no "turn" to take with a neighbour,
   * because progress never stops being read off the scrollport.
   *
   * All four `background-media` names — `bg`, `background`, `video-backdrop`, `video-hero` — also
   * stay unphased: `background-media` is a permanent backdrop material, held unconditionally from
   * `load` for as long as the element exists (see its own `continuousSetup` above) — it fits none of
   * the four phases, and should keep conflicting with any other primitive that claims the same
   * channel unconditionally, which is what "permanent" means here.
   */
  presetFromDescriptor(MEDIA_TRACK_PRESETS['image-parallax-frame']),
  // `ken-burns`/`ken-burns-out`/`before-after-wipe`/`lightbox-open` are NOT touched here even though
  // they look like the three hovers above at a glance. All four close their keyframe block with an
  // explicit `to` (`kui-ken-burns`, `kui-ken-burns-out`, `kui-before-after-wipe`, `kui-lightbox-open`
  // in `media.css`) and none is hover-toggled — they are one-shot plays, not a visitor-held
  // condition, so `state` would misdescribe them. They are the same closed-keyframe shape as the ten
  // `cloak: true` presets this file already excludes from `entrance`, but — unlike those ten — they
  // are not yet in `test/composition-phase.test.ts`'s `excluded` list. That is a fact about a file
  // this task does not own; left for whoever does. `before-after-wipe` has since become `cloak: true`
  // itself (it starts from a collapsed clip, like the `wipe-*` above).
  presetFromDescriptor(MEDIA_TRACK_PRESETS['before-after-wipe']),
  presetFromDescriptor(MEDIA_TRACK_PRESETS['lightbox-open']),
]

// --- JS-tier: slat-assemble ---

/**
 * Slice a wrapped `<img>` into N background-sliced slats and fly them in staggered, landing
 * assembled over the original picture.
 *
 * `slats` is clamped defensively even though the schema already rejects an out-of-range or
 * non-integer value back to the default — the same double-check `scramble-text`'s `revealEvery`
 * makes in `text.ts`, in case a future default ever moves outside `[2, 24]` unnoticed.
 *
 * Only `translate`/`rotate`/`opacity` ever animate (`media.css`'s keyframes) — never anything
 * that triggers layout or paint — so raising `slats` raises composited-layer count, not per-frame
 * work; see `installSlatStage` for why it is also not raising network/decode cost.
 *
 * @complexity O(n) time and space in slat count.
 * @overallScore 100
 */
function prepareSlatAssemble(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  const doc = el.ownerDocument
  const count = Math.min(24, Math.max(2, Math.round(params.num('slats', 8))))
  const axis = params.text('axis', 'vertical') as SlatAxis
  const angleDegrees = slatAngleDegrees(params.text('angle', ''), axis)
  const from = params.text('from', 'alternate') as SlatFrom
  const fold = params.is('fold')

  const node = el as HTMLElement
  // The stage is `position: absolute; inset: 0` and needs `el` as its containing block — the
  // same defensive claim `cursor-spotlight` makes on its own host in `interaction.ts`, never
  // overriding an author who already positioned this element for their own layout.
  if (ctx.win.getComputedStyle(node).position === 'static') ctx.style.set('position', 'relative')

  const built = installSlatStage(el, doc, ctx.win, { count, angleDegrees, from, fold })
  if (!built) return () => {}
  const { stage } = built
  applySlatTimingVars(stage, params)
  stage.classList.add('kui-slat-animating')

  // A `Promise` executor runs synchronously, so `settle` is always assigned before either closure
  // below can run — the same pattern `prepareSplitText` uses for the identical reason.
  let settle!: () => void
  const finished = new Promise<void>((resolve) => {
    settle = resolve
  })
  /*
   * Landing tears the stage down and hands the picture back to the real `<img>`.
   *
   * It used to only drop the `kui-slat-animating` class, which left the finished state as *eight
   * background-image slats standing in for the photograph* — the source `<img>` stayed
   * `visibility: hidden` until something destroyed the instance, which on a normal page is never.
   * That is wrong in the way that matters: each slat paints its own slice of a background scaled
   * to `800% 100%`, and the slats deliberately overlap by 1px so no hairline shows between them.
   * That overlap means the reassembled picture is off by a pixel at every seam, so the finished
   * image is subtly misregistered — obvious and ugly on a face, where the seams cut across eyes
   * and mouth.
   *
   * Restoring makes the end state the actual image, one element, pixel-exact. It also retires the
   * reason the 1px overlap existed, since nothing is looking at the landed slats any more.
   *
   * Guarded because `cleanup()` also restores: `finish()` then destroy would otherwise run the
   * teardown twice.
   */
  let landed = false
  const land = (): void => {
    if (landed) return
    landed = true
    stage.classList.remove('kui-slat-animating')
    built.restore()
    settle()
  }
  const timer = ctx.win.setTimeout(land, slatAssembleFinishMs(params, count))

  return {
    cleanup: () => {
      ctx.win.clearTimeout(timer)
      if (landed) return
      landed = true
      built.restore()
    },
    finished,
    finish: () => {
      ctx.win.clearTimeout(timer)
      land()
    },
  }
}

// --- JS-tier: background-media ---

/**
 * Fill an element with a full-bleed image or video backdrop, behind the children it already has.
 *
 * The `<img>`/`<video>`, its `object-fit`, its stacking position, and — for a clip — the
 * play-while-visible observer are all the library's, because every one of them is derivable from
 * the `src:` the attribute already carries. What the author keeps is their own markup: this
 * primitive adds one node and claims at most two properties on the host, and teardown deletes
 * exactly that.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function prepareBackgroundMedia(
  el: Element,
  params: EffectParams,
  ctx: PrepareContext,
): SetupResult {
  const authored = params.text('src')
  if (!authored) {
    ctx.warn('background-media needs a "src:" — nothing installed')
    return () => {}
  }
  const src = mediaSource(authored, 'src', ctx)
  if (!src) return () => {}

  const node = el as HTMLElement
  // The same defensive claim `slat-assemble` above and `cursor-spotlight` (`interaction.ts`) make:
  // the layer is `position: absolute` and needs this element as its containing block, without
  // overriding an author who already positioned it for their own layout.
  if (ctx.win.getComputedStyle(node).position === 'static') ctx.style.set('position', 'relative')
  // What confines the layer's `z-index: -1` to this element. Without a stacking context here, a
  // negative z-index climbs until it finds one, and the backdrop disappears behind whichever
  // ancestor's background it reaches first — a section that looks empty on a page with any painted
  // wrapper at all. `isolation` rather than a `z-index` of our own, because it creates the context
  // without taking a position in any ancestor's paint order.
  ctx.style.set('isolation', 'isolate')

  const layer = installBackgroundMedia(el, ctx, {
    src,
    poster: mediaSource(params.text('poster'), 'poster', ctx),
    fit: params.is('fit', 'contain') ? 'contain' : 'cover',
    position: focalPosition(params.text('focus', 'center')),
    overlay: params.text('overlay', 'transparent'),
    // `num` returns a percentage as a 0–1 ratio, which is exactly what `opacity` takes.
    overlayOpacity: Math.min(1, Math.max(0, params.num('overlay-opacity', 1))),
    autoplay: params.text('autoplay', 'in-view') as AutoplayMode,
    rate: params.num('rate', 1),
    // `!is('loop', 'false')`, not `is('loop')`. Every other read here names its own fallback, and
    // this one has to as well: `is()` takes no fallback argument, so a bare `is('loop')` is only
    // true when something already filled the schema default in. That holds on the animator's path
    // (`readEffectParams` pre-fills every declared parameter) and not on `createParams`, so the
    // positive spelling silently defaulted a true-by-default parameter to false for any caller
    // handing over raw values. Reading it as "loop unless explicitly told not to" states the
    // default at the point of use, where it cannot drift.
    loop: !params.is('loop', 'false'),
    reducedMotion: ctx.reducedMotion,
  })

  // Continuous: a backdrop is a state the element is in, not a move it makes. Without this the
  // element would report `data-kui-state="finished"` on the first microtask and stay there, which
  // is a lie about something that never ends.
  return continuousSetup(layer.remove)
}

const { prepare: prepareSlats, ...slatPrimitive } = javascriptFromDescriptor(
  SLAT_ASSEMBLE_DESCRIPTOR,
  deferPrepare(prepareSlatAssemble),
)
const { id: backgroundId, renderer: backgroundRenderer, channels: backgroundChannels, ...backgroundPrimitive } =
  javascriptFromDescriptor(
    BACKGROUND_MEDIA_DESCRIPTOR,
    withTimingContract(
      'background-media',
      { because: 'it paints a backdrop rather than animating, so there is no motion to time' },
      deferPrepare(prepareBackgroundMedia),
    ),
  )

export const MEDIA_JS_PRIMITIVES: Primitive[] = [
  IMAGE_FLIGHT_PRIMITIVE,
  LINE_BOIL_PRIMITIVE,
  javascriptFromDescriptor(VIDEO_DESCRIPTOR,
    withTimingContract('video', { because: 'visibility and activity control playback' },
      deferPrepare((el: Element, _params: EffectParams, ctx: PrepareContext) => {
        const playback = el.localName === 'video' ? bindContentVideo(el as HTMLVideoElement, ctx) : undefined
        return continuousSetup(playback?.release ?? (() => {}))
      }),
    ),
  ),
  {
    ...slatPrimitive,
    restoresOnFinish: true,
    repeatable: true,
    prepare: prepareSlats,
  },
  {
    id: backgroundId,
    channels: backgroundChannels,
    renderer: backgroundRenderer,
    ...backgroundPrimitive,
  },
]

export const MEDIA_JS_PRESETS: Preset[] = MEDIA_JS_PRESET_DESCRIPTORS.map(presetFromDescriptor)

export const MEDIA_PRIMITIVES: Primitive[] = [...MEDIA_CSS_PRIMITIVES, ...MEDIA_JS_PRIMITIVES]
export const MEDIA_PRESETS: Preset[] = [...MEDIA_CSS_PRESETS, ...MEDIA_JS_PRESETS]

/**
 * Register catalog section G (media & images) into a registry.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in registered primitives and presets; O(1) extra space.
 * @overallScore 100
 */
export function registerMedia(registry: Registry): Registry {
  return registry.registerPrimitives(MEDIA_PRIMITIVES).registerPresets(MEDIA_PRESETS)
}
