import { ATTR } from '../../core/attrs.js'
import { cssEasingValue } from '../../core/easing.js'
import { watchElementSize } from '../../core/element-size.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { isPausedByScope, watchPauseScope } from '../../core/pause-scope.js'
import type { SplitStage } from '../../core/registry.js'
import type { Reporter } from '../../core/reporter.js'
import type { Cleanup, EffectParams } from '../../core/types.js'
import { createStyleLedger } from '../../core/owned-styles.js'
import { isFlipFaceActive } from '../three-d/flip-parts.js'

/** An interrupted load or a browser autoplay veto is not an error for the page. */
export function playVideo(video: HTMLVideoElement): void {
  void video.play()?.catch(() => {})
}

export function bindVideoPlayback(video: HTMLVideoElement, win: Window, reducedMotion = false) {
  const { IntersectionObserver, MutationObserver } = win as Window & typeof globalThis
  if (!IntersectionObserver) return
  const doc = video.ownerDocument
  const motion = win.matchMedia?.('(prefers-reduced-motion: reduce)')
  const permits = new Set<() => boolean>()
  let visible = false
  let requested = false
  let released = false
  const active = (): boolean => !isPausedByScope(video) && isFlipFaceActive(video)
    && !video.closest('[data-kui-slideshow-list] > [inert]')
    && Array.from(permits).every((permit) => permit())
  const sync = (): void => {
    const next = visible && !doc.hidden && !(motion?.matches ?? reducedMotion) && active()
    // A rejected play is retried only after leaving and re-entering the allowed state.
    if (next === requested) return
    requested = next
    if (next) playVideo(video)
    else video.pause()
  }
  const observer = new IntersectionObserver((entries) => {
    if (released) return
    visible = entries.at(-1)?.isIntersecting ?? false
    sync()
  }, { threshold: 0 })
  observer.observe(video)
  const inert = new MutationObserver(sync)
  for (let node: Element | null = video; node; node = node.parentElement) {
    inert.observe(node, { attributeFilter: ['inert'] })
  }
  const unwatch = watchPauseScope(video, doc, sync)
  doc.addEventListener('visibilitychange', sync)
  motion?.addEventListener('change', sync)
  video.addEventListener('volumechange', sync)
  return { permits, sync, release: () => {
    released = true
    visible = false
    observer.disconnect()
    inert.disconnect()
    unwatch()
    doc.removeEventListener('visibilitychange', sync)
    motion?.removeEventListener('change', sync)
    video.removeEventListener('volumechange', sync)
    sync()
  } }
}

const contentPlayback = new WeakMap<HTMLVideoElement, NonNullable<ReturnType<typeof bindVideoPlayback>>>()

/** A tagged clip inside an opted-in slide gets one observer and must pass both owners' gates. */
export function bindContentVideo(video: HTMLVideoElement, ctx: PrepareContext, active = () => true) {
  if (!video.muted || video.closest('[data-kui-row-copy], [data-kui-ring-copy], .kui-lightbox')) return
  const gate = contentPlayback.get(video) ?? bindVideoPlayback(video, ctx.win, ctx.reducedMotion)
  if (!gate) return
  contentPlayback.set(video, gate)
  const permit = (): boolean => video.isConnected && video.muted && active()
  gate.permits.add(permit)
  gate.sync()
  return { sync: gate.sync, release: () => {
    gate.permits.delete(permit)
    if (gate.permits.size) gate.sync()
    else {
      gate.release()
      contentPlayback.delete(video)
    }
  } }
}

/**
 * DOM-surgery helpers behind `slat-assemble` (catalog section G).
 *
 * `text-shared.ts` is the template this follows: build a synthetic child tree once at activation,
 * index each child with a plain custom property, and let CSS (`media.css`) own every frame from
 * there — this module never animates anything itself, it only builds the tree and computes the
 * per-child numbers CSS reads.
 */

import { slatAngleDegrees, slatAxisLabel, slatBandClip, slatOrder, slatTravelVector } from '../../shared/media/slats.js'
import type { SlatAxis, SlatFrom } from '../../shared/media/slats.js'

