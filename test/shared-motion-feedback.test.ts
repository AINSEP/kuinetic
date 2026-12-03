import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FEEDBACK_PRESETS, FEEDBACK_PRIMITIVES } from '../src/effects/catalog/feedback.js'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeTargets, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import {
  FEEDBACK_PRESET_DESCRIPTORS,
  FEEDBACK_PRIMITIVE_DESCRIPTORS,
  FEEDBACK_TRACK_SETS,
} from '../src/shared/motion/feedback.js'
import { catalogRegistry } from './support/registry.js'

const feedbackCss = readFileSync(join(process.cwd(), 'src/css/feedback.css'), 'utf8')
const presetsCss = readFileSync(join(process.cwd(), 'src/css/presets.generated.css'), 'utf8')
const registry = catalogRegistry()

describe('feedback — the ten loop and notice names', () => {
  // [name, primitive, track, preset params, loops forever, default period]
  const rows: Array<[string, string, string, Record<string, string> | undefined, boolean, string]> = [
    ['skeleton-shimmer', 'feedback-shimmer', 'kui-skeleton-shimmer', undefined, true, '1.6s'],
    ['skeleton-to-content', 'feedback-fade', 'kui-skeleton-to-content', undefined, false, '600ms'],
    ['spinner', 'feedback-spin', 'kui-spinner-spin', undefined, true, '900ms'],
    ['spinner-dots', 'feedback-dot-pulse', 'kui-spinner-dots', undefined, true, '1.2s'],
    ['spinner-ring', 'feedback-spin', 'kui-spinner-ring-spin', undefined, true, '900ms'],
    ['progress-indeterminate', 'feedback-progress-track', 'kui-progress-indeterminate', undefined, true, '1.4s'],
    ['toast-slide-in', 'feedback-toast', 'kui-toast-slide-in', undefined, false, '420ms'],
    ['toast-slide-out', 'feedback-toast', 'kui-toast-slide-out', { ease: 'ease-in' }, false, '420ms'],
    ['shake-error', 'feedback-shake', 'kui-shake-error', undefined, false, '500ms'],
    ['wobble', 'feedback-wobble', 'kui-wobble', { duration: '600ms', ease: 'ease-in-out' }, false, '600ms'],
  ]

  it('describes exactly these names in catalog order and registers them first, ahead of the bursts (see shared-motion-bursts.test.ts)', () => {
    expect(FEEDBACK_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(FEEDBACK_PRESETS.map((preset) => preset.name)).toEqual([
      ...rows.map(([name]) => name),
      'ripple',
      'badge-pop',
      'count-bump',
      'heart-burst',
      'confetti-burst',
      'copy-confirm',
      'pull-to-refresh',
    ])
  })

  it.each(rows)('%s plays %s/%s and registers unchanged', (...row) => {
    const [name, primitive, track, params, forever, period] = row
    const descriptor = FEEDBACK_PRESET_DESCRIPTORS.find((candidate) => candidate.name === name)!
    expect(descriptor).toMatchObject({ primitive, track })
    expect(descriptor.params).toEqual(params)
    expect(descriptor.repeat).toBe(forever ? 'infinite' : undefined)
    expect(descriptor.phase).toBe(forever ? 'idle' : undefined)
    const expected = {
      name,
      primitive,
      keyframes: track,
      ...(params ? { params } : {}),
      ...(forever ? { phase: 'idle' } : {}),
    }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(FEEDBACK_PRESETS.find((preset) => preset.name === name)).toEqual(expected)
    const resolved = registry.resolve(name)!
    expect(resolved.preset).toEqual(expected)
    expect(resolved.preset.params?.duration ?? resolved.primitive.parameters.duration!.default).toBe(period)
  })

  it.each(rows.filter(([, , , , forever]) => forever))('%s keeps its own per-name iterations rule', (name) => {
    expect(feedbackCss).toContain(`[data-kui-fx~='${name}'] {`)
    expect(feedbackCss).toContain(`--kui-fx-${name}-iterations: infinite;`)
  })

  it.each(rows)('%s ships its generated rule with the namespaced primitive timing', (...row) => {
    const [name, primitive, , params] = row
    const rule = presetsCss.slice(presetsCss.indexOf(`[data-kui-fx~='${name}'] {`))
    const body = rule.slice(0, rule.indexOf('}'))
    expect(body, name).toContain(`--kui-${primitive}-duration: ${params?.duration ?? registry.getPrimitive(primitive)!.parameters.duration!.default};`)
  })
})

describe('feedback — primitives', () => {
  // [id, channels, reduced motion, perf class, default activation, parameter names beyond the timing set]
  const rows = [
    ['feedback-shimmer', ['background'], 'disable', 'continuous', 'load', []],
    ['feedback-fade', ['opacity'], 'shorten', 'compositor', 'manual', ['placeholder']],
    ['feedback-spin', ['rotate', 'discrete'], 'disable', 'continuous', 'load', []],
    ['feedback-dot-pulse', ['scale', 'opacity', 'background', 'shadow', 'discrete'], 'disable', 'continuous', 'load', ['dotSize']],
    ['feedback-progress-track', ['translate', 'scale', 'background', 'transform-origin'], 'disable', 'continuous', 'load', []],
    ['feedback-toast', ['opacity', 'translate'], 'shorten', 'compositor', 'manual', ['distance']],
    ['feedback-shake', ['translate'], 'shorten', 'compositor', 'manual', []],
    ['feedback-wobble', ['translate', 'rotate'], 'shorten', 'compositor', 'click', ['y', 'direction']],
  ] as const

  it('describes these eight primitives in order and registers them ahead of the bursts', () => {
    expect(FEEDBACK_PRIMITIVE_DESCRIPTORS.map((descriptor) => descriptor.id)).toEqual(rows.map(([id]) => id))
    expect(FEEDBACK_PRIMITIVES.map((primitive) => primitive.id).slice(0, rows.length)).toEqual(rows.map(([id]) => id))
  })

  it.each(rows)('%s registers with the descriptor channels, policy and activation', (...row) => {
    const [id, channels, reducedMotion, perfClass, activation, extra] = row
    const descriptor = FEEDBACK_PRIMITIVE_DESCRIPTORS.find((candidate) => candidate.id === id)!
    expect(descriptor.channels).toEqual(channels)
    const primitive = registry.getPrimitive(id)!
    expect(primitive.channels).toEqual(channels)
    expect(primitive.reducedMotion).toBe(reducedMotion)
    expect(primitive.perfClass).toBe(perfClass)
    expect(primitive.defaultActivation).toBe(activation)
    for (const [name, spec] of Object.entries(descriptor.parameters)) {
      expect(primitive.parameters[name], name).toMatchObject({ type: spec.type, default: spec.default })
    }
    expect(Object.keys(descriptor.parameters).filter((name) => !['duration', 'ease'].includes(name))).toEqual(extra)
  })

  it('namespaces the timing properties per primitive but keeps each parameter property', () => {
    expect(registry.getPrimitive('feedback-spin')!.parameters.duration).toMatchObject({
      default: '900ms',
      cssProperty: '--kui-feedback-spin-duration',
    })
    expect(registry.getPrimitive('feedback-toast')!.parameters.ease).toMatchObject({
      default: 'back-out',
      cssProperty: '--kui-feedback-toast-ease',
    })
    expect(registry.getPrimitive('feedback-toast')!.parameters.distance).toMatchObject({
      default: '24px',
      cssProperty: '--kui-distance',
    })
    expect(registry.getPrimitive('feedback-dot-pulse')!.parameters.dotSize).toMatchObject({
      default: '8px',
      cssProperty: '--kui-dot-size',
    })
    expect(registry.getPrimitive('feedback-wobble')!.parameters.y).toMatchObject({
      default: '0px',
      cssProperty: '--kui-wobble-y',
    })
  })

  it('keeps the skeleton swap and the pointer wobble as web variants', () => {
    expect(registry.getPrimitive('feedback-fade')!.variantFor).toBeTypeOf('function')
    expect(registry.getPrimitive('feedback-wobble')!.variantFor).toBeTypeOf('function')
    expect(registry.getPrimitive('feedback-toast')!.variantFor).toBeUndefined()
  })
})

describe('feedback — exact CSS bytes', () => {
  const D = 'var(--kui-gate-distance, var(--kui-distance, 24px))'
  const block = (id: string, ...stops: Array<[string, string[]]>): string =>
    [
      `  @keyframes ${id} {`,
      ...stops.flatMap(([selector, lines]) => [
        `    ${selector} {`,
        ...lines.map((line) => `      ${line}`),
        '    }',
      ]),
      '  }',
    ].join('\n')
  const spin = (id: string): string => block(id, ['to', ['rotate: 360deg;']])
  const swing = (x: number, angle: number, y: string): string[] => [
    `translate: calc(${x}px * var(--kui-wobble-x, 1)) ${y};`,
    `rotate: calc(${angle}deg * var(--kui-wobble-angle, 1));`,
  ]
  const Y = 'var(--kui-wobble-y, 0px)'
  const shake = (selector: string, x: string): [string, string[]] => [selector, [`translate: ${x} 0;`]]

  const expected: Record<string, string> = {
    'kui-skeleton-shimmer': block(
      'kui-skeleton-shimmer',
      ['from', ['background-position: 150% 0;']],
      ['to', ['background-position: -50% 0;']],
    ),
    'kui-skeleton-to-content': block('kui-skeleton-to-content', ['from', ['opacity: 0;']]),
    'kui-spinner-spin': spin('kui-spinner-spin'),
    'kui-spinner-ring-spin': spin('kui-spinner-ring-spin'),
    'kui-spinner-dots': block(
      'kui-spinner-dots',
      ['0%,\n    80%,\n    100%', ['scale: 0.7;', 'opacity: 0.5;']],
      ['40%', ['scale: 1.15;', 'opacity: 1;']],
    ),
    'kui-progress-indeterminate': block(
      'kui-progress-indeterminate',
      ['0%', ['translate: -100% 0;', 'scale: 0.4 1;']],
      ['50%', ['scale: 1 1;']],
      ['100%', ['translate: 100% 0;', 'scale: 0.4 1;']],
    ),
    'kui-toast-slide-in': block(
      'kui-toast-slide-in',
      ['from', ['opacity: 0;', `translate: 0 ${D};`]],
      ['to', ['opacity: 1;', 'translate: 0 0;']],
    ),
    'kui-toast-slide-out': block(
      'kui-toast-slide-out',
      ['from', ['opacity: 1;', 'translate: 0 0;']],
      ['to', ['opacity: 0;', `translate: 0 ${D};`]],
    ),
    'kui-shake-error': block(
      'kui-shake-error',
      shake('10%,\n    90%', '-1px'),
      shake('20%,\n    80%', '2px'),
      shake('30%,\n    50%,\n    70%', '-4px'),
      shake('40%,\n    60%', '4px'),
    ),
    'kui-wobble': block(
      'kui-wobble',
      ['0%', ['translate: 0 0;', 'rotate: 0deg;']],
      ['15%', swing(-6, -6, Y)],
      ['30%', swing(4, 4, `calc(${Y} * -0.6667)`)],
      ['45%', swing(-3, -3, `calc(${Y} * 0.5)`)],
      ['60%', swing(2, 2, `calc(${Y} * -0.3333)`)],
      ['75%', swing(-1, -1, `calc(${Y} * 0.1667)`)],
      ['100%', ['translate: 0 0;', 'rotate: 0deg;']],
    ),
  }

  const target = (): Record<string, string> => generatedKeyframeTargets().find((target) => target.file === 'src/css/feedback.css')!.blocks

  it('moves exactly these ten tracks, ahead of the eight burst tracks', () => {
    const ids = FEEDBACK_TRACK_SETS.flatMap(({ tracks }) => tracks.map((track) => track.id))
    expect(ids).toEqual(Object.keys(expected))
    expect(Object.keys(target()).slice(0, ids.length)).toEqual(Object.keys(expected))
    expect(Object.keys(target())).toHaveLength(ids.length + 8)
    // The bursts moved to `shared/motion/bursts.ts`; they stay out of this set, in the same stylesheet.
    for (const burst of ['kui-ripple', 'kui-badge-pop', 'kui-count-bump', 'kui-heart-burst', 'kui-confetti-burst', 'kui-confetti-piece', 'kui-copy-confirm', 'kui-pull-to-refresh']) {
      expect(ids).not.toContain(burst)
      expect(Object.keys(target())).toContain(burst)
      expect(feedbackCss).toContain(`@keyframes ${burst} {`)
    }
  })

  it('splices into feedback.css, the fifth generated target', () => {
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/feedback.css')!.file).toBe('src/css/feedback.css')
  })

  it.each(Object.entries(expected))('renders %s to the bytes feedback.css ships', (id, css) => {
    const rendered = FEEDBACK_TRACK_SETS.flatMap(({ primitive, tracks }) =>
      tracks.map((track) => [track.id, trackKeyframesCss(track, primitive.parameters)] as const),
    )
    expect(Object.fromEntries(rendered)[id]).toBe(css)
    expect(target()[id]).toBe(css)
    expect(feedbackCss).toContain(`${css}\n`)
    expect(feedbackCss.split(`@keyframes ${id} {`)).toHaveLength(2)
  })
})
