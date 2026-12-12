// @vitest-environment node
//
// Static checks of `src/css/carousel.css` against the registry. Node environment for the same reason
// as `catalog-docs.test.ts`: under jsdom `import.meta.url` is an http: URL and `fileURLToPath` throws.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SPATIAL_STACK_PRIMITIVE } from '../src/effects/carousel/stack.js'
import { catalogRegistry } from './support/registry.js'
import { stripComments } from './support/css-scan.js'

/**
 * The carousel stylesheet keys every rule on preset *names*, and a name the stylesheet forgot is the
 * quietest failure this family has: the runtime publishes every number, the slots are marked, and
 * nothing moves, because no rule matches. So the name lists are derived from the registry here —
 * every preset of either deck primitive, not a remembered four or five — and each must reach the
 * host rule and the pre-runtime rule.
 *
 * The stack's parameter defaults are also its stylesheet's `var()` fallbacks (design.md §7: an unset
 * parameter is never written inline, so the fallback *is* the default). Two copies of one number are
 * pinned to each other rather than trusted to be edited together.
 */

const css = readFileSync(fileURLToPath(new URL('../src/css/carousel.css', import.meta.url)), 'utf8')
const registry = catalogRegistry()

describe('row structure and runtime ownership', () => {
  const rules = [...stripComments(css).matchAll(/(?<=[{}])([^{}]*)\{([^{}]*)\}/g)]
    .map((match) => ({ selectors: match[1]!, body: match[2]! }))

  it('keeps raw row selectors scrollable and free of motion, including non-slide children', () => {
    const raw = rules.filter(rule => rule.selectors.includes("[data-kui~='carousel-loop']"))
    expect(raw.length).toBeGreaterThan(0)
    for (const rule of raw) expect(rule.body).not.toMatch(/(?:transform|transition|--kui-ring-drift)\s*:/)
    expect(raw.some(rule => rule.body.includes('overflow-x: auto'))).toBe(true)
  })

  it('clips looping overflow without scrolling, and moves only direct slides and inert copies', () => {
    const runtime = rules.filter(rule => rule.selectors.includes("[data-kui-fx~='carousel-loop']"))
    expect(runtime.some(rule => rule.body.includes('overflow: clip'))).toBe(true)
    const motion = runtime.filter(rule => /transform\s*:/.test(rule.body))
    expect(motion.map(rule => rule.selectors.trim())).toEqual([
      "[data-kui-fx~='carousel-loop'] > :is([data-kui-step-offset], [data-kui-row-copy])",
      "[data-kui-fx~='carousel-loop'][data-kui-row-shape='panels'] > :is([data-kui-step-offset], [data-kui-ring-copy])",
    ])
    expect(motion[0]!.body).toContain('transform: translateX(')
    expect(motion[1]!.body).toContain('transform: none')
    expect(runtime.some(rule => rule.selectors.includes("[data-kui-ring-wrap='true']") && rule.body.includes('transition: none'))).toBe(true)
    const base = readFileSync(fileURLToPath(new URL('../src/css/base.css', import.meta.url)), 'utf8')
    expect(base).toContain("[data-kui-rm][data-kui-fx~='carousel-loop'] [data-kui-step-offset]")
    expect(base).toContain("[data-kui-rm][data-kui-fx~='carousel-loop'] [data-kui-row-copy],")
    expect(base).toContain("[data-kui-rm][data-kui-ring-shape='helix'] [data-kui-step-offset] > *,")
  })
})

const deckNames = (primitive: string): string[] =>
  registry.names().filter((name) => registry.resolve(name)?.primitive.id === primitive)

