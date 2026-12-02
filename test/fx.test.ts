// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { ATTR } from '../src/core/attrs.js'
import { kuinetic } from '../src/index.js'
import { renderEffectParamsMap } from '../src/effects/fx-types-source.js'
import { fxToSource, normalizeFx } from '../src/shared/fx.js'
import type { Fx } from '../src/shared/fx.js'
import { parse } from '../src/shared/parse.js'
import { serializeSegment } from '../src/shared/attribute-value.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { catalogRegistry } from './support/registry.js'

/** Each row: an object spelling and the string an author would write for it. */
const PARITY: [Fx, string][] = [
  [{ effect: 'fade-up', duration: 400, on: 'enter', distance: '20px' }, 'fade-up 400ms on:enter distance:20px'],
  [{ effect: 'fade-up', duration: 400, delay: 100, ease: 'ease-out' }, 'fade-up 400ms 100ms ease-out'],
  [{ effect: 'fade-up', delay: 250 }, 'fade-up delay:250ms'],
  [
    [
      { effect: 'fade-up', duration: 400, on: 'enter' },
      { effect: 'zoom-in', duration: 250, at: 'with' },
    ],
    'fade-up 400ms on:enter, zoom-in 250ms at:with',
  ],
  [
    [
      { effect: 'fade-up', duration: 600 },
      { effect: 'blur-in', duration: 400, at: -200 },
    ],
    'fade-up 600ms, blur-in 400ms at:-200ms',
  ],
  [{ effect: 'fade-up', repeat: 3, yoyo: true }, 'fade-up repeat:3 yoyo:true'],
  [{ effect: 'fade-up', target: '.a, .b' }, 'fade-up target:".a, .b"'],
  [{ effect: 'fade-up', stagger: 80 }, 'fade-up stagger:80ms'],
  ['fade-up 400ms', 'fade-up 400ms'],
]

describe('fx — string and object spellings mean the same thing', () => {
  for (const [fx, source] of PARITY) {
    it(`${source}`, () => {
      expect(fxToSource(fx)).toBe(source)
      expect(normalizeFx(fx)).toEqual(parse(source))
    })
  }

  it('skips undefined values', () => {
    expect(fxToSource({ effect: 'fade-up', distance: undefined })).toBe('fade-up')
  })

  it('refuses a step that cannot be written as one token', () => {
    expect(() => fxToSource({ effect: 'fade up' as never })).toThrow('cannot be serialized')
  })

  it('serializeSegment keeps stagger only when asked', () => {
    expect(serializeSegment('fade-up', { stagger: '80ms' }, true)).toBe('fade-up stagger:80ms')
    expect(serializeSegment('fade-up', { stagger: '80ms' }, false)).toBe('fade-up')
  })
})

describe('fx — generated parameter types', () => {
  it('commits the file the registry would generate', () => {
    const committed = readFileSync(fileURLToPath(new URL('../src/shared/fx-params.generated.ts', import.meta.url)), 'utf8')
    expect(renderEffectParamsMap(catalogRegistry())).toBe(committed)
  })
})

describe('Animator.processDeclaration', () => {
  it('installs a typed declaration the way the attribute would', () => {
    const animator = kuinetic()
    const el = document.createElement('div')
    el.setAttribute(ATTR.source, fxToSource({ effect: 'fade-up', duration: 400 }))
    animator.processDeclaration(el, normalizeFx({ effect: 'fade-up', duration: 400 }))
    expect(el.getAttribute(ATTR.state)).not.toBeNull()
    animator.destroy()
  })

  it('leaves a definition alone', () => {
    const animator = kuinetic()
    const el = document.createElement('div')
    el.setAttribute(ATTR.define, 'x')
    el.setAttribute(ATTR.source, 'fade-up')
    animator.processDeclaration(el, normalizeFx('fade-up'))
    expect(el.getAttribute(ATTR.state)).toBeNull()
    animator.destroy()
  })
})
