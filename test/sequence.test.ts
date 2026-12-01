// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { compile, compileTargets } from '../src/core/compile.js'
import { createJsEffectPreparer } from '../src/core/js-effect-preparer.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import { parse, splitTopLevel } from '../src/core/parse.js'
import { collectingReporter } from '../src/core/reporter.js'
import { Registry } from '../src/core/registry.js'
import { createScrollScheduler, createRootResolver } from '../src/core/scroll-scheduler.js'
import { parsePosition, resolveSequence, startsAfter } from '../src/core/sequence.js'
import type { SequenceMember } from '../src/core/sequence.js'
import { detect } from '../src/core/capabilities.js'
import { inertInstance } from '../src/core/types.js'
import type { EffectParams, Timeline } from '../src/core/types.js'
import { catalogRegistry, extendableRegistry } from './support/registry.js'

/* ------------------------------------------------------------------------------------------------
 * Layer one: the grammar and the arithmetic, driven directly.
 * ---------------------------------------------------------------------------------------------- */

/**
 * `core/sequence.ts` takes a flat description of each segment rather than an `Entry`, precisely so
 * its arithmetic and its grammar can be exercised without building a registry. These are those
 * tests; the second half of this file covers the same feature through the real catalog.
 */
function member(overrides: Partial<SequenceMember> = {}): SequenceMember {
  return { name: 'fade-up', primitiveId: 'reveal', positionable: true, ...overrides }
}

function resolve(members: SequenceMember[]) {
  const warnings: string[] = []
  const steps = resolveSequence(members, 'time', (m) => warnings.push(m))
  return { steps, warnings }
}

describe('parsePosition — the at: grammar', () => {
  it('reads a bare signed offset as relative to the previous effect ENDING', () => {
    const parsed = parsePosition('-200ms')
    expect(parsed).toEqual({
      ok: true,
      position: { anchor: 'end', offsetMs: -200, term: ' - 200ms' },
    })
  })

  it('signs a positive offset correctly', () => {
    // Regression: `toMilliseconds` accepts a leading `-` and not a `+`, because a CSS time is
    // never written with an explicit plus. Handing it `+100ms` fell off the pattern and returned
    // the zero fallback, which turned every `at:+100ms` into `at:after` on the JS path only.
    expect(parsePosition('+100ms')).toEqual({
      ok: true,
      position: { anchor: 'end', offsetMs: 100, term: ' + 100ms' },
    })
  })

  it('reads `with` as relative to the previous effect STARTING', () => {
    expect(parsePosition('with')).toEqual({
      ok: true,
      position: { anchor: 'start', offsetMs: 0, term: '' },
    })
  })

  it('accepts an offset after a named anchor', () => {
    expect(parsePosition('with+150ms')).toEqual({
      ok: true,
      position: { anchor: 'start', offsetMs: 150, term: ' + 150ms' },
    })
  })

  it('treats a bare `after` as exactly the previous effect’s end', () => {
    expect(parsePosition('after')).toEqual({
      ok: true,
      position: { anchor: 'end', offsetMs: 0, term: '' },
    })
  })

  it('keeps the author’s own unit rather than normalising to milliseconds', () => {
    // The CSS half is built from the text, so `0.2s` stays `0.2s` in the compiled `calc()` and
    // reads in devtools as what was written.
    expect(parsePosition('-0.2s')).toEqual({
      ok: true,
      position: { anchor: 'end', offsetMs: -200, term: ' - 0.2s' },
    })
  })

  it('is case-insensitive about the anchor keyword', () => {
    expect(parsePosition('WITH')).toEqual({
      ok: true,
      position: { anchor: 'start', offsetMs: 0, term: '' },
    })
  })

  it('refuses an absolute position and says why it is refused', () => {
    // The whole reason this parameter exists: an absolute `at:` is `delay:` renamed, and a
    // previous investigation in this repo rejected respelling existing semantics.
    const parsed = parsePosition('200ms')
    expect(parsed.ok).toBe(false)
    expect(parsed.ok === false && parsed.reason).toContain('delay:200ms')
    expect(parsed.ok === false && parsed.reason).toContain('at:+200ms')
  })

  it('refuses an unsigned offset after an anchor for the same reason', () => {
    expect(parsePosition('with200ms').ok).toBe(false)
  })

  it('refuses text that is not a position at all', () => {
    for (const value of ['', 'soon', 'with+', '+200', '+200px', 'before-200ms']) {
      expect(parsePosition(value).ok, value).toBe(false)
    }
  })
})

