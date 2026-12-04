import { cssEasingValue } from '../../core/easing.js'
import { createCssInstance, createJsInstance } from '../../core/instances.js'
import { effectDurationMs } from '../../core/js-params.js'
import { createAttributeLedger, createStyleLedger } from '../../core/owned-styles.js'
import type { EffectInstance, EffectParams, PrepareContext, Primitive } from '../../core/types.js'
import { CONFETTI_DELAY_SPREAD, confettiPose } from '../../shared/motion/bursts.js'
import { effectDelayMs, effectEasing } from '../shared.js'

function createPiece(el: Element, params: EffectParams, ctx: PrepareContext, i: number) {
  const pose = confettiPose(i)
  const piece = ctx.doc.createElement('span')
  piece.setAttribute('data-kui-confetti-piece', '')
  piece.setAttribute('aria-hidden', 'true')
  piece.inert = true
  const duration = effectDurationMs(params, 900)
  piece.style.animationDuration = `${duration}ms`
  piece.style.animationDelay = `${effectDelayMs(params) + duration * CONFETTI_DELAY_SPREAD * pose.delayShare}ms`
  piece.style.animationTimingFunction = cssEasingValue(effectEasing(params, params.text('ease')))
  piece.style.setProperty('--kui-piece-x', `${pose.x}px`)
  piece.style.setProperty('--kui-piece-rise', `${pose.rise}px`)
  piece.style.setProperty('--kui-piece-turn', `${pose.turn}deg`)
  piece.style.background = `var(--kui-confetti-c${pose.slot}, var(--kui-c${pose.slot}, var(--accent, currentColor)))`
  piece.style.borderRadius = pose.round ? '50%' : '0'
  piece.style.height = pose.round ? 'calc(var(--kui-confetti-size, 6px) / 2)' : 'calc(var(--kui-confetti-size, 6px) * 2)'
  el.append(piece)
  return { node: piece, style: createStyleLedger(piece) }
}

export const prepareConfetti: NonNullable<Primitive['prepare']> = (el, params, ctx) => {
  if (ctx.reducedMotion) return createJsInstance({ activate() {}, destroy() {} })
  const attrs = createAttributeLedger(el)
  attrs.set('data-kui-confetti-pieces', '')
  const pieces = Array.from({ length: params.num('pieces', 0) }, (_, i) => createPiece(el, params, ctx, i))
  let instances: EffectInstance[] = []
  let finished = Promise.resolve()
  let generation = 0
  const hide = (): void => { for (const piece of pieces) piece.style.set('display', 'none') }
  const cancel = (): void => {
    generation++
    for (const instance of instances) instance.cancel()
    hide()
  }
  return {
    activate() {
      cancel()
      const run = generation
      instances = pieces.map((piece) => {
        piece.style.set('display', 'block')
        const instance = createCssInstance(piece.node, piece.style, ['kui-confetti-piece'])
        instance.activate()
        return instance
      })
      finished = Promise.all(instances.map((instance) => instance.finished)).then(() => {
        if (run === generation) hide()
      })
    },
    cancel,
    finish() { for (const instance of instances) instance.finish() },
    get finished() { return finished },
    destroy() {
      cancel()
      for (const piece of pieces) piece.node.remove()
      attrs.restore()
    },
  }
}
