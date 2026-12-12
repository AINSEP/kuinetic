// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { Registry } from '../src/core/registry.js'
import { createParams } from '../src/core/js-params.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import {
  METER_PRESETS,
  NUMBERS_PRESETS,
  registerNumbers,
} from '../src/effects/catalog/numbers.js'
import {
  easeOutCubic,
  formatCount,
  groupDigits,
  odometerTokens,
  paddedDigits,
  resolveEasing,
  tweenValue,
} from '../src/effects/catalog/numbers-shared.js'
import { CAPS, fakeBinder } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

// A relative `new URL(..., import.meta.url)` throws under the jsdom test environment (its `URL`
// implementation rejects the resolved result), unlike the `node`-environment media test this file
// otherwise mirrors — resolving through `node:path` off this file's own URL avoids that entirely.
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/css/numbers.css'), 'utf8')

function registry(): Registry {
  return registerNumbers(new Registry())
}

/** JS-tier count/odometer primitives only read `win` off `ctx`, same as the text-tier primitives. */
function fakeCtx(reducedMotion = false, warn: (message: string) => void = () => {}): PrepareContext {
  return { win: window, doc: window.document, reducedMotion, warn } as unknown as PrepareContext
}

describe('numbers catalog registration', () => {
  it('registers all 14 section F names', () => {
    expect(NUMBERS_PRESETS).toHaveLength(14)
    const reg = registry()
    expect(NUMBERS_PRESETS.every((preset) => reg.has(preset.name))).toBe(true)
  })

  it('ships a keyframe for every CSS-tier preset', () => {
    const missing = METER_PRESETS.filter((preset) => !css.includes(`@keyframes ${preset.keyframes}`))
    expect(missing).toEqual([])
  })
})

describe('count cascade timing', () => {
  let root: HTMLElement
  let animator: Animator

  beforeEach(() => {
    vi.useFakeTimers()
    root = document.createElement('div')
    document.body.append(root)
    animator = new Animator({ root, registry: catalogRegistry(), capabilities: CAPS, binder: fakeBinder() })
  })

  afterEach(() => {
    animator.destroy()
    root.remove()
    vi.useRealTimers()
  })

  it('starts hero counts 140ms apart without ranking the hover cards', () => {
    const demo = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../demo/data-hover.html'), 'utf8')
    const page = new DOMParser().parseFromString(demo, 'text/html')
    root.append(document.importNode(page.querySelector('.hero-media-stats')!, true))
    animator.start()

    const members = [...root.querySelectorAll<HTMLElement>('.hero-media-stats > div')]
    expect(members.map((member) => member.style.getPropertyValue('--kui-i'))).toEqual(['0', '1', '2', '3'])
    for (const card of root.querySelectorAll<HTMLElement>('.hero-stat[tabindex]')) {
      expect(card.style.getPropertyValue('--kui-i')).toBe('')
    }
    const counters = [...root.querySelectorAll('.kui-count-decorative')]
    expect(counters).toHaveLength(4)
    const initial = counters.map((counter) => counter.textContent)
    vi.advanceTimersByTime(15)
    for (const [index, counter] of counters.entries()) {
      expect(counter.textContent).toBe(initial[index])
      vi.advanceTimersByTime(1)
      expect(counter.textContent).not.toBe(initial[index])
      if (index < counters.length - 1) vi.advanceTimersByTime(139)
    }
  })

  it('count delay remains additive', () => {
    root.innerHTML = `
      <div data-kui="cascade:100ms order:end">
        <div data-kui="count-up 16ms delay:50ms on:load to:1 target:b">
          <b id="targeted">1</b>
          <strong id="unranked" data-kui="count-up 16ms on:load to:3">3</strong>
        </div>
        <b id="direct" data-kui="count-up 16ms 50ms on:load to:2">2</b>
        <span data-kui="fade-up on:manual"></span>
      </div>`
    animator.start()

    const count = (id: string): string | null => root.querySelector(`#${id} .kui-count-decorative`)!.textContent
    vi.advanceTimersByTime(16)
    expect(count('unranked')).toBe('3')
    expect(count('direct')).toBe('0')
    expect(count('targeted')).toBe('0')
    vi.advanceTimersByTime(149)
    expect(count('direct')).toBe('0')
    vi.advanceTimersByTime(1)
    expect(count('direct')).toBe('2')
    vi.advanceTimersByTime(99)
    expect(count('targeted')).toBe('0')
    vi.advanceTimersByTime(1)
    expect(count('targeted')).toBe('1')
  })

  it('uses a single delay timer for an unstaggered count', () => {
    root.innerHTML = '<b data-kui="count-up 16ms 50ms on:load to:1">1</b>'
    animator.start()
    const counter = root.querySelector('.kui-count-decorative')!
    vi.advanceTimersByTime(65)
    expect(counter.textContent).toBe('0')
    vi.advanceTimersByTime(1)
    expect(counter.textContent).toBe('1')
  })
})

