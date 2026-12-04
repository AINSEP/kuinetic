import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { stackFace, stackPlace, stackPose } from '../src/shared/carousel/stack.js'
import type { StackStyle } from '../src/shared/carousel/stack.js'
import { wrapPlace } from '../src/shared/carousel/place.js'
import * as web from '../src/effects/carousel/stack.js'

describe('stack places and faces', () => {
  it('re-reads circular offsets onto -1..N-2 and matches the web export', () => {
    expect([0, 1, 2, 3, -3, -2, -1].map(offset => stackPlace(offset, 6))).toEqual([0, 1, 2, 3, 3, 4, -1])
    expect(web.stackPlace).toBe(stackPlace)
    expect(web.stackFace).toBe(stackFace)
  })

  it('shows the front card through the depth boundary and neither side past it', () => {
    expect(stackFace(0, 0, 6, 3)).toBe('front')
    expect(stackFace(3, 0, 6, 3)).toBe('front')
    expect(stackFace(-2, 0, 6, 3)).toBe('back')
    expect(stackFace(-1, 0, 6, 3)).toBe('back')
    expect(stackFace(0, 0.4, 6, 3)).toBe('front')
    expect(stackFace(0, 0.6, 6, 3)).toBe('back')
  })

  it('treats the leave boundary at half a place in front and the depth boundary at depth + 1', () => {
    expect(stackFace(-1, -0.6, 6, 3)).toBe('front')
    expect(stackFace(-1, -0.5, 6, 3)).toBe('back')
    expect(stackFace(3, -0.9, 8, 3)).toBe('front')
    expect(stackFace(4, 0, 8, 3)).toBe('back')
  })
})

describe('stack poses', () => {
  it('rests the front card flat, in front and sharp', () => {
    expect(stackPose(0, 0)).toEqual({ x: 0, y: 0, scale: 1, rotate: 0, blur: 0, opacity: 1, zIndex: 100, place: 0 })
  })

  it('steps cards behind up and aside, smaller, softer and fainter, painting further back lower', () => {
    expect(stackPose(1, 0)).toEqual({ x: 48, y: -36, scale: 0.92, rotate: 0, blur: 2, opacity: 0.8, zIndex: 90, place: 1 })
    expect(stackPose(3.5, 0)).toMatchObject({ x: 168, y: -126, scale: 0.72, blur: 7, zIndex: 65 })
    expect(stackPose(3.5, 0).opacity).toBeCloseTo(0.3, 10)
  })

  it('fades to nothing across the one place past depth', () => {
    expect(stackPose(3, 0).opacity).toBeCloseTo(0.4, 10)
    expect(stackPose(4, 0).opacity).toBe(0)
    expect(stackPose(5, 0).opacity).toBe(0)
  })

  it('sends the card that left out in front, fading within half a place and painting on top', () => {
    expect(stackPose(-0.5, 0)).toMatchObject({ x: -24, y: 18, scale: 1.04, opacity: 0, zIndex: 105 })
    expect(stackPose(-1, 0)).toMatchObject({ x: -48, y: 36, zIndex: 110 })
  })

  it('swipes out with its own throw, rotation and fade, and rests each card at a staggered angle', () => {
    const swipe: StackStyle = { leaveX: 300, swipeSign: -1, leaveRotate: 15, leaveFade: 1, restRotate: 6, shift: 10, rise: 5, shrink: 0.1, blur: 3, fade: 0.25, depth: 2 }
    expect(stackPose(-1, 1, swipe)).toEqual({ x: -300, y: 5, scale: 1.1, rotate: -15, blur: 0, opacity: 0, zIndex: 110, place: -1 })
    expect(stackPose(-0.25, 1, swipe).opacity).toBe(0.75)
    expect(stackPose(1, 1, { restRotate: 6, depth: 2, fade: 0.25 })).toMatchObject({ rotate: 0, opacity: 0.75 })
    expect([0, 1, 2, 3].map(card => stackPose(1, card, { restRotate: 6 }).rotate)).toEqual([-6, 0, 6, -6])
  })

  it('never shrinks a far card below 5%', () => {
    expect(stackPose(30, 0)).toMatchObject({ scale: 0.05, opacity: 0, zIndex: -200 })
  })
})

/** A just-enough CSS value evaluator: var() with fallbacks, calc, mod, min, max, clamp, no units. */
function balanced(source: string, open: number): number {
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '(') depth++
    else if (source[i] === ')' && --depth === 0) return i
  }
  throw new Error('unbalanced')
}

function topLevelSplit(source: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '(') depth++
    else if (source[i] === ')') depth--
    else if (source[i] === separator && depth === 0) { parts.push(source.slice(start, i).trim()); start = i + 1 }
  }
  parts.push(source.slice(start).trim())
  return parts
}

function resolveVars(source: string, vars: Record<string, string>): string {
  const at = source.indexOf('var(')
  if (at < 0) return source
  const close = balanced(source, at + 3)
  const [name, ...fallback] = topLevelSplit(source.slice(at + 4, close), ',')
  const raw = vars[name!] ?? fallback.join(',')
  return resolveVars(`${source.slice(0, at)}(${resolveVars(raw, vars)})${source.slice(close + 1)}`, vars)
}