describe('resolveSequence — a segment with no at: is untouched', () => {
  it('compiles to the primitive’s own delay property, exactly as before sequencing existed', () => {
    const { steps, warnings } = resolve([member()])
    expect(steps[0]).toEqual({
      delayExpr: 'var(--kui-reveal-delay, 0ms)',
      delayMs: 0,
      sequenced: false,
    })
    expect(warnings).toEqual([])
  })

  it('uses an authored positional delay verbatim', () => {
    expect(resolve([member({ delay: '300ms' })]).steps[0]).toEqual({
      delayExpr: '300ms',
      delayMs: 300,
      sequenced: false,
    })
  })

  it('reads a cascade delay for the numeric mirror without putting it in the expression', () => {
    // The expression stays symbolic on purpose — a consumer stylesheet may still move it.
    expect(resolve([member({ cascadeDelay: '80ms' })]).steps[0]).toEqual({
      delayExpr: 'var(--kui-reveal-delay, 0ms)',
      delayMs: 80,
      sequenced: false,
    })
  })

  it('reads an unreadable cascade delay as the same 0ms the compiled var() falls back to', () => {
    // `compile` screens its candidates before they get here, so this is the module holding up its
    // own end of a structural contract rather than a path the compiler can reach — but the contract
    // is real: `delayMs` is documented as always a number, and a caller can hand in anything.
    expect(resolve([member({ cascadeDelay: 'banana' })]).steps[0]).toMatchObject({ delayMs: 0 })
  })
})

describe('resolveSequence — relative positioning', () => {
  const first = member({ name: 'fade-up', duration: '600ms' })

  it('starts an effect before the previous one ends', () => {
    const second = member({ name: 'blur-in', primitiveId: 'blur', at: '-200ms' })
    const { steps } = resolve([first, second])
    expect(steps[1]).toEqual({
      delayExpr: 'var(--kui-reveal-delay, 0ms) + 600ms - 200ms',
      delayMs: 400,
      sequenced: true,
    })
  })

  it('starts an effect after the previous one ends', () => {
    const second = member({ name: 'blur-in', primitiveId: 'blur', at: '+100ms' })
    expect(resolve([first, second]).steps[1]).toMatchObject({
      delayExpr: 'var(--kui-reveal-delay, 0ms) + 600ms + 100ms',
      delayMs: 700,
    })
  })

  it('starts an effect alongside the previous one, ignoring its duration entirely', () => {
    const second = member({ name: 'blur-in', primitiveId: 'blur', at: 'with' })
    expect(resolve([first, second]).steps[1]).toMatchObject({
      delayExpr: 'var(--kui-reveal-delay, 0ms)',
      delayMs: 0,
    })
  })

  it('leaves an unwritten duration symbolic so the browser re-derives the sequence', () => {
    // The point of not resolving to numbers: restyling `--kui-reveal-duration` moves the second
    // effect too, with no recompile. The numeric mirror still answers from the schema default.
    const anchor = member({ name: 'fade-up', cascadeDuration: '600ms' })
    const second = member({ name: 'blur-in', primitiveId: 'blur', at: '+100ms' })
    expect(resolve([anchor, second]).steps[1]).toEqual({
      delayExpr: 'var(--kui-reveal-delay, 0ms) + var(--kui-reveal-duration, 600ms) + 100ms',
      delayMs: 700,
      sequenced: true,
    })
  })

  it('chains through a whole list, each segment relative to the one before it', () => {
    const members = [
      member({ name: 'a', primitiveId: 'a', duration: '600ms' }),
      member({ name: 'b', primitiveId: 'b', duration: '400ms', at: '-200ms' }),
      member({ name: 'c', primitiveId: 'c', duration: '300ms', at: '+50ms' }),
    ]
    const { steps, warnings } = resolve(members)
    expect(steps.map((s) => s.delayMs)).toEqual([0, 400, 850])
    expect(steps[2]!.delayExpr).toBe('var(--kui-a-delay, 0ms) + 600ms - 200ms + 400ms + 50ms')
    expect(warnings).toEqual([])
  })

  it('anchors to the previous segment even when that one was not itself sequenced', () => {
    // "Previous" means the segment before it in the list, full stop — not "the previous one that
    // used at:". A list can mix positioned and unpositioned segments freely.
    const members = [
      member({ name: 'a', primitiveId: 'a', duration: '600ms' }),
      member({ name: 'b', primitiveId: 'b', duration: '400ms', delay: '1000ms' }),
      member({ name: 'c', primitiveId: 'c', at: 'after' }),
    ]
    expect(resolve(members).steps[2]).toMatchObject({ delayMs: 1400 })
  })
})

