import type { PrepareContext } from '../../core/effect-context.js'
import { frameScheduler, watchElementSize } from '../../core/element-size.js'
import { toPixels } from '../../core/js-params.js'
import type { StyleLedger } from '../../core/owned-styles.js'
import type { EffectParams } from '../../core/types.js'
import {
  fitProjectedBounds, helixCentre, projectDrum, projectHelix, projectSphere,
} from '../../shared/geometry/three-d/fit.js'
import type { HelixGeometry, ProjectedBounds } from '../../shared/geometry/three-d/fit.js'
import { fitBounds } from './fit.js'

const RAD = Math.PI / 180

function verticalRoom(el: Element, ctx: PrepareContext): number | null {
  let height = ctx.doc.documentElement.clientHeight || ctx.win.innerHeight
  for (let node = el.parentElement; node && node !== ctx.doc.body; node = node.parentElement) {
    const overflow = ctx.win.getComputedStyle(node).overflowY
    if (overflow === 'clip' || overflow === 'hidden') return null
    if (overflow === 'auto' || overflow === 'scroll') height = Math.min(height, node.clientHeight)
  }
  return height
}

export { fitProjectedBounds, helixCentre, projectDrum, projectHelix, projectSphere }
export type { HelixGeometry, ProjectedBounds }

export interface ShapeFitRequest { el: Element; ctx: PrepareContext; styles: StyleLedger; params: EffectParams; arc: number; tilt: number; sphere?: boolean; drum?: boolean; axis?: 'x' | 'y' }


/** Share of the sphere's surface the cards cover by default; more than this reads as a solid clump. */
const SPHERE_COVERAGE = .3

function derivedRadius(request: ShapeFitRequest, count: number, { width, height, gap }: { width: number; height: number; gap: number }): number {
  if (request.sphere) return Math.sqrt(count * (width + gap) * (height + gap) / (4 * Math.PI * SPHERE_COVERAGE))
  const spacing = Math.min(60, Math.max(.5, request.arc / count / 2))
  const extent = request.drum || request.axis === 'x' ? height : width
  return (extent + gap) / (2 * Math.tan(spacing * RAD))
}

function helixGeometry(request: ShapeFitRequest, nodes: readonly Element[]): HelixGeometry | undefined {
  const { ctx, el, params } = request
  const boxes = nodes as readonly HTMLElement[]
  const width = Math.max(...boxes.map(node => node.offsetWidth))
  const height = Math.max(...boxes.map(node => node.offsetHeight))
  if (!(width > 0 && height > 0)) return undefined
  const basis = { viewportWidth: ctx.win.innerWidth, viewportHeight: ctx.win.innerHeight,
    percentBasis: (el as HTMLElement).offsetWidth, fontSize: parseFloat(ctx.win.getComputedStyle(el).fontSize) || 16,
    rootFontSize: parseFloat(ctx.win.getComputedStyle(ctx.doc.documentElement).fontSize) || 16 }
  const length = (name: string): number => toPixels(params.text(name), basis, NaN)
  const radius = params.text('radius') ? length('radius') : derivedRadius(request, nodes.length, { width, height, gap: length('gap') })
  const geometry = { width, height, radius, rise: length('rise'), count: nodes.length, arc: request.arc,
    tilt: -Math.min(80, Math.max(-80, request.tilt)), perspective: length('perspective'),
    camera: params.is('facing', 'camera') && (request.axis === 'x' || nodes.every(node => node.localName === 'img' || !!node.firstElementChild)) }
  return Object.values(geometry).some(value => typeof value === 'number' && !Number.isFinite(value)) ? undefined : geometry
}

function projectorOf(request: ShapeFitRequest): (g: HelixGeometry) => ProjectedBounds {
  if (request.sphere) return projectSphere
  return request.drum ? projectDrum : g => projectHelix(g, request.axis)
}

function shapeName(request: ShapeFitRequest): string {
  if (request.sphere) return 'sphere'
  return request.drum ? 'drum' : 'helix'
}

/**
 * The room a shape is scaled into, or `null` when it is left alone.
 *
 * A helix or sphere under a clipping ancestor is a composition the author cut on purpose, so it keeps
 * its size and its CSS fallback height. A drum still reserves its height there: it overflows up and
 * down, onto the page's own content, and a sideways clip on a wrapper says nothing about that. An
 * axis that is clipped is simply not fitted (unbounded room on it).
 */
function fitRoom(request: ShapeFitRequest, el: Element, horizontal: { left: number; right: number } | null,
  height: number | null): { left: number; right: number; height: number } | null {
  if (!request.drum && (!horizontal || height === null)) return null
  const box = el.getBoundingClientRect()
  const centre = box.left + box.width / 2
  return {
    left: horizontal ? centre - horizontal.left - 1 : Infinity,
    right: horizontal ? horizontal.right - centre - 1 : Infinity,
    height: height === null ? Infinity : height - 2,
  }
}

/** Observe geometry only; the moving deck never asks this solver for a frame. */
export function createHelixFit(request: ShapeFitRequest) {
  const { el, ctx, styles } = request
  let nodes: readonly Element[] = []
  let warned = false
  const publish = (geometry: HelixGeometry | undefined): void => {
    if (geometry) {
      styles.set('--kui-item-width', `${geometry.width}px`)
      styles.set('--kui-item-height', `${geometry.height}px`)
      if (request.sphere) styles.set('--kui-sphere-radius', `${geometry.radius}px`)
    }
    if (!request.sphere && !request.drum) styles.set('--kui-helix-centre', String(helixCentre(nodes.length)))
  }
  const solve = (): void => {
    const horizontal = fitBounds(el, ctx.win)
    const height = verticalRoom(el, ctx)
    const geometry = helixGeometry(request, nodes)
    publish(geometry)
    styles.set('--kui-shape-fit', '1')
    styles.set('--kui-shape-height', '')
    const room = fitRoom(request, el, horizontal, height)
    if (!room || !geometry) return
    const bounds = projectorOf(request)(geometry)
    const scale = fitProjectedBounds(bounds, room)
    if (scale === 0) {
      if (!warned) ctx.warn(`${shapeName(request)} reaches the camera plane; increase perspective or reduce radius and rise.`)
      warned = true
      return
    }
    styles.set('--kui-shape-fit', String(scale))
    styles.set('--kui-shape-height', `${2 * Math.max(-bounds.minY, bounds.maxY) * scale}px`)
  }
  const frame = frameScheduler(ctx.win, solve)
  const watch = watchElementSize(ctx.win, frame.request)
  watch.observe(el)
  watch.observe(ctx.doc.documentElement)
  return {
    render(elements: readonly Element[], count: number): void {
      if (count === nodes.length && elements.every((node, i) => node === nodes[i])) return
      for (const node of nodes) watch.unobserve(node)
      nodes = elements
      for (const node of nodes) watch.observe(node)
      solve()
    },
    release(): void { watch.disconnect(); frame.cancel() },
  }
}
