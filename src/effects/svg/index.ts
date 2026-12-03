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
import { presetFromDescriptor, primitiveFromDescriptor } from '../catalog/descriptor-bindings.js'
import {
  BAR_GROW_DESCRIPTOR,
  LOGO_ASSEMBLE_DESCRIPTOR,
  PATH_DRAW_DESCRIPTOR,
  SHAPE_FILL_DESCRIPTOR,
  SVG_DRAW_PRESET_DESCRIPTORS,
  chartAreaPath,
  chartBars,
  chartLinePath,
  chartPoints,
  parseChartValues,
  parseViewBox,
} from '../../shared/svg/draw.js'
import {
  ALL_TIMING_TOKENS,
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
  ...primitiveFromDescriptor(PATH_DRAW_DESCRIPTOR),
  variantFor: (spec) => spec.name === 'gradient-stroke' ? {} : strokeGeometry,
}

/**
 * A clip-path wipe over a shape that is already painted. An optional stationary outline sits
 * behind it without taking part in the animation.
 */
const SHAPE_FILL_PRIMITIVE: Primitive = {
  ...primitiveFromDescriptor(SHAPE_FILL_DESCRIPTOR),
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
 * the bar grows from its base rather than its centre (see `shared/svg/draw.ts`'s descriptor).
 */
const BAR_GROW_PRIMITIVE: Primitive = primitiveFromDescriptor(BAR_GROW_DESCRIPTOR)

/** A mark assembling part by part — opacity, scale, and a slight turn, meant to be staggered. */
const LOGO_BUILD_PRIMITIVE: Primitive = primitiveFromDescriptor(LOGO_ASSEMBLE_DESCRIPTOR)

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

const CHART_PARTS: Record<string, 'chart-bar' | 'chart-line' | 'chart-area'> = {
  'chart-line-draw': 'chart-line',
  'chart-area-fill': 'chart-area',
  'chart-bar-grow': 'chart-bar',
}

function chartTargets(part: 'chart-bar' | 'chart-line' | 'chart-area'): NonNullable<Preset['generatedTargets']> {
  return {
    selector: `[${ATTR.part}="${part}"]`,
    mount(host, input, warn) {
      const namespace = 'http://www.w3.org/2000/svg'
      const box = parseViewBox(host.getAttribute('viewBox') ?? '')
      if (!box || host.namespaceURI !== namespace || host.localName !== 'svg') {
        warn(`${part} values: requires an SVG with a valid viewBox`)
        return []
      }
      const values = parseChartValues(input)
      if (!values) {
        warn(`${part} values: expected a quoted CSV of finite, nonnegative numbers`)
        return []
      }

      const points = chartPoints(box, values)
      const doc = host.ownerDocument
      let marks: SVGElement[]
      if (part === 'chart-bar') {
        marks = chartBars(box, points).map((bar) => {
          const rect = doc.createElementNS(namespace, 'rect')
          rect.setAttribute('x', String(bar.x))
          rect.setAttribute('y', String(bar.y))
          rect.setAttribute('width', String(bar.width))
          rect.setAttribute('height', String(bar.height))
          rect.setAttribute('rx', '1')
          return rect
        })
      } else {
        const path = doc.createElementNS(namespace, 'path')
        if (part === 'chart-line') path.setAttribute('pathLength', '100')
        path.setAttribute('d', part === 'chart-line' ? chartLinePath(points) : chartAreaPath(box, points))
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

  // Draws, fills, charts and the logo build: descriptors in `shared/svg/draw.ts`. Only the chart
  // mounting, which builds SVG elements, is attached here.
  ...SVG_DRAW_PRESET_DESCRIPTORS.map((descriptor): Preset => {
    const preset = presetFromDescriptor(descriptor)
    const part = CHART_PARTS[descriptor.name]
    return part ? { ...preset, generatedTargets: chartTargets(part) } : preset
  }),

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
