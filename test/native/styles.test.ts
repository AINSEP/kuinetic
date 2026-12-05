import { compileDeclaration } from '../../src/native/compile/index'
import { styleTrackOf } from '../../src/native/compile/styles'
import type { ResolvedEffect } from '../../src/native/compile/resolve'
import type { StyleChannelTrack } from '../../src/native/compile/types'
import type { TrackDescriptor } from '../../src/shared/motion/descriptors'
import { normalizeFx } from '../../src/shared/fx'

const compile = (fx: string) => compileDeclaration(normalizeFx(fx))
const style = (fx: string) => compile(fx).steps[0]!.style
const channel = (fx: string, name: string): StyleChannelTrack | undefined => style(fx).channels.find((c) => c.channel === name)
const stops = (fx: string, name: string) => channel(fx, name)?.stops.map((s) => [s.at, s.value])

/** An effect with hand-written tracks, for the shapes no catalog preset writes. */
function fake(tracks: TrackDescriptor[], params: Record<string, string> = {}, id = 'x'): ResolvedEffect {
  return { spec: { name: 'x', params: {} }, preset: undefined, primitive: { id }, tracks, params } as unknown as ResolvedEffect
}
const declare = (property: string, ...values: object[]): TrackDescriptor => ({
  id: 't', stops: [{ at: 'from', declarations: [{ property, values: values as never }] }],
})

describe('entrances', () => {
  it('keeps only the ends a track declares, so the host fills the rest', () => {
    expect(stops('fade-up', 'opacity')).toEqual([[0, 0]])
    expect(stops('fade-up', 'translateY')).toEqual([[0, 24]])
    expect(stops('fade-up', 'translateX')).toEqual([[0, 0]])
    expect(stops('fade-out', 'opacity')).toEqual([[1, 0]])
    expect(channel('fade-up', 'translateY')?.unit).toBe('px')
  })

  it('reads authored parameters, negation and percentages', () => {
    expect(stops('fade-up distance:40px', 'translateY')).toEqual([[0, 40]])
    expect(stops('fade-down', 'translateY')).toEqual([[0, -24]])
    expect(stops('fade-up opacity:0.25', 'opacity')).toEqual([[0, 0.25]])
    expect(stops('fade-up opacity:80%', 'opacity')).toEqual([[0, 0.8]])
    expect(channel('fade-up distance:50%', 'translateY')).toMatchObject({ unit: '%', stops: [{ at: 0, value: 50 }] })
  })

  it('slides are physical: left and right carry no inline flag, inline slides do', () => {
    expect(stops('slide-left', 'translateX')).toEqual([[0, -100]])
    expect(stops('slide-right', 'translateX')).toEqual([[0, 100]])
    expect(style('slide-left').channels.flatMap((c) => c.stops).some((s) => s.inline)).toBe(false)
    expect(channel('slide-inline-start', 'translateX')?.stops).toEqual([{ at: 0, value: -100, inline: true }])
    expect(channel('slide-inline-end', 'translateX')?.stops).toEqual([{ at: 0, value: 100, inline: true }])
  })

  it('zoom, pop and character presets read their own scale, distance and angle', () => {
    expect(stops('zoom-in', 'scale')).toEqual([[0, 0.92]])
    expect(stops('zoom-out', 'scale')).toEqual([[1, 0.92]])
    expect(stops('pop-in', 'scale')).toEqual([[0, 0.6]])
    expect(stops('bounce-in', 'scale')).toEqual([[0, 0.3]])
    expect(stops('bounce-in-up', 'translateY')).toEqual([[0, 60]])
    expect(stops('back-in-down', 'translateY')).toEqual([[0, -120]])
    expect(stops('zoom-in-up', 'translateY')).toEqual([[0, 24]])
  })

  it('rotation converts angle units; swing-in falls back to its own start; roll also travels', () => {
    expect(stops('rotate-in', 'rotate')).toEqual([[0, -8]])
    expect(channel('rotate-in', 'rotate')?.unit).toBe('deg')
    expect(stops('rotate-in angle:0.25turn', 'rotate')).toEqual([[0, 90]])
    expect(stops('rotate-in angle:3.14159265rad', 'rotate')?.[0]?.[1]).toBeCloseTo(180, 4)
    expect(stops('rotate-in angle:100grad', 'rotate')).toEqual([[0, 90]])
    expect(stops('rotate-in-left', 'rotate')).toEqual([[0, -45]])
    expect(stops('swing-in', 'rotate')).toEqual([[0, -15]])
    expect(stops('roll-in', 'translateX')).toEqual([[0, -24]])
    expect(stops('roll-in', 'rotate')).toEqual([[0, -120]])
  })

  it('reads a fallback only when neither the author nor the preset set the parameter', () => {
    expect(stops('swing-in angle:-30deg', 'rotate')).toEqual([[0, -30]])
    const read = (preset: ResolvedEffect['preset']) => {
      const effect = { ...fake([declare('rotate', { param: 'angle', fallback: '-15deg' })], { angle: '-8deg' }), preset }
      return styleTrackOf(effect).track.channels[0]!.stops[0]!.value
    }
    expect(read(undefined)).toBe(-15)
    expect(read({ name: 'p', primitive: 'x' })).toBe(-15)
    expect(read({ name: 'p', primitive: 'x', params: { angle: '-20deg' } })).toBe(-20)
  })

  it('pins the top-left pivot for right-angle rotation only', () => {
    expect(style('rotate-in origin:right-angle').origin).toBe('0% 0%')
    expect(style('rotate-in').origin).toBeUndefined()
  })

  it('writes a static rotation over the whole run, and nothing for a bare rotate-static', () => {
    expect(stops('rotate-static angle:12deg', 'rotate')).toEqual([[0, 12], [1, 12]])
    expect(stops('rotate-static angle:0deg', 'rotate')).toEqual([[0, 0], [1, 0]])
    expect(style('rotate-static').channels).toEqual([])
    expect(compile('rotate-static angle:12deg').steps[0]!.support).toBe('supported')
  })

  it('splits a multi-value literal and reads none as the identity', () => {
    expect(stops('shake-error', 'translateX')?.map(([, v]) => v)).toContain(-4)
    expect(compile('shake-error').diagnostics).toEqual([])
    expect(styleTrackOf(fake([declare('translate', { literal: '1px   2px' })])).track.channels.map((c) => c.stops[0]!.value)).toEqual([1, 2])
    const none = styleTrackOf(fake([declare('scale', { literal: 'none' })])).track
    expect(none.channels[0]!.stops).toEqual([{ at: 0, value: 1 }])
  })

  it('orders multi-stop tracks and merges a repeated point, later declaration winning', () => {
    const track: TrackDescriptor = {
      id: 't',
      stops: [
        { at: [100, 'from'], declarations: [{ property: 'opacity', values: [{ literal: '1' }] }] },
        { at: 50, declarations: [{ property: 'opacity', values: [{ literal: '0.5' }] }] },
        { at: 'from', declarations: [{ property: 'opacity', values: [{ literal: '0.2' }] }] },
      ],
    }
    expect(styleTrackOf(fake([track])).track.channels[0]!.stops.map((s) => [s.at, s.value])).toEqual([[0, 0.2], [0.5, 0.5], [1, 1]])
  })
})