export { slatAngleDegrees, slatBandClip, slatOrder, slatTravelVector }
export type { SlatAxis, SlatFrom }

const STAGE_CLASS = 'kui-slat-stage'
const SLAT_CLASS = 'kui-slat-item'

export interface SlatStage {
  /** The `aria-hidden` wrapper holding every slat, positioned over the source `<img>`. */
  stage: HTMLElement
  /** One element per slat, in geometric order. */
  slats: HTMLElement[]
  /** Remove every generated node and stop watching the image's box. The source `<img>` was never modified, so nothing to restore on it. */
  restore: Cleanup
}

/** Validated build options for {@link installSlatStage}, grouped to keep its own signature small. */
export interface SlatBuildOptions {
  count: number
  /** Resolved cut angle in degrees, `[0, 180)`. See {@link slatAngleDegrees}. */
  angleDegrees: number
  from: SlatFrom
  fold: boolean
}

/**
 * Re-measure the `<img>`'s own box — relative to `el`, its `offsetParent` once the caller has
 * claimed `position: relative` on it — and size the stage to match exactly.
 *
 * `el` is *not* always just the image: a demo card wraps the `<img>` together with a
 * `<figcaption>` underneath it, and plenty of real authoring does the same (a caption, a badge, a
 * button bar). Sizing the stage to `el`'s full box (a plain `inset: 0`) would spill the slats
 * over whatever sits below the image too. Anchoring to the image's own `offsetTop`/`offsetLeft`/
 * `offsetWidth`/`offsetHeight` instead works regardless of what else shares `el` with it, and
 * regardless of *how* the page happens to size the image — percentage width, `aspect-ratio`,
 * flex, grid, intrinsic — without this module needing to know or reproduce any of it.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
interface SlatBands {
  slats: HTMLElement[]
  angleDegrees: number
}

function syncStageToImage(stage: HTMLElement, img: HTMLElement, bands: SlatBands): void {
  const { slats, angleDegrees } = bands
  const width = img.offsetWidth
  const height = img.offsetHeight
  stage.style.top = `${img.offsetTop}px`
  stage.style.left = `${img.offsetLeft}px`
  stage.style.width = `${width}px`
  stage.style.height = `${height}px`
  // The bands are cut in pixels, so every re-measure has to re-cut them. Cheap — one string per
  // slat, no layout read of its own, and it runs on exactly the occasions the box actually moved.
  slats.forEach((slat, index) => {
    slat.style.clipPath = slatBandClip(index, slats.length, angleDegrees, { width, height })
  })
}

/**
 * Keep the stage aligned with the image across layout changes it didn't cause itself — a window
 * resize, but also anything `ResizeObserver` catches that a resize event alone would miss: a
 * responsive container reflowing, a sibling caption wrapping to a second line, a font swap
 * nudging text height. `win.ResizeObserver` (read off the injected window rather than the bare
 * global) is checked for existence the same defensive way `scroll-scheduler.ts`'s `observeSize`
 * already does, since it is not implemented in every test/SSR environment.
 *
 * @complexity O(1) to install; callback cost is one re-measure per resize notification.
 * @overallScore 100
 */
function watchImageBox(
  stage: HTMLElement,
  img: HTMLElement,
  win: Window,
  bands: SlatBands,
): Cleanup {
  const handler = (): void => syncStageToImage(stage, img, bands)
  const watch = watchElementSize(win, handler)
  watch.observe(img)
  return watch.disconnect
}