describe('count precision', () => {
  let root: HTMLElement
  let animator: Animator

  beforeEach(() => {
    vi.useFakeTimers()
    root = document.createElement('div')
    document.body.append(root)
    animator = new Animator({ root, registry: catalogRegistry(), capabilities: CAPS, binder: fakeBinder() })
  })

  afterEach(() => {
    animator.destroy()
    root.remove()
    vi.useRealTimers()
  })

  it.each([
    ['count-up to:74.04 format:currency', '$74.04'],
    ['count-currency to:74.04', '$74.04'],
    ['count-up to:1.5', '1.5'],
    ['count-up to:4820', '4,820'],
    ['count-up format:percent to:0.825', '82.5%'],
    ['count-percent to:0.825', '82.5%'],
    ['count-percent to:0.29', '29%'],
    ['count-percent to:0.00000001', '0.000001%'],
    ['count-up to:0.00000149', '0.000001'],
    ['count-up to:74.04 decimals:0', '74'],
    ['count-up to:74.04 decimals:3', '74.040'],
    ['count-compact to:128400.123456 decimals:3', '128.4K'],
  ])('formats %s as %s', (effect, expected) => {
    root.innerHTML = `<b data-kui="${effect} 64ms on:load">${expected}</b>`
    animator.start()
    vi.advanceTimersByTime(64)
    expect(root.querySelector('.kui-count-decorative')?.textContent).toBe(expected)
    expect(root.querySelector('.kui-sr-only')?.textContent).toBe(expected)
  })

  it('uses the more precise starting value to set the digits for every frame', () => {
    root.innerHTML = '<b data-kui="count-up 64ms linear on:load from:1.125 to:4.5">4.500</b>'
    animator.start()
    const counter = root.querySelector('.kui-count-decorative')
    expect(counter?.textContent).toBe('1.125')
    for (const frame of ['1.969', '2.813', '3.656', '4.500']) {
      vi.advanceTimersByTime(16)
      expect(counter?.textContent).toBe(frame)
    }
  })
})