describe('resolveSequence — refusals leave the effect where it would have been', () => {
  it('refuses at: on the first segment, which has nothing to follow', () => {
    const { steps, warnings } = resolve([member({ at: '-200ms', delay: '50ms' })])
    expect(steps[0]).toMatchObject({ delayExpr: '50ms', delayMs: 50, sequenced: false })
    expect(warnings[0]).toContain('first effect in the list')
  })

  it('refuses to measure from an effect that has no duration, and names both', () => {
    const members = [
      member({ name: 'pin-section', primitiveId: 'pin', positionable: false }),
      member({ name: 'fade-up', at: '+100ms' }),
    ]
    const { steps, warnings } = resolve(members)
    expect(steps[1]!.sequenced).toBe(false)
    expect(warnings[0]).toContain('cannot start "fade-up" relative to the end of "pin-section"')
    expect(warnings[0]).toContain('at:with')
  })

  it('still allows `with` after a durationless effect, since no end is needed', () => {
    const members = [
      member({ name: 'pin-section', primitiveId: 'pin', positionable: false }),
      member({ name: 'fade-up', at: 'with+100ms' }),
    ]
    const { steps, warnings } = resolve(members)
    expect(steps[1]).toMatchObject({
      delayExpr: 'var(--kui-pin-delay, 0ms) + 100ms',
      delayMs: 100,
      sequenced: true,
    })
    expect(warnings).toEqual([])
  })

  it('refuses loudly for a renderer that cannot act on a delay at all', () => {
    // §9.4 of the parity outline: an effect that still lacks `delay` must fail loudly rather than
    // silently ignoring its at:. Silence here looks identical to a working sequence.
    const members = [
      member({ name: 'fade-up', duration: '600ms' }),
      member({ name: 'split-flap', primitiveId: 'split-flap', at: '+100ms', positionable: false }),
    ]
    const { steps, warnings } = resolve(members)
    expect(steps[1]!.sequenced).toBe(false)
    expect(warnings[0]).toContain('"split-flap" is rendered in JavaScript and declares no "delay"')
  })

  it('warns when at: and a positional delay both position one segment', () => {
    const members = [
      member({ name: 'fade-up', duration: '600ms' }),
      member({ name: 'blur-in', primitiveId: 'blur', at: '-200ms', delay: '100ms' }),
    ]
    const { steps, warnings } = resolve(members)
    // at: wins — it is the more specific request, and the two cannot both be honoured.
    expect(steps[1]).toMatchObject({ delayMs: 400, sequenced: true })
    expect(warnings[0]).toContain('has both a positional delay (100ms)')
  })

  it('refuses an unreadable duration rather than reading it as zero', () => {
    // Defaulting it to 0 would stack `b` straight on top of `a` — a plausible-looking wrong answer
    // rather than a missing one. Refusing here is what lets `delayMs` be a plain number everywhere
    // downstream instead of an "unknown" threaded through the chain.
    const members = [
      member({ name: 'a', primitiveId: 'a', cascadeDuration: 'calc(1s / 2)' }),
      member({ name: 'b', primitiveId: 'b', at: '+100ms' }),
    ]
    const { steps, warnings } = resolve(members)
    expect(steps[1]).toMatchObject({ sequenced: false, delayMs: 0 })
    expect(warnings[0]).toContain('"a" has no readable duration')
  })
})

describe('resolveSequence — scroll-driven timelines', () => {
  it('suggests percentage ranges for a scroll progress timeline', () => {
    const warnings: string[] = []
    resolveSequence([member({ duration: '300ms' }), member({ at: 'after' })], 'scroll', (warning) => warnings.push(warning))
    expect(warnings).toEqual([expect.stringContaining("timeline:scroll range:'0% 100%'")])
  })

  it('warns once that a progress timeline ignores the compiled delay', () => {
    const warnings: string[] = []
    const members = [
      member({ name: 'a', primitiveId: 'a', duration: '600ms' }),
      member({ name: 'b', primitiveId: 'b', duration: '400ms', at: '-200ms' }),
      member({ name: 'c', primitiveId: 'c', duration: '300ms', at: '-100ms' }),
    ]
    const steps = resolveSequence(members, 'view', (m) => warnings.push(m))
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain("range:'entry 0% cover 60%'")
    // Warned, not dropped: a browser without scroll-driven animations degrades the element to a
    // clock, where this delay is once again exactly right.
    expect(steps[1]!.sequenced).toBe(true)
  })

  it('says nothing about a scroll timeline when no segment uses at:', () => {
    const warnings: string[] = []
    resolveSequence([member(), member({ name: 'b', primitiveId: 'b' })], 'scroll', (m) =>
      warnings.push(m),
    )
    expect(warnings).toEqual([])
  })

  it('positions normally on `pin`, where the delay is the scrub head', () => {
    const warnings: string[] = []
    const members = [
      member({ name: 'a', primitiveId: 'a', duration: '600ms' }),
      member({ name: 'b', primitiveId: 'b', at: '-200ms' }),
    ]
    const steps = resolveSequence(members, 'pin', (m) => warnings.push(m))
    expect(warnings).toEqual([])
    expect(steps[1]).toMatchObject({ delayMs: 400, sequenced: true })
  })
})

