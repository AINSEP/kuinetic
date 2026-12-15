// @vitest-environment jsdom
//
// DOM-level behaviour of `withIconParts` (src/effects/svg/icon-parts.ts). The CSS drift guard
// lives in `test/icon-parts.test.ts` instead — that one reads stylesheets through
// `test/support/css-sources.ts`, which must stay in the node env (the default), so it cannot
// share this file.
import { afterEach, describe, expect, it } from 'vitest'
import { bindClickToggle, withIconParts } from '../src/effects/svg/icon-parts.js'
import { createParams } from '../src/core/js-params.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import { inertInstance } from '../src/core/types.js'
import type { EffectInstance } from '../src/core/types.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { catalogRegistry } from './support/registry.js'
import { Animator } from '../src/core/animator.js'
import { createActivationBinder } from '../src/core/activation.js'
import { collectingReporter } from '../src/core/reporter.js'
import { build, CAPS, fakeRoot, idleScheduler } from './support/js-effect-harness.js'

/** A minimal `PrepareContext` with a real `AbortController`, so `ctx.signal.dispatchEvent`-style
 *  teardown (via `controller.abort()`) exercises the same path the animator's own release does. */
function fakeCtx(el: Element): { ctx: PrepareContext; abort: () => void } {
  const controller = new AbortController()
  return {
    ctx: {
      win: window,
      doc: window.document,
      reducedMotion: false,
      warn: () => {},
      style: createStyleLedger(el),
      signal: controller.signal,
    } as unknown as PrepareContext,
    abort: () => controller.abort(),
  }
}

/** Records whether — and with what — the wrapped `inner` ran, standing in for a real primitive's
 *  own `prepare` so these tests isolate `withIconParts`'s own part-stamping logic. Exposes the
 *  exact `EffectInstance` it returns so a caller can assert `withIconParts` passes it through
 *  unchanged rather than wrapping or replacing it. */
