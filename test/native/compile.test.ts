import { NATIVE_CHANNELS } from '../../src/native/compile/capabilities'
import { compileDeclaration } from '../../src/native/compile/index'
import type { CompiledDeclaration } from '../../src/native/compile/index'
import { normalizeFx } from '../../src/shared/fx'

const compile = (fx: string): CompiledDeclaration => compileDeclaration(normalizeFx(fx))
const timing = (result: CompiledDeclaration) => result.steps.map((s) => [s.effect, s.startMs, s.endMs])

describe('sequencing', () => {
  it('starts "with" steps together', () => {
    const result = compile('fade-up 400ms, zoom-in 250ms at:with')
    expect(timing(result)).toEqual([['fade-up', 0, 400], ['zoom-in', 0, 250]])
    expect(result.spanMs).toBe(400)
    expect(result.diagnostics).toEqual([])
  })

  it('honours a signed overlap, a gap after the previous step, and a bare "after"', () => {
    expect(timing(compile('fade-up 400ms, zoom-in 250ms at:-100ms'))).toEqual([['fade-up', 0, 400], ['zoom-in', 300, 550]])
    const gap = compile('fade-up 400ms, zoom-in 250ms at:+200ms')
    expect(timing(gap)).toEqual([['fade-up', 0, 400], ['zoom-in', 600, 850]])
    expect(gap.spanMs).toBe(850)
    expect(timing(compile('fade-up 400ms, zoom-in 250ms at:after'))[1]).toEqual(['zoom-in', 400, 650])
  })

  it('lets an authored delay and the cascade defaults set the start and duration', () => {
    const [step] = compile('fade-up delay:50ms ease:linear').steps
    expect([step!.startMs, step!.durationMs, step!.endMs, step!.ease]).toEqual([50, 600, 650, 'linear'])
    expect(compile('fade-up').steps[0]!.ease).toBe('ease-out')
    expect(compile('fade-up 400ms 100ms ease-in').steps[0]).toMatchObject({ startMs: 100, ease: 'ease-in' })
  })

  it('spans every repeat plus the gaps between them, and anchors "after" on that end', () => {
    const result = compile('fade-up 400ms repeat:3 repeat-delay:100ms, zoom-in 250ms at:after')
    const [first, second] = result.steps
    expect([first!.repeat, first!.repeatDelayMs, first!.endMs]).toEqual([3, 100, 1400])
    expect([second!.startMs, second!.endMs]).toEqual([1400, 1650])
    expect(result.spanMs).toBe(1650)
  })

  it('carries yoyo, and warns through shared when an even yoyo ends hidden', () => {
    const result = compile('fade-up 400ms repeat:2 yoyo:true')
    expect(result.steps[0]).toMatchObject({ yoyo: true, repeat: 2, endMs: 800 })
    expect(result.diagnostics[0]).toContain('ends on a reversed iteration')
    expect(compile('fade-up 400ms repeat:3 yoyo:true').diagnostics).toEqual([])
  })

  it('treats repeat:0 as never playing and repeat:infinite as endless', () => {
    expect(compile('fade-up 400ms repeat:0').steps[0]).toMatchObject({ repeat: 0, endMs: 0 })
    const loop = compile('fade-up 400ms repeat:infinite')
    expect(loop.steps[0]).toMatchObject({ repeat: 'infinite', endMs: null, phase: 'idle' })
    expect(loop.spanMs).toBeNull()
  })

  it('drops a repeat-delay shared cannot honour, naming the effect', () => {
    const result = compile('fade-up 400ms repeat-delay:100ms')
    expect(result.steps[0]!.repeatDelayMs).toBe(0)
    expect(result.diagnostics[0]).toMatch(/^"fade-up" ignores repeat-delay/)
  })

  it('reports an at: on the first step through the shared sequencer and keeps its own delay', () => {
    const result = compile('fade-up 400ms delay:30ms at:+100ms')
    expect(result.steps[0]!.startMs).toBe(30)
    expect(result.diagnostics[0]).toContain('first effect in the list')
  })

  it('sequences by authored index when an unknown effect sits between steps, without re-reporting it', () => {
    const result = compile('fade-up 400ms, not-an-effect 100ms, zoom-in 250ms at:after')
    expect(result.steps.map((s) => s.index)).toEqual([0, 2])
    expect(timing(result)[1]).toEqual(['zoom-in', 400, 650])
    expect(result.diagnostics).toEqual([])
  })
})

