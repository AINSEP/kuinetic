import { watchElementSize } from '../../core/element-size.js'
import type { SizeWatch } from '../../core/element-size.js'
import { deferPrepare } from '../../core/instances.js'
import { createAttributeLedger, createStyleLedger } from '../../core/owned-styles.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { attributeChannel, CHANNEL } from '../../core/types.js'
import type { EffectParams, Primitive, Preset } from '../../core/types.js'
import { STEP_OFFSET_ATTR } from '../step-marking.js'
import { commitWithoutTransition, DECK_PARAMETERS, DRAGGING_ATTR, prepareSpatialDeck, SPATIAL_DECK_CHANNELS, SPINNING_ATTR, WRAP_ATTR } from './deck.js'
import type { DeckLayout } from './deck.js'
import { wrapPlace } from './drag.js'
import { createRowCopies, repeatDirectImages, ROW_COPY_ATTR, watchCopySources } from './row-copies.js'
import { deckSourceVariant } from './sources.js'
import { clampPeriod } from '../../core/auto-motion.js'
import { createLine } from './line.js'
import { createArchive } from './archive.js'

function rowGap({ lefts, widths }: { lefts: number[]; widths: number[] }, host: HTMLElement, ctx: PrepareContext, copying: boolean): number {
  if (lefts.length > 1) return lefts[1]! - lefts[0]! - widths[0]!
  if (!copying) return 0
  const style = ctx.win.getComputedStyle(host)
  return parseFloat(style.columnGap || style.gap) || 0
}

/** Whether any place in the new list holds a different node. A shorter list shows in the geometry. */
function replacesSlides(next: readonly Element[], current: readonly Element[]): boolean {
  return next.some((slide, index) => slide !== current[index])
}

