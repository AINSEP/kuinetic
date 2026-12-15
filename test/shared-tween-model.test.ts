import { describe, expect, it, vi } from 'vitest'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import {
  authoredValues,
  fillEndpoint,
  groupEasing,
  planTween,
  readTween,
  scaleAxisEndpoint,
  startStates,
} from '../src/shared/tween/model.js'
import type { TweenDirection, TweenPlan } from '../src/shared/tween/model.js'
import {
  TWEEN_GROUP_CHANNELS,
  TWEEN_GROUP_ORDER,
  TWEEN_VOCABULARY,
  tweenProperty,
  tweenSpec,
  tweenValue,
  withImpliedUnit,
} from '../src/shared/tween/properties.js'
import { acceptWaypoints, collectWaypoints, MAX_WAYPOINTS, readWaypoints } from '../src/shared/tween/waypoints.js'
import { TWEEN_PROPERTIES } from '../src/effects/tween/properties.js'
import { catalogRegistry } from './support/registry.js'

const plan = (direction: TweenDirection, authored: Record<string, string>, positional?: string) => {
  const warn = vi.fn<(message: string) => void>()
  const read = readTween(direction, authored, warn)
  return { read, plan: planTween(direction, read, positional, warn), warn }
}

describe('tween vocabulary', () => {
  it('declares groups in render order and a channel for each', () => {
    expect(TWEEN_GROUP_ORDER).toHaveLength(8)
    expect(Object.keys(TWEEN_GROUP_CHANNELS)).toEqual([...TWEEN_GROUP_ORDER])
    expect(Object.values(TWEEN_VOCABULARY).every((row) => TWEEN_GROUP_ORDER.includes(row.group))).toBe(true)
  })

  it('looks keys up by own property only', () => {
    expect(tweenProperty('x')).toEqual({ group: 'translate', type: 'length', identity: '0' })
    for (const key of ['constructor', '__proto__', 'toString', 'banana']) expect(tweenProperty(key)).toBeUndefined()
  })

  it('builds a spec per key, pointed at the host property', () => {
    expect(tweenSpec('x', '--h-x')).toEqual({ type: 'length', default: '0', cssProperty: '--h-x' })
    expect(tweenSpec('opacity', '--o')).toEqual({ type: 'number', default: '1', cssProperty: '--o', finite: true })
    expect(tweenSpec('contrast', '--c')).toMatchObject({ finite: true, minimum: 0 })
  })

  it('keeps the web vocabulary a view of the shared one', () => {
    expect(Object.keys(TWEEN_PROPERTIES)).toEqual(Object.keys(TWEEN_VOCABULARY))
    expect(TWEEN_PROPERTIES['scale-x']).toEqual({
      group: 'scale',
      spec: { type: 'number', default: '1', cssProperty: '--kui-tween-scale-x', finite: true },
    })
  })

  it('gives bare numbers the unit their property implies', () => {
    expect(withImpliedUnit(' 100 ', 'length')).toBe('100px')
    expect(withImpliedUnit('45', 'angle')).toBe('45deg')
    expect(withImpliedUnit('50%', 'number')).toBe('0.5')
    expect(withImpliedUnit('1e0', 'number')).toBe('1')
    expect(withImpliedUnit('%', 'number')).toBe('%')
    expect(withImpliedUnit('10%', 'length')).toBe('10%')
    expect(withImpliedUnit('2rem', 'length')).toBe('2rem')
    expect(withImpliedUnit('3', 'color')).toBe('3')
    expect(withImpliedUnit('red', 'color')).toBe('red')
  })

  it('validates a value, warning and returning undefined when it is rejected', () => {
    const warn = vi.fn()
    expect(tweenValue('x', '100', warn)).toBe('100px')
    expect(tweenValue('opacity', '50%', warn)).toBe('0.5')
    expect(warn).not.toHaveBeenCalled()
    expect(tweenValue('blur', '-2', warn)).toBeUndefined()
    expect(tweenValue('z', '10%', warn)).toBeUndefined()
    expect(tweenValue('color', 'inherit', warn, 'color[2]')).toBeUndefined()
    expect(tweenValue('x', 'banana', warn)).toBeUndefined()
    expect(tweenValue('x', '+=10px', warn, 'x[2]')).toBeUndefined()
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      'parameter "blur": blur must be non-negative — got "-2", using default "0px"',
      'parameter "z": expected a length without percentages — got "10%", using default "0"',
      'parameter "color[2]": CSS-wide keyword cannot be passed through a tween custom property — got "inherit", using default "currentcolor"',
      'parameter "x": not a valid length — got "banana", using default "0"',
      'parameter "x[2]": relative offsets require a scalar tween value — got "+=10px", using default "0"',
    ])
  })
})

