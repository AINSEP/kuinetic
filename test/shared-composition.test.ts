// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  CHANNEL_COMPOSITION,
  additiveChannels,
  additiveResolution,
  claimedChannels,
  claimsOverlap,
  deliveryClobbers,
  describeConflicts,
  findConflicts,
} from '../src/shared/composition/channels.js'
import type { ChannelClaim } from '../src/shared/composition/channels.js'
import { additivelyComposable, derivePhase, refusalWarning } from '../src/shared/composition/decisions.js'
import * as shim from '../src/core/channels.js'
import { Animator } from '../src/core/animator.js'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { CAPS, fakeBinder } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

const claim = (name: string, channels: string[], rest: Partial<ChannelClaim> = {}): ChannelClaim =>
  ({ name, channels, ...rest })

describe('claimsOverlap', () => {
  it('overlaps plain and self claims', () => {
    expect(claimsOverlap(claim('a', ['opacity']), claim('b', ['opacity', 'translate']))).toBe(true)
    const a = claim('a', ['opacity'])
    expect(claimsOverlap(a, a)).toBe(true)
  })

  it('is exempted by disjoint gates but not overlapping ones', () => {
    const below = claim('x', ['translate'], { gate: { below: 'md' } })
    expect(claimsOverlap(below, claim('y', ['translate'], { gate: { above: 'md' } }))).toBe(false)
    expect(claimsOverlap(claim('x', ['translate'], { gate: { below: 'lg' } }),
      claim('y', ['translate'], { gate: { above: 'md' } }))).toBe(true)
  })

  it('is exempted only by the entrance|state and exit|state phase pairs, in either order', () => {
    const phased = (p: ChannelClaim['phase']) => claim('p', ['translate'], { phase: p })
    expect(claimsOverlap(phased('entrance'), phased('state'))).toBe(false)
    expect(claimsOverlap(phased('state'), phased('exit'))).toBe(false)
    expect(claimsOverlap(phased('entrance'), phased('exit'))).toBe(true)
    expect(claimsOverlap(phased('idle'), phased('state'))).toBe(true)
    expect(claimsOverlap(phased('entrance'), claim('u', ['translate']))).toBe(true)
  })

  it('is exempted when one claim follows the other', () => {
    const first = claim('f1', ['translate'])
    const second = claim('f2', ['translate'], { follows: new Set([first]) })
    expect(claimsOverlap(second, first)).toBe(false)
    expect(claimsOverlap(first, second)).toBe(false)
  })
})

describe('additive channels', () => {
  it('allows only translate, and only when every channel is additive', () => {
    expect(CHANNEL_COMPOSITION).toEqual({ translate: 'add' })
    expect(additiveChannels([])).toBe(false)
    expect(additiveChannels(['translate'])).toBe(true)
    expect(additiveChannels(['translate', 'opacity'])).toBe(false)
    expect(additiveChannels(['rotate'])).toBe(false)
  })
})

describe('findConflicts', () => {
  it('reports an exact channel match once per channel and nothing for disjoint claims', () => {
    expect(findConflicts([claim('a', ['opacity']), claim('b', ['opacity', 'translate'])]))
      .toEqual([{ channel: 'opacity', effects: ['a', 'b'] }])
    expect(findConflicts([claim('a', ['opacity']), claim('c', ['rotate'])])).toEqual([])
  })

  it('reports every shared channel, and treats a registered custom channel like a built-in', () => {
    const b = claim('b', ['opacity', 'translate'])
    expect(findConflicts([b, claim('d', ['opacity', 'translate'])])).toEqual([
      { channel: 'opacity', effects: ['b', 'd'] },
      { channel: 'translate', effects: ['b', 'd'] },
    ])
    expect(findConflicts([claim('m', ['x-custom']), claim('n', ['x-custom'])]))
      .toEqual([{ channel: 'x-custom', effects: ['m', 'n'] }])
  })

  it('matches channels exactly: there is no wildcard or prefix matching', () => {
    expect(findConflicts([claim('m', ['x-*']), claim('n', ['x-custom'])])).toEqual([])
  })

  it('reports a name clashing with itself', () => {
    expect(findConflicts([claim('p', ['translate']), claim('p', ['translate'])]))
      .toEqual([{ channel: 'translate', effects: ['p', 'p'] }])
  })

  it('compares a gated claim against the first claimant it can actually coexist with', () => {
    expect(findConflicts([
      claim('fade-up', ['translate'], { gate: { below: 'md' } }),
      claim('parallax-y', ['translate'], { gate: { above: 'md' } }),
      claim('slide-up', ['translate'], { gate: { above: 'md' } }),
    ])).toEqual([{ channel: 'translate', effects: ['parallax-y', 'slide-up'] }])
  })
})

