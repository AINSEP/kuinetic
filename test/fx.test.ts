// @vitest-environment jsdom
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { ATTR } from '../src/core/attrs.js'
import { kuinetic } from '../src/index.js'
import { renderEffectParamsMap } from '../src/effects/fx-types-source.js'
import { fxToSource, normalizeFx } from '../src/shared/fx.js'
import type { Fx } from '../src/shared/fx.js'
import { parse } from '../src/shared/parse.js'
import { serializeSegment } from '../src/shared/attribute-value.js'
import { CAPS, fakeBinder } from './support/animator-harness.js'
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
  [{ effect: 'fade-up', on: 'enter-hover', 'root-margin': '0px 0px -50px' }, 'fade-up on:enter-hover root-margin:"0px 0px -50px"'],
  [{ effect: 'scroll-fade', timeline: 'scroll', latch: true }, 'scroll-fade timeline:scroll latch:true'],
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
    // Read the Git blob so a previous build cannot affect this check.
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- Git is a CI dependency resolved via PATH.
    const committed = execFileSync('git', ['show', 'HEAD:src/shared/fx-params.generated.ts'], { encoding: 'utf8' })
    expect(renderEffectParamsMap(catalogRegistry())).toBe(committed)
  })
})

describe('Animator.processDeclaration', () => {
  it('installs a typed declaration the way the attribute would', () => {
    const animator = kuinetic({ capabilities: CAPS, binder: fakeBinder() })
    const typedElement = document.createElement('div')
    const stringElement = document.createElement('div')
    const fx = { effect: 'fade-up', duration: 400, on: 'enter' } as const
    typedElement.setAttribute(ATTR.source, fxToSource(fx))
    stringElement.setAttribute(ATTR.source, 'fade-up 400ms on:enter')

    try {
      animator.processDeclaration(typedElement, normalizeFx(fx))
      animator.process(stringElement)

      for (const el of [typedElement, stringElement]) {
        expect(el.getAttribute(ATTR.normalized)).toBe('fade-up')
        expect(el.style.animationName).toBe('kui-in-up')
        expect(el.style.animationDuration).toBe('400ms')
        expect(el.getAttribute(ATTR.state)).toBe('ready')
      }
    } finally {
      animator.destroy()
    }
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
