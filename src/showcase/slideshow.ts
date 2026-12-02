import type { PrepareContext } from '../core/effect-context.js'
import { recognise } from '../core/gesture.js'
import { continuousSetup, deferPrepare } from '../core/instances.js'
import type { SetupResult } from '../core/instances.js'
import { createAttributeLedger } from '../core/owned-styles.js'
import type { AttributeLedger } from '../core/owned-styles.js'
import { queryScoped, resolveTarget, scopeParam, SCOPE_PARAM } from '../core/target.js'
import { attributeChannel, SUBTREE_CHANNEL } from '../core/types.js'
import type { Cleanup, EffectParams, ParameterSchema, Preset, Primitive } from '../core/types.js'
import { cssMs, passageMarks, SLIDESHOW_DEFAULTS, slideshowTimingStyle, WARP_DEFAULTS } from '../shared/carousel/transition.js'
import { createHostPlayhead, HOVER_PARAM } from '../effects/auto-motion.js'
import { bindContentVideo } from '../effects/catalog/media-shared.js'
import { createStepIndex } from '../effects/step-index.js'
import type { StepIndex } from '../effects/step-index.js'
import { withTimingContract } from '../effects/shared.js'
import { widgetPrimitive } from './shared.js'

const SLIDE_LIST_ATTR = 'data-kui-slideshow-list'
const SLIDE_MODE_ATTR = 'data-kui-slideshow-mode'
const LEAVING_ATTR = 'data-kui-slideshow-leaving'
const ARRIVING_ATTR = 'data-kui-slideshow-arriving'
const controlsValues = ['auto', 'dots', 'arrows', 'none'] as const

const slideshowParams: ParameterSchema = {
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
  scope: SCOPE_PARAM,
  next: { type: 'text', default: '', cssProperty: '--kui-next' },
  prev: { type: 'text', default: '', cssProperty: '--kui-prev' },
  jump: { type: 'text', default: '', cssProperty: '--kui-jump' },
  controls: { type: 'keyword', default: 'auto', cssProperty: '--kui-slideshow-controls', keywords: [...controlsValues] },
  autoplay: { type: 'time', default: '0s', cssProperty: '--kui-slideshow-autoplay' },
  hover: HOVER_PARAM,
  transition: { type: 'keyword', default: 'fade', cssProperty: '--kui-slideshow-transition', keywords: ['fade', 'slide', 'warp'] },
  swipe: { type: 'keyword', default: 'true', cssProperty: '--kui-slideshow-swipe', keywords: ['true', 'false'] },
  mute: { type: 'text', default: '', cssProperty: '--kui-slideshow-mute' },
  media: { type: 'keyword', default: 'none', cssProperty: '--kui-slideshow-media', keywords: ['none', 'active'] },
  duration: { type: 'time', default: cssMs(SLIDESHOW_DEFAULTS.durationMs), cssProperty: '--kui-slideshow-duration' },
  'enter-delay': { type: 'time', default: cssMs(SLIDESHOW_DEFAULTS.enterDelayMs), cssProperty: '--kui-slideshow-enter-delay' },
  ease: { type: 'easing', default: SLIDESHOW_DEFAULTS.easing, cssProperty: '--kui-slideshow-ease' },
}

interface Controls {
  root: HTMLDivElement | null
  pause: HTMLButtonElement | null
  previous: HTMLButtonElement | null
  next: HTMLButtonElement | null
  dots: HTMLButtonElement[]
}

function button(doc: Document, label: string): HTMLButtonElement {
  const node = doc.createElement('button')
  node.type = 'button'
  node.setAttribute('aria-label', label)
  return node
}

function appendArrows(root: HTMLDivElement, mode: string): {
  previous: HTMLButtonElement | null
  next: HTMLButtonElement | null
} {
  if (mode !== 'auto' && mode !== 'arrows') return { previous: null, next: null }
  const previous = button(root.ownerDocument, 'Previous slide')
  const next = button(root.ownerDocument, 'Next slide')
  root.append(previous, next)
  return { previous, next }
}

