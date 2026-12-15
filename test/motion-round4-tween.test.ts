// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { createParams } from '../src/core/js-params.js'
import { collectingReporter } from '../src/core/reporter.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import { prepareToggle } from '../src/effects/tween/toggle.js'
import type { TweenGroup } from '../src/effects/tween/properties.js'
import { catalogRegistry } from './support/registry.js'
import { animatorOverBody } from './support/js-effect-harness.js'

const registry = catalogRegistry()
const plan = (markup: string) => compile(parse(markup), registry, 'time')
const markup = [
  'tween border-radius:50% rotate:90deg toggle:true 700ms ease:spring',
  "tween border-radius:'0,50%,20%,0' rotate:'0,90,180,0' 1600ms on:click",
  'tween y:-60 toggle:true 900ms ease:bounce',
  'tween x:140 toggle:true 900ms ease:spring',
]

describe('round 4 tween', () => {
  it('reads the current style on first activation and restores the resolved slots on reset', () => {
    const el = document.createElement('div')
    el.style.translate = '10px 25%'
    el.style.rotate = '30deg'
    el.style.opacity = '0.75'
    el.setAttribute('data-kui', 'tween x:"+=100" y:-=20px rotate:+=45 opacity:-=25% on:manual')
    document.body.append(el)
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      expect(el.style.getPropertyValue('--kui-tween-x')).toBe('')
      expect(el.style.getPropertyValue('--kui-tween-to-translate-ready')).toBe('none')
      el.style.translate = '35px 25%'
      animator.activate(el)
      expect(el.style.getPropertyValue('--kui-tween-x')).toBe('135px')
      expect(el.style.getPropertyValue('--kui-tween-y')).toBe('calc(25% - 20px)')
      expect(el.style.getPropertyValue('--kui-tween-rotate')).toBe('75deg')
      expect(el.style.getPropertyValue('--kui-tween-opacity')).toBe('0.5')
      expect(el.style.getPropertyValue('--kui-tween-to-translate-ready')).toBe('kui-tween-to-translate')
      expect(reporter.messages).toEqual([])
      animator.reset(el)
      expect(el.style.getPropertyValue('--kui-tween-x')).toBe('')
      expect(el.style.getPropertyValue('--kui-tween-to-translate-ready')).toBe('')
      expect(el.style.translate).toBe('35px 25%')
    } finally {
      animator.destroy()
      el.remove()
    }
  })

  it('offsets a from-tween and respects an absolute scale axis override', () => {
    const el = document.createElement('div')
    el.style.scale = '2 3'
    el.setAttribute('data-kui', 'tween-from scale:+=50% scale-x:4 on:load')
    document.body.append(el)
    const animator = animatorOverBody().start()
    try {
      expect(el.style.getPropertyValue('--kui-tween-from-scale-x')).toBe('4')
      expect(el.style.getPropertyValue('--kui-tween-from-scale-y')).toBe('3.5')
    } finally {
      animator.destroy()
      el.remove()
    }
  })

  it('resolves filter offsets from the matching function or its identity', () => {
    const el = document.body.appendChild(document.createElement('div'))
    el.style.filter = 'blur(8px) brightness(0.5)'
    el.setAttribute('data-kui', 'tween blur:-=-2px brightness:+=-25% saturate:+=50% on:manual')
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      animator.activate(el)
      expect(el.style.getPropertyValue('--kui-tween-blur')).toBe('10px')
      expect(el.style.getPropertyValue('--kui-tween-brightness')).toBe('0.25')
      expect(el.style.getPropertyValue('--kui-tween-saturate')).toBe('1.5')
      expect(reporter.messages).toEqual([])
    } finally {
      animator.destroy()
      el.remove()
    }
  })

  it.each(['blur(2px) blur(8px)', 'blur(2px)'])('leaves a relative filter at rest if it cannot subtract from %s', (filter) => {
    const el = document.body.appendChild(document.createElement('div'))
    el.style.filter = filter
    el.setAttribute('data-kui', 'tween blur:-=4 opacity:0.5 on:manual')
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      animator.activate(el)
      expect(el.style.filter).toBe(filter)
      expect(el.style.getPropertyValue('--kui-tween-blur')).toBe('')
      expect(el.style.getPropertyValue('--kui-tween-to-filter-ready')).toBe('none')
      expect(el.style.getPropertyValue('--kui-tween-opacity')).toBe('0.5')
      expect(reporter.messages.join()).toContain('parameter "blur": cannot resolve a relative tween')
    } finally {
      animator.destroy()
      el.remove()
    }
  })

  it.each([
    ['x', '10', 'translate: none', '10px'],
    ['y', '10', 'translate: 12px', '10px'],
    ['scale-x', '50%', 'scale: 2', '2.5'],
    ['rotate', '10', 'rotate: z 30deg', '40deg'],
    ['rotate', '10', 'rotate: 0 0 1 30deg', '40deg'],
  ])('resolves a relative %s offset of %s against %s', (key, amount, style, expected) => {
    const el = document.body.appendChild(document.createElement('div'))
    el.setAttribute('style', style)
    el.setAttribute('data-kui', `tween ${key}:+=${amount} on:manual`)
    const animator = animatorOverBody().start()
    try {
      animator.activate(el)
      expect(el.style.getPropertyValue(`--kui-tween-${key}`)).toBe(expected)
    } finally {
      animator.destroy()
      el.remove()
    }
  })

  it('uses CSS.supports to resolve a custom property whose base is a length expression', () => {
    const el = document.body.appendChild(document.createElement('div'))
    const endpoint = 'calc(calc(50% - 10px) + 5px)'
    const supports = vi.fn((property: string, value: string) => property === 'left' && value === endpoint)
    vi.stubGlobal('CSS', { supports })
    el.style.setProperty('--measure', 'calc(50% - 10px)')
    el.setAttribute('data-kui', 'tween --measure:+=5px on:manual')
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      animator.activate(el)
      expect(supports).toHaveBeenCalledWith('left', endpoint)
      expect(el.style.getPropertyValue('--measure')).toBe(endpoint)
      expect(reporter.messages).toEqual([])
      animator.reset(el)
      expect(el.style.getPropertyValue('--measure')).toBe('calc(50% - 10px)')
    } finally {
      animator.destroy()
      el.remove()
      vi.unstubAllGlobals()
    }
  })

  it.each([['', '5px'], ['0.5', '5px'], ['12px', '4qu'], ['9e188', '9e188'], ['url(#marker)', '1']])(
    'keeps a custom property at its resting value %s when it cannot add %s', (base, delta) => {
      const el = document.body.appendChild(document.createElement('div'))
      el.style.setProperty('--measure', base)
      el.setAttribute('data-kui', `tween --measure:+=${delta} on:manual`)
      const reporter = collectingReporter()
      const animator = animatorOverBody(reporter).start()
      try {
        animator.activate(el)
        const name = plan(`tween --measure:+=${delta}`).keyframeNames[0]!
        expect(el.style.getPropertyValue(`--${name}-ready`)).toBe('none')
        expect(el.style.getPropertyValue('--measure')).toBe(base)
        expect(reporter.messages.join()).toContain('parameter "--measure": cannot resolve a relative tween')
      } finally {
        animator.destroy()
        el.remove()
      }
    },
  )

  it('leaves properties at rest when an offset or its computed base is invalid', () => {
    const el = document.createElement('div')
    el.style.translate = '35px'
    el.style.rotate = 'x 30deg'
    el.style.setProperty('--gap', '2s')
    el.setAttribute('data-kui', 'tween x:+=oops rotate:+=45deg --gap:+=10px on:manual')
    document.body.append(el)
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    try {
      animator.activate(el)
      expect(reporter.messages.join()).toContain('parameter "x": invalid relative tween offset')
      expect(reporter.messages.join()).toContain('parameter "rotate": cannot resolve a relative tween')
      expect(reporter.messages.join()).toContain('parameter "--gap": cannot resolve a relative tween')
      expect(el.style.animationName).not.toContain('kui-tween-to-translate')
      expect(el.style.getPropertyValue('--kui-tween-to-rotate-ready')).toBe('none')
      expect(el.style.getPropertyValue('--kui-tween-rotate')).toBe('')
      expect(el.style.translate).toBe('35px')
      expect(el.style.rotate).toBe('x 30deg')
      expect(el.style.getPropertyValue('--gap')).toBe('2s')
    } finally {
      animator.destroy()
      el.remove()
    }
  })

  it('re-resolves the endpoint when replay remounts the tween', () => {
    const el = document.createElement('div')
    el.style.translate = '20px'
    el.setAttribute('data-kui', 'tween x:+=15 on:manual')
    document.body.append(el)
    const animator = animatorOverBody().start()
    try {
      animator.activate(el)
      expect(el.style.getPropertyValue('--kui-tween-x')).toBe('35px')
      animator.reset(el)
      expect(el.style.getPropertyValue('--kui-tween-x')).toBe('')
      el.style.translate = '50px'
      animator.replay(el)
      expect(el.style.getPropertyValue('--kui-tween-x')).toBe('65px')
    } finally {
      animator.destroy()
      el.remove()
    }
  })

  it('re-reads a relative toggle destination after returning to rest', () => {
    const el = document.createElement('div')
    el.style.borderRadius = '8px'
    el.setAttribute('data-kui', 'tween border-radius:+=4px toggle:true on:load')
    document.body.append(el)
    const animator = animatorOverBody().start()
    try {
      el.click()
      expect(el.style.getPropertyValue('--kui-tween-border-radius')).toBe('12px')
      el.click()
      el.style.borderRadius = '16px'
      el.click()
      expect(el.style.getPropertyValue('--kui-tween-border-radius')).toBe('20px')
    } finally {
      animator.destroy()
      el.remove()
    }
  })

  it.each(['x:+=', 'x:+=45deg', 'z:-=10%', 'color:+=red', "x:'0,+=10'", '--gap:+=auto', '--gap:+=1e500px'])(
    'warns about unsupported relative values in %s',
    (source) => {
      const compiled = plan(`tween ${source}`)
      expect(compiled.warnings.join()).toContain('relative')
      expect(compiled.jsEffects).toEqual([])
    },
  )

  it('lets a tween with perspective reverse its CSS animation', () => {
    document.body.innerHTML = '<div><div data-kui="tween z:140px perspective:700px on:hover/unhover"></div></div>'
    const reporter = collectingReporter()
    const animator = animatorOverBody(reporter).start()
    const target = document.querySelector('[data-kui]')!
    try {
      expect(animator.stateOf(target)?.instances.map((instance) => instance.setupOnly)).toEqual([undefined, true])
      animator.activate(target)
      animator.deactivate(target)
      expect(reporter.messages.join()).not.toContain('effect cannot play backwards')
    } finally {
      animator.destroy()
    }
  })

  it('tween owns pivot and shared perspective', () => {
    const source = 'tween z:140px origin:top perspective:700px, tween rotate:15deg'
    const compiled = plan(source)
    expect(compiled.warnings).toEqual([])
    expect(compiled.channels).toEqual(expect.arrayContaining(['translate', 'rotate', 'transform-origin']))
    expect(compiled.declarations['animation-name']).toBe('kui-tween-to-translate, kui-tween-to-rotate')

    const stage = document.createElement('div')
    const first = document.createElement('div')
    const second = document.createElement('div')
    stage.style.setProperty('perspective', '900px', 'important')
    first.style.transformOrigin = 'left'
    first.setAttribute('data-kui', source)
    second.setAttribute('data-kui', 'tween-from z:40px origin:bottom perspective:600px')
    stage.append(first, second)
    document.body.append(stage)
    const animator = animatorOverBody().start()
    try {
      expect(first.style.transformOrigin).toBe('top')
      expect(second.style.transformOrigin).toBe('bottom')
      expect(first.style.perspective).toBe('')
      expect(stage.style.perspective).toBe('600px')
      animator.reset(second)
      expect(second.style.transformOrigin).toBe('')
      expect(stage.style.perspective).toBe('700px')
      animator.reset(first)
      expect(first.style.transformOrigin).toBe('left')
      expect(stage.style.perspective).toBe('900px')
      expect(stage.style.getPropertyPriority('perspective')).toBe('important')
    } finally {
      animator.destroy()
      stage.remove()
    }
  })

  it('uses defined curve tokens in every holding example', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/css/base.css'), 'utf8')
    for (const source of markup) for (const [, name] of source.matchAll(/\bease:([\w-]+)/g)) {
      expect(css, name).toContain(`--kui-ease-${name}:`)
    }
  })
  it('toggles through the real Animator on repeated clicks for each activation spelling', () => {
    for (const activation of ['on:click', 'on:load', '']) {
      const el = document.createElement('div')
      el.setAttribute('data-kui', `tween x:50 toggle:true 100ms ${activation}`)
      document.body.append(el)
      const animator = animatorOverBody().start()
      try {
        el.click()
        expect(el.style.translate, activation).toContain('var(--kui-tween-x, 0)')
        el.click()
        expect(el.style.translate, activation).toBe('')
        el.click()
        expect(el.style.translate, activation).toContain('var(--kui-tween-x, 0)')
      } finally {
        animator.destroy()
        expect(el.hasAttribute('style')).toBe(false)
        el.remove()
      }
    }
  })
  it('returns to the current stylesheet after a theme change, with no captured style read', () => {
    const sheet = document.createElement('style')
    sheet.textContent = '.round4-rest { border-radius: 8px; }'
    document.head.append(sheet)
    const el = document.createElement('div')
    el.className = 'round4-rest'
    el.setAttribute('data-kui', 'tween border-radius:50% toggle:true on:load')
    document.body.append(el)
    const animator = animatorOverBody().start()
    try {
      el.click()
      sheet.textContent = '.round4-rest { border-radius: 24px; }'
      el.click()
      expect(el.style.borderRadius).toBe('')
      expect(window.getComputedStyle(el).borderRadius).toBe('24px')
    } finally {
      animator.destroy()
      el.remove()
      sheet.remove()
    }
  })
  it('keeps touched toggle groups out of synthesized inline parameters', () => {
    const toggled = plan('tween x:50 opacity:0 toggle:true')
    expect(Object.keys(toggled.vars).filter((key) => /-(?:translate|opacity)-toggle$/.test(key))).toEqual([])
  })
  it.each(markup)('compiles the exact holding markup without warnings: %s', (source) => {
    expect(plan(source).warnings).toEqual([])
  })
  it('uses a spring transition on only the opted-in properties and retains normal tweens', () => {
    const toggled = plan(markup[0]!)
    expect(toggled.declarations['animation-name']).toBeUndefined()
    expect(toggled.transition).toContain('border-radius')
    expect(toggled.transition).toContain('var(--kui-tween-border-radius-ease,')
    expect(toggled.vars['--kui-tween-ease']).toBe('var(--kui-ease-spring, ease-out)')
    expect(plan('tween x:140').transition).toBeUndefined()
    expect(plan('tween x:140').jsEffects).toEqual([])
    expect(plan('tween x:140').declarations['animation-name']).toBe('kui-tween-to-translate')
    expect(plan('tween border-radius:50%, fade-in').warnings).toEqual([])
    expect(plan('tween widht:100 heigth:100').warnings.join(' ')).toContain('unknown parameter')
  })
  it.each(["tween x:'0,10' toggle:true", 'tween-from x:10 toggle:true'])('refuses unsupported toggles: %s', (source) => {
    expect(plan(source).warnings.join(' ')).toContain('toggle:true needs a scalar tween')
    expect(plan(source).transition).toBeUndefined()
  })
  it('writes destinations on rapid clicks, keeps the resting state, and removes its listener', () => {
    const el = document.createElement('div')
    el.style.setProperty('border-radius', '8px')
    const style = createStyleLedger(el)
    const ctx = { win: window, style } as unknown as PrepareContext
    const stop = prepareToggle(el, ['border-radius'], ctx, { properties: [] })
    el.click()
    expect(el.style.borderRadius).toBe('var(--kui-tween-border-radius, 0px)')
    el.click()
    expect(el.style.borderRadius).toBe('8px')
    el.click()
    stop()
    style.restore()
    el.click()
    expect(el.style.borderRadius).toBe('8px')
  })
  it('constructs grouped destinations without touching unused channels', () => {
    const set = vi.fn()
    const el = document.createElement('div')
    const groups: TweenGroup[] = ['translate', 'rotate', 'scale', 'opacity', 'filter', 'color', 'background']
    const stop = prepareToggle(el, groups,
      { win: window, style: { set } } as unknown as PrepareContext, { properties: [] })
    el.click()
    expect(set.mock.calls.map(([key]) => key)).toEqual(['translate', 'rotate', 'scale', 'opacity', 'filter', 'color', 'background-color'])
    expect(set.mock.calls.find(([key]) => key === 'scale')![1]).toContain('var(--kui-tween-scale-x, var(--kui-tween-scale, 1))')
    expect(set.mock.calls.find(([key]) => key === 'filter')![1]).toContain('blur(var(--kui-tween-blur, 0px))')
    stop()
  })
  it('installs the opt-in variant through the compiled plan', () => {
    const set = vi.fn()
    const el = document.createElement('div')
    const entry = plan('tween opacity:0 toggle:true on:load').jsEffects[0]!
    const instance = entry.variant!.prepare!(el, createParams({}),
      { win: window, style: { set } } as unknown as PrepareContext)
    instance.activate()
    el.click()
    expect(set).toHaveBeenCalledOnce()
    instance.destroy()
  })
})
