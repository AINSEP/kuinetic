import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import { cubeVariant } from '../src/effects/three-d/cube.js'
import { THREE_D_PRESETS } from '../src/effects/three-d/index.js'
import {
  BAR_DESCRIPTOR,
  CARD_TOGGLE_DESCRIPTOR,
  CUBE_FACES,
  cubeFaceAt,
  cubeFaceTransform,
  cubeHasSixFaces,
  FLIP_FACE_DESCRIPTOR,
  flipControlPart,
  flipControlQuiet,
  flipFaceIndexes,
  flipSideLabel,
  flipTriggerEvents,
  isFlipPressed,
  nextFlipState,
  PAGE_REVEAL_DESCRIPTOR,
  selectCube,
  THREE_D_PRESET_DESCRIPTORS,
  THREE_D_TRACK_SETS,
  WIPE_DESCRIPTOR,
} from '../src/shared/geometry/three-d/scenes.js'
import { catalogRegistry } from './support/registry.js'

const sheet = readFileSync(join(process.cwd(), 'src/css/three-d.css'), 'utf8')
const registry = catalogRegistry()
const SIZE = 'translateZ(calc(var(--kui-cube-size, 120px) / 2))'

describe('cube variant selection', () => {
  it.each([
    ['cube-rotate', 'cube', 'true', { cube: true, tumble: true, warnings: [] }],
    ['cube-rotate', 'cube', 'false', { cube: true, tumble: false, warnings: [] }],
    ['cube-rotate', 'cube', '', { cube: true, tumble: false, warnings: [] }],
    ['cube-rotate', '', 'true', { cube: false, tumble: false, warnings: ['cube-rotate tumble needs parts:cube'] }],
    ['cube-rotate', '', '', { cube: false, tumble: false, warnings: [] }],
    ['cube-rotate', 'x', '', { cube: false, tumble: false, warnings: [] }],
    ['card-flip-y', 'cube', '', { cube: false, tumble: false, warnings: ['parts and tumble apply only to cube-rotate'] }],
    ['card-flip-y', '', 'true', { cube: false, tumble: false, warnings: ['parts and tumble apply only to cube-rotate'] }],
    ['card-flip-y', '', '', { cube: false, tumble: false, warnings: [] }],
  ])('%s parts:%j tumble:%j', (name, parts, tumble, expected) => {
    expect(selectCube(name, parts, tumble)).toEqual(expected)
  })

  const variant = (name: string, params: Record<string, string>) => {
    const warnings: string[] = []
    const result = cubeVariant({ name, params } as never, (message) => warnings.push(message))
    return { result, warnings }
  }

  it('turns the selection into the registry variant', () => {
    const tumbling = variant('cube-rotate', { parts: 'cube', tumble: 'true' })
    expect(tumbling.result.channels).toEqual(['subtree', 'position', 'attr:data-kui-cube'])
    expect(tumbling.result.keyframes).toEqual(['kui-cube-tumble'])
    expect(typeof tumbling.result.prepare).toBe('function')
    expect(tumbling.warnings).toEqual([])
    const plain = variant('cube-rotate', { parts: 'cube' })
    expect(plain.result.channels).toEqual(['subtree', 'position', 'attr:data-kui-cube'])
    expect('keyframes' in plain.result).toBe(false)
  })

  it('warns and leaves the preset alone otherwise', () => {
    expect(variant('cube-rotate', { tumble: 'true' })).toEqual({ result: {}, warnings: ['cube-rotate tumble needs parts:cube'] })
    expect(variant('card-flip-y', { parts: 'cube' })).toEqual({ result: {}, warnings: ['parts and tumble apply only to cube-rotate'] })
    expect(variant('card-flip-y', {})).toEqual({ result: {}, warnings: [] })
  })
})

describe('six-face layout', () => {
  it('names the faces in child order and counts exactly six', () => {
    expect(CUBE_FACES).toEqual(['front', 'back', 'right', 'left', 'top', 'bottom'])
    expect(cubeFaceAt(0)).toBe('front')
    expect(cubeFaceAt(5)).toBe('bottom')
    expect(cubeFaceAt(6)).toBeUndefined()
    expect(cubeHasSixFaces(6)).toBe(true)
    expect(cubeHasSixFaces(5)).toBe(false)
  })

  it('turns each face about one axis then pushes it out half the size', () => {
    expect(Object.fromEntries(CUBE_FACES.map((face) => [face, cubeFaceTransform(face)]))).toEqual({
      front: SIZE,
      back: `rotateY(180deg) ${SIZE}`,
      right: `rotateY(90deg) ${SIZE}`,
      left: `rotateY(-90deg) ${SIZE}`,
      top: `rotateX(90deg) ${SIZE}`,
      bottom: `rotateX(-90deg) ${SIZE}`,
    })
    expect(cubeFaceTransform('back', 'S')).toBe('rotateY(180deg) translateZ(calc(S / 2))')
  })

  it.each(CUBE_FACES)('%s matches its rule in three-d.css', (face) => {
    expect(sheet).toContain(`[data-kui-cube-face='${face}'] {\n    transform: ${cubeFaceTransform(face)};\n  }`)
  })
})

