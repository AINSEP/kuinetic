import { describe, expect, it } from 'vitest'
import { fxToSource, normalizeFx } from '../src/shared/fx.js'
import type { Fx } from '../src/shared/fx.js'
import { parse } from '../src/shared/parse.js'

/** Loosely typed on purpose: the corpus includes unknown names, unknown params and invalid values. */
const step = (value: Record<string, unknown>): Fx => value as never

const CORPUS: Record<string, Fx> = {
  'duration and delay as numbers': step({ effect: 'fade-up', duration: 400, delay: 120 }),
  'duration and delay as strings': step({ effect: 'fade-up', duration: '0.4s', delay: '1s' }),
  'delay alone takes the named spelling': step({ effect: 'fade-up', delay: 250 }),
  'zero and fractional times': step({ effect: 'fade-up', duration: 0, delay: 0.5 }),
  'easing keyword and function': step({ effect: 'fade-up', duration: 300, ease: 'cubic-bezier(.2, .8, .2, 1)' }),
  'spring easing with a bad argument': step({ effect: 'fade-up', ease: 'spring(bounce:9)' }),
  'time keys as numbers are milliseconds': step({ effect: 'fade-up', at: 200, 'repeat-delay': 500, stagger: 80 }),
  'time keys as strings': step({ effect: 'fade-up', at: 'with', 'repeat-delay': '1s', stagger: '40ms' }),
  'repeat infinite and yoyo': step({ effect: 'glow-pulse', repeat: 'infinite', yoyo: true }),
  'repeat count and yoyo false': step({ effect: 'glow-pulse', repeat: 3, yoyo: false }),
  'repeat zero warns': step({ effect: 'glow-pulse', repeat: 0 }),
  'bad repeat-delay warns': step({ effect: 'glow-pulse', 'repeat-delay': 'soon' }),
  'on, cascade and rm hoist element-wide': step({ effect: 'fade-up', on: 'enter', cascade: '90ms', rm: 'shorten' }),
  'invalid on and rm warn': step({ effect: 'fade-up', on: 'not an event', rm: 'bogus' }),
  'timeline, range, threshold, every, func': step({
    effect: 'fade-up', timeline: 'view', range: 'entry 0% cover 40%', threshold: 0.5, every: '2s', func: 'done',
  }),
  'every invalid warns': step({ effect: 'fade-up', every: '-1s' }),
  'cascade and spread conflict': step({ effect: 'fade-up', cascade: '50ms', spread: '600ms' }),
  'breakpoint gates': step({ effect: 'fade-up', above: 'md', below: 'xl', wide: 'sm', narrow: 'lg' }),
  'empty band and unknown breakpoint warn': step({ effect: 'fade-up', above: 'lg', below: 'md', wide: 'huge' }),
  'target with spaces needs quoting': step({ effect: 'fade-up', target: '.card .title', on: 'enter', cascade: '60ms' }),
  'target with comma and quotes': step({ effect: 'fade-up', target: 'a[href="x, y"], b', distance: '20px' }),
  'target without hoists': step({ effect: 'fade-up', target: 'li', distance: '14px' }),
  'split chars scopes hoists': step({ effect: 'split-text', split: 'chars', cascade: '30ms', rm: 'disable' }),
  'split tiles moves rows onto the spec': step({ effect: 'fade-up', split: 'tiles', rows: 3 }),
  'invalid split warns': step({ effect: 'fade-up', split: 'lines' }),
  'empty split value is kept': step({ effect: 'fade-up', split: '' }),
  'string values with commas, colons and spaces': step({ effect: 'fade-up', from: 'rgb(1, 2, 3)', label: 'a, b: c d' }),
  'numbers, booleans and strings as params': step({ effect: 'count-up', from: 0, to: 120.5, loop: true, unit: 'px' }),
  'backslashes and quotes inside a quoted value': step({ effect: 'path-draw', path: 'M0 0 \\ "q" \'z\' \\"' }),
  'a bare backslash value': step({ effect: 'path-draw', path: 'a\\b' }),
  'empty value reads as an unrecognised token': step({ effect: 'fade-up', distance: '' }),
  'undefined values are skipped': step({ effect: 'fade-up', distance: undefined, duration: undefined }),
  'unknown effect name': step({ effect: 'not-a-real-effect', duration: 200 }),
  'unknown parameter': step({ effect: 'fade-up', definitely_not_a_param: 1 }),
  'prototype-ish keys are plain parameters': JSON.parse('{"effect":"fade-up","__proto__":"x","constructor":"y"}') as Fx,
  'duplicate easing in one token set': step({ effect: 'fade-up', duration: 'ease', ease: 'linear' }),
  'a duration that reads as an easing': step({ effect: 'fade-up', duration: 'ease-out' }),
  'a duration that is neither time nor easing': step({ effect: 'fade-up', duration: 'fast' }),
  'a third time cannot arrive, so a time-looking easing is an easing': step({ effect: 'fade-up', duration: 1, delay: 2, ease: '3s' }),
  'parenthesised positional token with a space': step({ effect: 'fade-up', duration: 'calc(1s + 2s)' }),
  'quoted positional token': step({ effect: 'fade-up', ease: '"x y"' }),
  'delay as a quoted string drops the quotes': step({ effect: 'fade-up', delay: '"slow"' }),
  'empty array': [],
  'several steps with at:with and hoists': [
    { effect: 'fade-up', duration: 400, on: 'enter', cascade: '60ms' },
    { effect: 'zoom-in', duration: 250, at: 'with', rm: 'crossfade' },
    { effect: 'blur-in', duration: 300, at: -200, on: 'exit', rm: 'disable' },
  ] as Fx,
  'targeted steps among plain ones': [
    { effect: 'fade-up', target: '.a .b', on: 'enter' },
    { effect: 'fade-up', split: 'words', cascade: '20ms', timeline: 'view' },
    { effect: 'zoom-in', timeline: 'scroll' },
  ] as Fx,
}