describe('carousel.css reaches every deck preset the registry has', () => {
  const ring = deckNames('spatial-ring')
  const stack = deckNames('spatial-stack')

  it('finds the names, so this cannot pass over an empty list', () => {
    expect(ring).toEqual(expect.arrayContaining(['carousel-3d', 'carousel-orbit']))
    expect(stack).toEqual(['carousel-stack'])
  })

  it.each([...ring, ...stack])('styles the %s host once the runtime has stamped it', (name) => {
    expect(css).toContain(`[data-kui-fx~='${name}']`)
  })

  it.each([...ring, ...stack])('stacks %s in one cell before the runtime arrives', (name) => {
    expect(css).toContain(`[data-kui~='${name}'] > *`)
  })

  it.each(ring)('places the %s slots with the ring rule', (name) => {
    expect(css).toContain(`[data-kui-fx~='${name}'] [data-kui-step-offset]`)
  })
})

describe('the stack’s stylesheet fallbacks are its parameter defaults', () => {
  const declared = Object.values(SPATIAL_STACK_PRIMITIVE.parameters).filter((spec) =>
    spec.cssProperty?.startsWith('--kui-stack-') && !spec.cssProperty.includes('leave') && spec.type !== 'keyword',
  )

  it('has the six existing geometry parameters and optional resting rotation to check', () => {
    expect(declared).toHaveLength(7)
  })

  it.each(declared.map((spec) => [spec.cssProperty!, spec.default]))('%s falls back to %s', (property, fallback) => {
    const uses = [...css.matchAll(new RegExp(`var\\(${property}, ([^)]+)\\)`, 'g'))].map((match) => match[1])
    expect(uses.length, `${property} is never read`).toBeGreaterThan(0)
    expect(new Set(uses)).toEqual(new Set([fallback]))
  })

  it('keeps swipe defaults in the opt-in selector and leaves legacy fallbacks intact', () => {
    const swipe = /\[data-kui-stack-leave='swipe'\]\s*\{([^}]+)\}/.exec(css)![1]!
    for (const name of ['leave-x', 'leave-rotate', 'leave-fade']) {
      const spec = SPATIAL_STACK_PRIMITIVE.parameters[name]!
      expect(swipe).toContain(`${spec.cssProperty}: ${spec.default};`)
    }
    expect(css).toContain('var(--kui-stack-leave-fade, 2)')
    expect(css).toContain('var(--kui-stack-leave-rotate, 0deg)')
    expect(SPATIAL_STACK_PRIMITIVE.parameters.leave!.default).toBe('depth')
  })

  it('sets only the five recession defaults on marked flat stacks', () => {
    const flat = /\[data-kui-fx~='carousel-stack'\]\[data-kui-stack-pile='flat'\]\s*\{([^}]+)\}/.exec(css)![1]!
    expect(flat.trim().split('\n').map((line) => line.trim())).toEqual([
      '--kui-stack-shift: 0px;',
      '--kui-stack-rise: 0px;',
      '--kui-stack-shrink: 0;',
      '--kui-stack-blur: 0px;',
      '--kui-stack-fade: 0;',
    ])
  })
})

describe('the rules that suspend the transition', () => {
  it('come last, so they win over every shape’s slot rule at equal specificity', () => {
    const suspend = css.lastIndexOf("[data-kui-ring-dragging='true'] [data-kui-step-offset]")
    const lastSlotRule = Math.max(
      css.lastIndexOf("[data-kui-fx~='carousel-stack'] [data-kui-step-offset] {"),
      css.lastIndexOf("[data-kui-ring-plane='screen'] [data-kui-step-offset] {"),
      css.lastIndexOf("[data-kui-fx~='carousel-3d-inside'] [data-kui-step-offset] {"),
    )
    expect(suspend).toBeGreaterThan(lastSlotRule)
    const block = css.slice(suspend, css.indexOf('}', suspend))
    expect(block).toContain("[data-kui-ring-spinning='true'] [data-kui-step-offset]")
    expect(block).toContain("[data-kui-step-offset][data-kui-ring-wrap='true']")
    // A row's copy is recycled too, and has no step offset: without this it flies across the row.
    expect(block).toContain("[data-kui-row-copy][data-kui-ring-wrap='true']")
    expect(block).toContain('transition: none')
  })

  it('transitions the stack’s visibility, so a card hidden by a step fades before it goes', () => {
    expect(css).toMatch(/transition-property: transform, opacity, filter, z-index, visibility;/)
  })
})

