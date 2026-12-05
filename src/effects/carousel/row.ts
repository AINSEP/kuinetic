import { javascriptFromDescriptor } from '../../core/descriptor-bindings.js'
import { SPATIAL_ROW_DESCRIPTOR, ROW_PRESET_DESCRIPTORS } from '../../shared/carousel/descriptors.js'
import { watchElementSize } from '../../core/element-size.js'
import type { SizeWatch } from '../../core/element-size.js'
import { deferPrepare } from '../../core/instances.js'
import { createAttributeLedger, createStyleLedger } from '../../core/owned-styles.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { attributeChannel, CHANNEL } from '../../core/types.js'
import type { EffectParams, Primitive, Preset } from '../../core/types.js'
import { STEP_OFFSET_ATTR } from '../step-marking.js'
import { commitWithoutTransition, DRAGGING_ATTR, prepareSpatialDeck, SPINNING_ATTR } from './deck.js'
import type { DeckLayout } from './deck.js'
import { coverageRequired, loopCovers, recycleShift, rowGeometry, rowPositionAt, rowTarget, travelLimit, travelStart } from '../../shared/carousel/loop.js'
import { createRowCopies, repeatDirectImages, ROW_COPY_ATTR, watchCopySources } from './row-copies.js'
import { deckSourceVariant } from './sources.js'
import { clampPeriod } from '../../core/auto-motion.js'
import { createLine } from './line.js'
import { createArchive } from './archive.js'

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

interface RowResources {
  host: HTMLElement
  params: EffectParams
  ctx: PrepareContext
  attributes: ReturnType<typeof createAttributeLedger>
  archive?: ReturnType<typeof createArchive>
  line?: ReturnType<typeof createLine>
  copies?: ReturnType<typeof createRowCopies>
  slideStyles: Map<Element, ReturnType<typeof createStyleLedger>>
  shifts: Map<Element, number>
}

// The renderer spends the last measurement without asking layout again on each frame.
function createRowGeometry() {
  return {
    slides: [] as readonly HTMLElement[],
    visuals: [] as readonly HTMLElement[],
    visualCentres: [] as number[],
    visualCycle: 0,
    centres: [] as number[],
    slideWidths: [] as number[],
    cycleLength: 0,
    viewportWidth: 0,
    widest: 0,
    lineReach: 0,
    looping: false,
    measured: true,
    measuredGeometry: '',
    inlineSign: 1 as 1 | -1,
    sizeWatch: undefined as SizeWatch | undefined,
  }
}

type RowGeometry = ReturnType<typeof createRowGeometry>

interface RowPlace {
  pixelPosition: number
  /** The one render after column to line: its transform change is the flight, so nothing commits. */
  arriving: boolean
}

function observeSlides({ slideStyles }: RowResources, geo: RowGeometry, elements: readonly Element[]): void {
  for (const slide of geo.slides) if (!elements.includes(slide)) geo.sizeWatch?.unobserve(slide)
  for (const slide of elements) {
    if (!slideStyles.has(slide)) slideStyles.set(slide, createStyleLedger(slide))
    geo.sizeWatch?.observe(slide)
  }
}

function publishCentres(row: RowResources, geo: RowGeometry): void {
  const { ctx, copies, line, params, slideStyles } = row
  if (copies || params.is('speed') || line) {
    geo.visuals.forEach((visual, index) => {
      slideStyles.get(visual)!.set('--kui-row-centre', `${geo.inlineSign * geo.visualCentres[index]!}px`)
    })
    ctx.style.set('--kui-row-width', `${geo.viewportWidth}px`)
  }
}

