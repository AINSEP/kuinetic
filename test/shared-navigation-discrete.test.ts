import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DISCRETE_PRESETS, DISCRETE_PRIMITIVES } from '../src/effects/catalog/discrete.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import { NAV_CSS_PRESETS, NAV_CSS_PRIMITIVES, NAV_JS_PRESETS, NAVIGATION_PRESETS } from '../src/effects/navigation/index.js'
import {
  DISCRETE_PRESET_DESCRIPTORS,
  DISCRETE_PRIMITIVE_DESCRIPTORS,
  discreteClipFor,
} from '../src/shared/motion/discrete.js'
import {
  NAV_CSS_PRESET_DESCRIPTORS,
  NAV_CSS_PRIMITIVE_DESCRIPTORS,
  NAV_JS_PRESET_DESCRIPTORS,
  NAV_JS_PRIMITIVE_DESCRIPTORS,
  backToTopVisible,
  headerHideAt,
  headerShrinkAt,
} from '../src/shared/motion/navigation.js'
import { catalogRegistry } from './support/registry.js'

const navigationCss = readFileSync(join(process.cwd(), 'src/css/navigation.css'), 'utf8')
const registry = catalogRegistry()

describe('header shrink decisions', () => {
  it.each([
    [0, 120, { progress: 0, shrunk: false }],
    [60, 120, { progress: 0.5, shrunk: false }],
    [120, 120, { progress: 1, shrunk: true }],
    [300, 120, { progress: 1, shrunk: true }],
    [-5, 120, { progress: 0, shrunk: false }],
    [50, 0, { progress: 1, shrunk: true }],
    [50, -10, { progress: 1, shrunk: true }],
  ])('top %d over offset %d', (top, offset, expected) => {
    expect(headerShrinkAt(top, offset)).toEqual(expected)
  })
})

describe('header hide decisions', () => {
  it.each([
    ['stays put at the top', 0, 0, null],
    ['hides on a scroll down past the threshold', 100, 0, { hidden: true, last: 100 }],
    ['ignores jitter below the threshold, downward', 104, 100, null],
    ['shows again on a scroll up past the threshold', 92, 100, { hidden: false, last: 92 }],
    ['shows on a larger scroll up', 91, 100, { hidden: false, last: 91 }],
    ['shows on a jump up the page', 100, 200, { hidden: false, last: 100 }],
    ['ignores a small move near the top', 5, 0, null],
    ['treats a move of exactly the threshold as a move, never hidden at the threshold', 8, 0, { hidden: false, last: 8 }],
    ['ignores a move one short of the threshold', 7, 0, null],
    ['hides once past the threshold from a nonzero last position', 20, 10, { hidden: true, last: 20 }],
  ] as const)('%s', (_, top, last, expected) => {
    expect(headerHideAt(top, last, 8)).toEqual(expected)
  })
})

describe('back to top', () => {
  it.each([
    [0, false],
    [400, false],
    [401, true],
  ])('shows at %d: %s', (top, visible) => {
    expect(backToTopVisible(top, 400)).toBe(visible)
  })
})