describe('a depth ring’s radius is capped by its fit to the page', () => {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const block = (selector: string): string => {
    const start = bare.indexOf(selector)
    expect(start).toBeGreaterThanOrEqual(0)
    return bare.slice(start, bare.indexOf('}', start))
  }

  it('resets the fit on every ring host, so a nested ring never inherits an outer ring’s cap', () => {
    const host = block("[data-kui-fx~='carousel-3d'],")
    for (const name of deckNames('spatial-ring')) expect(host).toContain(`[data-kui-fx~='${name}']`)
    expect(host).toContain('--kui-ring-fit: initial;')
    // The fit replaced a size container; no host may become one again (it resized content-sized hosts).
    expect(host).not.toContain('container-type')
  })

  it('takes the smaller of the wanted radius and the fit, and the wanted one when there is no fit', () => {
    const slot = block("[data-kui-fx~='carousel-3d'] [data-kui-step-offset],")
    expect(slot).toMatch(/--kui-ring-wanted: var\(\s*--kui-radius,/)
    expect(slot).toContain('--kui-ring-radius: min(var(--kui-ring-wanted), var(--kui-ring-fit, var(--kui-ring-wanted)));')
  })
})

it('counter-rotates bare depth-camera images without changing wrapped or screen cards', () => {
  const rules = [...stripComments(css).matchAll(/(?<=[{}])([^{}]*)\{([^{}]*)\}/g)]
  const rule = (selector: string): string => rules.find(match => match[1]!.includes(selector))?.[2] ?? ''
  const inverse = 'rotateY(calc(-1 * var(--kui-ring-angle))) rotateX(calc(-1 * var(--kui-ring-tilt)))'
  const camera = "[data-kui-ring-facing='camera']:not([data-kui-ring-plane='screen'])"
  expect(rule(`${camera} img[data-kui-step-offset]`)).toContain(`--kui-ring-billboard: ${inverse}`)
  expect(rule("[data-kui-fx~='carousel-3d'] [data-kui-step-offset],")).toContain('translateZ(var(--kui-ring-radius)) var(--kui-ring-billboard,)')
  expect(rule(`${camera}\n    [data-kui-step-offset] > *`)).toContain(`transform: ${inverse}`)
  const screen = rule("[data-kui-ring-plane='screen'][data-kui-ring-facing='camera'] [data-kui-step-offset]")
  expect(screen).toContain('rotate(calc(-1 * var(--kui-ring-angle)))')
  expect(screen).not.toContain('--kui-ring-billboard')
})

it('screen ring faces inward', () => {
  const inward = /\[data-kui-ring-plane='screen'\]\[data-kui-ring-facing='inward'\] \[data-kui-step-offset\]\s*\{([^}]+)\}/
  expect(inward.exec(css)?.[1]).toContain(
    'transform: rotate(var(--kui-ring-angle)) translateY(calc(-1 * var(--kui-ring-radius))) rotate(180deg);',
  )
})

describe('helix paint safety', () => {
  const bare = stripComments(css)
  it('keeps radial far backs visible and fades the parity-adjusted open ends', () => {
    const selector = "[data-kui-ring-shape='helix'] [data-kui-step-offset] {"
    const start = bare.indexOf(selector)
    expect(start).toBeGreaterThan(0)
    const body = bare.slice(start, bare.indexOf('}', start))
    expect(body).toContain('backface-visibility: visible')
    expect(body).toContain('var(--kui-helix-centre, 0)')
    expect(body).toContain('opacity: var(--kui-helix-fade)')
    expect(body).toContain('/ 2 - 0.5 - max(')
    expect(bare).not.toContain('abs(')
  })

  it('keeps the camera-facing slot opaque so the child counter-rotation is not flattened', () => {
    const selector = "[data-kui-ring-shape='helix'][data-kui-ring-facing='camera'] [data-kui-step-offset]:has(> *)"
    const start = bare.indexOf(selector)
    expect(start).toBeGreaterThan(0)
    expect(bare.slice(start, bare.indexOf('}', start))).toContain('opacity: 1')
  })
})