/* ------------------------------------------------------------------------------------------------
 * Layer two: the same feature end to end, through `compile` and the real catalog.
 * ---------------------------------------------------------------------------------------------- */

/**
 * `at:` through the real catalog — the same feature the first half of this file exercises
 * structurally, asserted here on the declarations an element actually receives. The suite never renders a frame
 * (see the parity outline §3.5), so these check the compiled arithmetic rather than the motion; the
 * arithmetic is the whole deliverable, because a declarative sequence is resolved ahead of time and
 * there is no runtime playhead to observe.
 */

let registry: Registry

beforeEach(() => {
  registry = catalogRegistry()
})

function run(source: string, timeline: Timeline = 'time') {
  return compile(parse(source), registry, timeline)
}

/**
 * One segment's compiled delay, unwrapped from its `calc()`.
 *
 * Split with `splitTopLevel` rather than `String.split(', ')`: every track contains
 * `var(--kui-i, 0)`, whose fallback comma a naive split shreds — the same footgun the tokenizer in
 * `parse.ts` exists for.
 */
function delayOf(source: string, index: number, timeline: Timeline = 'time'): string {
  const tracks = splitTopLevel(run(source, timeline).declarations['animation-delay']!, ',')
  return tracks[index]!.replace(/^calc\(/, '').replace(/\)$/, '')
}

describe('at: — the worked example from the parity brief', () => {
  it('resolves "start blur-in 200ms before fade-up ends" to a delay of 400ms', () => {
    // `fade-up 600ms, blur-in 400ms at:-200ms` — the arithmetic an author used to do by hand,
    // and had to redo whenever either of the other two numbers moved.
    const delay = delayOf('fade-up 600ms, blur-in 400ms at:-200ms', 1)
    expect(delay).toBe(
      'var(--kui-reveal-delay, 0ms) + 600ms - 200ms + var(--kui-i, 0) * var(--kui-stagger, 0ms)',
    )
  })

  it('leaves the first segment exactly as it compiled before sequencing existed', () => {
    expect(delayOf('fade-up 600ms, blur-in 400ms at:-200ms', 0)).toBe(
      'var(--kui-reveal-delay, 0ms) + var(--kui-i, 0) * var(--kui-stagger, 0ms)',
    )
  })

  it('changes nothing at all about an attribute with no at:', () => {
    // The whole existing catalog and every page already written depends on this: a segment with
    // no position compiles to the delay it always did, character for character.
    expect(run('slide-up').declarations['animation-delay']).toBe(
      'calc(var(--kui-reveal-delay, 0ms) + var(--kui-i, 0) * var(--kui-stagger, 0ms))',
    )
    expect(run('fade-up 600ms, blur-in 400ms 200ms').declarations['animation-delay']).toBe(
      'calc(var(--kui-reveal-delay, 0ms) + var(--kui-i, 0) * var(--kui-stagger, 0ms)), ' +
        'calc(200ms + var(--kui-i, 0) * var(--kui-stagger, 0ms))',
    )
  })
})

describe('at: — anchors', () => {
  it('toast returns 700ms after exit', () => {
    // Match the exit's ease-in on the reset so both tracks can share the toast's easing property.
    const source = 'toast-slide-out on:click via:#btn-toast-out, toast-slide-in 0ms at:+700ms ease:ease-in'
    const plan = run(source)
    expect(plan.warnings).toEqual([])
    expect(plan.declarations['animation-name']).toBe('kui-toast-slide-out, kui-toast-slide-in')
    expect(plan.declarations['animation-fill-mode']).toBe('both, forwards')
    expect(splitTopLevel(plan.declarations['animation-duration']!, ',')[1]?.trim()).toBe('0ms')
    expect(delayOf(source, 1)).toContain('var(--kui-feedback-toast-duration, 600ms) + 700ms')
  })

  it('carries an unwritten duration through symbolically', () => {
    // Not resolved to `600ms` here: restyling `--kui-reveal-duration` in a consumer stylesheet has
    // to move the effect positioned after it, with no recompile.
    expect(delayOf('fade-up, blur-in at:+100ms', 1)).toContain(
      'var(--kui-reveal-delay, 0ms) + var(--kui-reveal-duration, 600ms) + 100ms',
    )
  })

  it('starts alongside the previous effect on at:with', () => {
    expect(delayOf('fade-up 600ms, blur-in at:with', 1)).toBe(
      'var(--kui-reveal-delay, 0ms) + var(--kui-i, 0) * var(--kui-stagger, 0ms)',
    )
  })

  it('offsets from the previous effect’s START on at:with+', () => {
    expect(delayOf('fade-up 600ms, blur-in at:with+150ms', 1)).toContain(
      'var(--kui-reveal-delay, 0ms) + 150ms',
    )
  })

  it('chains a three-effect list, each relative to the one before it', () => {
    const source = 'fade-up 600ms, blur-in 400ms at:-200ms, zoom-in 300ms at:+50ms'
    expect(delayOf(source, 2)).toContain(
      'var(--kui-reveal-delay, 0ms) + 600ms - 200ms + 400ms + 50ms',
    )
  })
})