describe('resolution', () => {
  it('merges schema defaults, preset overrides and authored params, in that order', () => {
    const [step] = compile('fade-up distance:40px').steps
    expect(step!.params).toMatchObject({ distance: '40px', opacity: '0', duration: '600ms', ease: 'ease-out' })
  })

  it('leaves omitted track endpoints omitted', () => {
    expect(compile('fade-up').steps[0]!.tracks).toEqual([
      { id: 'kui-in-up', properties: ['opacity', 'translate'], from: 'declared', to: 'omitted' },
    ])
  })

  it('reads declared ends from named stops, percentage stops and shared stop lists', () => {
    const ends = (fx: string) => compile(fx).steps[0]!.tracks.map(({ from, to }) => [from, to])
    expect(ends('focus-ring-grow')).toEqual([['declared', 'declared']])
    expect(ends('ripple')).toEqual([['declared', 'declared']])
    expect(ends('validate-shake')).toEqual([['omitted', 'omitted']])
  })

  it('resolves a bare primitive id that has no preset and no track', () => {
    const [step] = compile('focus-ring').steps
    expect(step).toMatchObject({ effect: 'focus-ring', primitive: 'focus-ring', tracks: [] })
    expect(step).not.toHaveProperty('phase')
  })

  it('gives an effect with no timing parameters zero duration and the shared default easing', () => {
    expect(compile('label-float').steps[0]).toMatchObject({ durationMs: 0, endMs: 0, ease: 'ease-out' })
  })

  it('is plain data a worklet can receive', () => {
    const result = compile('fade-up 400ms repeat:infinite, zoom-in at:with')
    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
  })
})

