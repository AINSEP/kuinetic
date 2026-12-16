import type { PrepareContext } from '../../core/effect-context.js'
import { deferPrepare } from '../../core/instances.js'
import type { EffectParams } from '../../core/types.js'
import { mirrorTimingToCss, withTimingContract } from '../shared.js'

const ID = 'beam-border-auto'
const PLAY_STATE = '--kui-beam-border-play-state'
const HONOURS = ['duration'] as const

function setup(el: Element, params: EffectParams, ctx: PrepareContext): () => void {
  mirrorTimingToCss(ID, HONOURS, params, ctx)
  // Like deck auto-motion and line boil, use the host realm's observer and page visibility
  // rather than polling. CSS keeps the rotation phase while its timeline is paused.
  const Observer = (ctx.win as Window & { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver
  let onscreen = !Observer
  let active = true
  const update = () => {
    if (active) ctx.style.set(PLAY_STATE, onscreen && !ctx.doc.hidden ? 'running' : 'paused')
  }
  const observer = Observer && new Observer((entries) => {
    for (const entry of entries) onscreen = entry.isIntersecting
    update()
  })

  update()
  observer?.observe(el)
  ctx.doc.addEventListener('visibilitychange', update)
  return () => {
    active = false
    observer?.disconnect()
    ctx.doc.removeEventListener('visibilitychange', update)
    ctx.style.set(PLAY_STATE, 'paused')
  }
}

export const prepareBeamBorder = withTimingContract(ID, {
  honours: HONOURS,
  because: 'it is an always-on linear loop with no start moment and no curve',
}, deferPrepare(setup))