describe('flip-parts face state', () => {
  it('knows which pointer events each trigger listens for', () => {
    expect(['click', 'hover', 'hover-latch', 'hover-toggle'].map((trigger) => flipTriggerEvents(trigger))).toEqual([
      { enter: false, leave: false },
      { enter: true, leave: true },
      { enter: true, leave: false },
      { enter: true, leave: false },
    ])
    expect(['click', 'hover', 'hover-latch', 'hover-toggle'].map(flipControlQuiet)).toEqual([false, true, true, true])
  })

  it.each([
    ['click', false, 'enter', undefined],
    ['click', true, 'leave', undefined],
    ['hover', false, 'enter', true],
    ['hover', true, 'enter', true],
    ['hover', true, 'leave', false],
    ['hover-latch', false, 'enter', true],
    ['hover-latch', true, 'leave', undefined],
    ['hover-toggle', false, 'enter', true],
    ['hover-toggle', true, 'enter', false],
    ['hover-toggle', true, 'leave', undefined],
  ] as const)('%s flipped:%s %s -> %s', (trigger, flipped, event, expected) => {
    expect(nextFlipState(trigger, flipped, event)).toBe(expected)
  })

  it('shows one face and hides the other', () => {
    expect(flipFaceIndexes(true)).toEqual({ visible: 1, hidden: 0 })
    expect(flipFaceIndexes(false)).toEqual({ visible: 0, hidden: 1 })
  })

  it('labels the injected control and reads the pressed state', () => {
    expect(flipControlPart(true)).toBe('control injected quiet')
    expect(flipControlPart(false)).toBe('control injected')
    expect([flipSideLabel('Back'), flipSideLabel(''), flipSideLabel(null), flipSideLabel(undefined), flipSideLabel('Back  ')]).toEqual([' Back', '', '', '', ' Back'])
    expect([isFlipPressed('true'), isFlipPressed('false'), isFlipPressed(null)]).toEqual([true, false, false])
  })
})

describe('3D registry parity', () => {
  it('registers every descriptor row exactly as THREE_D_PRESETS lists it', () => {
    expect(THREE_D_PRESETS.map((preset) => preset.name)).toEqual(THREE_D_PRESET_DESCRIPTORS.map((preset) => preset.name))
    for (const preset of THREE_D_PRESETS) expect(registry.resolve(preset.name)!.preset, preset.name).toEqual(preset)
    expect(registry.resolve('fold-panel')!.preset).toEqual({
      name: 'fold-panel',
      phase: 'entrance',
      primitive: 'flip-face',
      keyframes: 'kui-fold-panel',
      params: { angle: '-90deg' },
      cloak: true,
      establishes3d: true,
    })
    expect(registry.resolve('flip-card')!.preset).toEqual({ name: 'flip-card', phase: 'state', primitive: 'card-toggle', requiresOwnSubtree: true, establishes3d: true })
    expect(registry.resolve('curtain-wipe')!.preset).toEqual({ name: 'curtain-wipe', primitive: 'wipe', keyframes: 'kui-curtain-wipe', params: { duration: '800ms' }, cloak: true })
  })

  it('namespaces the shared timing parameters per primitive and keeps the authored ones', () => {
    const cssProperties = (id: string) =>
      Object.fromEntries(Object.entries(registry.getPrimitive(id)!.parameters).map(([name, spec]) => [name, spec.cssProperty]))
    expect(cssProperties(FLIP_FACE_DESCRIPTOR.id)).toEqual({
      duration: '--kui-flip-face-duration',
      delay: '--kui-flip-face-delay',
      ease: '--kui-flip-face-ease',
      stagger: '--kui-stagger',
      angle: '--kui-from-angle',
      perspective: '--kui-perspective',
      parts: '',
      tumble: '',
    })
    expect(cssProperties(PAGE_REVEAL_DESCRIPTOR.id).distance).toBe('--kui-distance')
    expect(cssProperties(PAGE_REVEAL_DESCRIPTOR.id).duration).toBe('--kui-page-reveal-duration')
    expect(cssProperties(WIPE_DESCRIPTOR.id)).toEqual({ duration: '--kui-wipe-duration', delay: '--kui-wipe-delay', ease: '--kui-wipe-ease', stagger: '--kui-stagger' })
    expect(cssProperties(BAR_DESCRIPTOR.id).from).toBe('--kui-bar-from')
    expect(cssProperties(CARD_TOGGLE_DESCRIPTOR.id)).toEqual({
      duration: '--kui-card-toggle-duration',
      delay: '--kui-card-toggle-delay',
      ease: '--kui-card-toggle-ease',
      perspective: '--kui-perspective',
      trigger: '--kui-flip-trigger',
    })
  })

  it('keeps channels, policies and the cube variant on the registered primitives', () => {
    expect(registry.getPrimitive('flip-face')!.channels).toEqual(['skew', 'transform-origin'])
    expect(registry.getPrimitive('flip-face')!.variantFor).toBe(cubeVariant)
    expect(registry.getPrimitive('page-reveal')!.channels).toEqual(['opacity', 'translate'])
    expect(registry.getPrimitive('wipe')!.channels).toEqual(['clip'])
    expect(registry.getPrimitive('bar')!.channels).toEqual(['scale', 'transform-origin'])
    const toggle = registry.getPrimitive('card-toggle')!
    expect(toggle.channels).toEqual(['rotate', 'discrete', 'subtree'])
    expect(toggle.renderer).toBe('javascript')
    expect([toggle.supportedTimelines, toggle.supportedActivations, toggle.defaultActivation]).toEqual([['time'], ['load'], 'load'])
    expect([toggle.perfClass, toggle.reducedMotion]).toEqual(['compositor', 'disable'])
  })
})

