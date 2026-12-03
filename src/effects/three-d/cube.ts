import { createJsInstance } from '../../core/instances.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import { attributeChannel, SUBTREE_CHANNEL } from '../../core/types.js'
import type { Primitive } from '../../core/types.js'
import { cubeFaceAt, cubeHasSixFaces, selectCube } from '../../shared/geometry/three-d/scenes.js'

const prepareCube: NonNullable<Primitive['prepare']> = (el, _params, ctx) => {
  if (!cubeHasSixFaces(el.children.length)) {
    ctx.warn('cube-rotate parts:cube needs exactly six authored faces')
    return { ...createJsInstance({ activate() {}, destroy() {} }), setupOnly: true }
  }
  const attrs = createAttributeLedger(el)
  attrs.set('data-kui-cube', '')
  const faces = [...el.children].map((face, i) => {
    const ledger = createAttributeLedger(face)
    ledger.set('data-kui-cube-face', cubeFaceAt(i)!)
    return ledger
  })
  if (ctx.win.getComputedStyle(el).position === 'static') ctx.style.set('position', 'relative')
  // The keyframe already projects the cube; a second perspective distorts its local axes.
  ctx.style.set('perspective', 'none')
  return { ...createJsInstance({
    activate() {},
    destroy() {
      for (const face of faces) face.restore()
      attrs.restore()
    },
  }), setupOnly: true }
}

export const cubeVariant: NonNullable<Primitive['variantFor']> = (spec, warn) => {
  const selection = selectCube(spec.name, spec.params.parts ?? '', spec.params.tumble ?? '')
  for (const message of selection.warnings) warn(message)
  if (!selection.cube) return {}
  return {
    prepare: prepareCube,
    channels: [SUBTREE_CHANNEL, 'position', attributeChannel('data-kui-cube')],
    ...(selection.tumble ? { keyframes: ['kui-cube-tumble'] } : {}),
  }
}