function measureCopies(row: RowResources, geo: RowGeometry, stride: number): void {
  const { copies, line, shifts, slideStyles } = row
  for (const visual of geo.visuals) {
    if (!visual.hasAttribute(ROW_COPY_ATTR)) continue
    slideStyles.delete(visual)
    shifts.delete(visual)
  }
  const required = coverageRequired({ line: !!line, viewportWidth: geo.viewportWidth, widest: geo.widest, stride, cycleLength: geo.cycleLength })
  const extra = copies?.measure(geo.slides, geo.slideWidths, geo.cycleLength, required) ?? []
  geo.visuals = [...geo.slides, ...extra]
  geo.visualCentres = geo.visuals.map((_, index) => geo.centres[index % geo.slides.length]! + Math.floor(index / geo.slides.length) * geo.cycleLength)
  geo.visualCycle = geo.slides.length ? geo.cycleLength * (geo.visuals.length / geo.slides.length) : 0
  for (const copy of extra) slideStyles.set(copy, createStyleLedger(copy))
  publishCentres(row, geo)
}

function measureLine(line: RowResources['line'], geo: RowGeometry, stride: number): number {
  return line?.({ stride, cycle: geo.visualCycle, width: geo.viewportWidth,
    height: Math.max(0, ...geo.slides.map(slide => slide.offsetHeight)) }) ?? 0
}

/** Read the row off the page: the longest step, and a record of everything a remeasure depends on. */
function readGeometry({ host, ctx, copies }: RowResources, geo: RowGeometry): { stride: number; geometry: string } {
  geo.viewportWidth = host.offsetWidth
  geo.inlineSign = ctx.win.getComputedStyle(host).direction === 'rtl' ? -1 : 1
  geo.slideWidths = geo.slides.map(slide => slide.offsetWidth)
  const measured = rowGeometry(geo.slides.map(slide => slide.offsetLeft), geo.slideWidths, geo.inlineSign, () => {
    if (!copies) return 0
    const style = ctx.win.getComputedStyle(host)
    return parseFloat(style.columnGap || style.gap) || 0
  })
  const { lefts, stride } = measured
  geo.centres = measured.centres
  geo.cycleLength = measured.cycleLength
  geo.widest = measured.widest
  const geometry = [geo.viewportWidth, geo.inlineSign, geo.cycleLength, ...lefts, ...geo.slideWidths, ...geo.slides.map(slide =>
    `${slide.offsetHeight} ${slide.getAttribute('src')} ${(slide as HTMLImageElement).currentSrc}`)].join()
  return { stride, geometry }
}

/** Rebuild the copies from what was read, then decide whether the row loops. */
function applyGeometry(row: RowResources, geo: RowGeometry, stride: number): void {
  const { host, ctx, attributes, line } = row
  measureCopies(row, geo, stride)
  geo.lineReach = measureLine(line, geo, stride)
  // Viewport coverage, a recycled slide's width, and one animated step must all fit.
  const covers = line ? geo.lineReach > 0 : loopCovers(geo.visualCycle, geo.widest, stride, geo.viewportWidth)
  geo.looping = geo.visuals.length > 1 && covers && geo.viewportWidth > 0
  attributes.set('data-kui-row-static', String(!geo.looping))
  if (geo.looping) host.scrollLeft = 0
  ctx.style.set('touch-action', geo.looping ? 'pan-y' : 'auto')
  geo.measured = true
}

function measureRow(row: RowResources, geo: RowGeometry, elements: readonly Element[]): void {
  const { line, archive, slideStyles } = row
  observeSlides(row, geo, elements)
  const replaced = replacesSlides(elements, geo.slides)
  geo.slides = elements as readonly HTMLElement[]
  archive?.measure(geo.slides, slideStyles)
  const { stride, geometry } = readGeometry(row, geo)
  // A window resize can leave this row as it was (a phone's address bar only changes the height).
  // Then a card in flight flies on, instead of snapping home with every copy rebuilt under it.
  // A line also spends the window's size on its depth, so it measures every time.
  if (!line && !replaced && geometry === geo.measuredGeometry) return
  geo.measuredGeometry = geometry
  applyGeometry(row, geo, stride)
}

