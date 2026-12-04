import type { PrepareContext } from '../../core/effect-context.js'
import { continuousSetup, deferPrepare } from '../../core/instances.js'
import type { SetupResult } from '../../core/instances.js'
import { effectDurationMs } from '../../core/js-params.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import { isPausedByScope, watchPauseScope } from '../../core/pause-scope.js'
import type { EffectParams, Primitive } from '../../core/types.js'
import { SUBTREE_CHANNEL } from '../../core/types.js'
import {
  curveLayout,
  MAX_CURVED_TEXT,
  parseOffsetRange,
  startOffsetAt,
  startOffsetValues,
  TEXT_PATH_DESCRIPTOR,
} from '../../shared/svg/text-path.js'
import type { OffsetRange } from '../../shared/svg/text-path.js'
import { timeScaleOf } from '../../core/time-scale.js'
import { resolveEasing } from '../catalog/numbers-shared.js'
import { captureChildren } from '../catalog/subtree-capture.js'
import { trackProgress } from '../scroll-mechanics/tracker.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

const SVG_NS = 'http://www.w3.org/2000/svg'
let curveId = 0

// Native offset animations share the SVG's clock, even when their pause scopes differ.
const svgHolds = new WeakMap<SVGSVGElement, number>()

function holdSvgClock(svg: SVGSVGElement): (() => void) | undefined {
  const count = svgHolds.get(svg) ?? 0
  if (!count && svg.animationsPaused()) return
  if (!count) svg.pauseAnimations()
  svgHolds.set(svg, count + 1)
  return () => {
    const held = svgHolds.get(svg)!
    if (held > 1) { svgHolds.set(svg, held - 1); return }
    svgHolds.delete(svg)
    svg.unpauseAnimations()
  }
}

function watchSvgClock(el: SVGTextPathElement, doc: Document): () => void {
  const svg = el.ownerSVGElement
  if (!svg || typeof svg.pauseAnimations !== 'function') return () => {}
  let release = isPausedByScope(el) ? holdSvgClock(svg) : undefined
  const unwatch = watchPauseScope(el, doc, paused => {
    if (paused) release = holdSvgClock(svg)
    else { release?.(); release = undefined }
  })
  return () => { unwatch(); release?.(); release = undefined }
}

function prepareTextPath(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  const curve = params.text('curve')
  if (!curve) return driveTextPath(el, params, ctx)
  const label = el.textContent!.trim()
  if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || el.childElementCount || !label) {
    ctx.warn('text-path curve: needs a plain HTML text leaf.')
    return () => {}
  }
  const { doc } = ctx
  const svg = doc.createElementNS(SVG_NS, 'svg')
  const defs = doc.createElementNS(SVG_NS, 'defs')
  const path = doc.createElementNS(SVG_NS, 'path')
  const text = doc.createElementNS(SVG_NS, 'text')
  const textPath = doc.createElementNS(SVG_NS, 'textPath')
  const sr = doc.createElement('span')
  const root = el.getRootNode() as Document | ShadowRoot
  do { path.id = `kui-text-path-${++curveId}` } while (root.getElementById?.(path.id))
  path.setAttribute('d', curve.replace(/^"|"$/g, ''))
  textPath.setAttribute('href', `#${path.id}`)
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('data-kui-part', 'text-path')
  svg.setAttribute('preserveAspectRatio', 'xMinYMin meet')
  sr.className = 'kui-sr-only'
  sr.textContent = label

  const unit = `${label} · `
  if (unit.length > MAX_CURVED_TEXT) return () => {}
  const restore = captureChildren(el)
  // Measure a straight unit in the same font, with the curve still outside <defs>.
  text.textContent = unit
  svg.append(defs, path, text)
  el.replaceChildren(sr, svg)
  let advance: number
  try {
    const bbox = path.getBBox()
    const length = path.getTotalLength()
    advance = text.getComputedTextLength()
    const layout = curveLayout(bbox, length, advance, unit.length)
    if (!layout) throw new Error('Invalid or oversized curve metrics')
    svg.setAttribute('viewBox', layout.box.join(' '))
    defs.append(path)
    textPath.textContent = unit.repeat(layout.count)
    text.replaceChildren(textPath)
  } catch {
    restore()
    ctx.warn('text-path could not measure a bounded label for this curve.')
    return () => {}
  }
  return driveTextPath(textPath, params, ctx, { from: -advance, to: 0, unit: 'px', restore })
}