describe('at:after with repeat-delay', () => {
  it('includes only the gaps between plays in both forms of the finish time', () => {
    const { steps, warnings } = resolve([
      member({ duration: '600ms', delay: '75ms', repeat: '3', repeatDelay: 400 }),
      member({ at: 'after' }),
    ])
    expect(warnings).toEqual([])
    expect(steps[1]!.delayMs).toBe(2675)
    expect(steps[1]!.delayExpr).toContain('75ms + 600ms * 3 + 800ms')
    const source = 'tween x:100 600ms 75ms repeat:3 repeat-delay:400ms yoyo:true, blur-in at:after'
    expect(delayOf(source, 1)).toContain('75ms + 600ms * 3 + 800ms')
  })

  it.each([false, 'reduced'] as const)('drops the gap before sequencing when support is %s', (support) => {
    const source = 'tween x:100 600ms repeat:3 repeat-delay:400ms, blur-in at:after'
    const { targets, warnings } = compileTargets(parse(source), registry, 'time', support)
    expect(targets[0]!.plan.repeatDelays).toBeUndefined()
    expect(targets[0]!.plan.declarations).toEqual(run(source.replace(' repeat-delay:400ms', '')).declarations)
    if (support === false) expect(warnings.join()).toContain('required animation timing support')
    else expect(warnings).toEqual([])
  })
})

describe('at: — the generic tween', () => {
  it('is not mistaken for a property to tween', () => {
    // The tween reads author `key:value` pairs as CSS properties, so an `at:` left in `spec.params`
    // would have been compiled as a tween of a property called `at`. It is lifted onto the spec in
    // `parse.ts` precisely so no primitive ever sees it.
    const plan = run('tween x:100 800ms, blur-in 400ms at:-200ms')
    expect(plan.declarations['animation-name']).toBe('kui-tween-to-translate, kui-blur-in')
    expect(plan.warnings).toEqual([])
    expect(delayOf('tween x:100 800ms, blur-in 400ms at:-200ms', 1)).toContain(
      'var(--kui-tween-delay, 0ms) + 800ms - 200ms',
    )
  })

  it('gives every keyframe block of one positioned segment the same start', () => {
    // A tween touching two property groups compiles to two tracks, but it is still *one* segment
    // the author positioned once — the two must not drift apart.
    const source = 'blur-in 400ms, tween x:100 rotate:45deg 300ms at:-100ms'
    const plan = run(source)
    expect(plan.declarations['animation-name']!.split(', ')).toHaveLength(3)
    expect(delayOf(source, 1)).toBe(delayOf(source, 2))
    expect(delayOf(source, 1)).toContain('var(--kui-blur-delay, 0ms) + 400ms - 100ms')
  })
})

describe('at: — composition with stagger', () => {
  it('keeps the stagger term outside the sequence, so the two cannot double-count', () => {
    // `at:` positions segments against each other *on one element*; stagger shifts the whole
    // element against its siblings. Every track takes the same stagger term, so the spacing `at:`
    // established inside the list survives the shift intact.
    const source = 'fade-up 600ms, blur-in 400ms at:-200ms'
    const [first, second] = [delayOf(source, 0), delayOf(source, 1)]
    const staggerTerm = 'var(--kui-i, 0) * var(--kui-stagger, 0ms)'
    expect(first).toContain(staggerTerm)
    expect(second).toContain(staggerTerm)
    expect(second!.split(staggerTerm)).toHaveLength(2)
  })

  it('survives the pin scrub, where the delay doubles as the scrub head', () => {
    const delay = delayOf('fade-up 600ms, blur-in 400ms at:-200ms', 1, 'pin')
    expect(delay).toContain('var(--kui-reveal-delay, 0ms) + 600ms - 200ms')
    expect(delay).toContain('var(--kui-progress, 0)')
  })
})

/**
 * Where the pin scrub actually leaves each track's playhead.
 *
 * Asserted as arithmetic rather than as a string, deliberately. The compiled delay is symbolic on
 * purpose — `var(--kui-reveal-duration, 600ms)` rather than `600ms`, so a consumer stylesheet can
 * still restyle it — and pinning its spelling says nothing about the thing that was wrong, which is
 * *which frame progress 1 lands on*. Substituting each `var()`'s own fallback and doing the sum is
 * what a browser does with the same declaration on an element nobody has restyled.
 */