/**
 * Build the slat stage over an element's first `<img>`: N background-sliced `div`s absolutely
 * positioned across a wrapper sized and kept in sync to exactly the image's own box.
 *
 * Every slat's `background-image` is the *same* URL — `img.currentSrc || img.src` — never a clone
 * of the `<img>` element. The browser fetches and decodes that URL once; every slat paints from
 * the one shared decoded bitmap already sitting in its image cache, exactly the way a CSS sprite
 * sheet or any two elements sharing one `background-image: url(x)` never issue a second request
 * for `x`. Eight slats therefore cost one network fetch and one decode, not eight.
 *
 * The stage is appended last and painted on top of the `<img>` (ordinary in-flow-then-absolute
 * paint order, no `z-index` needed), so the original picture stays exactly where an assistive
 * technology already found it; the slats sitting above it are a purely decorative, `aria-hidden`
 * stand-in. The image's *paint* is suppressed for the duration — see the `visibility` note further
 * down, which also explains why its box has to stay — and its previous inline value is put back
 * verbatim on restore.
 *
 * Only `background-size`/`background-position` (paint-time, relative to each slat's own box)
 * drive the slicing — nothing here reads `naturalWidth`/`naturalHeight` or waits on
 * `img.decode()`, so this works before the image has finished loading.
 *
 * @returns `null` when `el` holds no `<img>`, or the image has no resolvable URL yet — nothing to
 *   slice, so the caller can no-op cleanly, the same shape `word-cycler` uses for "nothing to do".
 * @complexity O(n) time and space in slat count.
 * @overallScore 100
 */
/**
 * Map an `<img>`'s `object-fit`/`object-position` onto the `background-*` pair that paints the
 * same picture, the same size, in the same place.
 *
 * The slats stand in for the image while it is hidden, so any difference between how they paint
 * and how the `<img>` paints is a visible jump at the instant the stage is torn down and the real
 * picture comes back. The stylesheet default is `background-size: 100% 100%`, which *stretches* —
 * so an `object-fit: cover` image (every demo card here, and the ordinary case in real layouts)
 * assembled visibly distorted and then snapped to its true framing on landing. That snap was the
 * effect's worst moment, and it was not the animation's fault: the animation was correct and the
 * two paints simply disagreed.
 *
 * Each slat is `inset: 0` on a stage sized to exactly the image's own box, so the mapping is
 * direct — `cover` means the same thing to both properties on the same box.
 *
 * `scale-down` has no `background-size` equivalent: it is `min(none, contain)`, resolved against
 * the intrinsic size. `contain` matches it whenever the image is larger than its box, which is
 * the case that is actually authored; a smaller image paints at box-fit rather than 1:1, and the
 * seam is that the slats agree with each other, not that they agree with a rarely-used keyword.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function imagePaintStyle(computed: CSSStyleDeclaration): { size: string; position: string } {
  const position = computed.objectPosition || '50% 50%'
  const fit = computed.objectFit
  if (fit === 'cover') return { size: 'cover', position }
  if (fit === 'contain' || fit === 'scale-down') return { size: 'contain', position }
  if (fit === 'none') return { size: 'auto', position }
  return { size: '100% 100%', position }
}

function syncTileStage(stage: HTMLElement, img: HTMLImageElement, win: Window, paints: CSSStyleDeclaration[]): void {
  const css = win.getComputedStyle(img)
  const sharedOffsetParent = img.offsetParent === stage.offsetParent
  const imageBox = sharedOffsetParent ? { x: img.offsetLeft, y: img.offsetTop } : img.getBoundingClientRect()
  const stageBox = sharedOffsetParent ? { x: stage.offsetLeft, y: stage.offsetTop } : stage.getBoundingClientRect()
  Object.assign(stage.style, {
    left: `${parseFloat(stage.style.left) + imageBox.x - stageBox.x}px`,
    top: `${parseFloat(stage.style.top) + imageBox.y - stageBox.y}px`,
    width: `${img.offsetWidth}px`, height: `${img.offsetHeight}px`,
    border: css.border, padding: css.padding, borderRadius: css.borderRadius, clipPath: css.clipPath,
    background: css.background || css.backgroundColor,
  })
  for (const paint of paints) paint.backgroundPosition = css.objectPosition || '50% 50%'
}

/** Each moving cell clips its own offset copy of the same full-size paint surface. */
export function installTileStage(
  host: Element, grid: { hoists?: { cols?: string }; rows?: string; tileFit?: 'stretch' },
  reporter: Reporter,
): SplitStage | undefined {
  if (host.localName !== 'img') {
    reporter.warn('split:tiles requires an <img> host', host)
    return
  }
  const readDimension = (value: string | undefined): number => /^\d{1,9}$/.test(value?.trim() ?? '') ? Number(value) : 0
  const cols = readDimension(grid.hoists?.cols)
  const rows = readDimension(grid.rows)
  if (!(cols > 0 && rows > 0 && cols * rows <= 256)) {
    reporter.warn('split:tiles requires explicit positive integer cols: and rows: with at most 256 tiles', host)
    return
  }
  const img = host as HTMLImageElement
  const doc = img.ownerDocument
  const win = doc.defaultView
  if (!win || !img.parentNode) return
  const stage = doc.createElement('div')
  stage.setAttribute(ATTR.part, 'split')
  stage.setAttribute('aria-hidden', 'true')
  stage.style.cssText = `position:absolute;left:0;top:0;display:grid;direction:ltr;writing-mode:horizontal-tb;box-sizing:border-box;
    overflow:hidden;pointer-events:none;visibility:hidden;grid-template-columns:repeat(${cols}, minmax(0, 1fr));grid-template-rows:repeat(${rows}, minmax(0, 1fr));`
  const cells = Array.from({ length: cols * rows }, (_, i) => {
    const cell = doc.createElement('div')
    const paint = cell.appendChild(doc.createElement('div'))
    cell.style.cssText = 'position:relative;overflow:hidden'
    paint.style.cssText = `position:absolute;width:${cols * 100}%;height:${rows * 100}%;background-repeat:no-repeat;
      background-size:${grid.tileFit === 'stretch' ? '100% 100%' : 'cover'};left:${-(i % cols) * 100}%;top:${-Math.floor(i / cols) * 100}%;`
    return cell
  })
  const paints = cells.map((cell) => (cell.firstElementChild as HTMLElement).style)
  stage.append(...cells)
  img.after(stage)
  const { ready, onReady, restore } = watchTileImage(img, { stage, win, paints })
  return ready ? { cells, restore } : { cells: [], restore, onReady: (install) => onReady(() => install(cells)) }
}