describe('navigation descriptors', () => {
  it('names the menu and drawer primitives with their channels', () => {
    expect(NAV_CSS_PRIMITIVE_DESCRIPTORS.map((d) => [d.id, d.channels])).toEqual([
      ['nav-reveal', ['opacity', 'translate']],
      ['menu-fullscreen', ['clip', 'opacity']],
      ['panel-reveal', ['opacity', 'translate']],
      ['drawer-slide', ['translate']],
    ])
  })

  it('names the scroll reactions with their channels and offset defaults', () => {
    expect(
      NAV_JS_PRIMITIVE_DESCRIPTORS.map((d) => [d.id, d.channels, Object.entries(d.parameters).map(([k, v]) => [k, v.default])]),
    ).toEqual([
      ['header-shrink', ['padding', 'font-size', 'shadow', 'attr:data-kui-shrunk'], [['offset', '120']]],
      ['header-hide-on-scroll', ['translate', 'attr:data-kui-hidden'], [['offset', '8']]],
      ['back-to-top-fade', ['opacity', 'translate', 'attr:data-kui-visible'], [['offset', '400']]],
    ])
  })

  it('lists all eight preset names in catalog order', () => {
    const names = [...NAV_CSS_PRESET_DESCRIPTORS, ...NAV_JS_PRESET_DESCRIPTORS].map((d) => d.name)
    expect(names).toEqual([
      'menu-stagger-open',
      'menu-fullscreen',
      'dropdown-open',
      'mega-menu-drop',
      'drawer-slide',
      'header-shrink',
      'header-hide-on-scroll',
      'back-to-top-fade',
    ])
    expect(NAVIGATION_PRESETS.map((p) => p.name)).toEqual(names)
  })

  it('leaves menu-fullscreen unphased and shortens mega-menu-drop only by duration', () => {
    expect(NAV_CSS_PRESETS.find((p) => p.name === 'menu-fullscreen')).toEqual({
      name: 'menu-fullscreen',
      primitive: 'menu-fullscreen',
      keyframes: 'kui-menu-fullscreen',
      cloak: true,
    })
    expect(NAV_CSS_PRESETS.find((p) => p.name === 'mega-menu-drop')).toEqual({
      name: 'mega-menu-drop',
      primitive: 'panel-reveal',
      keyframes: 'kui-panel-reveal',
      params: { duration: '550ms' },
      cloak: true,
      phase: 'entrance',
    })
    expect(NAV_JS_PRESETS.every((p) => p.transitions!.length > 0)).toBe(true)
  })

  it('opens only the drawer on a click', () => {
    expect(NAV_CSS_PRIMITIVES.map((p) => p.defaultActivation)).toEqual([undefined, undefined, undefined, 'click'])
    expect(registry.getPrimitive('drawer-slide')!.defaultActivation).toBe('click')
  })

  it('registers every primitive with the descriptor channels', () => {
    for (const d of [...NAV_CSS_PRIMITIVE_DESCRIPTORS, ...NAV_JS_PRIMITIVE_DESCRIPTORS]) {
      expect(registry.getPrimitive(d.id)!.channels, d.id).toEqual(d.channels)
    }
  })

  it('keeps the offset property un-namespaced on the scroll reactions', () => {
    expect(registry.getPrimitive('header-shrink')!.parameters.offset).toEqual({
      type: 'number',
      default: '120',
      cssProperty: '--kui-offset',
    })
  })
})

describe('navigation.css keyframes', () => {
  const blocks = generatedKeyframeTargets().find((target) => target.file === 'src/css/navigation.css')!.blocks

  it('generates the four tracks in stylesheet order', () => {
    expect(Object.keys(blocks)).toEqual(['kui-nav-reveal', 'kui-menu-fullscreen', 'kui-panel-reveal', 'kui-drawer-slide-right'])
  })

  it('writes nav-reveal rising from below with a bare from', () => {
    expect(blocks['kui-nav-reveal']).toBe(`  @keyframes kui-nav-reveal {
    from {
      opacity: 0;
      translate: 0 var(--kui-gate-distance, var(--kui-distance, 16px));
    }
  }`)
  })

  it('writes menu-fullscreen closed on a real to', () => {
    expect(blocks['kui-menu-fullscreen']).toBe(`  @keyframes kui-menu-fullscreen {
    from {
      opacity: 0;
      clip-path: circle(0% at var(--kui-origin, 100% 0%));
    }
    to {
      opacity: 1;
      clip-path: circle(150% at var(--kui-origin, 100% 0%));
    }
  }`)
  })

  it('writes panel-reveal dropping from above with the distance negated', () => {
    expect(blocks['kui-panel-reveal']).toBe(`  @keyframes kui-panel-reveal {
    from {
      opacity: 0;
      translate: 0 calc(var(--kui-gate-distance, var(--kui-distance, 10px)) * -1);
    }
  }`)
  })

  it('writes the drawer sliding in from the right', () => {
    expect(blocks['kui-drawer-slide-right']).toBe(`  @keyframes kui-drawer-slide-right {
    from {
      translate: 100% 0;
    }
  }`)
  })

  it('finds every block verbatim in the shipped stylesheet', () => {
    for (const block of Object.values(blocks)) expect(navigationCss).toContain(block)
  })
})