describe('timeline:pin — where the scrub head leaves the playhead', () => {
  /** A time token's milliseconds, or the token unchanged when it was never a number. */
  function numberOr(token: string, amount: string, scale: number): string {
    const value = amount === '' ? Number.NaN : Number(amount)
    return Number.isNaN(value) ? token : String(value * scale)
  }

  /** One token of a compiled `calc()`, rewritten as something JavaScript can evaluate. */
  function asNumber(token: string): string {
    if (token === 'calc') return ''
    if (token === 'max') return 'Math.max'
    if (token.endsWith('ms')) return numberOr(token, token.slice(0, -2), 1)
    if (token.endsWith('s')) return numberOr(token, token.slice(0, -1), 1000)
    return token
  }

  /** Milliseconds one compiled delay expression resolves to, given the custom properties in play. */
  function resolveMs(expression: string, vars: Record<string, string>): number {
    let value = expression
    // None of the compiled fallbacks contains a nested `var()`, so one pass clears them all; the
    // bound is a guard against an expression shape that changes, not an expected iteration count.
    for (let pass = 0; pass < 4 && value.includes('var('); pass++) {
      value = value.replace(
        /var\((--[\w-]+), ([^(),]*)\)/g,
        (_match, name: string, fallback: string) => vars[name] ?? fallback.trim(),
      )
    }
    // Split into tokens and convert them one at a time rather than scanning for a number-plus-unit
    // pattern across the whole expression, which is exactly the backtracking shape
    // `sonarjs/slow-regex` refuses. Every term in a compiled `calc()` is already delimited by
    // whitespace, a bracket, a comma or a `*`.
    const numeric = value
      .split(/([\s(),*])/)
      .map(asNumber)
      .join('')
    // Arithmetic only, over a string this very compiler produced two lines above: every `var()`
    // has been replaced by its own fallback and every identifier is gone. There is no untrusted
    // input anywhere in the chain, and the alternative is a hand-rolled expression parser living
    // in a test file.
    // eslint-disable-next-line sonarjs/code-eval -- compiler output, not input; see above
    return Number(new Function(`return ${numeric}`)() as number)
  }

  /**
   * How far through its own playback a track sits, 0 at its first frame and 1 at its last.
   *
   * `animation-fill-mode: both` is on every compiled track, so a delay past either end holds that
   * end rather than snapping away — which is why this clamps instead of reporting an overshoot as
   * a failure.
   */
  function frameOf(delay: string, durationMs: number, progress: number, vars = {}): number {
    const ms = resolveMs(delay, { '--kui-progress': String(progress), ...vars })
    return Math.min(1, Math.max(0, -ms / durationMs))
  }

  function delaysOf(source: string): string[] {
    return splitTopLevel(run(source, 'pin').declarations['animation-delay']!, ',')
  }

  // Four shapes of sequence, not one: the reported trigger, unequal durations, an overlap, and
  // `at:with`, where an *earlier* segment is the one that finishes last. Pinning a single
  // `1s + 1s` case would pass for a head that just took the final segment's end.
  const sequences = [
    { source: 'fade-up 1s, zoom-in 1s at:after', durations: [1000, 1000] },
    { source: 'fade-up 600ms, blur-in 400ms at:after', durations: [600, 400] },
    { source: 'fade-up 600ms, blur-in 400ms at:-200ms', durations: [600, 400] },
    { source: 'fade-up 600ms, blur-in 400ms at:with', durations: [600, 400] },
    { source: 'fade-up 400ms, blur-in 400ms at:after, zoom-in 400ms at:after', durations: [400, 400, 400] },
  ]

  for (const { source, durations } of sequences) {
    it(`puts every track of "${source}" on its final frame at progress 1`, () => {
      const delays = delaysOf(source)
      expect(delays).toHaveLength(durations.length)
      for (const [index, duration] of durations.entries()) {
        expect(frameOf(delays[index]!, duration, 1)).toBe(1)
      }
    })

    it(`leaves every track of "${source}" on its first frame at progress 0`, () => {
      const delays = delaysOf(source)
      for (const [index, duration] of durations.entries()) {
        expect(frameOf(delays[index]!, duration, 0)).toBe(0)
      }
    })
  }

  it('hands the head to the segment that finishes last, not to the last one written', () => {
    // `at:with` starts the shorter second segment alongside the first, so the *first* is what the
    // element's timeline has to span. A head built from the final segment's end would stop the
    // first at 400/600 of its playback.
    const [first] = delaysOf('fade-up 600ms, blur-in 400ms at:with')
    expect(frameOf(first!, 600, 1)).toBe(1)
  })

  it('scrubs the middle of a two-segment sequence to one track ending as the next begins', () => {
    const [first, second] = delaysOf('fade-up 1s, zoom-in 1s at:after')
    expect(frameOf(first!, 1000, 0.5)).toBe(1)
    expect(frameOf(second!, 1000, 0.5)).toBe(0)
  })

  // The same defect without any sequencing at all: a delay the head never spanned is subtracted
  // from the track anyway, so progress 1 lands short by exactly that delay.
  for (const delay of [300, 600, 1200]) {
    it(`spans a positional ${delay}ms delay, so progress 1 is still the final frame`, () => {
      const [only] = delaysOf(`fade-up 600ms ${delay}ms`)
      expect(frameOf(only!, 600, 1)).toBe(1)
      expect(frameOf(only!, 600, 0)).toBe(0)
    })

    it(`spans a cascaded ${delay}ms delay too, since the head reads the same var()`, () => {
      const [only] = delaysOf('fade-up 600ms')
      const restyled = { '--kui-reveal-delay': `${delay}ms` }
      expect(frameOf(only!, 600, 1, restyled)).toBe(1)
      expect(frameOf(only!, 600, 0, restyled)).toBe(0)
    })
  }
})

