import { lineBounds } from '../../shared/carousel/geometry.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { toPixels } from '../../core/js-params.js'
import type { EffectParams } from '../../core/types.js'

export interface LineGeometry { stride: number; cycle: number; width: number; height: number }

const FLATTENING: readonly (readonly [string, string])[] = [
  ['overflow', 'visible'], ['filter', 'none'], ['opacity', '1'], ['clip-path', 'none'],
]

/** Geometry is read at row measurement boundaries, never while the row moves. */
export function createLine(host: HTMLElement, params: EffectParams, ctx: PrepareContext) {
  const warned = new Set<string>()
  const warnOnce = (message: string): void => {
    if (warned.has(message)) return
    warned.add(message)
    ctx.warn(message)
  }
  const basisOf = (geometry: LineGeometry, style: CSSStyleDeclaration) => ({
    viewportWidth: ctx.win.innerWidth, viewportHeight: ctx.win.innerHeight,
    percentBasis: geometry.width, fontSize: parseFloat(style.fontSize) || 16,
    rootFontSize: parseFloat(ctx.win.getComputedStyle(ctx.doc.documentElement).fontSize) || 16,
  })
  /** @returns How far from centre a card can still paint, or 0 when the line is too short to loop. */
  return (geometry: LineGeometry): number => {
    const style = ctx.win.getComputedStyle(host)
    const basis = basisOf(geometry, style)
    const length = (name: string, fallback: number): number => toPixels(params.text(name), basis, fallback)
    const bounds = lineBounds({
      stride: geometry.stride, cycle: geometry.cycle, width: geometry.width, height: geometry.height,
      perspective: length('perspective', 1600), rise: length('rise', -36), depth: length('depth', 70),
    })
    const { loops } = bounds
    ctx.style.set('--kui-line-rise-ratio', String(bounds.riseRatio))
    ctx.style.set('--kui-line-depth-ratio', String(bounds.depthRatio))
    ctx.style.set('--kui-line-low', `${bounds.low}px`)
    ctx.style.set('--kui-line-high', `${bounds.high}px`)
    ctx.style.set('--kui-line-fade', `${bounds.fade}px`)
    ctx.style.set('--kui-line-height', `${bounds.height}px`)
    const flattening = FLATTENING.find(([property, flat]) => {
      const value = style.getPropertyValue(property)
      return value !== '' && value !== flat
    })
    if (flattening) warnOnce(`shape:line ${flattening[0]} flattens the host; move it to a wrapper.`)
    if (!loops && geometry.width > 0) warnOnce('shape:line needs at least six cards to loop; add cards or copies:auto.')
    return loops ? bounds.end : 0
  }
}
