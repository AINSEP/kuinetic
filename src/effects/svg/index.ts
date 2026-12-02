import type { PrepareContext } from '../../core/effect-context.js'
import { resolveActivationSpec } from '../../core/activation.js'
import { ATTR } from '../../core/attrs.js'
import { createJsInstance, deferredInstance } from '../../core/instances.js'
import { effectDurationMs } from '../../core/js-params.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import { createMorph } from '../../core/path-morph.js'
import type { Registry } from '../../core/registry.js'
import { attributeChannel, CHANNEL, inertInstance, SUBTREE_CHANNEL } from '../../core/types.js'
import type { Cleanup, EffectParams, Preset, Primitive } from '../../core/types.js'
import { resolveEasing } from '../catalog/numbers-shared.js'
import {
  ALL_TIMING_TOKENS,
  cssPrimitive,
  stylesheetTimingPrepare,
  strokeGeometry,
  TRIGGER_DELAY_PARAM,
} from '../shared.js'
import { withIconParts } from './icon-parts.js'
import { prepareMorphLoop, resolveMorphDestination } from './morph-loop.js'
import { TEXT_PATH_PRIMITIVE } from './text-path.js'

function bindMorphInputs(el: Element, drive: (target: number) => void): Cleanup {
  const controller = new AbortController()
  const options = { passive: true, signal: controller.signal }
  const isTouch = (event: Event): boolean => 'pointerType' in event && event.pointerType === 'touch'
  let tapped = false
  const setTapped = (value: boolean): void => {
    tapped = value
    drive(tapped ? 1 : 0)
  }

  el.addEventListener('pointerenter', (event) => {
    if (!isTouch(event)) drive(1)
  }, options)
  el.addEventListener('pointerleave', (event) => {
    if (!isTouch(event)) setTapped(false)
  }, options)
  el.addEventListener('focusin', () => drive(1), options)
  el.addEventListener('focusout', () => setTapped(false), options)
  el.addEventListener('click', (event) => {
    if (isTouch(event)) setTapped(!tapped)
  }, options)

  // An explicit hover or focus gate opens on the event that installed these listeners.
  if (el.matches(':hover, :focus-within')) drive(1)
  return () => controller.abort()
}

/**
 * Morph a `<path>` between two shapes on hover, focus, or touch tap.
 *
 * @complexity O(s) per frame in segment count; O(s) space. Parsing happens once in `prepare`.
 * @overallScore 100
 */