describe('at: — JavaScript-rendered effects', () => {
  it('resolves to a concrete delay a JS primitive can act on', () => {
    const plan = run('fade-up 600ms, count-up 400ms at:-200ms')
    expect(plan.jsEffects).toHaveLength(1)
    expect(plan.jsEffects[0]!.sequencedDelayMs).toBe(400)
    expect(plan.warnings).toEqual([])
  })

  it('reads an unwritten duration from the same defaults the stylesheet was generated from', () => {
    // `scripts/generate-preset-css.mjs` emits `--kui-reveal-duration: 600ms` for `fade-up` from
    // this very schema, so the numeric mirror and the symbolic half agree.
    expect(run('fade-up, count-up at:+100ms').jsEffects[0]!.sequencedDelayMs).toBe(700)
  })

  it('falls through a rejected duration to the same default CSS lands on', () => {
    // `resolveParams` drops `duration:banana`, so `--kui-reveal-duration` keeps the preset's 600ms
    // and the symbolic half positions off that. The numeric mirror has to make the same choice, or
    // the two halves of one sequence would be built from different durations.
    const plan = run('fade-up duration:banana, count-up at:+100ms')
    expect(plan.jsEffects[0]!.sequencedDelayMs).toBe(700)
    expect(plan.warnings.join()).toContain('parameter "duration"')
  })

  it('refuses loudly when the primitive declares no delay it could honour', () => {
    // Asserted against a primitive registered here rather than a catalog name, deliberately.
    // Task F (outline §11) is spreading `TRIGGER_DELAY_PARAM` across the JS primitives that should
    // have one, so any effect picked out of the catalog as "the one that cannot be positioned" is a
    // fixture with an expiry date — `split-flap`, the obvious candidate today, gains a `delay` on
    // `feat/js-effect-timing` and starts passing this test for the wrong reason. What is permanent
    // is the *rule*: a JS renderer with no `delay` in its schema cannot be positioned and must say
    // so by name. §9.4 asks for exactly that, and a locally-registered primitive is the only way to
    // keep asserting it once the catalog no longer contains an example.
    const registry = extendableRegistry()
    registry.registerPrimitive({
      id: 'undelayable',
      renderer: 'javascript',
      channels: ['text'],
      parameters: {},
      supportedTimelines: ['time'],
      supportedActivations: ['enter'],
      perfClass: 'paint',
      reducedMotion: 'shorten',
      prepare: () => inertInstance(),
    })
    registry.registerPreset({ name: 'undelayable', primitive: 'undelayable' })

    const plan = compile(parse('fade-up 600ms, undelayable at:+100ms'), registry, 'time')
    expect(plan.jsEffects[0]!.sequencedDelayMs).toBeUndefined()
    expect(plan.warnings.join()).toContain(
      '"undelayable" is rendered in JavaScript and declares no "delay"',
    )
  })

  it('hands the resolved delay to the primitive through params.timing', () => {
    // The route that works whether or not the schema declares a look-alike `delay` — see the
    // two-routes design note in `js-effect-preparer.ts`.
    const seen: EffectParams[] = []
    const registryWithProbe = extendableRegistry()
    registryWithProbe.registerPrimitive({
      id: 'probe',
      renderer: 'javascript',
      channels: ['text'],
      parameters: { delay: { type: 'time', default: '0ms', cssProperty: '--kui-probe-delay' } },
      supportedTimelines: ['time'],
      supportedActivations: ['enter'],
      perfClass: 'paint',
      reducedMotion: 'shorten',
      prepare(_el, params) {
        seen.push(params)
        return {
          activate() {},
          cancel() {},
          finish() {},
          finished: Promise.resolve(),
          destroy() {},
        }
      },
    })
    registryWithProbe.registerPreset({ name: 'probe', primitive: 'probe' })

    const plan = compile(parse('fade-up 600ms, probe at:-200ms'), registryWithProbe, 'time')
    const el = document.createElement('div')
    const scheduler = createScrollScheduler()
    createJsEffectPreparer({
      scheduler,
      rootResolver: createRootResolver({ win: window }),
      capabilities: detect(),
      reporter: collectingReporter(),
      respectReducedMotion: false,
    }).prepare({
      el,
      plan,
      signal: new AbortController().signal,
      ledger: createStyleLedger(el),
    })
    scheduler.destroy()

    expect(seen).toHaveLength(1)
    expect(seen[0]!.timing.delayMs).toBe(400)
  })
})