describe('channel claims', () => {
  it('refuses two steps writing the same channels at the same time, as shared words it', () => {
    const result = compile('fade-up 400ms, slide-up 400ms at:with')
    expect(result.diagnostics).toEqual([
      'cannot compose: "fade-up" and "slide-up" both animate opacity; "fade-up" and "slide-up" both animate translate. ' +
        'Dropped "slide-up" — only "fade-up" will run. Apply them to nested elements, or register a combined effect.',
    ])
    expect(result.steps.map((s) => s.support)).toEqual(['supported', 'dropped'])
    expect(result.steps[1]!.target).toBeNull()
    expect(result.spanMs).toBe(400)
  })

  it('composes the same channels when the second step starts after the first has ended', () => {
    const result = compile('fade-up 400ms, slide-up 400ms at:after')
    expect(result.diagnostics).toEqual([])
    expect(result.steps.map((s) => s.support)).toEqual(['supported', 'supported'])
    // Overlapping by a hair is a clash again.
    expect(compile('fade-up 400ms, slide-up 400ms at:-1ms').steps[1]!.support).toBe('dropped')
  })

  it('hands a channel over in either authored order, as the web does', () => {
    expect(compile('fade-up 400ms 500ms, slide-up 300ms 0ms').diagnostics).toEqual([])
    expect(compile('fade-up 400ms 0ms, slide-up 300ms 0ms').steps[1]!.support).toBe('dropped')
  })

  it("hands off only when the later step's own cascade step is no smaller (shared's stagger argument)", () => {
    const steps = (second: string) =>
      compile(`fade-up 400ms 0ms target:".a" cascade:50ms, slide-up 300ms 500ms target:".a" cascade:${second}`).steps.map((s) => s.support)
    expect(steps('50ms')).not.toContain('dropped')
    expect(steps('20ms')).toEqual(['unsupported', 'dropped'])
    expect(steps('var(--gap)')).toEqual(['unsupported', 'dropped']) // differing steps it cannot read prove nothing
    expect(compile('fade-up 400ms 0ms target:".a", slide-up 300ms 500ms target:".a" cascade:20ms').steps[1]!.support).toBe('dropped') // one side unstaggered
  })

  it('does not hand off to a step with no keyframe track, and ignores a viewport-gated pair', () => {
    expect(compile('fade-up 400ms, focus-ring 300ms at:with').steps.map((s) => s.support)).toEqual(['supported', 'unsupported'])
    expect(compile('fade-up 400ms below:md, slide-up 400ms above:md at:with').diagnostics).toEqual([])
  })

  it('only hands off on a time timeline', () => {
    const result = compile('fade-up 400ms timeline:view, slide-up 400ms at:after')
    expect(result.steps[1]!.support).toBe('dropped')
  })

  it('composes different channels at the same time', () => {
    const result = compile('fade-up 400ms, zoom-in 400ms at:with')
    expect(result.diagnostics).toEqual([])
    expect(result.steps.map((s) => s.composite)).toEqual([undefined, undefined])
  })

  it('marks both steps additive when only an additive channel clashes', () => {
    const result = compile('shake-error 300ms, icon-bounce 300ms at:with')
    expect(result.diagnostics).toEqual([])
    expect(result.steps.map((s) => s.composite)).toEqual(['add', 'add'])
  })

  it('leaves a bystander on a different channel out of the additive rescue', () => {
    const result = compile('shake-error 300ms, icon-bounce 300ms at:with, zoom-in 300ms at:with')
    expect(result.steps.map((s) => s.composite)).toEqual(['add', 'add', undefined])
  })

  it('claims channels the same way for effects with no keyframe track', () => {
    const result = compile('focus-ring 300ms, focus-ring 300ms at:with')
    expect(result.diagnostics[0]).toMatch(/^cannot compose: "focus-ring" and "focus-ring" both animate shadow/)
    expect(result.steps.map((s) => s.support)).toEqual(['unsupported', 'dropped'])
  })

  it('refuses the same additive effect twice as a likely typo', () => {
    const result = compile('shake-error 300ms, shake-error 300ms at:with')
    expect(result.diagnostics[0]).toMatch(/^cannot compose: "shake-error" and "shake-error" both animate translate/)
    expect(result.steps[1]!.support).toBe('dropped')
  })
})

describe('native support', () => {
  it('reports a browser-only target selector by effect and parameter', () => {
    const result = compile('fade-up target:".card"')
    expect(result.diagnostics).toEqual(['"fade-up": parameter "target" selects with CSS (".card"), which is browser-only; native targets are keyed parts'])
    expect(result.steps[0]).toMatchObject({ support: 'unsupported', target: null })
    expect(result.spanMs).toBe(0)
  })

  it('reports calc() and var() values by effect and parameter, including timing keys', () => {
    expect(compile('fade-up distance:calc(2px*2) duration:var(--d)').diagnostics).toEqual([
      '"fade-up": parameter "duration" is a CSS expression ("var(--d)"), which native cannot evaluate',
      '"fade-up": parameter "distance" is a CSS expression ("calc(2px*2)"), which native cannot evaluate',
    ])
  })

  it('reports a channel with no native mapping, and runs one that has it', () => {
    expect(compile('blur-in').diagnostics).toEqual(['"blur-in": channel "filter" has no native mapping yet'])
    expect(compile('focus-ring').diagnostics).toEqual(['"focus-ring": channel "shadow" has no native mapping yet'])
    expect(NATIVE_CHANNELS.translate).toBe(true)
    expect(compile('fade-up').steps[0]).toMatchObject({ support: 'supported', target: { kind: 'host' } })
  })

  it('does not report a dropped step a second time', () => {
    const result = compile('fade-up 400ms, slide-up 400ms target:".x" at:with')
    expect(result.diagnostics).toHaveLength(1)
    expect(result.diagnostics[0]).toMatch(/^cannot compose/)
    expect(result.steps.map((s) => s.support)).toEqual(['supported', 'dropped'])
  })
})
