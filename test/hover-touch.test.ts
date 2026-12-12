// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createActivationBinder } from '../src/core/activation.js'
import { Animator } from '../src/core/animator.js'
import { collectingReporter } from '../src/core/reporter.js'
import { CAPS } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

function pointer(target: Element, type: string, pointerType = 'touch'): void {
  target.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerType, isPrimary: true }))
}

it('plays once on a tap when the same element also has a contact hover preset', async () => {
  document.body.innerHTML = `
    <button id="trigger" data-kui="pop">
      <span id="target" data-kui="fade-up, pop on:hover/unhover via:#trigger">Open</span>
    </button>`
  const source = document.querySelector('#trigger')!
  const target = document.querySelector('#target')!
  const press = 'data-kui-touch-press'
  const started = vi.fn()
  const animator = new Animator({
    root: document.body, registry: catalogRegistry(), capabilities: CAPS, reporter: collectingReporter(),
  })
  try {
    animator.start()
    const ready = new Promise<void>((resolve) => target.addEventListener('kui:finish', () => resolve(), { once: true }))
    // Arm the preset's contact listener before delivering the tap.
    animator.activate(target)
    await ready
    target.addEventListener('kui:start', started)

    pointer(target, 'pointerenter')
    pointer(target, 'pointerdown')
    expect(target.hasAttribute(press)).toBe(false)
    expect(source.hasAttribute(press)).toBe(true)
    expect(started).not.toHaveBeenCalled()
    pointer(target, 'pointerup')
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    pointer(target, 'pointerleave')
    expect(started).toHaveBeenCalledOnce()
    expect(animator.stateOf(target)?.direction).toBe('forward')
    expect(target.hasAttribute(press)).toBe(false)
    expect(source.hasAttribute(press)).toBe(false)
  } finally {
    animator.destroy()
    document.body.replaceChildren()
  }
})

it('ignores touch crossings and cancelled gestures, then toggles once per tap', () => {
  const binder = createActivationBinder()
  const target = document.createElement('button')
  const activate = vi.fn()
  const deactivate = vi.fn()
  const release = binder.bind(target, 'hover/unhover', { threshold: '0%', activate, deactivate })

  pointer(target, 'pointerenter')
  pointer(target, 'pointerdown')
  pointer(target, 'pointercancel')
  pointer(target, 'pointerleave')
  target.dispatchEvent(new MouseEvent('click', { detail: 1 }))
  expect(activate).not.toHaveBeenCalled()
  expect(deactivate).not.toHaveBeenCalled()

  pointer(target, 'pointerdown')
  target.dispatchEvent(new FocusEvent('focusin'))
  expect(activate).not.toHaveBeenCalled()
  target.dispatchEvent(new MouseEvent('click', { detail: 1 }))
  expect(activate).toHaveBeenCalledOnce()

  pointer(target, 'click')
  expect(deactivate).toHaveBeenCalledOnce()
  expect(activate).toHaveBeenCalledOnce()

  release()
  pointer(target, 'click')
  expect(activate).toHaveBeenCalledOnce()
})

it('still accepts real hover and keyboard focus and disregards touch-generated focus', () => {
  const binder = createActivationBinder()
  const target = document.createElement('button')
  const activate = vi.fn()
  const deactivate = vi.fn()
  binder.bind(target, 'hover/unhover', { threshold: '0%', activate, deactivate })
  pointer(target, 'click')
  pointer(target, 'pointerenter', 'mouse')
  pointer(target, 'pointerleave', 'mouse')
  expect(activate).toHaveBeenCalledTimes(2)
  expect(deactivate).toHaveBeenCalledOnce()

  target.dispatchEvent(Object.assign(new FocusEvent('focusin'), { sourceCapabilities: { firesTouchEvents: true } }))
  expect(activate).toHaveBeenCalledTimes(2)
  target.dispatchEvent(new FocusEvent('focusin'))
  target.dispatchEvent(new FocusEvent('focusout'))
  expect(activate).toHaveBeenCalledTimes(3)
  expect(deactivate).toHaveBeenCalledTimes(2)

  pointer(target, 'click')
  expect(activate).toHaveBeenCalledTimes(4)
  binder.destroy()

  pointer(target, 'click')
  expect(activate).toHaveBeenCalledTimes(4)
  expect(deactivate).toHaveBeenCalledTimes(2)
})

it('lets other exit types keep their own delivery', () => {
  const binder = createActivationBinder()
  const target = document.createElement('div')
  const activate = vi.fn()
  const deactivate = vi.fn()
  binder.bind(target, 'hover/blur', { threshold: '0%', activate, deactivate })
  pointer(target, 'click')
  target.dispatchEvent(new FocusEvent('focusout'))
  expect(activate).toHaveBeenCalledOnce()
  expect(deactivate).toHaveBeenCalledOnce()
  binder.destroy()
})

it('does not turn raw pointerenter into tap handling', () => {
  const binder = createActivationBinder()
  const target = document.createElement('div')
  const activate = vi.fn()
  binder.bind(target, 'pointerenter', { threshold: '0%', activate })
  pointer(target, 'click')
  expect(activate).not.toHaveBeenCalled()
  pointer(target, 'pointerenter')
  expect(activate).toHaveBeenCalledOnce()
  binder.destroy()
})

it('accepts focus-visible reached during a touch press and ignores keyboard clicks as taps', () => {
  const binder = createActivationBinder()
  const target = document.createElement('button')
  document.body.append(target)
  const activate = vi.fn()
  binder.bind(target, 'hover', { threshold: '0%', activate })
  try {
    pointer(target, 'pointerdown')
    target.focus()
    expect(target.matches(':focus-visible')).toBe(true)
    expect(activate).toHaveBeenCalledOnce()
    target.dispatchEvent(new MouseEvent('click', { detail: 0 }))
    expect(activate).toHaveBeenCalledOnce()
  } finally {
    binder.destroy()
    target.remove()
  }
})

it('ignores touch pointer crossings for a standalone unhover', () => {
  const binder = createActivationBinder()
  const target = document.createElement('button')
  const activate = vi.fn()
  binder.bind(target, 'unhover', { threshold: '0%', activate })
  pointer(target, 'pointerleave')
  expect(activate).not.toHaveBeenCalled()
  pointer(target, 'pointerleave', 'mouse')
  expect(activate).toHaveBeenCalledOnce()
  binder.destroy()
})