describe('count-up / count-down / count-currency / count-percent / count-compact', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('holds the final value in the SR-only twin from the first frame, and never announces', () => {
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('span')
    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '10', duration: '100ms' }),
      fakeCtx(),
    )

    instance.activate()
    const decorative = el.querySelector('.kui-count-decorative')!
    expect(decorative.getAttribute('aria-hidden')).toBe('true')
    const srOnly = el.querySelector('.kui-sr-only')!
    expect(srOnly.textContent).toBe('10')
    expect(srOnly.hasAttribute('aria-live')).toBe(false)

    vi.advanceTimersByTime(48) // partway through a 100ms ramp
    expect(decorative.textContent).not.toBe('0')
    expect(decorative.textContent).not.toBe('10')
    // The SR-only layer must not move mid-count — it already holds the final value.
    expect(srOnly.textContent).toBe('10')

    vi.advanceTimersByTime(100)
    expect(decorative.textContent).toBe('10')
    expect(srOnly.textContent).toBe('10')

    instance.destroy()
    // Authored empty, so it comes back empty. `destroy()` unwinds the library; it does not get to
    // leave behind a number the author never wrote.
    expect(el.textContent).toBe('')
  })

  it('restores the authored content on destroy rather than the value it counted to', () => {
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('span')
    el.textContent = '42'
    const warn = vi.fn()

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '100', duration: '100ms' }),
      fakeCtx(false, warn),
    )
    instance.activate()
    // "42" doesn't carry "100" — Task 6's reconciliation warns about exactly this mismatch, once,
    // at activation, without changing what the counter does.
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('100')
    vi.advanceTimersByTime(200)
    expect(el.querySelector('.kui-count-decorative')?.textContent).toBe('100')

    instance.destroy()
    expect(el.textContent).toBe('42')
  })

  it('puts back element children it never owned', () => {
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('span')
    el.innerHTML = '<b>42</b>'
    const authored = el.innerHTML

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '100', duration: '100ms' }),
      fakeCtx(),
    )
    instance.activate()
    vi.advanceTimersByTime(200)

    instance.destroy()
    expect(el.innerHTML).toBe(authored)
  })

  it('formats count-currency and count-percent through their registered defaults', () => {
    const reg = registry()
    const currency = reg.resolve('count-currency')!
    expect(currency.preset.params?.format).toBe('currency')
    const percent = reg.resolve('count-percent')!
    expect(percent.preset.params?.format).toBe('percent')

    const el = document.createElement('span')
    const instance = currency.primitive.prepare!(
      el,
      createParams({ from: '0', to: '4820', format: 'currency', currency: 'USD', decimals: '0' }),
      fakeCtx(),
    )
    instance.activate()
    vi.advanceTimersByTime(1600)
    expect(el.querySelector('.kui-count-decorative')?.textContent).toBe(
      formatCount(4820, { format: 'currency', decimals: 0, currency: 'USD' }),
    )
  })

  it('leaves the authored children untouched when the currency code is invalid', () => {
    // Regression: `US` is not a valid ISO 4217 currency code (`USD` is), so `Intl.NumberFormat`
    // throws inside `formatCount`. `installCountLayers` used to run — and remove the authored
    // children — before that throw, and because `prepare`'s setup never returned normally,
    // `deferredInstance` (instances.ts) never got a `cleanup` to register: `destroy()` had nothing
    // to call, so the children were gone even after teardown, replaced by two permanently empty
    // spans. The formatter must now fail before anything is taken from the element, and even a
    // later throw must restore what was there.
    const resolved = registry().resolve('count-currency')!
    const el = document.createElement('div')
    el.innerHTML = '<b>123</b>'
    const authored = el.innerHTML

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ format: 'currency', currency: 'US' }),
      fakeCtx(),
    )

    expect(() => instance.activate()).toThrow()
    expect(el.innerHTML).toBe(authored)

    // A rejected activation must still leave `destroy()` safe to call, and it must not have
    // anything left to undo — the content was never taken in the first place.
    expect(() => instance.destroy()).not.toThrow()
    expect(el.innerHTML).toBe(authored)
  })

  it('gives the author their children back when the setup throws after the layers are installed', () => {
    /*
     * The other half of the case above, and the one the `withCountLayers` wrapper exists for.
     * There the formatter throws *before* anything is taken, which is `prepareCount` validating
     * early. This is the backstop underneath that: a throw from anywhere inside `populate`, once
     * the two accessible layers are already in the DOM.
     *
     * It cannot be left to `destroy()`. `deferredInstance` (instances.ts) registers a primitive's
     * `cleanup` only when the whole setup returns *normally*, so a throw partway leaves `destroy()`
     * with nothing to call — the restore happens on the way out of the throw or it never happens,
     * and the element is left carrying two permanently empty spans where the author's markup was.
     *
     * A host with no timers is the injection, because the tween's last act is to arm one. Nothing
     * in `populate` throws today — the formatter, the one thing that could, is constructed before
     * the call — which is exactly why this guarantee needs a test that does not depend on that
     * staying true.
     */
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('div')
    el.innerHTML = '<b>123</b>'
    const authored = el.innerHTML
    const timerless = {
      win: {},
      doc: window.document,
      reducedMotion: false,
      // A real `PrepareContext.warn` is required, not optional — `warnOnNumberMismatch` (Task 6)
      // calls it before this reaches the timer-dependent code this test means to exercise, and a
      // missing `warn` would throw there instead, for the wrong reason.
      warn: () => {},
    } as unknown as PrepareContext

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '10' }),
      timerless,
    )

    expect(() => instance.activate()).toThrow()
    // Byte for byte, and with neither layer stranded behind.
    expect(el.innerHTML).toBe(authored)
    expect(el.querySelector('.kui-count-decorative')).toBeNull()
    expect(el.querySelector('.kui-sr-only')).toBeNull()

    expect(() => instance.destroy()).not.toThrow()
    expect(el.innerHTML).toBe(authored)
  })

  it('jumps straight to the final value on the first tick when duration is zero', () => {
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('span')
    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '10', duration: '0ms' }),
      fakeCtx(),
    )
    instance.activate()
    vi.advanceTimersByTime(16)
    expect(el.querySelector('.kui-count-decorative')?.textContent).toBe('10')
  })

  it('collapses to an effectively-instant tick under reduced motion instead of freezing blank', () => {
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('span')
    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '50', duration: '5000ms' }),
      fakeCtx(true),
    )
    instance.activate()
    vi.advanceTimersByTime(16)
    expect(el.querySelector('.kui-count-decorative')?.textContent).toBe('50')
  })
})