function spyInner(): {
  inner: NonNullable<Parameters<typeof withIconParts>[0]>
  calls: unknown[][]
  instance: EffectInstance
} {
  const calls: unknown[][] = []
  const instance: EffectInstance = inertInstance()
  const inner = (...args: unknown[]): EffectInstance => {
    calls.push(args)
    return instance
  }
  return { inner: inner as NonNullable<Parameters<typeof withIconParts>[0]>, calls, instance }
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('withIconParts', () => {
  it('follows the nearest expansion controller and releases the observer on reset', async () => {
    const animator = build(`<div aria-expanded="true">
      <button aria-expanded="false"><span><span data-kui="plus-to-minus"><i></i><i></i></span></span></button>
    </div>`).start()
    const button = document.querySelector('button')!
    const indicator = document.querySelector('[data-kui]')!
    const pose = 'data-kui-icon-expanded'
    try {
      expect(indicator.getAttribute(pose)).toBe('false')
      button.setAttribute('aria-expanded', 'true')
      await Promise.resolve()
      expect(indicator.getAttribute(pose)).toBe('true')
      expect(indicator.hasAttribute('aria-expanded')).toBe(false)
      expect(button.hasAttribute('data-kui-fx')).toBe(false)
      animator.reset(indicator)
      button.setAttribute('aria-expanded', 'false')
      await Promise.resolve()
      expect(indicator.hasAttribute(pose)).toBe(false)
    } finally {
      animator.destroy()
    }
  })

  it('picks up aria-expanded added to an ancestor after setup', async () => {
    const button = document.body.appendChild(document.createElement('button'))
    const indicator = button.appendChild(document.createElement('span'))
    indicator.setAttribute('data-kui-fx', 'plus-to-minus')
    const { ctx, abort } = fakeCtx(indicator)

    withIconParts(spyInner().inner)(indicator, createParams({}), ctx)
    expect(indicator.hasAttribute('data-kui-icon-expanded')).toBe(false)

    button.setAttribute('aria-expanded', 'true')
    await Promise.resolve()
    expect(indicator.getAttribute('data-kui-icon-expanded')).toBe('true')

    button.setAttribute('aria-expanded', 'false')
    await Promise.resolve()
    expect(indicator.getAttribute('data-kui-icon-expanded')).toBe('false')

    abort()
    expect(indicator.hasAttribute('data-kui-icon-expanded')).toBe(false)
    button.setAttribute('aria-expanded', 'true')
    await Promise.resolve()
    expect(indicator.hasAttribute('data-kui-icon-expanded')).toBe(false)
  })

  it('drops the mirrored pose when the controlling ancestor loses aria-expanded', async () => {
    const button = document.body.appendChild(document.createElement('button'))
    button.setAttribute('aria-expanded', 'true')
    const indicator = button.appendChild(document.createElement('span'))
    indicator.setAttribute('data-kui-fx', 'plus-to-minus')
    const { ctx, abort } = fakeCtx(indicator)

    withIconParts(spyInner().inner)(indicator, createParams({}), ctx)
    expect(indicator.getAttribute('data-kui-icon-expanded')).toBe('true')

    button.removeAttribute('aria-expanded')
    await Promise.resolve()
    expect(indicator.hasAttribute('data-kui-icon-expanded')).toBe(false)
    abort()
  })

  it('wires no click toggle when the signal is already aborted', () => {
    const button = document.body.appendChild(document.createElement('button'))
    button.setAttribute('data-kui-fx', 'hamburger-to-x')
    button.setAttribute('aria-expanded', 'false')
    const { ctx, abort } = fakeCtx(button)
    abort()
    withIconParts(spyInner().inner)(button, createParams({ toggle: 'click' }), ctx)

    button.click()
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  it("starts a late subscriber from the attribute, not the first subscriber's cached state", () => {
    const button = document.body.appendChild(document.createElement('button'))
    button.setAttribute('aria-pressed', 'false')
    const first = fakeCtx(button)
    const second = fakeCtx(button)
    const seen: [boolean, boolean][] = []
    bindClickToggle(button, 'aria-pressed', first.ctx.signal, (on, initial) => seen.push([on, initial]))
    // Another control (or the author) flips the attribute between the two bindings; the click
    // handler already treats the attribute as truth, so a second subscriber must agree with it.
    button.setAttribute('aria-pressed', 'true')
    bindClickToggle(button, 'aria-pressed', second.ctx.signal, (on, initial) => seen.push([on, initial]))

    expect(seen).toEqual([
      [false, true],
      [true, true],
    ])
    first.abort()
    second.abort()
  })

  it.each([false, true])('installs 3/2/2 decorative bars, including under reduced motion (%s)', reducedMotion => {
    document.body.innerHTML = `
      <button data-kui="hamburger-to-x" aria-expanded="false" aria-label="Menu"> </button>
      <button data-kui="plus-to-minus" aria-expanded="false" aria-label="Expand"></button>
      <button data-kui="play-to-pause" aria-pressed="false" aria-label="Play"></button>`
    const reporter = collectingReporter()
    const animator = new Animator({
      root: document.body, registry: catalogRegistry(), capabilities: { ...CAPS, reducedMotion },
      binder: createActivationBinder({ createObserver: undefined }), scheduler: idleScheduler,
      rootResolver: () => fakeRoot, reporter,
    })
    try {
      animator.start()
      const hosts = Array.from(document.querySelectorAll('button'))
      expect(hosts.map(host => host.children.length)).toEqual([3, 2, 2])
      expect(hosts.map(host => host.getAttribute('aria-label'))).toEqual(['Menu', 'Expand', 'Play'])
      expect(hosts.map(host => host.getAttribute('aria-expanded') ?? host.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false'])
      for (const { children } of hosts) {
        for (const bar of children) {
          expect(bar.matches('span.kui-generated-icon-bar[data-kui-part="bar"][aria-hidden="true"]')).toBe(true)
        }
      }
      expect(reporter.messages).toEqual([])
    } finally {
      animator.destroy()
    }
  })

  it('removes generated bars on abort without duplicates on remount', () => {
    const host = document.body.appendChild(document.createElement('button'))
    host.setAttribute('data-kui-fx', 'hamburger-to-x')
    const comment = host.appendChild(document.createComment('authored'))
    const prepare = withIconParts(spyInner().inner)
    const first = fakeCtx(host)
    prepare(host, createParams({}), first.ctx)
    const owned = Array.from(host.children)
    const authored = host.appendChild(document.createElement('span'))
    first.abort()
    expect(Array.from(host.childNodes)).toEqual([comment, authored])
    authored.remove()
    const second = fakeCtx(host)
    prepare(host, createParams({}), second.ctx)
    expect(host.children).toHaveLength(3)
    expect(owned.every(bar => !bar.isConnected)).toBe(true)
    second.abort()
    expect(host.firstChild).toBe(comment)
    expect(host.children).toHaveLength(0)
  })

  it('restores click-owned disclosure attributes and removes the listener on reset under reduced motion', () => {
    document.body.innerHTML = `
      <button data-kui="plus-to-minus toggle:click" aria-controls="answer" aria-expanded="true" aria-label="Details"></button>
      <p id="answer" hidden="until-found">Details</p>`
    const host = document.querySelector('button')!
    const panel = document.getElementById('answer')!
    const reporter = collectingReporter()
    const animator = new Animator({
      root: document.body, registry: catalogRegistry(), capabilities: { ...CAPS, reducedMotion: true },
      binder: createActivationBinder({ createObserver: undefined }), scheduler: idleScheduler,
      rootResolver: () => fakeRoot, reporter,
    })
    try {
      animator.start()
      expect(panel.hasAttribute('hidden')).toBe(false)
      expect(host.getAttribute('aria-label')).toBe('Collapse')
      host.click()
      expect(host.getAttribute('aria-expanded')).toBe('false')
      expect(host.getAttribute('aria-label')).toBe('Expand')
      expect(panel.getAttribute('hidden')).toBe('')

      animator.reset(host)
      host.click()
      expect(host.getAttribute('aria-expanded')).toBe('true')
      expect(host.getAttribute('aria-label')).toBe('Details')
      expect(panel.getAttribute('hidden')).toBe('until-found')
      expect(reporter.messages).toEqual([])
    } finally {
      animator.destroy()
    }
  })

  it('updates the play label and pressed state while leaving aria-controls app-owned', () => {
    document.body.innerHTML = `
      <button data-kui-fx="play-to-pause" aria-controls="player" aria-label="Start media"></button>
      <div id="player" hidden="until-found"></div>`
    const button = document.querySelector('button')!
    const player = document.getElementById('player')!
    const { ctx, abort } = fakeCtx(button)
    withIconParts(spyInner().inner)(button, createParams({ toggle: 'click' }), ctx)
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(button.getAttribute('aria-label')).toBe('Play')

    button.click()
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(button.getAttribute('aria-label')).toBe('Pause')
    expect(player.getAttribute('hidden')).toBe('until-found')

    abort()
    expect(button.hasAttribute('aria-pressed')).toBe(false)
    expect(button.getAttribute('aria-label')).toBe('Start media')
  })

  it.each([false, true])('toggles the menu button without a panel and preserves its label (detached: %s)', detached => {
    const button = document.createElement('button')
    button.setAttribute('data-kui-fx', 'hamburger-to-x')
    button.setAttribute('aria-label', 'Menu')
    if (detached) button.setAttribute('aria-controls', 'menu')
    else document.body.append(button)
    const { ctx, abort } = fakeCtx(button)
    withIconParts(spyInner().inner)(button, createParams({ toggle: 'click' }), ctx)
    expect(button.getAttribute('aria-expanded')).toBe('false')

    button.click()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(button.getAttribute('aria-label')).toBe('Menu')

    abort()
    expect(button.hasAttribute('aria-expanded')).toBe(false)
  })

  it('leaves click state app-owned on an SVG icon', () => {
    document.body.innerHTML = '<svg data-kui-fx="play-to-pause" aria-pressed="false" aria-label="Custom"><path/></svg>'
    const icon = document.querySelector('svg')!
    const { ctx, abort } = fakeCtx(icon)
    withIconParts(spyInner().inner)(icon, createParams({ toggle: 'click' }), ctx)
    icon.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(icon.getAttribute('aria-pressed')).toBe('false')
    expect(icon.getAttribute('aria-label')).toBe('Custom')
    abort()
  })

  it('leaves nonempty buttons, authored bars, and dots on their existing paths', () => {
    const prepare = withIconParts(spyInner().inner)
    const button = document.createElement('button')
    button.setAttribute('data-kui-fx', 'hamburger-to-x')
    button.textContent = 'Menu'
    prepare(button, createParams({}), fakeCtx(button).ctx)
    expect(button.innerHTML).toBe('Menu')
    button.innerHTML = '<span class="kui-bar"></span><span class="kui-bar"></span>'
    const authored = button.innerHTML
    prepare(button, createParams({}), fakeCtx(button).ctx)
    expect(button.innerHTML).toBe(authored)
    const dots = createParams({ parts: 'dots' })
    button.replaceChildren()
    const empty = fakeCtx(button)
    prepare(button, dots, empty.ctx)
    expect(button.children).toHaveLength(0)
    empty.abort()
    button.innerHTML = '<span></span><span></span><span></span><span></span>'
    const populated = fakeCtx(button)
    prepare(button, dots, populated.ctx)
    expect(button.getAttribute('data-kui-icon-parts')).toBe('dots')
    expect(button.querySelectorAll('[data-kui-part="bar"]')).toHaveLength(4)
    expect(button.querySelector('.kui-generated-icon-bar')).toBeNull()
    populated.abort()
  })

  it.each([false, true])('keeps dot geometry installed under reduced motion through Animator (classes: %s)', classed => {
    document.body.innerHTML = '<button data-kui="hamburger-to-x parts:dots 260ms" aria-expanded="false"></button>'
    const host = document.querySelector('button')!
    host.innerHTML = Array.from({ length: 4 }, () => `<span${classed ? ' class="kui-bar"' : ''}></span>`).join('')
    const reporter = collectingReporter()
    const animator = new Animator({
      root: document.body, registry: catalogRegistry(), capabilities: { ...CAPS, reducedMotion: true },
      binder: createActivationBinder({ createObserver: undefined }), scheduler: idleScheduler,
      rootResolver: () => fakeRoot, reporter,
    })
    try {
      animator.start()
      expect(host.getAttribute('data-kui-icon-parts')).toBe('dots')
      expect(host.querySelectorAll(classed ? '.kui-bar' : '[data-kui-part="bar"]')).toHaveLength(4)
      expect(host.getAttribute('aria-expanded')).toBe('false')
      expect(reporter.messages).toEqual([])
    } finally {
      animator.destroy()
    }
    expect(host.hasAttribute('data-kui-icon-parts')).toBe(false)
  })

  it.each([false, true])('opts four dots in, restores the marker, and keeps aria app-owned (classes: %s)', classed => {
    const registry = catalogRegistry()
    const plan = compile(parse('hamburger-to-x parts:dots 260ms'), registry, 'time')
    expect(plan.warnings).toEqual([])
    const host = document.body.appendChild(document.createElement('button'))
    host.innerHTML = Array.from({ length: 4 }, () => `<span${classed ? ' class="kui-bar"' : ''}></span>`).join('')
    host.setAttribute('data-kui-icon-parts', 'authored')
    host.setAttribute('aria-expanded', 'false')
    const before = host.outerHTML
    const { ctx, abort } = fakeCtx(host)
    const prepared = registry.resolve('hamburger-to-x')!.primitive.prepare!(host, createParams(plan.jsEffects[0]!.spec.params), ctx)
    expect(host.getAttribute('data-kui-icon-parts')).toBe('dots')
    expect(host.querySelectorAll(classed ? '.kui-bar' : '[data-kui-part="bar"]')).toHaveLength(4)
    host.click()
    expect(host.getAttribute('aria-expanded')).toBe('false')
    host.setAttribute('aria-expanded', 'true')
    expect(host.children).toHaveLength(4)
    host.setAttribute('aria-expanded', 'false')
    prepared.destroy()
    abort()
    expect(host.outerHTML).toBe(before)
    const plain = compile(parse('hamburger-to-x'), registry, 'time')
    expect(plain.warnings).toEqual([])
    expect(plain.vars).not.toHaveProperty('--kui-icon-parts')
    expect(plan.channels).toEqual(plain.channels)
    expect(compile(parse('hamburger-to-x parts:dots, draw-stroke'), registry, 'time').warnings).toEqual([])
    registry.resolve('hamburger-to-x')!.primitive.prepare!(host, createParams(plain.jsEffects[0]!.spec.params), fakeCtx(host).ctx)
    expect(host.getAttribute('data-kui-icon-parts')).toBe('authored')
  })

  it('stamps data-kui-part="bar" on class-free positional children', () => {
    const host = document.createElement('button')
    host.innerHTML = '<span></span><span></span><span></span>'
    document.body.append(host)
    const { ctx } = fakeCtx(host)

    withIconParts(spyInner().inner)(host, createParams({}), ctx)

    const bars = host.querySelectorAll("[data-kui-part='bar']")
    expect(bars.length).toBe(3)
  })

  it('skips a label sibling that carries its own text', () => {
    const host = document.createElement('button')
    host.innerHTML = '<span></span><span></span><span aria-hidden="true">Menu</span>'
    document.body.append(host)
    const { ctx } = fakeCtx(host)

    withIconParts(spyInner().inner)(host, createParams({}), ctx)

    expect(host.querySelectorAll("[data-kui-part='bar']").length).toBe(2)
    const label = host.lastElementChild
    expect(label).not.toBeNull()
    expect(label?.hasAttribute('data-kui-part')).toBe(false)
  })

  it("reads an <svg>-only host's drawable children as the bars, in document order", () => {
    const host = document.createElement('button')
    host.innerHTML =
      '<svg><circle cx="1" cy="1" r="1"></circle><rect x="0" y="0" width="1" height="1"></rect></svg>'
    document.body.append(host)
    const { ctx } = fakeCtx(host)

    withIconParts(spyInner().inner)(host, createParams({}), ctx)

    const bars = host.querySelectorAll("[data-kui-part='bar']")
    expect(Array.from(bars).map((b) => b.tagName.toLowerCase())).toEqual(['circle', 'rect'])
  })

  it('leaves an already-classed host untouched', () => {
    const host = document.createElement('button')
    host.innerHTML = '<span class="kui-bar"></span><span class="kui-bar"></span>'
    document.body.append(host)
    const before = host.outerHTML
    const { ctx } = fakeCtx(host)

    withIconParts(spyInner().inner)(host, createParams({}), ctx)

    expect(host.outerHTML).toBe(before)
  })

  it('restores every stamped attribute on ctx.signal abort — outerHTML is byte-identical', () => {
    const host = document.createElement('button')
    host.innerHTML = '<span></span><span></span>'
    document.body.append(host)
    const before = host.outerHTML
    const { ctx, abort } = fakeCtx(host)

    withIconParts(spyInner().inner)(host, createParams({}), ctx)
    expect(host.outerHTML).not.toBe(before) // sanity: the stamp actually happened first

    abort()
    expect(host.outerHTML).toBe(before)
  })

  it('does not stamp, and does not throw, when there are no candidate bars', () => {
    const host = document.createElement('button')
    document.body.append(host)
    const { ctx } = fakeCtx(host)

    expect(() => withIconParts(spyInner().inner)(host, createParams({}), ctx)).not.toThrow()
    expect(host.querySelectorAll("[data-kui-part='bar']").length).toBe(0)
  })

  it('always calls inner with the same (el, params, ctx) and returns its instance', () => {
    const host = document.createElement('button')
    host.innerHTML = '<span></span>'
    document.body.append(host)
    const { ctx } = fakeCtx(host)
    const params = createParams({})
    const { inner, calls, instance } = spyInner()

    const result = withIconParts(inner)(host, params, ctx)

    expect(calls).toEqual([[host, params, ctx]])
    expect(result).toBe(instance)
  })
})