function preparePanels(host: HTMLElement, params: EffectParams, ctx: PrepareContext) {
  const readDirection = (): 1 | -1 => ctx.win.getComputedStyle(host).direction === 'rtl' ? -1 : 1
  const travelPx = 220
  let direction: 1 | -1 = 1
  return prepareSpatialDeck(host, params, ctx, {
    id: 'spatial-row', label: 'carousel-loop', measure: false, travelPx,
    hostAttributes: { 'data-kui-row-shape': 'panels' },
    faceOf: (_place, offset) => Math.abs(offset) <= 1 ? 'front' : 'back',
    coastSpeed: spinMs => travelPx * 1000 * Number(host.style.getPropertyValue('--kui-item-count')) / (Math.abs(clampPeriod(spinMs)) || Infinity),
    view: {
      measure() { direction = readDirection() },
      travelSign: () => direction, keyboardSign: readDirection, faceOf: () => undefined,
      positionAt: (from, dx) => from - direction * dx / travelPx,
      watch(_refresh, goTo) {
        let pressed: Element | null = null
        const press = ({ target, pointerType, isPrimary }: PointerEvent): void => {
          const node = target as Element
          pressed = pointerType === 'touch' && isPrimary && !node.closest('button, input, select, textarea, label, summary, [contenteditable]')
            ? node.closest(`[${STEP_OFFSET_ATTR}]:not([inert])`) : null
        }
        const tap = (event: MouseEvent): void => {
          const card = pressed
          pressed = null
          if (!event.detail || event.defaultPrevented || card?.parentElement !== host) return
          const offset = Number(card.getAttribute(STEP_OFFSET_ATTR))
          if (!offset) return
          event.preventDefault()
          goTo(Number(host.getAttribute('data-kui-step')) + offset)
        }
        host.addEventListener('pointerdown', press)
        // After the drag's capture guard, before the lightbox's bubble listener.
        host.addEventListener('click', tap, true)
        return () => { host.removeEventListener('pointerdown', press); host.removeEventListener('click', tap, true) }
      },
    },
    attach: params.is('copies', 'auto') ? () => {
      let sources: readonly Element[] = [], copies: Element[] = []
      const release = (): void => copies.forEach(copy => copy.remove())
      return { release, render(nodes) {
        const next = nodes.length < 3 ? nodes : []
        if (next.length === sources.length && next.every((node, i) => node === sources[i])) return
        release()
        sources = next
        copies = next.length ? repeatDirectImages(host, next, Math.ceil(3 / next.length), ctx.warn) : []
        copies.splice(3 - next.length).forEach(copy => copy.remove())
      } }
    } : undefined,
  })
}
// One layout closes over its measured geometry and per-slot ownership, like the ring view.
// eslint-disable-next-line max-lines-per-function
function prepareRow(el: Element, params: EffectParams, ctx: PrepareContext) {
  const host = el as HTMLElement
  if (params.is('shape', 'panels')) return preparePanels(host, params, ctx)
  const line = params.is('shape', 'line') ? createLine(host, params, ctx) : undefined
  const originalScrollLeft = host.scrollLeft
  const attributes = createAttributeLedger(el)
  const archive = line && params.text('attribute') ? createArchive(host, params, ctx, attributes) : undefined
  const slideStyles = new Map<Element, ReturnType<typeof createStyleLedger>>()
  const shifts = new Map<Element, number>()
  // Copies have no place in a column, whose ends are real.
  const copies = !archive && params.is('copies', 'auto') ? createRowCopies(el, ctx) : undefined
  let slides: readonly HTMLElement[] = []
  let visuals: readonly HTMLElement[] = []
  let visualCentres: number[] = []
  let visualCycle = 0
  let centres: number[] = []
  let slideWidths: number[] = []
  let cycleLength = 0
  let viewportWidth = 0
  let widest = 0
  let lineReach = 0
  let pixelPosition = 0
  let looping = false
  let measured = true
  let measuredGeometry = ''
  /** The one render after column to line: its transform change is the flight, so nothing commits. */
  let arriving = false
  let inlineSign: 1 | -1 = 1
  let sizeWatch: SizeWatch | undefined

  const observeSlides = (elements: readonly Element[]): void => {
    for (const slide of slides) if (!elements.includes(slide)) sizeWatch?.unobserve(slide)
    for (const slide of elements) {
      if (!slideStyles.has(slide)) slideStyles.set(slide, createStyleLedger(slide))
      sizeWatch?.observe(slide)
    }
  }

  /** The caller supplies a wrapped place; only drag conversion carries whole turns. */
  const pixelAt = (place: number): number => {
    if (!centres.length || cycleLength <= 0) return 0
    const index = Math.floor(place)
    const start = centres[index]!
    const end = centres[index + 1] ?? centres[0]! + cycleLength
    return start + (end - start) * (place - index)
  }

  /** What a card's computed transform says the row is showing, when it is a plain translation. */
  const pixelShownBy = (visual: Element): number | undefined => {
    const matrix = /^matrix\(([^)]+)\)$/.exec(ctx.win.getComputedStyle(visual).transform)
    const translation = matrix ? Number(matrix[1]!.split(',')[4]) : NaN
    if (!Number.isFinite(translation)) return undefined
    return inlineSign * (viewportWidth / 2 - translation) + shifts.get(visual)!
  }

  /**
   * Where the row stands on screen, which a transition leaves behind `pixelPosition`, where it is headed.
   *
   * A quick second step lands while the first is still travelling, so recycling has to ask what is on
   * screen now. One read per step: frames that move the row with no transition are where they were
   * told to be, and that is also what keeps it off every spin frame. A line's cards are not plain
   * translations, and its far end fades, so it goes on `pixelPosition`.
   */
  const shownPixel = (): number => {
    if (!looping || line) return pixelPosition
    if (host.getAttribute(SPINNING_ATTR) === 'true' || host.getAttribute(DRAGGING_ATTR) === 'true') return pixelPosition
    return pixelShownBy(visuals[0]!) ?? pixelPosition
  }

  const shiftSlides = (nextPixel: number, shown: number, instant: boolean): void => {
    // Midpoint recycling leaves room on both sides of an animated move.
    const midpoint = instant ? nextPixel : (nextPixel + shown) / 2
    visuals.forEach((slide, index) => {
      const centre = visualCentres[index]!
      const cycle = looping ? Math.floor((midpoint - centre + visualCycle / 2) / visualCycle) : 0
      const shift = cycle * visualCycle
      const previous = shifts.get(slide)
      if (previous === shift) return
      const reach = line ? lineReach : (viewportWidth + slideWidths[index % slides.length]!) / 2
      const wasVisible = previous !== undefined && previous % visualCycle === 0 &&
        Math.abs(centre + previous - shown) <= reach
      // Keep a leaving card until it is offscreen; instant relayouts use the arrival geometry.
      if (!instant && looping && wasVisible) return
      shifts.set(slide, shift)
      const place = (pixels: number): void => slideStyles.get(slide)!.set('--kui-row-cycle', `${inlineSign * pixels}px`)
      // A move to the other end is off screen and must not travel there. It lands where the row is
      // showing, not where the row is headed, so it stays in step with its neighbours from there on.
      if (!instant) commitWithoutTransition(ctx.win, slide, () => place(shift + pixelPosition - shown))
      place(shift)
    })
  }

  const publishCentres = (): void => {
    if (copies || params.is('speed') || line) {
      visuals.forEach((visual, index) => {
        slideStyles.get(visual)!.set('--kui-row-centre', `${inlineSign * visualCentres[index]!}px`)
      })
      ctx.style.set('--kui-row-width', `${viewportWidth}px`)
    }
  }

  const measureCopies = (stride: number): void => {
    for (const visual of visuals) {
      if (!visual.hasAttribute(ROW_COPY_ATTR)) continue
      slideStyles.delete(visual)
      shifts.delete(visual)
    }
    const covered = viewportWidth + widest
    // A line fades halfway round its cycle, so the cycle must cover the view twice. A flat row needs
    // room for its longest move: half a cycle, the furthest a jump goes, so that a jump travels too.
    const required = line ? 2 * (covered + stride) : covered + Math.max(stride, cycleLength / 2)
    const extra = copies?.measure(slides, slideWidths, cycleLength, required) ?? []
    visuals = [...slides, ...extra]
    visualCentres = visuals.map((_, index) => centres[index % slides.length]! + Math.floor(index / slides.length) * cycleLength)
    visualCycle = slides.length ? cycleLength * (visuals.length / slides.length) : 0
    for (const copy of extra) slideStyles.set(copy, createStyleLedger(copy))
    publishCentres()
  }

  const measureLine = (stride: number): number =>
    line?.({ stride, cycle: visualCycle, width: viewportWidth,
      height: Math.max(0, ...slides.map(slide => slide.offsetHeight)) }) ?? 0

  const renderColumn = (y: number): void => {
    const write = (): void => ctx.style.set('--kui-column-y', `${y}px`)
    if (measured) commitWithoutTransition(ctx.win, el, write)
    else write()
    measured = false
  }

  const render = (position: number): void => {
    if (archive?.isColumn()) {
      renderColumn(archive.pixelAt(position))
      return
    }
    const target = pixelAt(wrapPlace(position, centres.length))
    let turns = Math.floor(position / centres.length)
    if (!copies) turns = Math.round((pixelPosition - target) / cycleLength)
    const nextPixel = cycleLength > 0 ? target + turns * cycleLength : 0
    const moveTo = (pixel: number, from: number, atOnce: boolean): void => {
      shiftSlides(pixel, from, atOnce)
      pixelPosition = pixel
      ctx.style.set('--kui-row-x', `${looping ? viewportWidth / 2 - inlineSign * pixel : 0}px`)
    }
    if (arriving) moveTo(nextPixel, nextPixel, true)
    else if (measured) commitWithoutTransition(ctx.win, el, () => moveTo(nextPixel, nextPixel, true))
    // A refresh that changed nothing, or a press on the place already headed for, is not a move:
    // nothing to write, and no reason to force a style read to learn where the row stands.
    else if (nextPixel !== pixelPosition) {
      const travelLimit = line ? visualCycle / 2 : visualCycle - viewportWidth - widest
      let shown = shownPixel()
      // Further than the cards can cover both ends of. The whole row closes the difference at once,
      // as one row, and travels the rest: no card has to be in two places.
      if (Math.abs(nextPixel - shown) > travelLimit) {
        const start = nextPixel - Math.sign(nextPixel - shown) * travelLimit
        commitWithoutTransition(ctx.win, el, () => moveTo(start, start, true))
        shown = start
      }
      moveTo(nextPixel, shown, false)
    }
    measured = false
    arriving = false
  }

  /** Read the row off the page: the longest step, and a record of everything a remeasure depends on. */
  const readGeometry = (): { stride: number; geometry: string } => {
    viewportWidth = host.offsetWidth
    inlineSign = ctx.win.getComputedStyle(host).direction === 'rtl' ? -1 : 1
    slideWidths = slides.map(slide => slide.offsetWidth)
    const lefts = slides.map((slide, i) => inlineSign === 1 ? slide.offsetLeft : -slide.offsetLeft - slideWidths[i]!)
    centres = lefts.map((left, index) => left + slideWidths[index]! / 2)
    const gap = rowGap({ lefts, widths: slideWidths }, host, ctx, !!copies)
    cycleLength = slides.length ? lefts.at(-1)! + slideWidths.at(-1)! - lefts[0]! + gap : 0
    widest = Math.max(...slideWidths)
    const stride = Math.max(...centres.map((centre, index) => (centres[index + 1] ?? centres[0]! + cycleLength) - centre))
    const geometry = [viewportWidth, inlineSign, cycleLength, ...lefts, ...slideWidths, ...slides.map(slide =>
      `${slide.offsetHeight} ${slide.getAttribute('src')} ${(slide as HTMLImageElement).currentSrc}`)].join()
    return { stride, geometry }
  }

  /** Rebuild the copies from what was read, then decide whether the row loops. */
  const applyGeometry = (stride: number): void => {
    measureCopies(stride)
    lineReach = measureLine(stride)
    // Viewport coverage, a recycled slide's width, and one animated step must all fit.
    const covers = line ? lineReach > 0 : visualCycle - widest - stride >= viewportWidth
    looping = visuals.length > 1 && covers && viewportWidth > 0
    attributes.set('data-kui-row-static', String(!looping))
    if (looping) host.scrollLeft = 0
    ctx.style.set('touch-action', looping ? 'pan-y' : 'auto')
    measured = true
  }

  const view = {
    measure(elements) {
      observeSlides(elements)
      const replaced = replacesSlides(elements, slides)
      slides = elements as readonly HTMLElement[]
      archive?.measure(slides, slideStyles)
      const { stride, geometry } = readGeometry()
      // A window resize can leave this row as it was (a phone's address bar only changes the height).
      // Then a card in flight flies on, instead of snapping home with every copy rebuilt under it.
      // A line also spends the window's size on its depth, so it measures every time.
      if (!line && !replaced && geometry === measuredGeometry) return
      measuredGeometry = geometry
      applyGeometry(stride)
    },
    render,
    bound: archive?.bound,
    positionAt(from, dx, dy = 0) {
      if (archive?.isColumn()) return archive.positionAt(from, dy)
      if (!looping) return 0
      const count = centres.length
      const pixel = pixelAt(wrapPlace(from, count)) - inlineSign * dx
      const turns = Math.floor((pixel - centres[0]!) / cycleLength)
      const local = pixel - turns * cycleLength
      let index = 0
      while (index < count - 1 && local >= centres[index + 1]!) index++
      const end = centres[index + 1] ?? centres[0]! + cycleLength
      const fraction = (local - centres[index]!) / (end - centres[index]!)
      return (Math.floor(from / count) + turns) * count + index + fraction
    },
    faceOf: () => 'front',
    travelSign: () => inlineSign,
    keyboardSign: () => inlineSign,
    pixelPosition: () => -inlineSign * pixelPosition,
    pickup(position): number | undefined {
      if (!params.is('release', 'free') || !looping) return undefined
      const visual = visuals.find((node, i) =>
        Math.abs(visualCentres[i]! + shifts.get(node)! - pixelPosition) <= viewportWidth / 2)
      // A wide authored gap can leave no visual near the centre.
      if (!visual) return undefined
      const shown = pixelShownBy(visual)
      return shown === undefined ? undefined : view.positionAt(position, inlineSign * (pixelPosition - shown))
    },
    watch(refresh, goTo, hold) {
      const releaseSources = copies ? watchCopySources(el, ctx, refresh) : () => {}
      // One task from the attribute to the new transforms, so the flight starts at the current picture.
      const releaseArchive = archive ? archive.watch(() => {
        const live = Number(host.getAttribute('data-kui-step'))
        arriving = !archive.isColumn()
        archive.fly(live, slides, slideStyles, hold)
        goTo(live)
      }) : undefined
      sizeWatch = watchElementSize(ctx.win, refresh)
      sizeWatch.observe(el)
      const onFocus = (event: Event): void => {
        const target = event.target as Element
        if (!target.matches(':focus-visible')) return
        const index = slides.findIndex(slide => slide.contains(target))
        if (index >= 0) goTo(index)
      }
      el.addEventListener('focusin', onFocus)
      refresh()
      return () => {
        releaseSources()
        releaseArchive?.()
        sizeWatch!.disconnect()
        el.removeEventListener('focusin', onFocus)
      }
    },
  } satisfies NonNullable<DeckLayout['view']>
  const release = prepareSpatialDeck(el, params, ctx, {
    id: 'spatial-row',
    unwrapped: !!copies,
    coastSpeed(spinMs) {
      const period = clampPeriod(spinMs)
      return period ? Math.abs(cycleLength * 1000 / period) : 0
    },
    label: 'carousel-loop',
    measure: false,
    hostAttributes: line ? { 'data-kui-row-shape': 'line' } : undefined,
    view,
    faceOf: view.faceOf,
  })
  return () => {
    release()
    for (const styles of slideStyles.values()) styles.restore()
    copies?.clear()
    attributes.restore()
    host.scrollLeft = originalScrollLeft
  }
}

