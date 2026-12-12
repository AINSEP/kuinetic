// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compile } from '../src/core/compile.js'
import { createParams } from '../src/core/js-params.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import { parse } from '../src/core/parse.js'
import { normalizeFx } from '../src/shared/fx.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import { animatorOverBody } from './support/js-effect-harness.js'
import { catalogRegistry } from './support/registry.js'

const registry = catalogRegistry()
const plan = (source: string) => compile(parse(source), registry, 'time')

afterEach(() => {
  vi.unstubAllGlobals()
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