function prepareMorph(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup | undefined {
  const path = el as SVGPathElement
  const startPath = params.text('from') || path.getAttribute('d') || ''
  const destination = resolveMorphDestination(path, params.text('to').trim(), ctx.warn)
  if (destination === undefined) return
  const { morph, reason } = createMorph(startPath, destination)

  if (!morph) {
    // Fail loudly at setup rather than producing a subtly wrong shape at runtime.
    ctx.warn(`cannot morph: ${reason}`)
    return
  }

  const duration = effectDurationMs(params, 300)
  // `params.timing.easing` is the positional spelling, `params.text('ease')` the `ease:` one; the
  // schema's own default is `linear`, which is the curve this morph has always run on, so
  // declaring the parameter cannot move an existing page. `resolveEasing` warns once for a value
  // with no JS equivalent (`steps()`, `spring`) rather than dropping it silently.
  const ease = resolveEasing(params.timing.easing ?? params.text('ease', 'linear'), ctx.warn)
  // The morph's start moment is the pointer arriving (or focus landing), so a delay is measured
  // from there. Deliberately one-directional: `drive(1)` waits, `drive(0)` — the leave — does not,
  // matching the hover family's `transition-delay`-on-the-state-rule rule in interaction.css. A
  // symmetric delay would leave the shape morphed for 200ms after the pointer had gone.
  const delay = params.timing.delayMs ?? params.ms('delay', 0)
  let frame = 0
  let cancelled = false

  const drive = (target: number): void => {
    cancelAnimationFrame(frame)
    const startedAt = performance.now()
    const startValue = current
    const wait = target === 1 ? delay : 0
    const step = (now: number): void => {
      if (cancelled) return
      const elapsed = now - startedAt - wait
      // Still inside the delay: hold the from-frame rather than painting anything, the same thing
      // `animation-fill-mode: both` does for a delayed CSS effect's first frame.
      if (elapsed < 0) {
        frame = requestAnimationFrame(step)
        return
      }
      const t = duration > 0 ? Math.min(1, elapsed / duration) : 1
      current = startValue + (target - startValue) * ease(t)
      path.setAttribute('d', morph.at(current))
      if (t < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }

  let current = 0
  const unbind = bindMorphInputs(el, drive)

  return () => {
    cancelled = true
    cancelAnimationFrame(frame)
    unbind()
    path.setAttribute('d', startPath)
  }
}

/**
 * A stroke draw: `stroke-dashoffset` from the shape's own length down to zero.
 *
 * `length:` and `--kui-path-length` let authors keep their own dash units.
 */
const PATH_DRAW_PRIMITIVE: Primitive = {
  ...cssPrimitive('path-draw', [CHANNEL.stroke], {
    parameters: {
      length: { type: 'number', default: '100', cssProperty: '--kui-path-length', finite: true },
    },
  }),
  variantFor: (spec) => spec.name === 'gradient-stroke' ? {} : strokeGeometry,
}

/**
 * A clip-path wipe over a shape that is already painted. An optional stationary outline sits
 * behind it without taking part in the animation.
 */
const SHAPE_FILL_PRIMITIVE: Primitive = {
  ...cssPrimitive('shape-fill', [CHANNEL.clip], {
    parameters: { outline: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '' } },
  }),
  variantFor: spec => spec.params.outline === 'true' ? {
    prepare(el, _params, ctx) {
      const namespace = 'http://www.w3.org/2000/svg'
      if (el.namespaceURI !== namespace || el.localName !== 'path') {
        return { ...inertInstance(), setupOnly: true }
      }
      const outline = ctx.doc.createElementNS(namespace, 'path')
      for (const name of ['d', 'transform']) {
        const value = el.getAttribute(name)
        if (value !== null) outline.setAttribute(name, value)
      }
      outline.setAttribute('aria-hidden', 'true')
      outline.setAttribute('data-kui-part', 'outline')
      el.before(outline)
      return { ...inertInstance(() => outline.remove()), setupOnly: true }
    },
  } : {},
}

/**
 * A bar scaling up off its baseline. Separate from `shape-fill` so the two can compose.
 *
 * `from` gives `chart-bar-grow` a real knob on its start scale — it had none before. `--kui-bar-from`
 * is also what the `[data-kui-fx~='chart-bar-grow'][data-kui-state='ready']` gate in svg.css
 * neutralizes; see that rule's comment for the on:enter fix this parameter doubles as.
 *
 * `'transform-origin'` alongside `scale`: the same rule pins `transform-origin: bottom center` so
 * the bar grows from its base rather than its centre — undeclared until `channel-properties.ts`
 * gained an entry for it, which made the write structurally invisible to the static-rule check the
 * same way `background`-shorthand writers were before that channel existed.
 */
const BAR_GROW_PRIMITIVE: Primitive = cssPrimitive('bar-grow', [CHANNEL.scale, 'transform-origin'], {
  parameters: { from: { type: 'number', default: '0', cssProperty: '--kui-bar-from' } },
})

/** A mark assembling part by part — opacity, scale, and a slight turn, meant to be staggered. */
const LOGO_BUILD_PRIMITIVE: Primitive = cssPrimitive('logo-assemble', [
  CHANNEL.opacity,
  CHANNEL.scale,
  CHANNEL.rotate,
])

/**
 * The icon toggles (`hamburger-to-x`, `play-to-pause`, `plus-to-minus`).
 *
 * These are state, not a one-shot animation, and a keyframe cannot express state that has to
 * travel back again. Like the native-state group in `forms.css`, the whole effect is a CSS
 * transition in `svg.css` keyed off `aria-expanded` / `aria-pressed`. Authors can drive that
 * state themselves or opt a native button into click handling with `toggle:click`.
 *
 * The positional spelling of the timing parameters has no route to CSS of its
 * own: `declarations.ts`'s `pushTrack` turns `spec.duration`/`.delay`/`.easing` into declarations for
 * `css-keyframes` primitives only, so `hamburger-to-x 400ms` reached nothing while
 * `hamburger-to-x duration:400ms` worked. `stylesheetTimingPrepare` mirrors the one onto the
 * other's properties; see `effects/shared.ts`.
 *
 * `reducedMotion: 'disable'` for the same reason forms' native-state family uses it: the motion
 * lands on descendants, not on the element carrying the marker, so `base.css`'s policy layer
 * handles it through the `transition-duration` entries scoped to these names rather than the
 * `animation-*` ones.
 */
const ICON_TOGGLE_PRIMITIVE: Primitive = {
  id: 'icon-toggle',
  renderer: 'javascript',
  // The subtree too: `icon-parts.ts` generates or stamps the host's bars, so a deck or widget
  // beside it would have its children moved.
  channels: [
    CHANNEL.translate,
    CHANNEL.rotate,
    CHANNEL.scale,
    CHANNEL.opacity,
    CHANNEL.clip,
    SUBTREE_CHANNEL,
  ],
  parameters: {
    parts: { type: 'keyword', default: 'bars', keywords: ['bars', 'dots'], cssProperty: '--kui-icon-parts' },
    toggle: { type: 'keyword', default: 'none', keywords: ['none', 'click'], cssProperty: '' },
    duration: { type: 'time', default: '260ms', cssProperty: '--kui-duration' },
    // The state flip is the start moment: `aria-expanded` goes true and the bars begin to move.
    // svg.css spends this as a `transition-delay` on the *expanded* rules only, so it delays
    // opening and never closing — see that file's comment, and `interaction.css`'s for why.
    ...TRIGGER_DELAY_PARAM,
    ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  },
  supportedTimelines: ['time'],
  supportedActivations: ['load'],
  defaultActivation: 'load',
  perfClass: 'compositor',
  reducedMotion: 'disable',
  prepare: withIconParts(
    stylesheetTimingPrepare('icon-toggle', {
      honours: ALL_TIMING_TOKENS,
      because: 'svg.css pins that value on this effect',
    }),
  ),
}

export const SVG_PRIMITIVES: Primitive[] = [
  TEXT_PATH_PRIMITIVE,
  {
    id: 'path-morph',
    renderer: 'javascript',
    // `d` is its own channel: nothing else in the catalog writes path geometry, so a morph can
    // safely compose with a fade or a rotation on the same element.
    channels: ['path', attributeChannel('tabindex')],
    parameters: {
      from: { type: 'text', default: '', cssProperty: '--kui-path-from' },
      to: { type: 'text', default: '', cssProperty: '--kui-path-to' },
      loop: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-path-loop' },
      colors: { type: 'text', default: '', cssProperty: '--kui-path-colors' },
      duration: { type: 'time', default: '300ms', cssProperty: '--kui-duration' },
      // Both new, both no-ops at their defaults. The morph drives its own frames, so unlike the
      // stylesheet-backed members of this file it honours them in JS — see `prepareMorph`.
      // `linear`, not the catalog's usual `ease-out`: that is the curve this effect has always
      // interpolated on, and adding a knob must not move a page that never asked for one.
      ...TRIGGER_DELAY_PARAM,
      ease: { type: 'easing', default: 'linear', cssProperty: '--kui-ease' },
    },
    supportedTimelines: ['time'],
    supportedActivations: ['hover', 'focus', 'manual', 'load'],
    defaultActivation: 'load',
    perfClass: 'paint',
    reducedMotion: 'disable',
    // No `withTimingContract` wrapper: this primitive honours all three tokens, so there is
    // nothing for one to warn about.
    prepare(el, params, ctx) {
      if (params.is('loop')) return deferredInstance(() => prepareMorphLoop(el, params, ctx))
      const attrs = createAttributeLedger(el)
      const { start, end } = resolveActivationSpec(ctx.activation ?? 'load')
      const focusable = [start, end].some((trigger) => trigger?.kind === 'events' &&
        trigger.types.some((type) => /^(?:focus(?:in|out)?|blur|(?:mouse|pointer)(?:enter|leave|over|out))$/.test(type)))
      const makeFocusable = (): void => {
        if (!focusable || ctx.reducedMotion || el.localName !== 'path' || el.hasAttribute('tabindex')) return
        attrs.set('tabindex', '0')
      }
      // The path must be focusable before an explicit focus gate can open.
      makeFocusable()
      let cleanup: Cleanup | undefined
      const disarm = (): void => {
        cleanup?.()
        cleanup = undefined
      }
      return createJsInstance({
        // Subsequent gates leave the listeners and any in-flight interpolation in place.
        activate() {
          if (cleanup) return
          makeFocusable()
          cleanup = prepareMorph(el, params, ctx)
          if (!cleanup) attrs.restore()
        },
        cancel: disarm,
        destroy() {
          disarm()
          attrs.restore()
        },
      })
    },
    variantFor: (spec) => spec.params.loop === 'true' && spec.params.colors
      ? { channels: [CHANNEL.stroke] }
      : {},
  },
  PATH_DRAW_PRIMITIVE,
  SHAPE_FILL_PRIMITIVE,
  BAR_GROW_PRIMITIVE,
  LOGO_BUILD_PRIMITIVE,
  ICON_TOGGLE_PRIMITIVE,
]

function chartTargets(part: 'chart-bar' | 'chart-line' | 'chart-area'): NonNullable<Preset['generatedTargets']> {
  return {
    selector: `[${ATTR.part}="${part}"]`,
    mount(host, input, warn) {
      const namespace = 'http://www.w3.org/2000/svg'
      const number = (value: string): number => {
        const token = value.trim()
        return token && !/[^0-9eE.+-]/.test(token) ? Number(token) : NaN
      }
      const box = (host.getAttribute('viewBox') ?? '').split(',').flatMap((part) => part.trim().split(/\s+/)).map(number)
      const [left, top, width, height] = box as [number, number, number, number]
      const baseline = top + height
      const validBox = [
        host.namespaceURI === namespace, host.localName === 'svg', box.length === 4,
        width > 0, height > 0, [...box, left + width, baseline].every(Number.isFinite),
      ].every(Boolean)
      if (!validBox) {
        warn(`${part} values: requires an SVG with a valid viewBox`)
        return []
      }
      const values = input.split(',').map(number)
      if (!values.every((value) => Number.isFinite(value) && value >= 0)) {
        warn(`${part} values: expected a quoted CSV of finite, nonnegative numbers`)
        return []
      }

      const max = values.reduce((largest, value) => Math.max(largest, value), 0)
      const slot = width / values.length
      const barWidth = slot * 0.7
      const points = values.map((value, i) => {
        const h = max === 0 ? 0 : Number(((value / max) * (height * 0.9)).toPrecision(15))
        return { x: left + (i + 0.5) * slot, y: baseline - h, h }
      })
      const doc = host.ownerDocument
      let marks: SVGElement[]
      if (part === 'chart-bar') {
        marks = points.map(({ x, y, h }) => {
          const rect = doc.createElementNS(namespace, 'rect')
          rect.setAttribute('x', String(x - barWidth / 2))
          rect.setAttribute('y', String(y))
          rect.setAttribute('width', String(barWidth))
          rect.setAttribute('height', String(h))
          rect.setAttribute('rx', '1')
          return rect
        })
      } else {
        const path = doc.createElementNS(namespace, 'path')
        let d = points.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ')
        if (part === 'chart-line') path.setAttribute('pathLength', '100')
        else d += ` L${points.at(-1)!.x},${baseline} L${points[0]!.x},${baseline} Z`
        path.setAttribute('d', d)
        marks = [path]
      }
      marks.forEach((mark) => mark.setAttribute(ATTR.part, part))
      host.append(...marks)
      return marks
    },
  }
}

export const SVG_PRESETS: Preset[] = [
  { name: 'text-path', primitive: 'text-path' },
  { name: 'icon-morph', primitive: 'path-morph' },
  { name: 'blob-morph', primitive: 'path-morph', params: { duration: '800ms' } },

  // Stroke draws. One keyframe block each rather than one shared block, matching the
  // progress-ring/gauge-sweep/donut-sweep/sparkline-draw group in numbers.ts: identical bodies
  // today, but each name is free to diverge and a consumer can restyle one without the others.
  { name: 'draw-stroke', primitive: 'path-draw', keyframes: 'kui-draw-stroke', params: { duration: '800ms', ease: 'ease-in-out' }, cloak: true },
  { name: 'draw-signature', primitive: 'path-draw', keyframes: 'kui-draw-signature', params: { duration: '1600ms', ease: 'ease-in-out' }, cloak: true },
  { name: 'draw-underline', primitive: 'path-draw', keyframes: 'kui-draw-underline', params: { duration: '420ms' }, cloak: true },
  { name: 'checkmark-draw', primitive: 'path-draw', keyframes: 'kui-checkmark-draw', params: { duration: '320ms' }, cloak: true },
  { name: 'cross-draw', primitive: 'path-draw', keyframes: 'kui-cross-draw', params: { duration: '260ms' }, cloak: true },
  { name: 'chart-line-draw', primitive: 'path-draw', keyframes: 'kui-chart-line-draw', params: { duration: '1200ms', ease: 'ease-in-out' }, cloak: true, generatedTargets: chartTargets('chart-line') },
  { name: 'gradient-stroke', phase: 'idle', primitive: 'path-draw', keyframes: 'kui-gradient-stroke', params: { duration: '2400ms', ease: 'ease-in-out' } },

  // Fills.
  { name: 'heart-fill', primitive: 'shape-fill', keyframes: 'kui-heart-fill', params: { duration: '420ms' }, cloak: true },
  { name: 'bookmark-fill', primitive: 'shape-fill', keyframes: 'kui-bookmark-fill', params: { duration: '360ms' }, cloak: true },
  { name: 'chart-area-fill', primitive: 'shape-fill', keyframes: 'kui-chart-area-fill', params: { duration: '900ms' }, cloak: true, generatedTargets: chartTargets('chart-area') },
  // `cloak: true`: `kui-chart-bar-grow`'s `from { scale: 1 0 }` (svg.css) is a zero-height box
  // while paused, not just an invisible one — so it occupies no space in layout for the whole
  // wait. Same defect `fold-panel` has, and the same fix shape: see svg.css's
  // `[data-kui-fx~='chart-bar-grow'][data-kui-state='ready']` rule.
  {
    name: 'chart-bar-grow',
    primitive: 'bar-grow',
    keyframes: 'kui-chart-bar-grow',
    params: { duration: '700ms', ease: 'back-out' },
    cloak: true,
    generatedTargets: chartTargets('chart-bar'),
  },

  { name: 'logo-build', primitive: 'logo-assemble', keyframes: 'kui-logo-build', params: { duration: '520ms', ease: 'back-out' }, cloak: true },

  // Icon toggles — no `keyframes`, because their motion is a CSS transition in svg.css keyed off
  // aria state, not a compiled animation. Same shape as forms.ts's native-state presets.
  // `requiresOwnSubtree: true` on all three: each moves its own authored or generated bars.
  { name: 'hamburger-to-x', phase: 'state', primitive: 'icon-toggle', requiresOwnSubtree: true },
  { name: 'play-to-pause', phase: 'state', primitive: 'icon-toggle', requiresOwnSubtree: true },
  // Only `plus-to-minus` transitions on the shared `icon-toggle` primitive's host box — the other
  // two only move their `.kui-bar` children, a different box `transitions` deliberately does not
  // describe (see `Preset.transitions`'s own doc comment). Transcribed from svg.css's
  // `[data-kui-fx~='plus-to-minus'] { transition: rotate ... }`; no literal timing, because
  // `icon-toggle` already has a generated `--kui-icon-toggle-duration`/`-ease` pair the way the
  // hover family's five do. Still `requiresOwnSubtree`, for the same `.kui-bar` reason as its two
  // siblings above, on top of the host-box rotation `transitions` already describes.
  {
    name: 'plus-to-minus',
    primitive: 'icon-toggle',
    transitions: [{ property: 'rotate' }],
    requiresOwnSubtree: true,
  },
]

/**
 * Register the SVG morph catalog.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in the number of primitives and presets.
 * @overallScore 100
 */
export function registerSvg(registry: Registry): Registry {
  return registry.registerPrimitives(SVG_PRIMITIVES).registerPresets(SVG_PRESETS)
}