describe('additiveResolution', () => {
  const t1 = claim('t1', ['translate'], { additive: true })
  const t2 = claim('t2', ['translate'], { additive: true })
  const resolve = (claims: ChannelClaim[]) => additiveResolution(claims, findConflicts(claims))

  it('rescues an all-additive clash', () => {
    expect(resolve([t1, t2])).toEqual(new Set([0, 1]))
  })

  it('refuses when a participant is not additive', () => {
    expect(resolve([t1, claim('t3', ['translate'], { additive: false })])).toBeUndefined()
  })

  it('refuses a name clashing with itself rather than summing it', () => {
    const s = claim('s', ['translate'], { additive: true })
    expect(resolve([s, { ...s }])).toBeUndefined()
  })

  it('returns an empty set when nothing clashes', () => {
    expect(resolve([claim('a', ['opacity']), claim('c', ['rotate'])])).toEqual(new Set())
  })

  it('does not rescue past a non-additive claim it still contests', () => {
    expect(resolve([t1, t2, claim('g', ['translate'], { additive: false, gate: { below: 'md' } })]))
      .toBeUndefined()
  })
})

describe('deliveryClobbers', () => {
  const spin = claim('icon-spin', ['rotate'], { delivery: 'stylesheet-animation' })
  const fade = claim('fade-up', ['opacity', 'translate'], { inlineAnimation: true })
  const sentence = (name: string) =>
    `"fade-up" writes an inline animation, which outranks the stylesheet rule "${name}" delivers its motion from`

  it('is empty without a stylesheet-delivered or an inline claim', () => {
    expect(deliveryClobbers([fade, claim('z', ['rotate'])])).toEqual([])
    expect(deliveryClobbers([spin, claim('z', ['rotate'])])).toEqual([])
  })

  it('names one sentence per stylesheet-delivered claim', () => {
    expect(deliveryClobbers([fade, spin])).toEqual([sentence('icon-spin')])
    const bounce = claim('icon-bounce', ['scale'], { delivery: 'stylesheet-animation' })
    expect(deliveryClobbers([spin, fade, bounce])).toEqual([sentence('icon-spin'), sentence('icon-bounce')])
  })

  it('never lets a claim that is both clobber itself', () => {
    const both = claim('both', ['x'], { inlineAnimation: true, delivery: 'stylesheet-animation' })
    expect(deliveryClobbers([spin, both])).toEqual([])
  })
})

describe('diagnostics', () => {
  it('describes conflicts and claimed channels', () => {
    const conflicts = findConflicts([claim('b', ['opacity', 'translate']), claim('d', ['opacity', 'translate'])])
    expect(describeConflicts(conflicts))
      .toBe('"b" and "d" both animate opacity; "b" and "d" both animate translate')
    expect(describeConflicts([])).toBe('')
    expect(claimedChannels([claim('a', ['opacity']), claim('b', ['opacity', 'translate']), claim('c', ['rotate'])]))
      .toEqual(['opacity', 'translate', 'rotate'])
    expect(claimedChannels([])).toEqual([])
  })

  it('keeps the core shim pointing at the same functions', () => {
    expect(shim.findConflicts).toBe(findConflicts)
    expect(shim.deliveryClobbers).toBe(deliveryClobbers)
  })
})