describe('waypoint lists', () => {
  it('splits on top-level commas only and keeps empty items', () => {
    expect(readWaypoints('0')).toEqual(['0'])
    expect(readWaypoints('0,,100')).toEqual(['0', '', '100'])
    expect(readWaypoints(',,')).toEqual(['', '', ''])
    expect(readWaypoints(`'a,b', rgb(1,2,3) ,"c\\",d"`)).toEqual([`'a,b'`, 'rgb(1,2,3)', `"c\\",d"`])
    expect(readWaypoints('a)')).toEqual(['a)'])
    expect(readWaypoints("'abc")).toEqual(["'abc"])
  })

  it.each([2, 3, 4, 5, 6, 7, 8])('keeps %i stops', (count) => {
    const list = Array.from({ length: count }, (_, index) => String(index))
    const warn = vi.fn()
    const group = collectWaypoints([['x', list]], warn).get('translate')!
    expect(group.count).toBe(count)
    expect(group.keys.get('x')).toEqual(list.map((value) => `${value}px`))
    expect(warn).not.toHaveBeenCalled()
  })

  it('truncates past the budget and says where the animation now ends', () => {
    const warn = vi.fn()
    const list = Array.from({ length: MAX_WAYPOINTS + 2 }, (_, index) => String(index + 1))
    expect(collectWaypoints([['x', list]], warn).get('translate')!.count).toBe(MAX_WAYPOINTS)
    expect(warn).toHaveBeenCalledWith('"x" has 10 waypoints — at most 8 are supported, so the animation now ends at "8"')
  })

  it('ignores plain values and unknown keys, and buckets lists by group', () => {
    const groups = collectWaypoints([['x', ['1']], ['banana', ['1', '2']], ['opacity', ['0', '1']]], vi.fn())
    expect([...groups.keys()]).toEqual(['opacity'])
  })

  it('pads a shorter list by holding its last value, warning only for a real list', () => {
    const warn = vi.fn()
    const group = collectWaypoints([['x', ['0', '100', '40']], ['y', ['0', '-60']], ['z', ['5']]], warn).get('translate')!
    expect(group.keys.get('y')).toEqual(['0px', '-60px', '-60px'])
    expect(group.keys.has('z')).toBe(false)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('"y" has 2 waypoints and another "translate" property has 3')
  })

  it('validates each step once and leaves a rejected one undefined', () => {
    const warn = vi.fn()
    const group = collectWaypoints([['z', ['0', '10%', '20']]], warn).get('translate')!
    const accepted = acceptWaypoints({ count: 3, keys: new Map([...group.keys, ['banana', ['1']]]) }, warn)
    expect([...accepted.keys()]).toEqual(['z'])
    expect(accepted.get('z')).toEqual(['0px', undefined, '20px'])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('parameter "z[2]": expected a length without percentages')
  })
})