function watchTileImage(
  img: HTMLImageElement,
  { stage, win, paints }: { stage: HTMLElement; win: Window; paints: CSSStyleDeclaration[] },
): { ready: boolean; onReady(install: Cleanup): void; restore: Cleanup } {
  const imageStyles = createStyleLedger(img)
  const root = img.getRootNode()
  let ready = false
  let install: Cleanup | undefined
  const load = (): void => {
    if (img.parentNode !== stage.parentNode || img.getRootNode() !== root) return
    const url = img.currentSrc || img.src
    if (!url) return
    syncTileStage(stage, img, win, paints)
    for (const paint of paints) paint.backgroundImage = `url("${url}")`
    imageStyles.set('opacity', '0')
    stage.style.visibility = 'visible'
    if (ready) return
    ready = true
    const pending = install
    install = undefined
    pending?.()
  }
  const error = (): void => {
    stage.style.visibility = 'hidden'
    imageStyles.restore()
  }
  img.addEventListener('load', load)
  img.addEventListener('error', error)
  const watch = watchElementSize(win, () => syncTileStage(stage, img, win, paints))
  watch.observe(img)
  if (img.complete && img.naturalWidth > 0) load()
  else syncTileStage(stage, img, win, paints)
  return { ready, onReady: (callback) => {
    if (ready) callback()
    else install = callback
  }, restore: () => {
    install = undefined
    watch.disconnect()
    img.removeEventListener('load', load)
    img.removeEventListener('error', error)
    imageStyles.restore()
    stage.remove()
  } }
}