describe('combo decisions', () => {
  it('derives phase: infinite repeat, then declaration, then transitions, else unknown', () => {
    expect(derivePhase({ repeat: 'infinite', declared: 'entrance' })).toBe('idle')
    expect(derivePhase({ declared: 'exit', transitions: true })).toBe('exit')
    expect(derivePhase({ transitions: true })).toBe('state')
    expect(derivePhase({})).toBeUndefined()
    expect(derivePhase({ repeat: '3' })).toBeUndefined()
  })

  it('allows additive composition only for one css-keyframes block of additive channels', () => {
    const base = { renderer: 'css-keyframes', variantKeyframes: false, channels: ['translate'] }
    expect(additivelyComposable(base)).toBe(true)
    expect(additivelyComposable({ ...base, renderer: 'js' })).toBe(false)
    expect(additivelyComposable({ ...base, variantKeyframes: true })).toBe(false)
    expect(additivelyComposable({ ...base, channels: ['opacity', 'translate'] })).toBe(false)
    expect(additivelyComposable({ ...base, channels: [] })).toBe(false)
  })

  it('words the refusal with the dropped names, the channel diagnosis and the clobbers', () => {
    const conflicts = findConflicts([claim('b', ['opacity', 'translate']), claim('d', ['opacity', 'translate'])])
    expect(refusalWarning(['fade-up', 'lift'], conflicts, [], 'Apply them to nested elements, or register a combined effect.'))
      .toBe('cannot compose: "b" and "d" both animate opacity; "b" and "d" both animate translate. ' +
        'Dropped "lift" — only "fade-up" will run. Apply them to nested elements, or register a combined effect.')
    expect(refusalWarning(['p', 'q'], conflicts, ['CLOB'], 'R.'))
      .toBe('cannot compose: "b" and "d" both animate opacity; "b" and "d" both animate translate; CLOB. ' +
        'Dropped "q" — only "p" will run. R.')
    expect(refusalWarning(['fade-up', 'icon-spin', 'x'], [], [
      '"fade-up" writes an inline animation, which outranks the stylesheet rule "icon-spin" delivers its motion from',
    ], 'R.')).toBe('cannot compose: "fade-up" writes an inline animation, which outranks the stylesheet rule ' +
      '"icon-spin" delivers its motion from. Dropped "icon-spin", "x" — only "fade-up" will run. R.')
  })
})

describe('compile still drops a clashing segment with the same warning', () => {
  const remedy = 'Apply them to nested elements, or register a combined effect.'
  const run = (source: string) => compile(parse(source), catalogRegistry(), 'view')

  it('drops a second translate writer', () => {
    const compiled = run('fade-up, parallax-y')
    expect(compiled.fxNames).toEqual(['fade-up'])
    expect(compiled.warnings).toEqual([
      `cannot compose: "fade-up" and "parallax-y" both animate translate. Dropped "parallax-y" — only "fade-up" will run. ${remedy}`,
    ])
  })

  it('drops a stylesheet-delivered hover beside an inline entrance', () => {
    const compiled = run('fade-up, icon-spin')
    expect(compiled.fxNames).toEqual(['fade-up'])
    expect(compiled.warnings).toEqual([
      '"fade-up" writes an inline animation, which outranks the stylesheet rule "icon-spin" delivers its motion from',
    ].map((d) => `cannot compose: ${d}. Dropped "icon-spin" — only "fade-up" will run. ${remedy}`))
  })

  it('reports a name clashing with itself', () => {
    expect(run('fade-up, fade-up').warnings).toEqual([
      `cannot compose: "fade-up" and "fade-up" both animate opacity; "fade-up" and "fade-up" both animate translate. Dropped "fade-up" — only "fade-up" will run. ${remedy}`,
    ])
  })
})

it('reports the same refusal through the default reporter once for each element', () => {
  const root = document.createElement('section')
  const first = document.createElement('div')
  const second = document.createElement('div')
  for (const element of [first, second]) element.setAttribute('data-kui', 'fade-up, slide-left')
  root.append(first, second)
  const animator = new Animator({
    root,
    registry: catalogRegistry(),
    capabilities: CAPS,
    binder: fakeBinder(),
  })
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const message = expect.stringContaining('[kuinetic] div: cannot compose: "fade-up" and "slide-left"')
  try {
    animator.start()
    expect(warn.mock.calls).toEqual([[message, first], [message, second]])
    animator.replay(first)
    animator.replay(second)
    expect(warn.mock.calls).toEqual([[message, first], [message, second]])
  } finally {
    animator.destroy()
    warn.mockRestore()
  }
})