/** What a card's computed transform says the row is showing, when it is a plain translation. */
function pixelShownBy(row: RowResources, geo: RowGeometry, visual: Element): number | undefined {
  const { ctx, shifts } = row
  const matrix = /^matrix\(([^)]+)\)$/.exec(ctx.win.getComputedStyle(visual).transform)
  const translation = matrix ? Number(matrix[1]!.split(',')[4]) : NaN
  if (!Number.isFinite(translation)) return undefined
  return geo.inlineSign * (geo.viewportWidth / 2 - translation) + shifts.get(visual)!
}

/**
 * Where the row stands on screen, which a transition leaves behind `pixelPosition`, where it is headed.
 *
 * A quick second step lands while the first is still travelling, so recycling has to ask what is on
 * screen now. One read per step: frames that move the row with no transition are where they were
 * told to be, and that is also what keeps it off every spin frame. A line's cards are not plain
 * translations, and its far end fades, so it goes on `pixelPosition`.
 */
function shownPixel(row: RowResources, geo: RowGeometry, pose: RowPlace): number {
  const { host, line } = row
  if (!geo.looping || line) return pose.pixelPosition
  if (host.getAttribute(SPINNING_ATTR) === 'true' || host.getAttribute(DRAGGING_ATTR) === 'true') return pose.pixelPosition
  return pixelShownBy(row, geo, geo.visuals[0]!) ?? pose.pixelPosition
}

function createSlideRecycler(row: RowResources, geo: RowGeometry, pose: RowPlace) {
  const { ctx, line, shifts, slideStyles } = row
  return (nextPixel: number, shown: number, instant: boolean): void => {
    geo.visuals.forEach((slide, index) => {
      const centre = geo.visualCentres[index]!
      const reach = line ? geo.lineReach : (geo.viewportWidth + geo.slideWidths[index % geo.slides.length]!) / 2
      const shift = recycleShift({ centre, cycle: geo.visualCycle, nextPixel, shown, reach, looping: geo.looping, instant, previous: shifts.get(slide) })
      if (shift === undefined) return
      shifts.set(slide, shift)
      const place = (pixels: number): void => slideStyles.get(slide)!.set('--kui-row-cycle', `${geo.inlineSign * pixels}px`)
      // A move to the other end is off screen and must not travel there. It lands where the row is
      // showing, not where the row is headed, so it stays in step with its neighbours from there on.
      if (!instant) commitWithoutTransition(ctx.win, slide, () => place(shift + pose.pixelPosition - shown))
      place(shift)
    })
  }
}

function createRowRenderer(row: RowResources, geo: RowGeometry, pose: RowPlace) {
  const { ctx, host, copies, line, archive } = row
  const shiftSlides = createSlideRecycler(row, geo, pose)
  const renderColumn = (y: number): void => {
    const write = (): void => ctx.style.set('--kui-column-y', `${y}px`)
    if (geo.measured) commitWithoutTransition(ctx.win, host, write)
    else write()
    geo.measured = false
  }

  const render = (position: number): void => {
    if (archive?.isColumn()) {
      renderColumn(archive.pixelAt(position))
      return
    }
    const nextPixel = rowTarget(position, geo, pose.pixelPosition, !!copies)
    const moveTo = (pixel: number, from: number, atOnce: boolean): void => {
      shiftSlides(pixel, from, atOnce)
      pose.pixelPosition = pixel
      ctx.style.set('--kui-row-x', `${geo.looping ? geo.viewportWidth / 2 - geo.inlineSign * pixel : 0}px`)
    }
    if (pose.arriving) moveTo(nextPixel, nextPixel, true)
    else if (geo.measured) commitWithoutTransition(ctx.win, host, () => moveTo(nextPixel, nextPixel, true))
    // A refresh that changed nothing, or a press on the place already headed for, is not a move:
    // nothing to write, and no reason to force a style read to learn where the row stands.
    else if (nextPixel !== pose.pixelPosition) {
      let shown = shownPixel(row, geo, pose)
      // Further than the cards can cover both ends of. The whole row closes the difference at once,
      // as one row, and travels the rest: no card has to be in two places.
      const start = travelStart(nextPixel, shown, travelLimit(!!line, geo.visualCycle, geo.viewportWidth, geo.widest))
      if (start !== undefined) {
        commitWithoutTransition(ctx.win, host, () => moveTo(start, start, true))
        shown = start
      }
      moveTo(nextPixel, shown, false)
    }
    geo.measured = false
    pose.arriving = false
  }

  return render
}