function evaluate(expression: string, vars: Record<string, string>): number {
  const js = resolveVars(expression, vars).replace(/calc\(/g, '(').replace(/(\d)(px|deg)/g, '$1')
  const mod = (a: number, b: number): number => wrapPlace(a, b)
  const max = Math.max
  const min = Math.min
  const clamp = (low: number, value: number, high: number): number => max(low, min(value, high))
  // eslint-disable-next-line sonarjs/code-eval -- test-only: evaluates arithmetic from this repo's own stylesheet
  return new Function('mod', 'max', 'min', 'clamp', `return (${js})`)(mod, max, min, clamp) as number
}

function stackRule(): Record<string, string> {
  const css = readFileSync(join(process.cwd(), 'src/css/carousel.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const head = "[data-kui-fx~='carousel-stack'] [data-kui-step-offset] {"
  const start = css.indexOf(head) + head.length
  const block = css.slice(start, css.indexOf('\n  }', start))
  const declarations: Record<string, string> = {}
  let depth = 0
  let from = 0
  for (let i = 0; i < block.length; i++) {
    if (block[i] === '(') depth++
    else if (block[i] === ')') depth--
    else if (block[i] === ';' && depth === 0) {
      const text = block.slice(from, i)
      const colon = text.indexOf(':')
      declarations[text.slice(0, colon).trim()] = text.slice(colon + 1).trim().replace(/\s+/g, ' ')
      from = i + 1
    }
  }
  return declarations
}

function topLevelCalls(source: string): [string, string][] {
  const calls: [string, string][] = []
  let at = source.indexOf('(')
  let from = 0
  while (at >= 0) {
    const close = balanced(source, at)
    calls.push([source.slice(from, at).trim(), source.slice(at + 1, close)])
    from = close + 1
    at = source.indexOf('(', from)
  }
  return calls
}

/** Read the pose the stylesheet computes for one card, by evaluating its own declarations. */
function cssPose(vars: Record<string, string>): { place: number; x: number; y: number; scale: number; rotate: number; blur: number; opacity: number; zIndex: number } {
  const rule = stackRule()
  const scoped = { ...vars }
  for (const name of ['--kui-stack-place', '--kui-stack-behind', '--kui-stack-gone', '--kui-stack-card']) {
    scoped[name] = String(evaluate(rule[name]!, scoped))
  }
  const calls = new Map(topLevelCalls(rule.transform!))
  const [x, y] = topLevelSplit(calls.get('translate')!, ',')
  const blur = rule.filter!.slice(rule.filter!.indexOf('(') + 1, -1)
  return {
    place: Number(scoped['--kui-stack-place']),
    x: evaluate(x!, scoped),
    y: evaluate(y!, scoped),
    scale: evaluate(calls.get('scale')!, scoped),
    rotate: evaluate(calls.get('rotate')!, scoped),
    blur: evaluate(blur, scoped),
    opacity: evaluate(rule.opacity!, scoped),
    zIndex: Math.round(evaluate(rule['z-index']!, scoped)),
  }
}

describe('shared stack numbers match the formulas in carousel.css', () => {
  const cases: { name: string; vars: Record<string, string>; style: StackStyle }[] = [
    { name: 'the stylesheet defaults', vars: {}, style: {} },
    {
      name: 'a custom swipe stack',
      vars: {
        '--kui-stack-shift': '10px', '--kui-stack-rise': '5px', '--kui-stack-shrink': '0.1', '--kui-stack-blur': '3px',
        '--kui-stack-fade': '0.25', '--kui-stack-depth': '2', '--kui-stack-leave-x': '300px', '--kui-stack-leave-rotate': '15deg',
        '--kui-stack-leave-fade': '1', '--kui-stack-rest-rotate': '6deg', '--kui-stack-swipe-sign': '-1',
      },
      style: { shift: 10, rise: 5, shrink: 0.1, blur: 3, fade: 0.25, depth: 2, leaveX: 300, leaveRotate: 15, leaveFade: 1, restRotate: 6, swipeSign: -1 },
    },
  ]

  for (const { name, vars, style } of cases) {
    it(`agrees for every offset, drift and deck size with ${name}`, () => {
      const scenarios = [1, 2, 3, 6, 9].flatMap(count =>
        Array.from({ length: 2 * Math.floor(count / 2) + 1 }, (_, i) => i - Math.floor(count / 2)).flatMap(offset =>
          [-0.5, -0.25, 0, 0.25, 0.5].flatMap(drift => [0, 1, 4].map(step => ({ count, offset, drift, step })))))
      for (const { count, offset, drift, step } of scenarios) {
        const expected = cssPose({
          ...vars, '--kui-offset': String(offset), '--kui-item-count': String(count), '--kui-ring-drift': String(drift), '--kui-step': String(step),
        })
        const pose = stackPose(stackPlace(offset, count) - drift, wrapPlace(offset + step, count), style)
        expect(pose.place).toBeCloseTo(expected.place, 9)
        for (const key of ['x', 'y', 'scale', 'rotate', 'blur', 'opacity'] as const) {
          expect(pose[key], `${key} at offset ${offset}, count ${count}, drift ${drift}`).toBeCloseTo(expected[key], 9)
        }
        expect(pose.zIndex).toBe(expected.zIndex)
      }
    })
  }
})
