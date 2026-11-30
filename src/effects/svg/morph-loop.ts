import type { PrepareContext } from '../../core/effect-context.js'
import { effectDurationMs } from '../../core/js-params.js'
import { continuousSetup } from '../../core/instances.js'
import type { SetupResult } from '../../core/instances.js'
import { createMorph } from '../../core/path-morph.js'
import { isPausedByScope, watchPauseScope } from '../../core/pause-scope.js'
import { timeScaleOf } from '../../core/time-scale.js'
import type { EffectParams } from '../../core/types.js'
import { resolveEasing } from '../catalog/numbers-shared.js'

/** Resolve a fragment in the path's own root and snapshot its geometry at setup. */
export function resolveMorphDestination(path: Element, value: string, warn: PrepareContext['warn']): string | undefined {
  if (!value.startsWith('#')) return value
  const root = path.getRootNode()
  const scope = 'host' in root ? root as ShadowRoot : path.ownerDocument
  const target = scope.getElementById(value.slice(1))
  if (path.isSameNode(target) || target?.localName !== 'path' || target.namespaceURI !== 'http://www.w3.org/2000/svg') {
    warn(`cannot morph: "${value}" must name another SVG path in the same root`)
    return undefined
  }
  const d = target.getAttribute('d')
  if (!d?.trim()) {
    warn(`cannot morph: "${value}" has no path data`)
    return undefined
  }
  return d
}

/** Precompute every adjacent pair, including the last shape's return to the first. */
function loopShapes(path: Element, start: string, destinations: string, warn: PrepareContext['warn']) {
  const paths = [start]
  for (const value of destinations.split('|')) {
    const shape = resolveMorphDestination(path, value.trim(), warn)
    if (shape === undefined) return undefined
    paths.push(shape)
  }
  const pairs = paths.map((path, index) => createMorph(path, paths[(index + 1) % paths.length]!))
  const failed = pairs.find((pair) => !pair.morph)
  if (failed) {
    warn(`cannot morph: ${failed.reason}`)
    return undefined
  }
  return pairs.map((pair) => pair.morph!)
}

function loopColor(path: Element, value: string, count: number) {
  const colors = value.split('|').map((color) => color.trim()).filter(Boolean)
  if (colors.length && colors.length !== count) {
    return { reason: 'morph colors must contain one color per shape, including the starting shape' }
  }
  const color = colors.length ? path.animate?.([...colors, colors[0]!].map((fill) => ({ fill })), {
    duration: count, fill: 'both',
  }) : undefined
  color?.pause()
  if (color) color.currentTime = 0
  return { color }
}

/** An opt-in loop; the interactive morph's listeners, timing and geometry remain separate. */
export function prepareMorphLoop(path: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  const duration = effectDurationMs(params, 300)
  if (ctx.reducedMotion || duration <= 0) return () => {}
  const start = params.text('from') || path.getAttribute('d') || ''
  const morphs = loopShapes(path, start, params.text('to'), ctx.warn)
  if (!morphs) return () => {}
  const { color, reason: colorReason } = loopColor(path, params.text('colors'), morphs.length)
  if (colorReason) {
    ctx.warn(colorReason)
    return () => {}
  }
  const ease = resolveEasing(params.timing.easing ?? params.text('ease', 'linear'), ctx.warn)
  const scale = timeScaleOf(path)
  let elapsed = -(params.timing.delayMs ?? params.ms('delay', 0))
  let previous = performance.now()
  let frame = 0
  const step = (now: number): void => {
    elapsed += (now - previous) * scale
    previous = now
    if (elapsed >= 0) {
      const phase = (elapsed / duration) % morphs.length
      const index = Math.floor(phase)
      const progress = Math.min(1, Math.max(0, ease(phase - index)))
      path.setAttribute('d', morphs[index]!.at(progress))
      if (color) color.currentTime = index + progress
    }
    frame = requestAnimationFrame(step)
  }
  const visibility = (): void => {
    cancelAnimationFrame(frame)
    previous = performance.now()
    if (!ctx.doc.hidden && !isPausedByScope(path)) frame = requestAnimationFrame(step)
  }
  ctx.doc.addEventListener('visibilitychange', visibility)
  const unwatch = watchPauseScope(path, ctx.doc, visibility)
  visibility()
  return continuousSetup(() => {
    cancelAnimationFrame(frame)
    unwatch()
    color?.cancel()
    ctx.doc.removeEventListener('visibilitychange', visibility)
    path.setAttribute('d', start)
  })
}