describe('odometer-roll', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('builds a fixed digit-column layout and rolls every column to the final value', () => {
    const resolved = registry().resolve('odometer-roll')!
    const el = document.createElement('span')
    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '125', duration: '80ms' }),
      fakeCtx(),
    )

    instance.activate()
    const columns = el.querySelectorAll('.kui-odometer-col')
    expect(columns).toHaveLength(3) // "125" is the wider of "0" and "125" at 3 digits
    // The SR twin holds the final value from install, unpadded — the fixed column width is a
    // display detail of the rolling strips, not part of the announced number.
    expect(el.querySelector('.kui-sr-only')?.textContent).toBe('125')

    vi.advanceTimersByTime(80)
    const strips = el.querySelectorAll('.kui-odometer-strip')
    const digits = [...strips].map((strip) => (strip as HTMLElement).style.getPropertyValue('--kui-o'))
    expect(digits.join('')).toBe('125')
    expect(el.querySelector('.kui-sr-only')?.textContent).toBe('125')

    instance.destroy()
    // Authored empty, so it comes back empty — the rolled total belongs to the library, not the
    // author, and teardown hands the element back.
    expect(el.textContent).toBe('')
  })

  it('announces the SR twin unpadded even when the rolling columns are zero-padded', () => {
    const resolved = registry().resolve('odometer-roll')!
    const el = document.createElement('span')
    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '100', to: '5', duration: '80ms' }),
      fakeCtx(),
    )

    instance.activate()
    // "100" is wider than "5", so the columns are 3-digit-padded ("005"), but the announced value
    // is the plain number.
    expect(el.querySelector('.kui-sr-only')?.textContent).toBe('5')

    instance.destroy()
  })

  it('puts back the authored fallback content on destroy', () => {
    const resolved = registry().resolve('odometer-roll')!
    const el = document.createElement('span')
    el.innerHTML = '<b>125</b>'
    const authored = el.innerHTML

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '125', duration: '80ms' }),
      fakeCtx(),
    )
    instance.activate()
    vi.advanceTimersByTime(80)

    instance.destroy()
    expect(el.innerHTML).toBe(authored)
  })

  it('keeps grouping separators static while only digit columns roll', () => {
    const resolved = registry().resolve('odometer-roll')!
    const el = document.createElement('span')
    const instance = resolved.primitive.prepare!(
      el,
      createParams({ from: '0', to: '4820', duration: '16ms' }),
      fakeCtx(),
    )
    instance.activate()
    vi.advanceTimersByTime(16)
    // "4820" is 4 digits, grouped as "4,820" — one comma, rendered as a plain text node.
    expect(el.querySelectorAll('.kui-odometer-col')).toHaveLength(4)
    expect(el.textContent).toContain(',')
  })
})