function watchRow(row: RowResources, geo: RowGeometry, pose: RowPlace, { refresh, goTo, hold }: {
  refresh(): void; goTo(position: number): void; hold(holding: boolean): void
}): () => void {
  const { host, ctx, copies, archive, slideStyles } = row
  const releaseSources = copies ? watchCopySources(host, ctx, refresh) : () => {}
  // One task from the attribute to the new transforms, so the flight starts at the current picture.
  const releaseArchive = archive ? archive.watch(() => {
    const live = Number(host.getAttribute('data-kui-step'))
    pose.arriving = !archive.isColumn()
    archive.fly(live, geo.slides, slideStyles, hold)
    goTo(live)
  }) : undefined
  geo.sizeWatch = watchElementSize(ctx.win, refresh)
  geo.sizeWatch.observe(host)
  const onFocus = (event: Event): void => {
    const target = event.target as Element
    if (!target.matches(':focus-visible')) return
    const index = geo.slides.findIndex(slide => slide.contains(target))
    if (index >= 0) goTo(index)
  }
  host.addEventListener('focusin', onFocus)
  refresh()
  return () => {
    releaseSources()
    releaseArchive?.()
    geo.sizeWatch!.disconnect()
    host.removeEventListener('focusin', onFocus)
  }
}

function createRowView(row: RowResources, geo: RowGeometry) {
  const { params, archive, shifts } = row
  const pose: RowPlace = { pixelPosition: 0, arriving: false }
  const render = createRowRenderer(row, geo, pose)
  const view = {
    measure: elements => measureRow(row, geo, elements),
    render,
    bound: archive?.bound,
    positionAt(from, dx, dy = 0) {
      if (archive?.isColumn()) return archive.positionAt(from, dy)
      if (!geo.looping) return 0
      return rowPositionAt(from, dx, geo.inlineSign, geo)
    },
    faceOf: () => 'front',
    travelSign: () => geo.inlineSign,
    keyboardSign: () => geo.inlineSign,
    pixelPosition: () => -geo.inlineSign * pose.pixelPosition,
    pickup(position): number | undefined {
      if (!params.is('release', 'free') || !geo.looping) return undefined
      const visual = geo.visuals.find((node, i) =>
        Math.abs(geo.visualCentres[i]! + shifts.get(node)! - pose.pixelPosition) <= geo.viewportWidth / 2)
      // A wide authored gap can leave no visual near the centre.
      if (!visual) return undefined
      const shown = pixelShownBy(row, geo, visual)
      return shown === undefined ? undefined : view.positionAt(position, geo.inlineSign * (pose.pixelPosition - shown))
    },
    watch: (refresh, goTo, hold) => watchRow(row, geo, pose, { refresh, goTo, hold }),
  } satisfies NonNullable<DeckLayout['view']>
  return view
}

// One layout closes over its measured geometry and per-slot ownership, like the ring view.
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
  const geo = createRowGeometry()
  const view = createRowView({ host, ctx, params, attributes, archive, line, copies, slideStyles, shifts }, geo)
  const release = prepareSpatialDeck(el, params, ctx, {
    id: 'spatial-row',
    unwrapped: !!copies,
    coastSpeed(spinMs) {
      const period = clampPeriod(spinMs)
      return period ? Math.abs(geo.cycleLength * 1000 / period) : 0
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
  ...javascriptFromDescriptor(SPATIAL_ROW_DESCRIPTOR, deferPrepare(prepareRow)),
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

export const ROW_PRESETS: Preset[] = ROW_PRESET_DESCRIPTORS.map((preset) => ({ ...preset }))