describe('discrete descriptors', () => {
  it('names the six primitives with channels and parameter order', () => {
    expect(DISCRETE_PRIMITIVE_DESCRIPTORS.map((d) => [d.id, d.channels, Object.keys(d.parameters)])).toEqual([
      ['fade-open', ['opacity', 'discrete'], ['duration', 'delay', 'ease', 'backdrop', 'backdrop-blur', 'enter-delay', 'shape', 'origin', 'radius']],
      ['pop-open', ['opacity', 'scale', 'discrete'], ['duration', 'delay', 'ease', 'backdrop', 'backdrop-blur', 'scale']],
      ['scale-open', ['scale', 'discrete'], ['duration', 'delay', 'ease', 'backdrop', 'backdrop-blur', 'scale']],
      ['drop-open', ['opacity', 'translate', 'discrete'], ['duration', 'delay', 'ease', 'backdrop', 'backdrop-blur', 'distance', 'radius', 'angle', 'step']],
      ['slide-open-up', ['opacity', 'translate', 'discrete'], ['duration', 'delay', 'ease', 'backdrop', 'backdrop-blur', 'distance']],
      ['slide-open-down', ['opacity', 'translate', 'discrete'], ['duration', 'delay', 'ease', 'backdrop', 'backdrop-blur', 'distance']],
    ])
  })

  it('has one preset per primitive under its own name', () => {
    expect(DISCRETE_PRESET_DESCRIPTORS.map((d) => d.name)).toEqual([
      'fade-open',
      'pop-open',
      'scale-open',
      'drop-open',
      'slide-open-up',
      'slide-open-down',
    ])
    expect(DISCRETE_PRESETS.map((p) => p.name)).toEqual(DISCRETE_PRESET_DESCRIPTORS.map((d) => d.name))
  })

  it('transitions the visible properties ahead of display and overlay', () => {
    expect(DISCRETE_PRESETS.find((p) => p.name === 'pop-open')!.transitions).toEqual([
      { property: 'opacity' },
      { property: 'scale' },
      { property: 'display' },
      { property: 'overlay' },
    ])
    expect(DISCRETE_PRESETS.find((p) => p.name === 'fade-open')!.transitions).toEqual([
      { property: 'opacity' },
      { property: 'display' },
      { property: 'overlay' },
    ])
  })

  it('shortens, never disables, and waits for a manual activation', () => {
    for (const d of DISCRETE_PRIMITIVE_DESCRIPTORS) {
      expect([d.reducedMotion, d.activations, d.timelines, d.perfClass], d.id).toEqual(['shorten', ['manual'], ['time'], 'compositor'])
    }
    expect(DISCRETE_PRIMITIVES.map((p) => p.defaultActivation)).toEqual(Array(6).fill('manual'))
  })

  it('namespaces each primitive custom properties in the registry', () => {
    const fadeOpen = registry.getPrimitive('fade-open')!
    expect(fadeOpen.parameters.duration!.cssProperty).toBe('--kui-fade-open-duration')
    expect(fadeOpen.parameters.shape!.cssProperty).toBe('--kui-open-shape')
    for (const d of DISCRETE_PRIMITIVE_DESCRIPTORS) {
      const primitive = registry.getPrimitive(d.id)!
      expect(primitive.channels, d.id).toEqual(d.channels)
      for (const [name, spec] of Object.entries(d.parameters)) {
        expect(primitive.parameters[name], `${d.id} ${name}`).toMatchObject({ type: spec.type, default: spec.default })
      }
    }
  })

  it('opens along a clip only for the circle and inset shapes', () => {
    expect(discreteClipFor('none')).toBeUndefined()
    expect(discreteClipFor(undefined)).toBeUndefined()
    expect(discreteClipFor('circle')).toEqual({
      start: 'circle(0% at var(--kui-open-origin, center))',
      end: 'circle(150% at var(--kui-open-origin, center))',
    })
    expect(discreteClipFor('inset')).toEqual({
      start: 'inset(50% round var(--kui-open-radius, 16px))',
      end: 'inset(0% round var(--kui-open-radius, 16px))',
    })
  })
})
