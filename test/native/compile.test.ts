import { compileDeclaration } from '../../src/native/compile/index'
import type { CompiledDeclaration } from '../../src/native/compile/index'
import { prepareRenderer } from '../../src/native/renderers'
import { resolveEffects } from '../../src/native/compile/resolve'
import { normalizeFx } from '../../src/shared/fx'

const compile = (fx: string): CompiledDeclaration => compileDeclaration(normalizeFx(fx))
const timing = (result: CompiledDeclaration) => result.steps.map((s) => [s.effect, s.startMs, s.endMs])
const bindingProblems = (result: CompiledDeclaration) => result.steps.flatMap((step) => step.bindingProblems)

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

  it('validates named values before using them for paint or timing', () => {
    const result = compile('slide-up distance:invalid duration:fast delay:soon unknown:1')
    expect(result.steps[0]).toMatchObject({
      params: { distance: '24px', duration: '600ms', delay: '0ms', opacity: '1' },
      startMs: 0, durationMs: 600, endMs: 600, support: 'supported',
    })
    expect(result.diagnostics).toEqual([
      '"slide-up": parameter "distance": not a valid length — got "invalid", using default "24px"',
      '"slide-up": parameter "duration": not a valid time — got "fast", using default "600ms"',
      '"slide-up": parameter "delay": not a valid time — got "soon", using default "0ms"',
      expect.stringContaining('"slide-up": unknown parameter "unknown"'),
    ])
  })

  it('resolves the meter and scroll rings to different shared descriptors', () => {
    const effects = resolveEffects(normalizeFx('progress-ring, scroll-progress-ring').specs, 'time')
    const firstValue = (index: number) => effects.get(index)?.tracks[0]?.stops[0]?.declarations[0]?.values[0]
    expect(firstValue(0)).toEqual({ literal: 'var(--kui-path-length, var(--kui-svg-path-length, 100))' })
    expect(firstValue(1)).toEqual({ param: 'length' })
    expect(compile('progress-ring, scroll-progress-ring timeline:scroll').steps.map((s) => [s.primitive, s.support])).toEqual([
      ['stroke-sweep', 'unsupported'], ['progress-stroke', 'supported'],
    ])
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
    expect(compile('native-state').steps[0]).toMatchObject({ durationMs: 0, endMs: 0, ease: 'ease-out' })
    expect(compile('native-state unexpected:1').diagnostics).toEqual(['"native-state": unknown parameter "unexpected" (known: none)'])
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
    // These are segment hoists in the shared representation. Use a direct fixture so
    // the native renderer is not being asked to bind a browser selector for this check.
    const steps = (second: string) =>
      compileDeclaration(withCascade('50ms', second)).steps.map((s) => s.support)
    expect(steps('50ms')).toEqual(['supported', 'supported'])
    expect(steps('20ms')).toEqual(['supported', 'dropped'])
    expect(steps('var(--gap)')).toEqual(['supported', 'dropped'])
    expect(steps('url(/stagger)')).toEqual(['supported', 'dropped'])
    expect(compileDeclaration(withCascade(undefined, '20ms')).steps[1]!.support).toBe('dropped')
  })

  it('does not hand off to static output, and ignores a viewport-gated pair', () => {
    expect(compile('rotate-in 400ms, rotate-static 300ms 400ms angle:10deg').steps.map((s) => s.support)).toEqual(['supported', 'dropped'])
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

  it('composes the actual channels painted by each preset', () => {
    const result = compile('fade-in 300ms, parallax-y 300ms at:with')
    expect(result.diagnostics).toEqual([])
    expect(result.steps.map((s) => s.channels)).toEqual([['opacity'], ['translate']])
    expect(compile('rotate-in origin:right-angle').steps[0]!.channels).toEqual(['rotate', 'transform-origin'])
  })

  it('keeps a supported output after an unsupported step with the same catalog channels', () => {
    const result = compile('reveal 100ms, fade-up 400ms at:after')
    expect(timing(result)).toEqual([['reveal', 0, 100], ['fade-up', 100, 500]])
    expect(result.steps.map((s) => s.support)).toEqual(['unsupported', 'supported'])
    expect(result.spanMs).toBe(500)
    expect(result.diagnostics).toEqual([])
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
    expect(result.diagnostics).toEqual([])
    expect(bindingProblems(result)).toEqual(['"fade-up": parameter "target" selects with CSS (".card"), which is browser-only; native targets are keyed parts'])
    expect(result.steps[0]).toMatchObject({ support: 'unsupported', target: null })
    expect(result.spanMs).toBe(0)
  })

  it('reports calc() and var() values by effect and parameter, including timing keys', () => {
    const result = compile('fade-up distance:calc(2px*2) duration:var(--d)')
    expect(result.diagnostics).toEqual(['"fade-up": parameter "duration": not a valid time — got "var(--d)", using default "600ms"'])
    expect(bindingProblems(result)).toEqual([
      '"fade-up": parameter "distance" is a CSS expression ("calc(2px*2)"), which native cannot evaluate',
    ])
  })

  it('reports tracks and trackless effects that cannot paint', () => {
    expect(bindingProblems(compile('blur-in'))).toEqual(['"blur-in": property "filter" has no native style mapping yet'])
    expect(bindingProblems(compile('focus-ring'))).toEqual(['"focus-ring": unsupported on native (no renderer)'])
    expect(compile('fade-up').steps[0]).toMatchObject({ support: 'supported', renderer: 'style', target: null })
    const effect = resolveEffects(normalizeFx('fade-up').specs, 'time').get(0)!
    expect(prepareRenderer({ ...effect, tracks: [{ id: 'empty', stops: [] }] }).problems)
      .toEqual(['"fade-up": native style renderer has no output'])
  })

  it('does not report a dropped step a second time', () => {
    const result = compile('fade-up 400ms, slide-up 400ms distance:invalid ease:bounce at:with')
    expect(result.diagnostics).toHaveLength(1)
    expect(result.diagnostics[0]).toMatch(/^cannot compose/)
    expect(result.steps.map((s) => s.support)).toEqual(['supported', 'dropped'])
  })
})

function withCascade(first: string | undefined, second: string) {
  const parsed = normalizeFx('fade-up 400ms 0ms, slide-up 300ms 500ms')
  parsed.specs[0]!.hoists = { cascade: first }
  parsed.specs[1]!.hoists = { cascade: second }
  return parsed
}