it('keeps line yaw constant and fades using the measured row coordinate', () => {
  expect(css).toContain('rotateY(var(--kui-line-yaw, -25deg))')
  expect(css).toContain('--kui-line-place: calc(var(--kui-row-centre)')
  expect(css).toContain('min(var(--kui-line-high) - var(--kui-line-place), var(--kui-line-place) - var(--kui-line-low))')
  expect(css).toContain('opacity: clamp(0, tan(atan2(var(--kui-line-room), var(--kui-line-fade))), 1)')
  expect(css).toContain('calc(-1 * var(--kui-line-place) * var(--kui-line-depth-ratio))')
})

it('gives the column the line function list, so a switch interpolates, and lets a commit or a drag end the flight', () => {
  const functions = (selector: string): string[] => {
    const start = css.indexOf(selector)
    expect(start).toBeGreaterThan(-1)
    const body = css.slice(css.indexOf('transform:', start), css.indexOf('}', start))
    return [...body.matchAll(/\b(translate3d|rotateY|scale)\(/g)].map(match => match[1]!)
  }
  const list = ['translate3d', 'rotateY', 'scale']
  expect(functions("[data-kui-row-shape='line'] > :is([data-kui-step-offset], [data-kui-row-copy]) {\n    --kui-line-place")).toEqual(list)
  expect(functions("[data-kui-row-arrangement='column'] > [data-kui-step-offset] {")).toEqual(list)
  expect(css).toContain("[data-kui-row-flight='true']:not([data-kui-ring-wrap='true'], [data-kui-ring-dragging='true'])")
})

describe('the sphere angle is the one animated value', () => {
  const bare = stripComments(css)
  const body = (selector: string): string => {
    const start = bare.indexOf(selector)
    expect(start, selector).toBeGreaterThanOrEqual(0)
    return bare.slice(start, bare.indexOf('}', start))
  }

  it('registers the sphere angle so it can interpolate', () => {
    // Unregistered, the angle recomputes in one frame and the billboard and blur snap to the
    // destination while the card is still travelling.
    const property = /@property --kui-sphere-angle\s*\{([^}]*)\}/.exec(bare)?.[1] ?? ''
    expect(property).toContain('syntax: "<angle>";')
    expect(property).toContain('inherits: true;')
    expect(property).toContain('initial-value: 0deg;')
  })

  it('sets it from the ring angle and transitions it rather than the transform', () => {
    const slot = body("[data-kui-ring-shape='sphere'] [data-kui-step-offset] {")
    expect(slot).toContain('--kui-sphere-angle: var(--kui-ring-angle);')
    expect(slot).toContain('transition-property: --kui-sphere-angle;')
    expect(slot).toContain('rotateY(var(--kui-sphere-angle))')
  })

  it('drives the sphere billboard and depth blur from it', () => {
    // The billboard sits on the slot, not the artwork: a grouped (filtered) child used to
    // flatten the 3D transform it carried, which collapsed the sphere's depth order.
    const slot = body(
      "[data-kui-ring-shape='sphere'][data-kui-ring-facing='camera']:not([data-kui-ring-plane='screen']) [data-kui-step-offset] {",
    )
    expect(slot).toContain('rotateY(calc(-1 * var(--kui-sphere-angle)))')
    // The slot is one plane: with the billboard on it and flat children, a preserve-3d slot would
    // only nest a 3D context that stops Chromium depth-sorting it against its siblings.
    expect(slot).toContain('transform-style: flat')
    const billboard = body(
      "[data-kui-ring-shape='sphere'][data-kui-ring-facing='camera']:not([data-kui-ring-plane='screen']) [data-kui-step-offset] > * {",
    )
    expect(billboard).toContain('transform: none')
    const artwork = body(
      "[data-kui-ring-shape='sphere'][data-kui-ring-depth-blur='true'] [data-kui-step-offset] > [data-kui-sphere-artwork] {",
    )
    expect(artwork).toContain('cos(var(--kui-sphere-angle))')
    expect(artwork).not.toContain('var(--kui-ring-angle)')
  })
})