describe('values native cannot map', () => {
  it('reports an unsupported unit with the effect and parameter, and the step does not run', () => {
    const result = compile('fade-up distance:2rem')
    expect(result.steps[0]!.bindingProblems).toEqual(['"fade-up": parameter "distance" value "2rem" has unit "rem", which native cannot convert here (in "translate")'])
    expect(result.steps[0]).toMatchObject({ support: 'unsupported', style: { channels: [] }, target: null })
  })

  it('uses the schema fallback for malformed values', () => {
    const result = compile('rotate-in angle:12px')
    expect(result.diagnostics).toEqual(['"rotate-in": parameter "angle": not a valid angle — got "12px", using default "-8deg"'])
    expect(result.steps[0]).toMatchObject({ support: 'supported', params: { angle: '-8deg' } })
    expect(stops('fade-up distance:abc', 'translateY')).toEqual([[0, 24]])
    expect(stops('rotate-in angle:12px', 'rotate')).toEqual([[0, -8]])
    expect(styleTrackOf(fake([declare('translate', { literal: 'abc' })])).problems)
      .toEqual(['"x": value "abc" is not a number native can use (in "translate")'])
  })

  it('names CSS expressions that arrive through a track literal', () => {
    expect(styleTrackOf(fake([declare('translate', { literal: 'calc(2px * var(--s))' })])).problems[0])
      .toMatch(/is a CSS expression, which native cannot evaluate/)
  })

  it('reports a property, a value list and a value count with no mapping', () => {
    const reasons = (effect: ResolvedEffect) => styleTrackOf(effect).problems
    expect(reasons(fake([declare('transform', { fn: 'rotateY', arg: { literal: '90deg' } })])))
      .toEqual(['"x": property "transform" has no native style mapping yet'])
    expect(reasons(fake([declare('scale', { literal: '1 1 1 1' })]))).toEqual(['"x": property "scale" with 4 values has no native style mapping yet'])
    expect(reasons(fake([declare('opacity', { list: [] })]))).toEqual(['"x": a transform function or value list (in "opacity")'])
    expect(reasons(fake([declare('opacity', { param: 'missing' })]))).toEqual(['"x": parameter "missing" is not defined (in "opacity")'])
  })

  it('reports an unmapped property once when both track endpoints use it', () => {
    const track: TrackDescriptor = {
      id: 'unmapped-transform',
      stops: [
        { at: 'from', declarations: [{ property: 'transform', values: [{ literal: 'rotateY(0deg)' }] }] },
        { at: 'to', declarations: [{ property: 'transform', values: [{ literal: 'rotateY(90deg)' }] }] },
      ],
    }
    expect(styleTrackOf(fake([track])).problems).toEqual(['"x": property "transform" has no native style mapping yet'])
  })

  it('refuses a channel that mixes units, but lets a zero fit any unit', () => {
    const track: TrackDescriptor = {
      id: 't',
      stops: [
        { at: 'from', declarations: [{ property: 'translate', values: [{ literal: '10px' }] }] },
        { at: 'to', declarations: [{ property: 'translate', values: [{ literal: '10%' }, { literal: '0' }] }] },
      ],
    }
    expect(styleTrackOf(fake([track])).problems).toEqual(['"x": channel "translateX" mixes "px" and "%", which native cannot interpolate'])
    const zero: TrackDescriptor = {
      id: 't',
      stops: [
        { at: 'from', declarations: [{ property: 'translate', values: [{ literal: '0' }] }] },
        { at: 'to', declarations: [{ property: 'translate', values: [{ literal: '10%' }] }] },
      ],
    }
    expect(styleTrackOf(fake([zero])).track.channels[0]).toMatchObject({ unit: '%' })
  })
})