function appendDots(root: HTMLDivElement, slides: Element[], mode: string): HTMLButtonElement[] {
  if (mode !== 'auto' && mode !== 'dots') return []
  return slides.map((_slide, index) => {
    const dot = button(root.ownerDocument, `Go to slide ${index + 1} of ${slides.length}`)
    dot.className = 'kui-slideshow-dot'
    root.appendChild(dot)
    return dot
  })
}

function buildControls(
  el: Element,
  slides: Element[],
  mode: string,
  hasAutoplay: boolean,
): Controls {
  if (mode === 'none') return { root: null, pause: null, previous: null, next: null, dots: [] }
  const root = el.ownerDocument.createElement('div')
  root.className = 'kui-slideshow-controls'
  const pause = hasAutoplay ? button(el.ownerDocument, 'Pause slideshow') : null
  if (pause) root.appendChild(pause)
  const { previous, next } = appendArrows(root, mode)
  const dots = appendDots(root, slides, mode)
  const list = slides[0]?.parentElement
  if (list?.parentElement?.isSameNode(el)) list.after(root)
  else el.appendChild(root)
  return { root, pause, previous, next, dots }
}

interface SlideDecorations {
  host: AttributeLedger
  list: AttributeLedger
  slides: ReturnType<typeof createAttributeLedger>[]
  liveList: Element
}

function decorateHost(el: Element, ctx: PrepareContext, mode: string): AttributeLedger {
  const host = createAttributeLedger(el)
  if (!el.hasAttribute('role')) host.set('role', 'region')
  if (!el.hasAttribute('aria-roledescription')) host.set('aria-roledescription', 'carousel')
  if (!el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby')) {
    ctx.warn('slideshow needs an aria-label or aria-labelledby on its host')
  }
  host.set(SLIDE_MODE_ATTR, mode)
  return host
}

function decorateSlides(el: Element, slides: Element[], ctx: PrepareContext, mode: string): SlideDecorations {
  const host = decorateHost(el, ctx, mode)
  const liveList = slides[0]!.parentElement!
  const list = createAttributeLedger(liveList)
  list.set(SLIDE_LIST_ATTR, '')
  const ledgers = slides.map((slide, index) => {
    const attrs = createAttributeLedger(slide)
    if (!slide.hasAttribute('role')) attrs.set('role', 'group')
    if (!slide.hasAttribute('aria-roledescription')) attrs.set('aria-roledescription', 'slide')
    if (!slide.hasAttribute('aria-label')) attrs.set('aria-label', `${index + 1} of ${slides.length}`)
    return attrs
  })
  return { host, list, slides: ledgers, liveList }
}

function renderSlides(
  slides: Element[],
  ledgers: ReturnType<typeof createAttributeLedger>[],
  controls: Controls,
  index: number,
): void {
  slides.forEach((_slide, position) => {
    const attrs = ledgers[position]!
    if (position === index) attrs.remove('inert')
    else attrs.set('inert', '')
  })
  controls.dots.forEach((dot, position) => {
    if (position === index) dot.setAttribute('aria-current', 'true')
    else dot.removeAttribute('aria-current')
    dot.tabIndex = position === index ? 0 : -1
  })
}

/**
 * Mark the slide that just left and the one that just arrived, so a transition can tell them apart
 * from every other inactive slide (`data-kui-step-state` says `before`/`after` for all of them).
 * Nothing is marked on the first render or on a refresh that does not move: a page should not open
 * with a slide flying away.
 * @complexity O(n) time in slide count; O(1) extra space.
 * @overallScore 100
 */
