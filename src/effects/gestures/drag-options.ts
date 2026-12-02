import type { PrepareContext } from '../../core/effect-context.js'
import type { EffectParams } from '../../core/types.js'
import { watchElementSize } from '../../core/element-size.js'
import {
  clampTo,
  measureRange,
  nearestStop,
  parseDetents,
  parsePeriods,
  project as projectOffset,
  unboundedRange,
} from '../../shared/gesture/drag.js'
import type { DragAxis as Axis, DragPoint as Point } from '../../shared/gesture/drag.js'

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

function settings(el: Element, params: EffectParams, ctx: PrepareContext) {
  const selector = params.text('limits', '')
  const box = limitBox(el, selector, ctx)
  if (selector && !box) ctx.warn('draggable limits must name an existing box selector or parent')
  const { periods: wrap, valid } = parsePeriods(params.text('wrap', ''))
  if (!valid) ctx.warn('draggable wrap needs one or two positive pixel periods, such as wrap:"320 240"')
  const dominant = params.is('lock', 'dominant')
  const edge = params.is('return', 'edge')
  if (edge && !box) ctx.warn('draggable return:edge needs limits')
  const enabled = !!box || dominant || wrap.x > 0 || wrap.y > 0 || edge
  return { box, wrap, dominant, enabled }
}

/** Extra reads/listeners exist only on a host opting into the round-2 drag options. */
export function dragOptions(el: Element, params: EffectParams, ctx: PrepareContext) {
  const { box, wrap, dominant, enabled } = settings(el, params, ctx)
  const publish = params.is('publish')
  const axis = params.text('axis', 'both')
  const { stops: detents, valid: validDetents } = parseDetents(params.text('detents', ''))
  if (!validDetents) ctx.warn('draggable detents needs space-separated pixel numbers')
  const pan = axis === 'x' ? 'pan-y' : 'pan-x'
  if (enabled) ctx.style.set('touch-action', axis === 'both' ? 'pinch-zoom' : `${pan} pinch-zoom`)
  if (publishesDrag(params, publish) && axis !== 'both') ctx.style.set('touch-action', `${pan} pinch-zoom`)
  let range = unboundedRange()
  const displayed = { x: 0, y: 0 }
  const reach = params.num('bounds', 0) || 80
  const resistance = params.num('resistance', 0.55)
  let changed: () => void

  function measure(): void {
    if (!box) return
    const outer = box.getBoundingClientRect()
    const host = el.getBoundingClientRect()
    const node = box as HTMLElement
    range = measureRange({ outer, host, box: node, displayed }, range, axis)
  }
  function project(key: Axis, value: number): number {
    return projectOffset(value, {
      period: wrap[key],
      ...(box ? { limits: { range: range[key], reach, resistance } } : {}),
    })
  }
  function render(point: Point): Point {
    for (const key of axes) displayed[key] = project(key, point[key])
    return displayed
  }
  const watch = box ? watchElementSize(ctx.win, () => { measure(); changed() }) : undefined
  if (box) {
    watch!.observe(box)
    watch!.observe(el)
    measure()
  }
  return {
    publish, enabled, dominant, bounded: !!box, render, pickup: measure,
    onResize(callback: () => void) { changed = callback },
    target: (key: Axis, value: number) => {
      const stops = validDetents && (axis === 'both' || axis === key) ? detents : []
      return clampTo(nearestStop(stops, value), range[key])
    },
    destroy: () => watch?.disconnect(),
  }
}