const LINE_ONLY = ['rise', 'depth', 'yaw', 'perspective', 'attribute'] as const

export const SPATIAL_ROW_PRIMITIVE: Primitive = {
  id: 'spatial-row',
  renderer: 'javascript',
  channels: [
    CHANNEL.skew,
    'discrete',
    ...SPATIAL_DECK_CHANNELS,
    attributeChannel('data-kui-row-static'),
    attributeChannel(WRAP_ATTR),
  ],
  parameters: {
    ...Object.fromEntries(Object.entries(DECK_PARAMETERS).filter(([name]) => name !== 'travel')),
    copies: { type: 'keyword', default: 'none', keywords: ['none', 'auto'], cssProperty: '--kui-copies' },
    release: { type: 'keyword', default: 'snap', keywords: ['snap', 'free'], cssProperty: '--kui-release' },
    shape: { type: 'keyword', default: 'row', keywords: ['row', 'line', 'panels'], cssProperty: '--kui-row-shape' },
    rise: { type: 'length', default: '-36px', cssProperty: '--kui-line-rise' },
    depth: { type: 'length', default: '70px', cssProperty: '--kui-line-depth' },
    yaw: { type: 'angle', default: '-25deg', cssProperty: '--kui-line-yaw' },
    perspective: { type: 'length', default: '1600px', cssProperty: '--kui-perspective' },
    attribute: { type: 'text', default: '', cssProperty: '--kui-row-attribute' },
  },
  supportedTimelines: ['time', 'scroll'],
  supportedActivations: ['load', 'enter', 'click', 'manual'],
  defaultActivation: 'load',
  perfClass: 'compositor',
  reducedMotion: 'shorten',
  prepare: deferPrepare(prepareRow),
  variantFor: (spec, warn) => {
    const line = spec.params.shape === 'line'
    if (!line && LINE_ONLY.some(name => spec.params[name])) warn(`carousel-loop ${LINE_ONLY.join(', ')} require shape:line; ignored.`)
    if (spec.params.attribute && spec.params.copies === 'auto') warn('carousel-loop attribute: ignores copies:auto; a column has real ends.')
    return { channels: [...(deckSourceVariant(spec).channels ?? []),
      ...(line ? [CHANNEL.opacity] : []),
      ...(['line', 'panels'].includes(String(spec.params.shape)) ? [attributeChannel('data-kui-row-shape')] : []),
      ...(line && spec.params.attribute ? [attributeChannel('data-kui-row-arrangement'), attributeChannel('data-kui-row-flight')] : [])] }
  },
}

export const ROW_PRESETS: Preset[] = [
  {
    name: 'carousel-loop',
    primitive: 'spatial-row',
    requiresOwnSubtree: true,
    phase: 'idle',
    cloak: true,
  },
]