describe('normalizeFx — the direct object path matches parse(fxToSource(obj))', () => {
  for (const [name, fx] of Object.entries(CORPUS)) {
    it(name, () => {
      const reference = parse(fxToSource(fx))
      const direct = normalizeFx(fx)
      expect(direct).toEqual(reference)
      expect(direct.warnings).toEqual(reference.warnings)
    })
  }

  it('the corpus exercises warnings, hoists, segment hoists and gates', () => {
    const all = Object.values(CORPUS).map((fx) => normalizeFx(fx))
    expect(all.some((parsed) => parsed.warnings.length > 0)).toBe(true)
    expect(all.some((parsed) => parsed.specs.some((spec) => spec.hoists !== undefined))).toBe(true)
    expect(all.some((parsed) => parsed.specs.some((spec) => spec.gate !== undefined))).toBe(true)
    expect(all.some((parsed) => parsed.activation !== undefined)).toBe(true)
  })

  it('leaves strings to the string parser', () => {
    expect(normalizeFx('fade-up 400ms on:enter, zoom-in at:with')).toEqual(
      parse('fade-up 400ms on:enter, zoom-in at:with'),
    )
  })

  const UNWRITABLE: Record<string, Fx> = {
    'effect with a space': step({ effect: 'fade up' }),
    'effect with a colon': step({ effect: 'fade:up' }),
    'empty effect': step({ effect: '' }),
    'duration with a comma': step({ effect: 'fade-up', duration: 'a,b' }),
    'delay with a space': step({ effect: 'fade-up', delay: 'a b' }),
    'easing with a colon': step({ effect: 'fade-up', ease: 'a:b' }),
    'parameter name with a space': step({ effect: 'fade-up', 'bad key': 1 }),
    'unclosed parenthesis': step({ effect: 'fade-up', ease: 'cubic-bezier(1' }),
    'second step unwritable': [{ effect: 'fade-up' }, { effect: 'a b' }] as Fx,
  }

  for (const [name, fx] of Object.entries(UNWRITABLE)) {
    it(`throws the serializer's error for ${name}, as fxToSource does`, () => {
      let expected: unknown
      try {
        fxToSource(fx)
      } catch (error) {
        expected = error
      }
      expect(expected).toBeInstanceOf(Error)
      expect(() => normalizeFx(fx)).toThrow((expected as Error).message)
    })
  }
})