describe('authored number reconciliation', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('warns once when the authored text does not carry the value count-up will settle on', () => {
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('span')
    el.textContent = '42'
    const warn = vi.fn()

    resolved.primitive
      .prepare!(el, createParams({ from: '0', to: '100', duration: '100ms' }), fakeCtx(false, warn))
      .activate()

    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('100')
  })

  it('does not warn when the authored text already carries the counted-to value', () => {
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('span')
    el.textContent = '10'
    const warn = vi.fn()

    resolved.primitive
      .prepare!(el, createParams({ from: '0', to: '10', duration: '100ms' }), fakeCtx(false, warn))
      .activate()

    expect(warn).not.toHaveBeenCalled()
  })

  it('warns when the host has no authored number at all', () => {
    const resolved = registry().resolve('count-up')!
    const el = document.createElement('span')
    const warn = vi.fn()

    resolved.primitive
      .prepare!(el, createParams({ from: '0', to: '10', duration: '100ms' }), fakeCtx(false, warn))
      .activate()

    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('compares digit-only, so currency punctuation the author already matched does not itself warn', () => {
    const resolved = registry().resolve('count-currency')!
    const el = document.createElement('span')
    el.textContent = '$4,820'
    const warn = vi.fn()

    resolved.primitive
      .prepare!(
        el,
        createParams({ from: '0', to: '4820', format: 'currency', currency: 'USD', decimals: '0' }),
        fakeCtx(false, warn),
      )
      .activate()

    expect(warn).not.toHaveBeenCalled()
  })

  it('odometer-roll warns on a mismatch and stays silent on a match', () => {
    const resolved = registry().resolve('odometer-roll')!

    const mismatchWarn = vi.fn()
    const mismatchEl = document.createElement('span')
    mismatchEl.textContent = '42'
    resolved.primitive
      .prepare!(mismatchEl, createParams({ from: '0', to: '125', duration: '80ms' }), fakeCtx(false, mismatchWarn))
      .activate()
    expect(mismatchWarn).toHaveBeenCalledTimes(1)

    const matchWarn = vi.fn()
    const matchEl = document.createElement('span')
    matchEl.textContent = '125'
    resolved.primitive
      .prepare!(matchEl, createParams({ from: '0', to: '125', duration: '80ms' }), fakeCtx(false, matchWarn))
      .activate()
    expect(matchWarn).not.toHaveBeenCalled()
  })
})

describe('interactive descendants', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it.each(['count-up', 'odometer-roll'])(
    '%s skips a host with an interactive descendant, and warns once',
    (name) => {
      const el = document.createElement('span')
      el.innerHTML = '<a href="/x">42</a>'
      const authored = el.innerHTML
      const link = el.querySelector('a')

      const warn = vi.fn()
      const resolved = registry().resolve(name)!
      const instance = resolved.primitive.prepare!(
        el,
        createParams({ from: '0', to: '100', duration: '100ms' }),
        fakeCtx(false, warn),
      )

      instance.activate()
      vi.advanceTimersByTime(200)

      expect(el.querySelector('a')).toBe(link)
      expect(el.innerHTML).toBe(authored)
      expect(warn).toHaveBeenCalledTimes(1)

      instance.destroy()
      expect(el.innerHTML).toBe(authored)
    },
  )
})