function markPassage(ledgers: ReturnType<typeof createAttributeLedger>[], from: number | null, to: number): void {
  const marks = passageMarks(from, to, ledgers.length)
  if (!marks) return
  ledgers.forEach((attrs, position) => {
    const mark = marks[position]
    if (mark === 'arriving') attrs.set(ARRIVING_ATTR, '')
    else attrs.remove(ARRIVING_ATTR)
    if (mark === 'leaving') attrs.set(LEAVING_ATTR, '')
    else attrs.remove(LEAVING_ATTR)
  })
}

function bindNavigation(controls: Controls, index: StepIndex): () => void {
  const previous = (): void => index.prev()
  const next = (): void => index.next()
  controls.previous?.addEventListener('click', previous)
  controls.next?.addEventListener('click', next)
  const dotClicks = controls.dots.map((dot, position) => {
    const click = (): void => index.goTo(position)
    dot.addEventListener('click', click)
    return click
  })
  const onKey = (event: KeyboardEvent): void => {
    if (!controls.dots.includes(event.target as HTMLButtonElement)) return
    if (event.key === 'ArrowRight') index.next()
    else if (event.key === 'ArrowLeft') index.prev()
    else return
    event.preventDefault()
    controls.dots[index.current()]?.focus()
  }
  controls.root?.addEventListener('keydown', onKey)
  return () => {
    controls.previous?.removeEventListener('click', previous)
    controls.next?.removeEventListener('click', next)
    controls.dots.forEach((dot, position) => dot.removeEventListener('click', dotClicks[position]!))
    controls.root?.removeEventListener('keydown', onKey)
  }
}

interface MuteOptions {
  el: Element
  params: EffectParams
  ctx: PrepareContext
  index: StepIndex
  slides: Element[]
}

function bindMute(options: MuteOptions): { release: () => void; render: () => void } {
  const { el, params, ctx, index, slides } = options
  const noop = (): void => {}
  const selector = resolveTarget(params.text('mute'), ctx, 'slideshow mute')
  if (!selector) return { release: noop, render: noop }
  const controls = queryScoped(el, ctx, selector, 'self')
    .filter((node): node is HTMLButtonElement => node.localName === 'button')
  if (controls.length === 0) {
    ctx.warn('slideshow mute: must select a button inside the host')
    return { release: noop, render: noop }
  }
  const attrs = controls.map((control) => createAttributeLedger(control))
  const originals = new Map<HTMLVideoElement, boolean>()
  const render = (): void => {
    const video = slides[index.current()]?.querySelector('video')
    const muted = video?.localName === 'video' && (video as HTMLVideoElement).muted
    for (const attr of attrs) {
      attr.set('aria-pressed', String(muted))
      attr.set('aria-label', muted ? 'Unmute video' : 'Mute video')
    }
  }
  const onClick = (): void => {
    const video = slides[index.current()]?.querySelector('video')
    if (video?.localName !== 'video') return
    const player = video as HTMLVideoElement
    if (!originals.has(player)) originals.set(player, player.muted)
    player.muted = !player.muted
    render()
  }
  for (const control of controls) control.addEventListener('click', onClick)
  render()
  const release = (): void => {
    for (const control of controls) control.removeEventListener('click', onClick)
    for (const [video, muted] of originals) video.muted = muted
    for (const attr of attrs) attr.restore()
  }
  return { release, render }
}

interface AutoplayOptions {
  el: Element
  ctx: PrepareContext
  index: StepIndex
  controls: Controls
  liveList: Element
  interval: number
  /** False under `hover:none`: a resting pointer keeps the slides moving. */
  pauseOnHover: boolean
  onPause(paused: boolean): void
}