describe('three-d.css keyframes', () => {
  const css: Record<string, string> = {
    'kui-card-flip-y': '  @keyframes kui-card-flip-y {\n    to {\n      transform: perspective(var(--kui-perspective, 1200px)) rotateY(var(--kui-gate-from-angle, var(--kui-from-angle, 180deg)));\n    }\n  }',
    'kui-card-flip-x': '  @keyframes kui-card-flip-x {\n    to {\n      transform: perspective(var(--kui-perspective, 1200px)) rotateX(var(--kui-gate-from-angle, var(--kui-from-angle, 180deg)));\n    }\n  }',
    'kui-cube-rotate': '  @keyframes kui-cube-rotate {\n    to {\n      transform: perspective(var(--kui-perspective, 1200px)) rotateY(var(--kui-gate-from-angle, var(--kui-from-angle, 90deg)));\n    }\n  }',
    'kui-cube-tumble': '  @keyframes kui-cube-tumble {\n    from {\n      transform: perspective(var(--kui-perspective, 1200px)) rotateX(-20deg) rotateY(0deg) rotateZ(0deg);\n    }\n    to {\n      transform: perspective(var(--kui-perspective, 1200px)) rotateX(340deg) rotateY(360deg) rotateZ(360deg);\n    }\n  }',
    'kui-book-page-turn': '  @keyframes kui-book-page-turn {\n    to {\n      transform: perspective(var(--kui-perspective, 1200px)) rotateY(var(--kui-gate-from-angle, var(--kui-from-angle, -160deg)));\n    }\n  }',
    'kui-fold-panel': '  @keyframes kui-fold-panel {\n    from {\n      transform: perspective(var(--kui-perspective, 1200px)) rotateX(var(--kui-gate-from-angle, var(--kui-from-angle, -90deg)));\n    }\n  }',
    'kui-page-fade': '  @keyframes kui-page-fade {\n    from {\n      opacity: 0;\n    }\n  }',
    'kui-page-slide': '  @keyframes kui-page-slide {\n    from {\n      opacity: 0;\n      translate: 0 var(--kui-gate-distance, var(--kui-distance, 40px));\n    }\n  }',
    'kui-curtain-wipe': '  @keyframes kui-curtain-wipe {\n    from {\n      clip-path: inset(0 0 100% 0);\n    }\n    to {\n      clip-path: inset(0 0 0 0);\n    }\n  }',
    'kui-loading-bar': '  @keyframes kui-loading-bar {\n    from {\n      scale: var(--kui-gate-bar-from, var(--kui-bar-from, 0)) 1;\n    }\n  }',
  }
  const blocks = generatedKeyframeTargets().find((target) => target.file === 'src/css/three-d.css')!.blocks

  it('generates exactly the ten tracks, in order', () => {
    expect(Object.keys(blocks)).toEqual(Object.keys(css))
    expect(THREE_D_TRACK_SETS.flatMap((set) => set.tracks.map((track) => track.id))).toEqual(Object.keys(css))
  })

  it.each(Object.entries(css))('%s is written byte for byte, once', (id, block) => {
    expect(blocks[id]).toBe(block)
    expect(sheet.split(`@keyframes ${id} {`).length).toBe(2)
    expect(sheet).toContain(block)
  })
})
