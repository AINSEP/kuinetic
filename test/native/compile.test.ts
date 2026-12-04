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
