import { createJsInstance } from '../../core/instances.js'
import { inertInstance } from '../../core/types.js'
import type { Cleanup, Primitive } from '../../core/types.js'
import { DIRECTION_REVEAL_DESCRIPTOR } from '../../shared/motion/entrances.js'
import { primitiveFromDescriptor } from './descriptor-bindings.js'

const sampleDirection: NonNullable<Primitive['prepare']> = (el, _params, ctx) => {
  if (ctx.reducedMotion) return { ...inertInstance(), setupOnly: true }

  const root = ctx.rootFor(el)
  let previous = root.metrics().scrollTop
  let sign = 1
  const sample = (top: number): void => {
    if (top === previous) return
    sign = top < previous ? -1 : 1
    previous = top
  }
  let unsubscribe: Cleanup | undefined = ctx.scheduler.subscribe(root, ({ metrics }) => sample(metrics.scrollTop))
  const stop = (): void => {
    unsubscribe?.()
    unsubscribe = undefined
  }

  return {
    ...createJsInstance({
      activate() {
        // IntersectionObserver may deliver before the scheduler samples the scroll event.
        sample(root.metrics().scrollTop)
        ctx.style.set('--kui-scroll-reveal-sign', String(sign))
        if (ctx.oneShotActivation) stop()
      },
      destroy: stop,
    }),
    setupOnly: true,
    activateBeforeCss: true,
  }
}

export const DIRECTION_REVEAL_PRIMITIVE: Primitive = {
  ...primitiveFromDescriptor(DIRECTION_REVEAL_DESCRIPTOR),
  defaultActivation: DIRECTION_REVEAL_DESCRIPTOR.defaultActivation,
  variantFor: () => ({ prepare: sampleDirection }),
}