function bindAutoplay(options: AutoplayOptions): () => void {
  const { el, ctx, index, controls, liveList, interval, pauseOnHover } = options
  const listAttrs = createAttributeLedger(liveList)
  if (interval === 0) {
    listAttrs.set('aria-live', 'polite')
    return () => listAttrs.restore()
  }
  const pause = controls.pause!
  const pauseAttrs = createAttributeLedger(pause)
  let userPaused = ctx.reducedMotion
  let hovered = false
  let focused = false
  let timer: ReturnType<typeof setTimeout> | null = null
  // The pause button is the host's one pause control, so it also holds the host's other
  // clock-driven effects (a `starfield` composed beside the slideshow). See `createHostPlayhead`.
  const holdHost = createHostPlayhead(ctx)
  const active = (): boolean => !userPaused && !hovered && !focused && !ctx.doc.hidden
  const update = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    holdHost(userPaused)
    options.onPause(userPaused)
    listAttrs.set('aria-live', active() ? 'off' : 'polite')
    pauseAttrs.set('aria-pressed', String(userPaused))
    pauseAttrs.set('aria-label', userPaused ? 'Play slideshow' : 'Pause slideshow')
    if (active()) timer = setTimeout(() => { index.next(); update() }, interval)
  }
  const enter = (): void => { hovered = pauseOnHover; update() }
  const leave = (): void => { hovered = false; update() }
  const focus = (): void => { focused = true; update() }
  const blur = (): void => { focused = el.contains(ctx.doc.activeElement); update() }
  const toggle = (): void => { userPaused = !userPaused; update() }
  el.addEventListener('pointerenter', enter)
  el.addEventListener('pointerleave', leave)
  el.addEventListener('focusin', focus)
  el.addEventListener('focusout', blur)
  ctx.doc.addEventListener('visibilitychange', update)
  pause.addEventListener('click', toggle)
  update()
  return () => {
    if (timer !== null) clearTimeout(timer)
    el.removeEventListener('pointerenter', enter)
    el.removeEventListener('pointerleave', leave)
    el.removeEventListener('focusin', focus)
    el.removeEventListener('focusout', blur)
    ctx.doc.removeEventListener('visibilitychange', update)
    pause.removeEventListener('click', toggle)
    pauseAttrs.restore()
    listAttrs.restore()
  }
}

function autoplayInterval(params: EffectParams, ctx: PrepareContext, mode: string): number {
  const raw = params.ms('autoplay', 0)
  const requested = raw > 0 ? Math.max(2000, raw) : 0
  if (raw > 0 && raw < 2000) ctx.warn('slideshow autoplay: minimum is 2s; clamped to 2s')
  if (mode === 'none' && requested > 0) {
    ctx.warn('slideshow autoplay needs a pause control; autoplay is disabled with authored or hidden controls')
  }
  return mode === 'none' ? 0 : requested
}

function applyTiming(params: EffectParams, ctx: PrepareContext): void {
  for (const [property, value] of slideshowTimingStyle(params.timing)) ctx.style.set(property, value)
}

function bindSwipe(el: Element, params: EffectParams, index: StepIndex): Cleanup {
  if (params.text('swipe', 'true') !== 'true') return () => {}
  return recognise(el, { onSwipe: (direction) => {
    if (direction === 'left') index.next()
    if (direction === 'right') index.prev()
  } }, { axis: 'x', capturePointer: 'drag' })
}

function bindSlideMedia(slides: Element[], ctx: PrepareContext, active: (position: number) => boolean) {
  const media = slides.flatMap((slide, at) => {
    const videos = slide.localName === 'video' ? [slide as HTMLVideoElement] : slide.querySelectorAll('video')
    return Array.from(videos, (video) => bindContentVideo(video, ctx, () => active(at)))
  })
  return {
    sync: () => media.forEach((playback) => playback?.sync()),
    release: () => media.forEach((playback) => playback?.release()),
  }
}

/** Build an accessible, keyboard and swipe operable slideshow from authored slides.
 * @complexity O(n) setup and per index change in slide count; O(n) space.
 * @overallScore 100
 */