describe('reading an attribute', () => {
  it('passes non-vocabulary params through and keeps accepted first values', () => {
    const warn = vi.fn()
    const params: Record<string, string> = Object.create(null)
    const values = authoredValues({ x: '100', foo: 'bar', y: 'banana' }, params, warn)
    expect(values).toEqual([['x', ['100']], ['y', ['banana']]])
    expect({ ...params }).toEqual({ x: '100px', foo: 'bar' })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('orders touched groups by render order whatever the author typed', () => {
    const forward = readTween('to', { x: '1', opacity: '0', rotate: '5' }, vi.fn()).groups
    const reversed = readTween('to', { rotate: '5', opacity: '0', x: '1' }, vi.fn()).groups
    expect(forward).toEqual(['translate', 'rotate', 'opacity'])
    expect(reversed).toEqual(forward)
  })

  it('reads start states for from, for lists, and for scalar neighbours of a list', () => {
    const states = (direction: TweenDirection, authored: Record<string, string>): Record<string, string> =>
      readTween(direction, authored, vi.fn()).starts
    expect(states('to', { x: '10' })).toEqual({})
    expect(states('from', { x: '10', y: 'banana' })).toEqual({ x: '10px' })
    expect(states('to', { 'scale-y': '1,2', 'scale-x': '0', x: '4' })).toEqual({ 'scale-y': '1', 'scale-x': '0' })
    expect(startStates('to', [], {})).toEqual({})
  })
})

describe('planning', () => {
  it('leaves the omitted end of a scalar implicit, for to and for from', () => {
    const to = plan('to', { x: '100', opacity: '0' }).plan
    expect(to.tracks.map((track) => track.endpoints)).toEqual([{ x: { to: '100px' } }, { opacity: { to: '0' } }])
    const from = plan('from', { y: '40' }).plan
    expect(from.tracks[0]!.endpoints).toEqual({ y: { from: '40px' } })
    expect(from.tracks[0]!.waypoints).toBeUndefined()
  })

  it('omits a key whose only value was rejected', () => {
    const { plan: result, warn } = plan('to', { x: 'banana' })
    expect(result.tracks[0]!.endpoints).toEqual({})
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('gives a list explicit ends and broadcasts a scalar neighbour', () => {
    const { tracks } = plan('to', { x: '0,100,40', y: '20' }).plan
    expect(tracks[0]!.waypoints!.count).toBe(3)
    expect(tracks[0]!.endpoints).toEqual({ x: { from: '0px', to: '40px' }, y: { from: '20px', to: '20px' } })
  })

  it('holds a padded key at its last value', () => {
    const { plan: result, warn } = plan('to', { x: '0,100,40', y: '0,-60' })
    expect(result.tracks[0]!.endpoints.y).toEqual({ from: '0px', to: '-60px' })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('falls back to the plain value for a rejected slot, and to absent when there is none', () => {
    const fallback = plan('to', { x: '0,banana,banana' }).plan.tracks[0]!
    expect(fallback.endpoints.x).toEqual({ from: '0px', to: '0px' })
    const none = plan('to', { x: 'banana,1' }).plan.tracks[0]!
    expect(none.endpoints.x).toEqual({ to: '1px' })
    const neither = plan('to', { x: 'banana,nope' }).plan.tracks[0]!
    expect(neither.endpoints).toEqual({})
  })

  it('validates waypoints once and exposes the accepted steps', () => {
    const { plan: result, warn } = plan('to', { z: '0,10%,20' })
    expect(result.accepted.get('translate')!.get('z')).toEqual(['0px', undefined, '20px'])
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('resolves easing: group key, then positional, then host default', () => {
    expect(groupEasing('opacity', {})).toEqual({ source: 'default' })
    expect(groupEasing('opacity', {}, '')).toEqual({ positional: '', source: 'default' })
    expect(groupEasing('opacity', {}, 'ease-in')).toEqual({ positional: 'ease-in', source: 'positional' })
    expect(groupEasing('opacity', { 'opacity-ease': 'linear' }, 'ease-in')).toEqual({
      group: 'linear',
      positional: 'ease-in',
      source: 'group',
    })
    const tracks = plan('to', { x: '1', opacity: '0', 'opacity-ease': 'linear' }, 'ease-in').plan.tracks
    expect(tracks.map((track) => track.easing.source)).toEqual(['positional', 'group'])
  })

  it('allows a toggle only for a scalar to-tween', () => {
    const toggle = (direction: TweenDirection, authored: Record<string, string>): TweenPlan['toggle'] =>
      plan(direction, authored).plan.toggle
    expect(toggle('to', { x: '1' })).toEqual({ requested: false, eligible: false })
    expect(toggle('to', { x: '1', toggle: 'true' })).toEqual({ requested: true, eligible: true })
    expect(toggle('to', { x: '1', toggle: 'false' })).toEqual({ requested: false, eligible: false })
    expect(toggle('from', { x: '1', toggle: 'true' })).toEqual({ requested: true, eligible: false })
    expect(toggle('to', { x: '1,2', toggle: 'true' })).toEqual({ requested: true, eligible: false })
  })

  it('lets a host fill implicit ends, or leave them absent', () => {
    expect(fillEndpoint({ to: '1px' }, '0px')).toEqual({ from: '0px', to: '1px' })
    expect(fillEndpoint({ from: 'a', to: 'b' }, 'z')).toEqual({ from: 'a', to: 'b' })
    expect(fillEndpoint({ to: '1px' }, undefined)).toEqual({ to: '1px' })
    expect(fillEndpoint({}, undefined)).toEqual({})
  })

  it('lets an axis key beat the uniform scale, end by end', () => {
    const { tracks } = plan('to', { scale: '2', 'scale-x': '3' }).plan
    expect(scaleAxisEndpoint(tracks[0]!.endpoints, 'scale-x')).toEqual({ to: '3' })
    expect(scaleAxisEndpoint(tracks[0]!.endpoints, 'scale-y')).toEqual({ to: '2' })
    const mixed = plan('to', { scale: '2', 'scale-x': '1,3' }).plan.tracks[0]!.endpoints
    expect(scaleAxisEndpoint(mixed, 'scale-x')).toEqual({ from: '1', to: '3' })
    expect(scaleAxisEndpoint(mixed, 'scale-y')).toEqual({ from: '2', to: '2' })
    expect(scaleAxisEndpoint({}, 'scale-x')).toEqual({})
  })
})

describe('parity with the compiled web plan', () => {
  const registry = catalogRegistry()
  const compiled = (attribute: string) => compile(parse(attribute), registry, 'time')

  it('writes the model\'s endpoints as the custom properties the stylesheet reads', () => {
    const web = compiled("tween x:'0,100,40' y:20 opacity:'0,1' scale:2")
    const { tracks } = plan('to', { x: '0,100,40', y: '20', opacity: '0,1', scale: '2' }).plan
    expect(web.declarations['animation-name']).toBe(
      tracks.map((track) => track.waypoints ? `kui-tween-keys${String(track.waypoints.count)}-${track.group}` : `kui-tween-to-${track.group}`).join(', '),
    )
    const [translate, scale, opacity] = tracks
    expect(web.vars['--kui-tween-x-1']).toBe(translate!.endpoints.x!.from)
    expect(web.vars['--kui-tween-x-3']).toBe(translate!.endpoints.x!.to)
    expect(web.vars['--kui-tween-y']).toBe(translate!.endpoints.y!.to)
    expect(web.vars['--kui-tween-opacity-2']).toBe(opacity!.endpoints.opacity!.to)
    expect(web.vars['--kui-tween-scale']).toBe(scale!.endpoints.scale!.to)
  })

  it('leaves from-tween ends implicit in the same place the web leaves them unset', () => {
    const web = compiled('tween-from y:40 ease-in')
    const track = plan('from', { y: '40' }, 'ease-in').plan.tracks[0]!
    expect(web.vars['--kui-tween-from-y']).toBe(track.endpoints.y!.from)
    expect(web.vars['--kui-tween-y']).toBeUndefined()
    expect(web.vars['--kui-tween-from-translate-default-ease']).toBe(track.easing.positional)
  })

  it('falls back like the web for a rejected slot, and ranks group easing first', () => {
    const web = compiled("tween x:'0,banana,40' translate-ease:linear ease-in")
    const track = plan('to', { x: '0,banana,40', 'translate-ease': 'linear' }, 'ease-in').plan.tracks[0]!
    expect(web.vars['--kui-tween-x-2']).toBeUndefined()
    expect(web.vars['--kui-tween-x']).toBe(track.endpoints.x!.from)
    expect(web.vars['--kui-tween-translate-ease']).toBe(track.easing.group)
    expect(track.easing.source).toBe('group')
  })

  it('agrees on toggle eligibility', () => {
    expect(compiled('tween x:1 toggle:true').warnings).toEqual([])
    expect(plan('to', { x: '1', toggle: 'true' }).plan.toggle.eligible).toBe(true)
    expect(compiled('tween-from y:40 toggle:true').warnings).toEqual(['toggle:true needs a scalar tween'])
    expect(plan('from', { y: '40', toggle: 'true' }).plan.toggle.eligible).toBe(false)
  })
})
