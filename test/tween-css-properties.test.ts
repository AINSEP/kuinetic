// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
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

afterEach(() => document.body.replaceChildren())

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

  it('installs shareable CSS rules while resolving each nested element’s own values', () => {
    document.body.innerHTML = `<div id="parent" data-kui="tween width:'40,80,120'">
      <div id="child" data-kui="tween width:'10,,30'"></div>
    </div>`
    const parent = document.querySelector<HTMLElement>('#parent')!
    const child = document.querySelector<HTMLElement>('#child')!
    const animator = animatorOverBody().start()
    try {
      const name = parent.style.animationName
      expect(child.style.animationName).toBe(name)
      const sheets = Array.from(document.head.querySelectorAll('style')).filter((sheet) => sheet.textContent!.includes(name))
      expect(sheets).toHaveLength(1)
      expect(sheets[0]!.textContent).toContain(`50% { width: var(--${name}-1); }`)
      expect(parent.style.getPropertyValue(`--${name}-1`)).toBe('80px')
      expect(child.style.getPropertyValue(`--${name}-1`)).toBe('10px')
      animator.reset(child)
      expect(child.hasAttribute('style')).toBe(false)
      expect(sheets[0]!.isConnected).toBe(true)
      animator.reset(parent)
      expect(sheets[0]!.isConnected).toBe(false)
    } finally {
      animator.destroy()
    }
  })

  it('keeps tween-from rules in the animated element’s shadow root', () => {
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    const el = document.createElement('div')
    root.append(el)
    const compiled = plan('tween-from --size:10px')
    const cssName = compiled.keyframeNames[0]!
    const entry = compiled.jsEffects[0]!
    const style = createStyleLedger(el)
    const instance = entry.variant!.prepare!(el, createParams({}), { style } as PrepareContext)
    try {
      expect(instance.setupOnly).toBe(true)
      expect(root.querySelector('style')?.textContent).toBe(`@keyframes ${cssName} { from { --size: var(--${cssName}-0); } }`)
      expect(el.style.getPropertyValue(`--${cssName}-0`)).toBe('10px')
    } finally {
      instance.destroy()
      style.restore()
    }
    expect(root.querySelector('style')).toBeNull()
  })

  it('keeps alternative viewport gates on distinct value slots', () => {
    const compiled = plan('tween width:80 below:md, tween width:140 above:md')
    expect(compiled.keyframeNames).toHaveLength(2)
    expect(compiled.keyframeNames[0]).not.toBe(compiled.keyframeNames[1])
    expect(compiled.warnings).toEqual([])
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