describe('numbers pure math', () => {
  it('easeOutCubic clamps and settles at both ends', () => {
    expect(easeOutCubic(-1)).toBe(0)
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(2)).toBe(1)
  })

  it('tweenValue interpolates linearly at a given eased ratio', () => {
    expect(tweenValue(0, 10, 20)).toBe(10)
    expect(tweenValue(0.5, 10, 20)).toBe(15)
    expect(tweenValue(1, 10, 20)).toBe(20)
  })

  it('formatCount renders each family distinctly', () => {
    expect(formatCount(1284, { format: 'number', decimals: 0, currency: 'USD' })).toMatch(/1,?284/)
    expect(formatCount(0.5, { format: 'percent', decimals: 0, currency: 'USD' })).toContain('%')
    expect(formatCount(128400, { format: 'compact', decimals: 0, currency: 'USD' })).not.toBe('128400')
  })

  it('paddedDigits left-pads to a fixed width and never goes negative', () => {
    expect(paddedDigits(7, 3)).toBe('007')
    expect(paddedDigits(-5, 3)).toBe('000')
    expect(paddedDigits(1234, 3)).toBe('1234')
  })

  it('groupDigits inserts thousands separators from the right', () => {
    expect(groupDigits('4820')).toBe('4,820')
    expect(groupDigits('04820')).toBe('04,820')
    expect(groupDigits('12')).toBe('12')
  })

  it('odometerTokens tags digits and separators correctly', () => {
    expect(odometerTokens('04,820')).toEqual([
      { char: '0', digit: true },
      { char: '4', digit: true },
      { char: ',', digit: false },
      { char: '8', digit: true },
      { char: '2', digit: true },
      { char: '0', digit: true },
    ])
  })
})

describe('resolveEasing', () => {
  it('defaults to easeOutCubic when no easing was authored', () => {
    expect(resolveEasing(undefined, () => {})).toBe(easeOutCubic)
  })

  it('resolves "linear" to an unclamped-input, clamped-output identity ramp', () => {
    const linear = resolveEasing('linear', () => {})
    expect(linear(0)).toBe(0)
    expect(linear(0.5)).toBe(0.5)
    expect(linear(1)).toBe(1)
  })

  it('warns and falls back to easeOutCubic for an easing with no JS equivalent', () => {
    const warnings: string[] = []
    const fn = resolveEasing('steps(4)', (m) => warnings.push(m))
    expect(fn).toBe(easeOutCubic)
    expect(warnings.join()).toContain('steps(4)')
    expect(warnings.join()).toContain('no JS equivalent')
  })

  it('parses a raw cubic-bezier(...) function into an evaluator matching its endpoints', () => {
    const fn = resolveEasing('cubic-bezier(0.42,0,1,1)', () => {})
    expect(fn(0)).toBeCloseTo(0, 5)
    expect(fn(1)).toBeCloseTo(1, 5)
  })

  describe('keyword curves — bisection fallback near a flat tangent', () => {
    // back-out's curve overshoots past 1 partway through and has a near-flat tangent there, which
    // is exactly the region where Newton-Raphson struggles and the bisection fallback matters —
    // per the function's own doc comment.
    it('is monotonic at the endpoints and overshoots past 1 partway through', () => {
      const backOut = resolveEasing('back-out', () => {})
      expect(backOut(0)).toBeCloseTo(0, 2)
      expect(backOut(1)).toBeCloseTo(1, 2)

      const samples = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map(backOut)
      expect(samples.some((v) => v > 1)).toBe(true)
      expect(samples.every((v) => Number.isFinite(v))).toBe(true)
    })

    it('resolves every other keyword curve to a finite, endpoint-anchored evaluator', () => {
      const keywords = [
        'ease',
        'ease-in',
        'ease-out',
        'ease-in-out',
        'expo-in',
        'expo-out',
        'expo-in-out',
        'back-in',
        'back-in-out',
        'quart-out',
        'circ-out',
      ]
      for (const keyword of keywords) {
        const fn = resolveEasing(keyword, () => {})
        expect(fn(0), keyword).toBeCloseTo(0, 1)
        expect(fn(1), keyword).toBeCloseTo(1, 1)
        for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
          expect(Number.isFinite(fn(t)), `${keyword} at ${t}`).toBe(true)
        }
      }
    })
  })
})
