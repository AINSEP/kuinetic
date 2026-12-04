import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FEEDBACK_PRESETS, FEEDBACK_PRIMITIVES } from '../src/effects/catalog/feedback.js'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeTargets, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import {
  BURST_PRESET_DESCRIPTORS,
  BURST_PRIMITIVE_DESCRIPTORS,
  BURST_TRACK_SETS,
  CONFETTI_DELAY_SPREAD,
  PULL_DISTANCE_PX,
  confettiPose,
  pullArmed,
  pullProgress,
  scatter,
} from '../src/shared/motion/bursts.js'
import { catalogRegistry } from './support/registry.js'

const feedbackCss = readFileSync(join(process.cwd(), 'src/css/feedback.css'), 'utf8')
const presetsCss = readFileSync(join(process.cwd(), 'src/css/presets.generated.css'), 'utf8')
const registry = catalogRegistry()

describe('bursts — the seven names', () => {
  // [name, primitive, track, preset params, period]
  const rows: Array<[string, string, string, Record<string, string> | undefined, string]> = [
    ['ripple', 'feedback-ripple', 'kui-ripple', undefined, '600ms'],
    ['badge-pop', 'feedback-pop', 'kui-badge-pop', undefined, '420ms'],
    ['count-bump', 'feedback-pop', 'kui-count-bump', { duration: '280ms', scale: '1.3' }, '280ms'],
    ['heart-burst', 'feedback-heart-burst', 'kui-heart-burst', { duration: '700ms', scale: '1.4' }, '700ms'],
    ['confetti-burst', 'feedback-burst', 'kui-confetti-burst', { duration: '900ms', scale: '1.15' }, '900ms'],
    ['copy-confirm', 'feedback-confirm', 'kui-copy-confirm', undefined, '1400ms'],
    ['pull-to-refresh', 'feedback-pull', 'kui-pull-to-refresh', { duration: '900ms', ease: 'ease-out' }, '900ms'],
  ]

  it('describes exactly these names in order and registers them after the loops and notices', () => {
    expect(BURST_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(FEEDBACK_PRESETS.map((preset) => preset.name).slice(-rows.length)).toEqual(rows.map(([name]) => name))
    expect(FEEDBACK_PRESETS).toHaveLength(10 + rows.length)
  })

  it.each(rows)('%s plays %s/%s and registers unchanged', (...row) => {
    const [name, primitive, track, params, period] = row
    const descriptor = BURST_PRESET_DESCRIPTORS.find((candidate) => candidate.name === name)!
    expect(descriptor).toMatchObject({ primitive, track })
    expect(descriptor.params).toEqual(params)
    expect(descriptor.repeat).toBeUndefined()
    const expected = { name, primitive, keyframes: track, ...(params ? { params } : {}) }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(FEEDBACK_PRESETS.find((preset) => preset.name === name)).toEqual(expected)
    const resolved = registry.resolve(name)!
    expect(resolved.preset).toEqual(expected)
    expect(resolved.preset.params?.duration ?? resolved.primitive.parameters.duration!.default).toBe(period)
    const rule = presetsCss.slice(presetsCss.indexOf(`[data-kui-fx~='${name}'] {`))
    expect(rule.slice(0, rule.indexOf('}')), name).toContain(`--kui-${primitive}-duration: ${period};`)
  })
})

describe('bursts — primitives', () => {
  // [id, channels, default activation, parameter property checks]
  const rows = [
    ['feedback-ripple', ['scale', 'opacity', 'sweep'], 'click', { duration: '--kui-feedback-ripple-duration', ease: '--kui-feedback-ripple-ease', extent: '--kui-ripple-scale', strength: '--kui-ripple-opacity' }],
    ['feedback-pop', ['scale'], 'manual', { duration: '--kui-feedback-pop-duration', scale: '--kui-pop-scale' }],
    ['feedback-burst', ['scale', 'opacity', 'background', 'sweep'], 'click', { duration: '--kui-feedback-burst-duration', fan: '--kui-confetti-fan', color5: '--kui-confetti-c5' }],
    ['feedback-heart-burst', ['scale', 'color'], 'click', { ease: '--kui-feedback-heart-burst-ease', scale: '--kui-pop-scale' }],
    ['feedback-confirm', ['opacity'], 'click', { duration: '--kui-feedback-confirm-duration', ease: '--kui-feedback-confirm-ease' }],
    ['feedback-pull', ['translate'], 'manual', { distance: '--kui-pull-distance' }],
  ] as const

  it('describes these six primitives in order and registers them after the eight loops and notices', () => {
    expect(BURST_PRIMITIVE_DESCRIPTORS.map((descriptor) => descriptor.id)).toEqual(rows.map(([id]) => id))
    expect(FEEDBACK_PRIMITIVES.map((primitive) => primitive.id).slice(8, 8 + rows.length)).toEqual(rows.map(([id]) => id))
  })

  it.each(rows)('%s registers with the descriptor channels, activation and namespaced properties', (...row) => {
    const [id, channels, activation, properties] = row
    const descriptor = BURST_PRIMITIVE_DESCRIPTORS.find((candidate) => candidate.id === id)!
    expect(descriptor.channels).toEqual(channels)
    const primitive = registry.getPrimitive(id)!
    expect(primitive.channels).toEqual(channels)
    expect(primitive.defaultActivation).toBe(activation)
    expect(primitive.reducedMotion).toBe('shorten')
    expect(primitive.perfClass).toBe('compositor')
    for (const [name, spec] of Object.entries(descriptor.parameters)) {
      expect(primitive.parameters[name], name).toMatchObject({ type: spec.type, default: spec.default })
    }
    for (const [name, cssProperty] of Object.entries(properties)) {
      expect(primitive.parameters[name], name).toMatchObject({ cssProperty })
    }
  })

  it('keeps the pointer origin and generated pieces as web variants', () => {
    expect(registry.getPrimitive('feedback-ripple')!.variantFor).toBeTypeOf('function')
    expect(registry.getPrimitive('feedback-burst')!.variantFor).toBeTypeOf('function')
    expect(registry.getPrimitive('feedback-pop')!.variantFor).toBeUndefined()
  })
})

describe('bursts — exact CSS bytes', () => {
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
  const POP = 'var(--kui-pop-scale, 1.18)'
  const FAN = 'var(--kui-confetti-fan, 1)'

  const expected: Record<string, string> = {
    'kui-ripple': block(
      'kui-ripple',
      ['0%', ['--kui-ripple-progress: 0;', '--kui-ripple-alpha: 0;']],
      ['8%', ['--kui-ripple-alpha: var(--kui-ripple-opacity, 0.6);']],
      ['100%', ['--kui-ripple-progress: 1;', '--kui-ripple-alpha: 0;']],
    ),
    'kui-badge-pop': block('kui-badge-pop', ['0%', ['scale: 0.4;']], ['60%', [`scale: ${POP};`]], ['100%', ['scale: 1;']]),
    'kui-count-bump': block('kui-count-bump', ['0%,\n    100%', ['scale: 1;']], ['50%', [`scale: ${POP};`]]),
    'kui-heart-burst': block(
      'kui-heart-burst',
      ['0%', ['scale: 1;']],
      ['30%', [`scale: ${POP};`]],
      ['55%', ['scale: 0.9;']],
      ['100%', ['scale: 1;']],
    ),
    'kui-confetti-burst': block(
      'kui-confetti-burst',
      ['0%', ['scale: 1;', '--kui-confetti-travel: 0;', '--kui-confetti-fade: 0%;']],
      ['14%', ['--kui-confetti-fade: 100%;']],
      ['30%', [`scale: ${POP};`]],
      ['70%', ['scale: 1;', '--kui-confetti-fade: 100%;']],
      ['100%', ['scale: 1;', '--kui-confetti-travel: 1;', '--kui-confetti-fade: 0%;']],
    ),
    'kui-confetti-piece': block(
      'kui-confetti-piece',
      ['0%', ['translate: 0 0;', 'rotate: 0deg;', 'opacity: 0;']],
      ['10%', ['opacity: 1;']],
      ['40%', [`translate: calc(var(--kui-piece-x) * 0.4 * ${FAN}) var(--kui-piece-rise);`]],
      ['75%', ['opacity: 1;']],
      [
        '100%',
        [
          `translate: calc(var(--kui-piece-x) * ${FAN}) calc(80px - var(--kui-piece-rise) * 0.5);`,
          'rotate: var(--kui-piece-turn);',
          'opacity: 0;',
        ],
      ],
    ),
    'kui-copy-confirm': block(
      'kui-copy-confirm',
      ['0%', ['opacity: 0;']],
      ['15%', ['opacity: 1;']],
      ['85%', ['opacity: 1;']],
      ['100%', ['opacity: 0;']],
    ),
    'kui-pull-to-refresh': block(
      'kui-pull-to-refresh',
      ['0%', ['translate: 0 0;']],
      ['45%', ['translate: 0 var(--kui-pull-distance, 36px);']],
      ['100%', ['translate: 0 0;']],
    ),
  }

  const target = (): Record<string, string> => generatedKeyframeTargets().find((target) => target.file === 'src/css/feedback.css')!.blocks

  it('moves exactly these eight tracks, the confetti piece included', () => {
    const ids = BURST_TRACK_SETS.flatMap(({ tracks }) => tracks.map((track) => track.id))
    expect(ids).toEqual(Object.keys(expected))
    expect(Object.keys(target())).toEqual(expect.arrayContaining(ids))
    expect(Object.keys(target())).toHaveLength(10 + ids.length)
  })

  it.each(Object.entries(expected))('renders %s to the bytes feedback.css ships', (id, css) => {
    const rendered = BURST_TRACK_SETS.flatMap(({ primitive, tracks }) =>
      tracks.map((track) => [track.id, trackKeyframesCss(track, primitive.parameters)] as const),
    )
    expect(Object.fromEntries(rendered)[id]).toBe(css)
    expect(target()[id]).toBe(css)
    expect(feedbackCss).toContain(`${css}\n`)
    expect(feedbackCss.split(`@keyframes ${id} {`)).toHaveLength(2)
  })
})

describe('bursts — confetti poses', () => {
  const seeded = (values: number[]) => {
    let next = 0
    return () => values[next++ % values.length]!
  }

  it('draws delay, x, rise and turn in that order from an injected source', () => {
    const calls: Array<[number, number]> = []
    const pose = confettiPose(4, (index, salt) => {
      calls.push([index, salt])
      return [0.5, 0.25, 0.75, 0.125][calls.length - 1]!
    })
    expect(calls).toEqual([[4, 29], [4, 11], [4, 17], [4, 23]])
    expect(pose).toEqual({ x: -90, rise: -190, turn: -540, delayShare: 0.5, slot: 5, round: false })
  })

  it('hits the range ends of an injected source exactly', () => {
    expect(confettiPose(0, seeded([0, 0]))).toEqual({ x: -180, rise: -40, turn: -720, delayShare: 0, slot: 1, round: true })
    expect(confettiPose(1, seeded([1, 1]))).toEqual({ x: 180, rise: -240, turn: 720, delayShare: 1, slot: 2, round: false })
    expect(CONFETTI_DELAY_SPREAD).toBe(0.12)
  })

  it('cycles the five colour slots and rounds every third piece', () => {
    const poses = Array.from({ length: 7 }, (_, i) => confettiPose(i, seeded([0.5])))
    expect(poses.map((pose) => pose.slot)).toEqual([1, 2, 3, 4, 5, 1, 2])
    expect(poses.map((pose) => pose.round)).toEqual([true, false, false, true, false, false, true])
  })

  it('defaults to the seeded hash, so the same piece lands in the same place', () => {
    expect(confettiPose(2)).toEqual(confettiPose(2, scatter))
    expect(confettiPose(2)).toEqual(confettiPose(2))
    expect(confettiPose(0)).toEqual({
      x: 90.4423597175628,
      rise: -192.16457191854715,
      turn: 321.0972334071994,
      delayShare: 0.7954110526479781,
      slot: 1,
      round: true,
    })
    expect(scatter(0, 11)).toBe(0.75122877699323)
  })

  it('keeps every default pose inside its range', () => {
    for (let i = 0; i < 96; i++) {
      const pose = confettiPose(i)
      expect(Math.abs(pose.x)).toBeLessThanOrEqual(180)
      expect(pose.rise).toBeLessThanOrEqual(-40)
      expect(pose.rise).toBeGreaterThanOrEqual(-240)
      expect(Math.abs(pose.turn)).toBeLessThanOrEqual(720)
      expect(pose.delayShare).toBeGreaterThanOrEqual(0)
      expect(pose.delayShare).toBeLessThan(1)
    }
  })
})

describe('bursts — pull to refresh', () => {
  it('measures progress as distance over threshold, clamped to [0, 1]', () => {
    expect(PULL_DISTANCE_PX).toBe(36)
    expect(pullProgress(18)).toBe(0.5)
    expect(pullProgress(0)).toBe(0)
    expect(pullProgress(-12)).toBe(0)
    expect(pullProgress(36)).toBe(1)
    expect(pullProgress(90, 40)).toBe(1)
    expect(pullProgress(10, 40)).toBe(0.25)
  })

  it('treats a missing threshold as already reached by any pull', () => {
    expect(pullProgress(5, 0)).toBe(1)
    expect(pullProgress(0, 0)).toBe(0)
    expect(pullProgress(5, -3)).toBe(1)
    expect(pullProgress(5, Number.NaN)).toBe(1)
  })

  it('arms a refresh only once the pull reaches the threshold', () => {
    expect(pullArmed(35.9)).toBe(false)
    expect(pullArmed(36)).toBe(true)
    expect(pullArmed(10, 10)).toBe(true)
    expect(pullArmed(9, 10)).toBe(false)
  })
})