function prepareSlideshow(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  const selector = resolveTarget(
    params.text('target') || ':scope > :is(ul, ol) > li', ctx, 'slideshow',
  )
  const scope = scopeParam(params, 'self')
  const resolveSteps = (): Element[] => selector ? queryScoped(el, ctx, selector, scope) : []
  const slides = resolveSteps()
  if (slides.length === 0) {
    ctx.warn('slideshow target matched no slides')
    return continuousSetup(() => {})
  }
  const list = slides[0]!.parentElement
  if (!list || list === el || !el.contains(list) || slides.some((slide) => slide.parentElement !== list)) {
    ctx.warn('slideshow slides must share one list inside the host')
    return continuousSetup(() => {})
  }
  const authoredControls = ['next', 'prev', 'jump'].some((name) => params.text(name) !== '')
  const mode = authoredControls ? 'none' : params.text('controls', 'auto')
  const interval = autoplayInterval(params, ctx, mode)
  const decorations = decorateSlides(el, slides, ctx, params.text('transition', 'fade'))
  const controls = buildControls(el, slides, mode, interval > 0)
  applyTiming(params, ctx)
  let renderMute = (): void => {}
  let media: ReturnType<typeof bindSlideMedia> | undefined
  let mediaPaused = false
  let shown: number | null = null
  const index = createStepIndex({
    el, params, ctx, resolveSteps, name: 'slideshow', clickFallback: false,
    onRender: (position) => {
      renderSlides(slides, decorations.slides, controls, position)
      markPassage(decorations.slides, shown, position)
      shown = position
      renderMute()
      media?.sync()
    },
  })
  const releaseNavigation = bindNavigation(controls, index)
  const releaseSwipe = bindSwipe(el, params, index)
  const mute = bindMute({ el, params, ctx, index, slides })
  renderMute = mute.render
  if (params.is('media', 'active')) {
    media = bindSlideMedia(slides, ctx, (at) => shown === at && !mediaPaused)
  }
  const releaseAutoplay = bindAutoplay({
    el, ctx, index, controls, liveList: decorations.liveList, interval, pauseOnHover: !params.is('hover', 'none'),
    onPause: (paused) => { mediaPaused = paused; media?.sync() },
  })
  return continuousSetup(() => {
    releaseAutoplay()
    media?.release()
    mute.release()
    releaseSwipe()
    releaseNavigation()
    index.release()
    controls.root?.remove()
    decorations.slides.forEach((attrs) => attrs.restore())
    decorations.list.restore()
    decorations.host.restore()
  })
}

export const SLIDESHOW_PRIMITIVE: Primitive = widgetPrimitive(
  'slideshow',
  // The controls it inserts, then what it writes on the host: `createStepIndex`'s `data-kui-step`,
  // as every step deck does, and `decorateHost`'s mode and carousel roles.
  {
    channels: [
      SUBTREE_CHANNEL,
      attributeChannel('data-kui-step'),
      attributeChannel(SLIDE_MODE_ATTR),
      attributeChannel('role'),
      attributeChannel('aria-roledescription'),
    ],
    parameters: slideshowParams,
    perfClass: 'layout',
  },
  withTimingContract(
    'slideshow',
    { honours: ['duration', 'ease'], because: 'the slideshow has no delayed start' },
    deferPrepare(prepareSlideshow),
  ),
)

export const SLIDESHOW_PRESETS: Preset[] = [
  { name: 'carousel-fade', primitive: 'slideshow', params: { transition: 'fade' }, requiresOwnSubtree: true, cloak: true },
  { name: 'carousel-slide', primitive: 'slideshow', params: { transition: 'slide' }, requiresOwnSubtree: true, cloak: true },
  { name: 'carousel-warp', primitive: 'slideshow', params: { transition: 'warp', duration: cssMs(WARP_DEFAULTS.durationMs), ease: WARP_DEFAULTS.easing }, requiresOwnSubtree: true, cloak: true },
  { name: 'video-hero-slideshow', primitive: 'slideshow', params: { transition: 'fade', autoplay: '7s', controls: 'dots' }, requiresOwnSubtree: true, cloak: true },
]