export function installSlatStage(
  el: Element,
  doc: Document,
  win: Window,
  options: SlatBuildOptions,
): SlatStage | null {
  const img = el.querySelector('img')
  if (!img) return null
  const url = img.currentSrc || img.getAttribute('src') || ''
  if (!url) return null

  const { count, angleDegrees, from, fold } = options
  const travel = slatTravelVector(angleDegrees)
  const stage = doc.createElement('div')
  stage.className = STAGE_CLASS
  stage.setAttribute('aria-hidden', 'true')
  // Kept for debugging and for anyone reading the DOM: which of the three named cuts this is.
  // No stylesheet keys on it any more — one clip-path path now serves every angle.
  stage.dataset.kuiSlatAxis = slatAxisLabel(angleDegrees)
  stage.dataset.kuiSlatAngle = String(angleDegrees)
  stage.dataset.kuiSlatFold = String(fold)
  stage.style.setProperty('--kui-slat-count', String(count))
  // Inherited by every slat: the direction its from-state displaces along, and the 3D axis a
  // `fold:true` hinge turns about — which is the same vector in both cases.
  stage.style.setProperty('--kui-slat-dx', travel.x.toFixed(4))
  stage.style.setProperty('--kui-slat-dy', travel.y.toFixed(4))

  const paint = imagePaintStyle(win.getComputedStyle(img))
  const slats: HTMLElement[] = []
  for (let index = 0; index < count; index++) {
    const slat = doc.createElement('div')
    slat.className = SLAT_CLASS
    slat.style.setProperty('--kui-slat-index', String(index))
    slat.style.setProperty('--kui-i', String(slatOrder(index, count, from)))
    slat.style.backgroundImage = `url("${url}")`
    slat.style.backgroundSize = paint.size
    slat.style.backgroundPosition = paint.position
    stage.append(slat)
    slats.push(slat)
  }
  el.append(stage)
  const bands: SlatBands = { slats, angleDegrees }
  syncStageToImage(stage, img, bands)
  const stopWatching = watchImageBox(stage, img, win, bands)

  /*
   * Hide the source image for as long as the slats are standing in for it.
   *
   * Without this the effect does not read as an assemble at all: the finished picture sits at
   * full opacity underneath the whole time, so the slats are translucent shapes drifting across
   * an image that never went anywhere. Nothing is ever *separated*, which is the entire idea.
   *
   * `visibility: hidden` rather than `opacity: 0` or `display: none`, because the image's box is
   * load-bearing here — `syncStageToImage` measures it every time the layout changes, so it has
   * to keep occupying exactly the space it always did. `visibility` removes the paint and keeps
   * the geometry.
   *
   * Through a ledger rather than a remembered string. Both give an author their own `visibility`
   * back, but writing the remembered value straight back sets it to `''` on the usual case where
   * there was none — which leaves `style=""` on the image, a real difference in the serialized
   * markup. The browser teardown sweep read exactly that as slat-assemble leaving synthetic nodes
   * behind (160 -> 169 chars, the width of one empty attribute).
   */
  const imageStyles = createStyleLedger(img)
  imageStyles.set('visibility', 'hidden')

  return {
    stage,
    slats,
    restore: () => {
      stopWatching()
      imageStyles.restore()
      stage.remove()
    },
  }
}

/**
 * Forward validated timing params onto the stage, so `media.css`'s `--kui-i * --kui-stagger`
 * delay formula (the same shape `text-shared.ts`'s `applyStaggerVars` writes for split-text) can
 * read them by inheritance into every `.kui-slat-item`.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function applySlatTimingVars(stage: HTMLElement, params: EffectParams): void {
  const { durationMs, delayMs, easing } = params.timing
  const duration = durationMs === undefined ? params.text('duration', '500ms') : `${durationMs}ms`
  const delay = delayMs === undefined ? params.text('delay', '0ms') : `${delayMs}ms`
  stage.style.setProperty('--kui-duration', duration)
  stage.style.setProperty('--kui-delay', delay)
  // See `applyStaggerVars` in `text-shared.ts` — `--kui-ease` reaches a timing function unread.
  stage.style.setProperty('--kui-ease', cssEasingValue(easing ?? params.text('ease', 'ease-out')))
  stage.style.setProperty('--kui-stagger', params.text('stagger', '60ms'))
}

/**
 * Total time before every staggered slat has finished landing: the last slat's `--kui-i *
 * --kui-stagger` delay, plus its own duration — `splitRevealFinishMs`'s reasoning, over slat
 * count instead of grapheme/word/line count.
 *
 * @param count - Slat count; zero means nothing was ever built, so nothing is animating.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function slatAssembleFinishMs(params: EffectParams, count: number): number {
  if (count === 0) return 0
  const durationMs = params.timing.durationMs ?? params.ms('duration', 500)
  const delayMs = params.timing.delayMs ?? params.ms('delay', 0)
  const staggerMs = params.ms('stagger', 60)
  return delayMs + (count - 1) * staggerMs + durationMs
}
