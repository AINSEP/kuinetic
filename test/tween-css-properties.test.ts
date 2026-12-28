// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compile } from '../src/core/compile.js'
import { KUI_EVENT } from '../src/core/control.js'
import { createParams } from '../src/core/js-params.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import { parse } from '../src/core/parse.js'
import { collectingReporter } from '../src/core/reporter.js'
import { normalizeFx } from '../src/shared/fx.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import { animatorOverBody } from './support/js-effect-harness.js'
import { catalogRegistry } from './support/registry.js'

const registry = catalogRegistry()
const plan = (source: string) => compile(parse(source), registry, 'time')
const adoptedSheets = Object.getOwnPropertyDescriptor(document, 'adoptedStyleSheets')

function useConstructedSheets(): void {
  Object.defineProperty(document, 'adoptedStyleSheets', { configurable: true, value: [], writable: true })
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  if (adoptedSheets) Object.defineProperty(document, 'adoptedStyleSheets', adoptedSheets)
  else Reflect.deleteProperty(document, 'adoptedStyleSheets')
  document.body.replaceChildren()
})

describe('tween CSS properties', () => {
  it('accepts length-valued geometry and case-sensitive custom properties through typed fx', () => {
    const parsed = normalizeFx({
      effect: 'tween', width: 80, height: '25%', cx: 30, cy: 35, r: 5, rx: 10, ry: 15,
      'svg-x': 'calc(10px + 1em)', 'svg-y': 20, '--Glow': '.8', rotate: '45deg',
    })
    const compiled = compile(parsed, registry, 'time')
    expect(compiled.warnings).toEqual([])
    expect(compiled.channels).toEqual(['rotate', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', '--Glow'])
    expect(compiled.keyframeNames).toHaveLength(11)
    expect(plan('tween width:80, accordion-height axis:width').warnings.join()).toContain('width')
    expect(plan('tween --Glow:1, tween --glow:0').warnings).toEqual([])
    expect(plan('tween --Glow:1, tween --Glow:0').warnings.join()).toContain('--Glow')
  })

  it('validates values without letting an invalid slot inherit from an outer tween', () => {
    const compiled = plan(String.raw`tween width:banana height:'30,,10' --theme:initial --bad:'bad;value' --escape:'a\b'`)
    expect(compiled.channels).toEqual(['height'])
    expect(compiled.warnings.join()).toContain('parameter "width"')
    expect(compiled.warnings.join()).toContain('parameter "height[2]"')
    expect(compiled.warnings.join()).toContain('parameter "--theme"')
    expect(compiled.warnings.join()).toContain('parameter "--bad"')
    expect(compiled.warnings.join()).toContain('parameter "--escape"')
    expect(plan('tween --kui-tween-x:3 --:2').warnings.join()).toContain('unknown parameter')
  })

  it('uses static geometry blocks with local slots and creates no style elements', () => {
    document.body.innerHTML = `<div id="parent" data-kui="tween width:'40,80,120'">
      <div id="child" data-kui="tween width:'10,,30'"></div>
    </div>`
    const parent = document.querySelector<HTMLElement>('#parent')!
    const child = document.querySelector<HTMLElement>('#child')!
    const styleElements = [...document.querySelectorAll('style')]
    const animator = animatorOverBody().start()
    try {
      const name = parent.style.animationName
      expect(name).toBe('kui-tween-keys3-width')
      expect(child.style.animationName).toBe(name)
      expect([...document.querySelectorAll('style')]).toEqual(styleElements)
      expect(parent.style.getPropertyValue(`--${name}-1`)).toBe('80px')
      expect(child.style.getPropertyValue(`--${name}-1`)).toBe('10px')
      animator.reset(child)
      expect(child.hasAttribute('style')).toBe(false)
      animator.reset(parent)
      expect(parent.hasAttribute('style')).toBe(false)
    } finally {
      animator.destroy()
    }
  })

  it('resolves a relative width from the computed value at activation', () => {
    const source = 'tween width:+=20 opacity:0.5 on:manual'
    document.body.innerHTML = `<div data-kui="${source}" style="width: 40px"></div>`
    const el = document.body.firstElementChild as HTMLElement
    const animator = animatorOverBody().start()
    const slot = '--kui-tween-to-width-0'
    const ready = '--kui-tween-to-width-ready'
    try {
      expect(plan(source).keyframePerfClasses).toEqual(['paint', 'layout'])
      expect(el.style.getPropertyValue(slot)).toBe('')
      expect(el.style.getPropertyValue(ready)).toBe('none')
      el.style.width = '65px'
      animator.activate(el)
      expect(el.style.getPropertyValue(slot)).toBe('85px')
      expect(el.style.getPropertyValue(ready)).toBe('kui-tween-to-width')
      animator.reset(el)
      expect(el.style.getPropertyValue(slot)).toBe('')
      expect(el.style.width).toBe('65px')
    } finally {
      animator.destroy()
    }
  })

  it('keeps relative width at auto while resolving a relative height', () => {
    document.body.innerHTML = '<div data-kui="tween width:+=20 height:+=10 on:manual" style="width: auto; height: 30px"></div>'
    const el = document.querySelector('div')!
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      animator.activate(el)
      expect(el.style.width).toBe('auto')
      expect(el.style.getPropertyValue('--kui-tween-to-width-0')).toBe('')
      expect(el.style.getPropertyValue('--kui-tween-to-width-ready')).toBe('none')
      expect(el.style.getPropertyValue('--kui-tween-to-height-0')).toBe('40px')
      expect(el.style.getPropertyValue('--kui-tween-to-height-ready')).toBe('kui-tween-to-height')
      expect(reporter.messages.join()).toContain('parameter "width": cannot resolve a relative tween from the current width')
    } finally {
      animator.destroy()
    }
  })

  it('resolves a custom property before enabling its constructed keyframes', () => {
    const registerProperty = vi.fn()
    vi.stubGlobal('CSS', { registerProperty, supports: (property: string) => property === 'left' })
    const host = document.body.appendChild(document.createElement('div'))
    const root = host.attachShadow({ mode: 'open' })
    Object.defineProperty(root, 'adoptedStyleSheets', { value: [], writable: true })
    const el = root.appendChild(document.createElement('div'))
    el.style.setProperty('--offset', '12px')
    const compiled = plan('tween --offset:+=8px')
    const name = compiled.keyframeNames[0]!
    const entry = compiled.jsEffects[0]!
    const style = createStyleLedger(el)
    const warn = vi.fn()
    const instance = entry.variant!.prepare!(el, createParams({}), { style, win: window, warn } as unknown as PrepareContext)
    try {
      expect(registerProperty).not.toHaveBeenCalled()
      instance.activate()
      expect(warn).not.toHaveBeenCalled()
      expect(registerProperty).toHaveBeenCalledWith({
        name: '--offset', syntax: '<length-percentage>', initialValue: '0px', inherits: true,
      })
      expect(el.style.getPropertyValue(`--${name}-0`)).toBe('20px')
      expect(el.style.getPropertyValue(`--${name}-ready`)).toBe(name)
      expect(root.adoptedStyleSheets[0]!.cssRules[0]!.cssText).toContain(`--offset: var(--${name}-0)`)
      expect(root.querySelector('style')).toBeNull()
    } finally {
      instance.destroy()
      style.restore()
    }
  })

  it('shares constructed tween-from rules in a shadow root and releases the last user', () => {
    const registerProperty = vi.fn()
    vi.stubGlobal('CSS', { registerProperty, supports: () => true })
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    Object.defineProperty(root, 'adoptedStyleSheets', { value: [], writable: true })
    const elements = [document.createElement('div'), document.createElement('div')]
    root.append(...elements)
    const compiled = plan('tween-from --size:10px')
    const cssName = compiled.keyframeNames[0]!
    const entry = compiled.jsEffects[0]!
    const styles = elements.map((el) => createStyleLedger(el))
    const instances = elements.map((el, i) => entry.variant!.prepare!(el, createParams({}), { style: styles[i] } as PrepareContext))
    try {
      expect(instances.every(({ setupOnly }) => setupOnly)).toBe(true)
      expect(registerProperty).toHaveBeenCalledTimes(1)
      expect(registerProperty).toHaveBeenCalledWith({
        name: '--size', syntax: '<length-percentage>', initialValue: '0px', inherits: true,
      })
      expect(root.querySelector('style')).toBeNull()
      expect(root.adoptedStyleSheets).toHaveLength(1)
      expect(root.adoptedStyleSheets[0]!.cssRules).toHaveLength(1)
      expect(root.adoptedStyleSheets[0]!.cssRules[0]!.cssText).toContain(`--size: var(--${cssName}-0)`)
      expect(elements[0]!.style.getPropertyValue(`--${cssName}-0`)).toBe('10px')
      instances[0]!.destroy()
      expect(root.adoptedStyleSheets).toHaveLength(1)
    } finally {
      instances[1]!.destroy()
      styles.forEach((style) => style.restore())
    }
    expect(root.adoptedStyleSheets).toEqual([])
  })

  it('plays custom keyframes when registration is missing and leaves the stylesheet list clean', () => {
    vi.stubGlobal('CSS', {})
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    Object.defineProperty(root, 'adoptedStyleSheets', { value: [], writable: true })
    const el = document.createElement('div')
    root.append(el)
    const effect = plan("tween --label:'closed,open'").jsEffects[0]!
    const style = createStyleLedger(el)
    const instance = effect.variant!.prepare!(el, createParams({}), { style } as PrepareContext)
    try {
      expect(root.adoptedStyleSheets[0]!.cssRules).toHaveLength(1)
      expect(root.querySelector('style')).toBeNull()
    } finally {
      instance.destroy()
      style.restore()
    }
    expect(root.adoptedStyleSheets).toEqual([])
  })

  it('infers registrations for numbers, colors and discrete tokens without rewriting author values', () => {
    useConstructedSheets()
    const registerProperty = vi.fn()
    vi.stubGlobal('CSS', { registerProperty, supports: (property: string, value: string) =>
      property === 'color' && ['red', 'blue'].includes(value) })
    document.body.innerHTML = `<div data-kui="tween --level:'0,1' --shade:'red,blue' --label:other --theme:var(--site-theme)"></div>`
    const el = document.querySelector('div')!
    const animator = animatorOverBody().start()
    try {
      expect(registerProperty.mock.calls.map(([definition]) => definition)).toEqual([
        { name: '--level', syntax: '<number>', initialValue: '0', inherits: true },
        { name: '--shade', syntax: '<color>', initialValue: 'transparent', inherits: true },
        { name: '--label', syntax: '*', inherits: true },
        { name: '--theme', syntax: '*', inherits: true },
      ])
      const sheet = document.adoptedStyleSheets[0]!
      expect(sheet.cssRules).toHaveLength(4)
      sheet.deleteRule(0)
      animator.reset(el)
      expect(sheet.cssRules).toHaveLength(0)
      expect(document.adoptedStyleSheets).toEqual([])
    } finally {
      animator.destroy()
    }
  })

  it('registers scalar angles and times for absolute and relative tweens', () => {
    useConstructedSheets()
    const registerProperty = vi.fn()
    vi.stubGlobal('CSS', { registerProperty, supports: (property: string, value: string) =>
      (property === 'rotate' && value.endsWith('deg')) || (property === 'animation-delay' && value.endsWith('s')) })
    document.body.innerHTML = `<div style="--spin:15deg; --wait:1s"
      data-kui="tween --angle:90deg --delay:2s --spin:+=45deg --wait:-=250ms --mixed:'45deg,1s' --axis:'x 45deg'"></div>`
    const animator = animatorOverBody().start()
    try {
      expect(registerProperty.mock.calls.map(([definition]) => definition)).toEqual(expect.arrayContaining([
        { name: '--angle', syntax: '<angle>', initialValue: '0deg', inherits: true },
        { name: '--spin', syntax: '<angle>', initialValue: '0deg', inherits: true },
        { name: '--delay', syntax: '<time>', initialValue: '0s', inherits: true },
        { name: '--wait', syntax: '<time>', initialValue: '0s', inherits: true },
        { name: '--mixed', syntax: '*', inherits: true },
        { name: '--axis', syntax: '*', inherits: true },
      ]))
    } finally {
      animator.destroy()
    }
  })

  it('keeps CSS playback for an existing JS registration and when CSS.supports is unavailable', () => {
    useConstructedSheets()
    const registerProperty = vi.fn(({ name }: PropertyDefinition) => {
      if (name === '--pre-registered') throw new DOMException('Already registered', 'InvalidModificationError')
    })
    vi.stubGlobal('CSS', { registerProperty })
    document.body.innerHTML = '<div data-kui="tween --pre-registered:10px --new-length:20px"></div>'
    const animator = animatorOverBody().start()
    try {
      expect(registerProperty).toHaveBeenCalledWith({ name: '--new-length', syntax: '*', inherits: true })
      const rules = Array.from(document.adoptedStyleSheets[0]!.cssRules, (rule) => rule.cssText)
      expect(rules).toEqual([expect.stringContaining('--pre-registered: var('), expect.stringContaining('--new-length: var(')])
    } finally {
      animator.destroy()
    }
  })

  it('preserves an imported author registration', () => {
    useConstructedSheets()
    const registerProperty = vi.fn()
    vi.stubGlobal('CSS', { registerProperty })
    const registration = { name: '--author-size', syntax: '<length>' }
    const imported = { cssRules: [{ cssRules: [{ name: '--other', syntax: '*' }, registration] }] }
    const sheets = [{
      cssRules: [{ selectorText: '.site' }, { styleSheet: null }, { styleSheet: imported }],
    }]
    vi.spyOn(document, 'styleSheets', 'get').mockReturnValue(sheets as unknown as StyleSheetList)
    document.body.innerHTML = '<div data-kui="tween --author-size:20px"></div>'
    const animator = animatorOverBody().start()
    try {
      expect(registerProperty).not.toHaveBeenCalled()
      expect(document.adoptedStyleSheets[0]!.cssRules[0]!.cssText).toContain('--author-size: var(')
    } finally {
      animator.destroy()
    }
  })

  it('skips unreadable sheets while honoring later author registrations', () => {
    useConstructedSheets()
    const registerProperty = vi.fn()
    vi.stubGlobal('CSS', { registerProperty })
    const readRules = vi.fn((): never => { throw new DOMException('Cross-origin stylesheet', 'SecurityError') })
    const sheet = { get cssRules() { return readRules() } }
    const author = { cssRules: [{ name: '--site-size', syntax: '<length>' }] }
    vi.spyOn(document, 'styleSheets', 'get').mockReturnValue([sheet, author] as unknown as StyleSheetList)
    document.body.innerHTML = '<div data-kui="tween --progress:100 --site-size:20px"></div>'
    const animator = animatorOverBody().start()
    try {
      expect(readRules).toHaveBeenCalled()
      expect(registerProperty).toHaveBeenCalledTimes(1)
      expect(registerProperty).toHaveBeenCalledWith({
        name: '--progress', syntax: '<number>', initialValue: '0', inherits: true,
      })
      expect(document.adoptedStyleSheets[0]!.cssRules[0]!.cssText).toContain('--progress: var(')
    } finally {
      animator.destroy()
    }
  })

  it('uses shipped group and geometry names when uneven rules cannot be installed', () => {
    vi.stubGlobal('CSSStyleSheet', undefined)
    const source = "tween x:'0,100,50' width:'20,40,60' offsets:'0%,20%,100%' on:manual"
    document.body.innerHTML = `<div data-kui="${source}"></div>`
    const el = document.querySelector('div')!
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      for (const group of ['translate', 'width']) {
        const even = `kui-tween-keys3-${group}`
        const slot = `--kui-tween-offsets-0-20-100-${even}-name`
        expect(el.style.animationName).toContain(`var(${slot}, none)`)
        expect(el.style.getPropertyValue(slot)).toBe(even)
      }
      expect(reporter.messages.join()).toContain('evenly spaced keyframes')
      expect(el.style.getPropertyValue('--kui-tween-x-2')).toBe('100px')
      const cancel = vi.fn()
      Object.defineProperty(el, 'getAnimations', {
        value: () => [{ animationName: 'kui-tween-keys3-translate', cancel }],
      })
      animator.cancel(el)
      expect(cancel).toHaveBeenCalledOnce()
      animator.reset(el)
      expect(el.hasAttribute('style')).toBe(false)
    } finally {
      animator.destroy()
    }
  })

  it('keeps relative groups gated until activation when falling back to even spacing', () => {
    vi.stubGlobal('CSSStyleSheet', undefined)
    const source = "tween x:'0,100,50' y:+=20 offsets:'0%,20%,100%' on:manual"
    document.body.innerHTML = `<div data-kui="${source}"></div>`
    const el = document.querySelector('div')!
    const ready = `--${plan(source).keyframeNames[0]}-ready`
    const animator = animatorOverBody(collectingReporter()).start()
    try {
      expect(el.style.animationName).toContain(ready)
      expect(el.style.getPropertyValue(ready)).toBe('none')
      animator.activate(el)
      expect(el.style.getPropertyValue(ready)).toBe('kui-tween-keys3-translate')
    } finally {
      animator.destroy()
    }
  })

  it('selects the uneven rule when adoption succeeds', () => {
    useConstructedSheets()
    const source = "tween-from x:'0,100,50' offsets:'0%,20%,100%' on:manual"
    document.body.innerHTML = `<div data-kui="${source}"></div>`
    const el = document.querySelector('div')!
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      const name = plan(source).keyframeNames[0]!
      expect(el.style.getPropertyValue(`--${name}-name`)).toBe(name)
      expect(document.adoptedStyleSheets[0]!.cssRules[0]!.cssText).toContain('20%')
      expect(reporter.messages).toEqual([])
    } finally {
      animator.destroy()
    }
  })

  it('settles a custom to-tween at its final value when CSSOM construction fails', () => {
    useConstructedSheets()
    vi.stubGlobal('CSSStyleSheet', class {
      constructor() { throw new TypeError('Stylesheet construction is unavailable') }
    })
    document.body.innerHTML = `<div data-kui="tween --level:'0,1,2' offsets:'0%,25%,100%' on:manual" style="--level: 0.5"></div>`
    const el = document.querySelector('div')!
    const animator = animatorOverBody().start()
    try {
      expect(el.style.getPropertyValue('--level')).toBe('0.5')
      animator.activate(el)
      expect(el.style.getPropertyValue('--level')).toBe('2')
      expect(document.adoptedStyleSheets).toEqual([])
      animator.reset(el)
      expect(el.style.getPropertyValue('--level')).toBe('0.5')
    } finally {
      animator.destroy()
    }
  })

  it('resolves a fallback custom endpoint once per mount when CSSOM is unavailable', async () => {
    vi.stubGlobal('CSSStyleSheet', undefined)
    document.body.innerHTML = '<div data-kui="tween --shift:+=10px on:manual" style="--shift: 20px"></div>'
    const el = document.querySelector('div')!
    const animator = animatorOverBody().start()
    try {
      const finished = new Promise<void>((resolve) => el.addEventListener(KUI_EVENT.finish, () => resolve(), { once: true }))
      animator.activate(el)
      expect(el.style.getPropertyValue('--shift')).toBe('30px')
      await finished
      animator.activate(el)
      expect(el.style.getPropertyValue('--shift')).toBe('30px')
      animator.replay(el)
      expect(el.style.getPropertyValue('--shift')).toBe('30px')
    } finally {
      animator.destroy()
    }
  })

  it('keeps out-of-band and unresolved custom fallbacks at rest', () => {
    vi.stubGlobal('CSSStyleSheet', undefined)
    const query = { matches: true }
    vi.stubGlobal('matchMedia', () => query)
    document.body.innerHTML = `<div id="gated" data-kui="tween --level:1 above:md on:manual" style="--level: 0"></div>
      <div id="invalid" data-kui="tween --shift:+=10px" style="--shift: auto"></div>
      <div id="from" data-kui="tween-from --from-level:0" style="--from-level: 1"></div>`
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      const gated = document.querySelector<HTMLElement>('#gated')!
      query.matches = false
      animator.activate(gated)
      expect(gated.style.getPropertyValue('--level')).toBe('0')
      expect(document.querySelector<HTMLElement>('#invalid')!.style.getPropertyValue('--shift')).toBe('auto')
      expect(document.querySelector<HTMLElement>('#from')!.style.getPropertyValue('--from-level')).toBe('1')
      expect(reporter.messages.join()).toContain('parameter "--shift": cannot resolve a relative tween')
    } finally {
      animator.destroy()
    }
  })

  it('keeps alternative viewport gates on distinct value slots', () => {
    const compiled = plan('tween width:80 below:md, tween width:140 above:md')
    expect(compiled.keyframeNames).toEqual(['kui-tween-to-width', 'kui-tween-to-width'])
    const slot = '--kui-tween-to-width-0'
    const below = `${slot}-any-md-any-any`
    const above = `${slot}-md-any-any-any`
    expect(compiled.vars[below]).toBe('var(--kui-below-md-value) 80px')
    expect(compiled.vars[above]).toBe('var(--kui-above-md-value) 140px')
    expect(compiled.vars[slot]).toBe(`var(${above}, var(${below}))`)
    expect(compiled.warnings).toEqual([])
  })

  it('keeps grouped values from opposite viewport gates in their own bands', () => {
    const compiled = plan('tween x:100 below:md, tween x:200 above:md')
    const below = '--kui-tween-x-any-md-any-any'
    const above = '--kui-tween-x-md-any-any-any'
    expect(compiled.vars[below]).toBe('var(--kui-below-md-value) 100px')
    expect(compiled.vars[above]).toBe('var(--kui-above-md-value) 200px')
    expect(compiled.vars['--kui-tween-x']).toBe(`var(${above}, var(${below}))`)
  })

  it.each([
    ['below', false, '15px'],
    ['above', true, '25px'],
  ])('resolves a grouped relative tween only in its %s band', (band, matches, endpoint) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width') && matches }))
    const el = document.body.appendChild(document.createElement('div'))
    el.style.translate = '5px'
    el.setAttribute('data-kui', 'tween x:+=10 below:md, tween x:+=20 above:md on:manual')
    const animator = animatorOverBody().start()
    const own = band === 'below' ? 'any-md-any-any' : 'md-any-any-any'
    const other = band === 'below' ? 'md-any-any-any' : 'any-md-any-any'
    try {
      animator.activate(el)
      expect(el.style.getPropertyValue(`--kui-tween-x-${own}-relative`)).toBe(endpoint)
      expect(el.style.getPropertyValue(`--kui-tween-x-${other}-relative`)).toBe('')
    } finally {
      animator.destroy()
    }
  })

  it('lets a gated geometry track use an endpoint resolved at activation', () => {
    const source = 'tween width:+=20 above:md on:manual'
    const slot = '--kui-tween-to-width-0'
    const input = `${slot}-md-any-any-any`
    const endpoint = `${input}-relative`
    const compiled = plan(source)
    expect(compiled.warnings).toEqual([])
    expect(compiled.vars[slot]).toBe(`var(${input})`)
    expect(compiled.vars[input]).toBe(`var(--kui-above-md-value) var(${endpoint})`)

    document.body.innerHTML = `<div data-kui="${source}" style="width: 40px"></div>`
    const el = document.querySelector('div')!
    const animator = animatorOverBody().start()
    try {
      expect(el.style.getPropertyValue(endpoint)).toBe('')
      animator.activate(el)
      expect(el.style.getPropertyValue(endpoint)).toBe('60px')
      expect(el.style.getPropertyValue('--kui-tween-to-width-ready-md-any-any-any')).toBe('kui-tween-to-width')
    } finally {
      animator.destroy()
    }
  })

  it('rejects relative values in geometry waypoint lists and preserves other tracks', () => {
    const compiled = plan("tween width:'10,+=20' height:40")
    expect(compiled.warnings).toEqual(['parameter "width": relative offsets require a scalar tween value'])
    expect(compiled.channels).toEqual(['height'])
    expect(compiled.keyframeNames).toEqual(['kui-tween-to-height'])
  })

  it('toggles both fixed and relative geometry and restores their resting values', () => {
    document.body.innerHTML = '<div data-kui="tween width:60 height:+=20 toggle:true" style="width: 40px; height: 30px"></div>'
    const el = document.querySelector('div')!
    const animator = animatorOverBody().start()
    try {
      el.click()
      expect(el.style.width).toBe('60px')
      expect(el.style.height).toBe('var(--kui-tween-to-height-0)')
      expect(el.style.getPropertyValue('--kui-tween-to-height-0')).toBe('50px')
      el.click()
      expect(el.style.width).toBe('40px')
      expect(el.style.height).toBe('30px')
    } finally {
      animator.destroy()
    }
  })

  it('classifies only geometry tracks as layout in a mixed tween', () => {
    const compiled = plan("tween opacity:0.5 width:80 svg-x:'10,20' --level:'0,1'")
    expect(compiled.keyframePerfClasses).toEqual(['paint', 'layout', 'layout', 'paint'])
    expect(plan('tween-from x:20 opacity:0').keyframePerfClasses).toEqual(['paint', 'paint'])
    const toggle = plan('tween width:80 --level:1 toggle:true').jsEffects[0]!
    expect(toggle.variant?.transitions).toMatchObject([
      { property: 'width', perfClass: 'layout' },
      { property: '--level', perfClass: 'paint' },
    ])
  })

  it('uses scalar destinations for toggles and refuses lists', () => {
    document.body.innerHTML = '<div data-kui="tween --size:15px rotate:45 toggle:true" style="--size: 8px"></div>'
    const el = document.body.firstElementChild as HTMLElement
    const animator = animatorOverBody().start()
    try {
      el.click()
      expect(el.style.getPropertyValue('--size')).toMatch(/^var\(--kui-tween-property-/)
      el.click()
      expect(el.style.getPropertyValue('--size')).toBe('8px')
    } finally {
      animator.destroy()
    }
    expect(plan("tween width:'20,80' toggle:true").warnings.join()).toContain('toggle:true needs a scalar tween')
  })
})
