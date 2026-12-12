import type { PrepareContext } from '../../core/effect-context.js'
import type { EffectParams } from '../../core/types.js'
import { watchElementSize } from '../../core/element-size.js'
import { createStyleLedger } from '../../core/owned-styles.js'
import type { StyleLedger } from '../../core/owned-styles.js'
import {
  clampTo,
  measureRange,
  nearestStop,
  parseDetents,
  parsePeriods,
  project as projectOffset,
  unboundedRange,
} from '../../shared/gesture/drag.js'
import type { DragAxis as Axis, DragPoint as Point, DragRange } from '../../shared/gesture/drag.js'

const axes: Axis[] = ['x', 'y']

function publishesDrag(params: EffectParams, publish: boolean): boolean {
  return publish || params.text('detents', '') !== ''
}

function limitBox(el: Element, selector: string, ctx: PrepareContext): Element | null {
  if (!selector) return null
  if (selector === 'parent') return el.parentElement
  try { return ctx.doc.querySelector(selector) }
  catch { return null }
}

function dragLimits(el: Element, params: EffectParams, ctx: PrepareContext) {
  const selector = params.text('limits', '')
  const viewport = selector === 'viewport'
  const box = viewport ? null : limitBox(el, selector, ctx)
  const bounded = viewport || !!box
  if (selector && !bounded) ctx.warn('draggable limits must name an existing box selector, parent, or viewport')
  return { box, viewport, bounded }
}

function settings(el: Element, params: EffectParams, ctx: PrepareContext) {
  const limits = dragLimits(el, params, ctx)
  const { periods: wrap, valid } = parsePeriods(params.text('wrap', ''))
  if (!valid) ctx.warn('draggable wrap needs one or two positive pixel periods, such as wrap:"320 240"')
  const dominant = params.is('lock', 'dominant')
  const edge = params.is('return', 'edge')
  if (edge && !limits.bounded) ctx.warn('draggable return:edge needs limits')
  const enabled = limits.bounded || dominant || wrap.x > 0 || wrap.y > 0 || edge
  return { ...limits, wrap, dominant, enabled }
}

function setTouchAction(
  params: EffectParams,
  ctx: PrepareContext,
  handleStyle: StyleLedger | undefined,
  { axis, enabled, publish }: { axis: string; enabled: boolean; publish: boolean },
): void {
  if (enabled || handleStyle || (publishesDrag(params, publish) && axis !== 'both')) {
    const style = handleStyle ?? ctx.style
    const pan = axis === 'x' ? 'pan-y' : 'pan-x'
    style.set('touch-action', axis === 'both' ? 'pinch-zoom' : `${pan} pinch-zoom`)
  }
}

function measureViewport(
  ctx: PrepareContext,
  host: DOMRect,
  range: DragRange,
  { axis, displayed }: { axis: string; displayed: Point },
): boolean {
  // Keep the saved offset when a panel is hidden. Its next visible size supplies the bounds.
  if (host.width === 0 && host.height === 0) return false
  const root = ctx.doc.documentElement
  const width = root.clientWidth || ctx.win.innerWidth
  const height = root.clientHeight || ctx.win.innerHeight
  const x: [number, number] = [displayed.x - host.left, displayed.x + width - host.right]
  const y: [number, number] = [displayed.y - host.top, displayed.y + height - host.bottom]
  if (axis !== 'y') range.x = x.sort((a, b) => a - b)
  if (axis !== 'x') range.y = y.sort((a, b) => a - b)
  return true
}

/** Extra layout reads and resize listeners exist only for a bounded drag. */
export function dragOptions(el: Element, params: EffectParams, ctx: PrepareContext, handle: Element) {
  const { box, viewport, bounded, wrap, dominant, enabled } = settings(el, params, ctx)
  const publish = params.is('publish')
  const axis = params.text('axis', 'both')
  const { stops: detents, valid: validDetents } = parseDetents(params.text('detents', ''))
  if (!validDetents) ctx.warn('draggable detents needs space-separated pixel numbers')
  const handleStyle = handle === el ? undefined : createStyleLedger(handle)
  setTouchAction(params, ctx, handleStyle, { axis, enabled, publish })
  let range = unboundedRange()
  const displayed = { x: 0, y: 0 }
  const reach = params.num('bounds', 0) || 80
  const resistance = params.num('resistance', 0.55)
  let changed: (() => void) | undefined

  function measure(): boolean {
    if (!bounded) return false
    const host = el.getBoundingClientRect()
    if (!box) return measureViewport(ctx, host, range, { axis, displayed })
    const outer = box.getBoundingClientRect()
    range = measureRange({ outer, host, box: box as HTMLElement, displayed }, range, axis)
    return true
  }
  function project(key: Axis, value: number): number {
    if (viewport) return clampTo(value, range[key])
    return projectOffset(value, {
      period: wrap[key],
      ...(box ? { limits: { range: range[key], reach, resistance } } : {}),
    })
  }
  function render(point: Point): Point {
    for (const key of axes) displayed[key] = project(key, point[key])
    return displayed
  }
  const watch = bounded ? watchElementSize(ctx.win, () => { if (measure()) changed?.() }) : undefined
  if (watch) {
    if (box) watch.observe(box)
    watch.observe(el)
    measure()
  }
  return {
    publish, enabled, dominant, bounded, viewport, render, pickup: measure,
    onResize(callback: () => void) { changed = callback },
    target: (key: Axis, value: number) => {
      const stops = validDetents && (axis === 'both' || axis === key) ? detents : []
      return clampTo(nearestStop(stops, value), range[key])
    },
    destroy() {
      watch?.disconnect()
      handleStyle?.restore()
    },
  }
}