describe('at: — refusals name the effect and leave it where it was', () => {
  it('refuses an absolute position, pointing at delay: instead', () => {
    const plan = run('fade-up, blur-in at:200ms')
    expect(plan.warnings.join()).toContain('another spelling of delay:200ms')
    expect(delayOf('fade-up, blur-in at:200ms', 1)).toBe(
      'var(--kui-blur-delay, 0ms) + var(--kui-i, 0) * var(--kui-stagger, 0ms)',
    )
  })

  it('refuses at: on the only effect in the list', () => {
    expect(run('fade-up at:-200ms').warnings.join()).toContain('first effect in the list')
  })

  it('refuses to measure from an effect with no end, and offers at:with', () => {
    const warnings = run('pin-section, fade-up at:+100ms').warnings.join()
    expect(warnings).toContain('cannot start "fade-up" relative to the end of "pin-section"')
    expect(warnings).toContain('at:with')
  })

  it('positions relative to a durationless effect’s START without complaint', () => {
    const plan = run('pin-section, fade-up at:with+100ms')
    expect(plan.warnings).toEqual([])
    expect(delayOf('pin-section, fade-up at:with+100ms', 0)).toContain(
      'var(--kui-pin-delay, 0ms) + 100ms',
    )
  })

  it('warns that a scroll-driven timeline ignores the compiled delay', () => {
    expect(run('fade-up 600ms, blur-in at:-200ms', 'view').warnings.join()).toContain(
      'a "view" timeline is driven by scroll position',
    )
  })

  it('measures at: against the effects actually compiled, not the ones merely written', () => {
    // `resolveComposition` drops a conflicting neighbour before this runs, and an unknown name
    // never becomes an entry at all — either way `at:` must not be anchored to something that is
    // not on the element.
    expect(run('not-an-effect, fade-up at:-200ms').warnings.join()).toContain(
      'first effect in the list',
    )
  })
})

describe('proving disjoint clock windows', () => {
  it.each([
    [undefined, '50ms'],
    ['50ms', undefined],
  ])('cannot prove a handoff between inherited and explicit stagger (%s, %s)', (firstStagger, secondStagger) => {
    const first = member({ duration: '300ms' })
    const { steps } = resolve([first, member({ at: 'after' })])
    expect(startsAfter({ member: first, step: steps[0]!, stagger: firstStagger },
      { step: steps[1]!, stagger: secondStagger })).toBe(false)
  })

  it.each([
    ['after', true],
    ['+150ms', true],
    ['-1ms', false],
    ['with+750ms', false],
  ])('uses symbolic duration rather than the 600ms fallback at:%s', (at, expected) => {
    const earlier = member({ cascadeDuration: '600ms', repeat: '3', repeatDelay: 80 })
    const { steps } = resolve([earlier, member({ at })])
    expect(startsAfter({ member: earlier, step: steps[0]! }, { step: steps[1]! })).toBe(expected)
  })

  it('proves touching after repeat holds, only when stagger cannot shorten the boundary', () => {
    const first = member({ duration: '300ms', repeat: '2', repeatDelay: 50 })
    const { steps } = resolve([first, member({ at: 'after', repeat: 'infinite' })])
    expect(steps[1]!.delayExpr).toContain('300ms * 2 + 50ms')
    const earlier = { member: first, step: steps[0]!, stagger: '110ms' }
    expect(startsAfter(earlier, { step: steps[1]!, stagger: '180ms' })).toBe(true)
    expect(startsAfter(earlier, { step: steps[1]!, stagger: '60ms' })).toBe(false)
    expect(startsAfter(earlier, { step: steps[1]!, stagger: 'var(--gap)' })).toBe(false)
  })
})