function driveTextPath(el: Element, params: EffectParams, ctx: PrepareContext,
  generated?: OffsetRange & { restore(): void }): SetupResult {
  if (el.localName !== 'textPath') {
    ctx.warn('text-path needs an SVG textPath element.')
    return () => {}
  }
  const range = generated ?? parseOffsetRange(params.text('from'), params.text('to'))
  if (!range) {
    ctx.warn('text-path from: and to: need numeric lengths with the same unit.')
    return () => {}
  }
  const attributes = createAttributeLedger(el)
  const write = (progress: number): void => {
    attributes.set('startOffset', startOffsetAt(range, progress))
  }
  const restore = (): void => { attributes.restore(); generated?.restore() }
  if (ctx.reducedMotion) { write(1); return restore }
  if (ctx.timeline === 'scroll') {
    const svg = (el as SVGTextPathElement).ownerSVGElement!
    const release = trackProgress(svg, ctx, { distance: params.text('distance') }, write)
    return continuousSetup(() => { release(); restore() })
  }
  return timedTextPath(el, params, ctx, { write, restore, range })
}

function timedTextPath(el: Element, params: EffectParams, ctx: PrepareContext,
  { write, restore, range }: { write(progress: number): void; restore(): void; range: OffsetRange }): SetupResult {
  const duration = effectDurationMs(params, 8000) / timeScaleOf(el)
  if (duration <= 0) { write(1); return restore }
  const animation = ctx.doc.createElementNS(SVG_NS, 'animate')
  if (typeof animation.beginElementAt !== 'function') {
    ctx.warn('text-path timer needs native SVG animation support.')
    write(1)
    return restore
  }
  const ease = resolveEasing(params.timing.easing ?? params.text('ease'), ctx.warn)
  animation.setAttribute('attributeName', 'startOffset')
  animation.setAttribute('values', startOffsetValues(range, ease).join(';'))
  animation.setAttribute('dur', `${duration}ms`)
  animation.setAttribute('begin', 'indefinite')
  animation.setAttribute('fill', 'freeze')
  animation.setAttribute('repeatCount', params.is('loop') ? 'indefinite' : '1')
  let resolve!: () => void
  const finished = new Promise<void>(done => { resolve = done })
  const unwatch = watchSvgClock(el as SVGTextPathElement, ctx.doc)
  const finish = (): void => { write(1); animation.remove(); unwatch(); resolve() }
  const cleanup = (): void => {
    animation.removeEventListener('endEvent', finish)
    animation.remove()
    unwatch()
    restore()
    resolve()
  }
  if (!params.is('loop')) animation.addEventListener('endEvent', finish)
  write(0)
  el.append(animation)
  try { animation.beginElementAt((params.timing.delayMs ?? params.ms('delay')) / 1000) }
  catch (error) { cleanup(); throw error }
  return params.is('loop') ? continuousSetup(cleanup) : { cleanup, finished, finish }
}

export const TEXT_PATH_PRIMITIVE: Primitive = {
  id: TEXT_PATH_DESCRIPTOR.id,
  renderer: 'javascript',
  channels: [...TEXT_PATH_DESCRIPTOR.channels],
  parameters: cloneParameters(TEXT_PATH_DESCRIPTOR.parameters),
  supportedTimelines: [...TEXT_PATH_DESCRIPTOR.timelines!],
  supportedActivations: [...TEXT_PATH_DESCRIPTOR.activations!],
  defaultActivation: 'load',
  perfClass: TEXT_PATH_DESCRIPTOR.perfClass!,
  reducedMotion: TEXT_PATH_DESCRIPTOR.reducedMotion!,
  prepare: deferPrepare(prepareTextPath),
  variantFor: spec => spec.params.curve ? { channels: [SUBTREE_CHANNEL] } : {},
}
