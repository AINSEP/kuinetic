// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { PrepareContext } from '../src/core/effect-context.js'
import { createParams } from '../src/core/js-params.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import {
  build,
  el,
  fakeRoot,
  fakeScheduler,
  reporter,
  scheduler,
  stubRect,
  stubRectWithSpacer,
} from './support/scroll-mechanics-harness.js'
import { catalogRegistry } from './support/registry.js'

/*
 * The managed contract: `data-kui` on the outer element, `target:` naming the row that moves, and
 * no page CSS. The three boxes a horizontal track needs are not negotiable, but authoring them is
 * — `distance:` and the target already carry everything the library needs to write them itself.
 */
describe('horizontal-scroll, managed by target:', () => {
  const markup =
    '<div data-kui="horizontal-scroll distance:400px travel:1000px target:.rail">' +
    '<div class="rail"><i></i></div></div>'

  it('makes the host the pinned, clipping window so a max-content row cannot scroll the document', () => {
    const animator = build(markup)
    animator.start()
    const host = el()
    expect(host.style.position).toBe('sticky')
    expect(host.style.overflow).toBe('hidden')
    expect(host.style.top).toBe('var(--kui-pin-offset, 0px)')
  })

  it('reserves exactly the authored distance as scroll room, so the stage cannot disagree with it', () => {
    const animator = build(markup)
    animator.start()
    const spacer = document.querySelector('[data-kui-spacer]') as HTMLElement
    expect(spacer).not.toBeNull()
    expect(spacer.style.height).toBe('400px')
  })

  it('lays the named row out itself and translates that, not the host', () => {
    const animator = build(`<div class="outer">${markup}</div>`)
    const host = el()
    const rail = host.querySelector('.rail') as HTMLElement
    animator.start()
    // The host is sticky, so its own rect stops describing where it lives the moment it pins. The
    // anchor is the spacer the library just inserted: it sits immediately after the host and is
    // never sticky, so `spacer.top - host.height` is the host's real flow position. Stubbing the
    // *parent* instead — which this test used to do — measures a box that starts wherever the
    // section does, and reads progress the host has not reached yet.
    stubRectWithSpacer(host, -200)
    scheduler.emit(200)
    expect(rail.style.display).toBe('flex')
    expect(rail.style.width).toBe('max-content')
    expect(rail.style.translate).toBe('-500px 0')
    // The host is the window; it never moves.
    expect(host.style.translate).toBe('')
  })

  it('translates by the authored 200px instead of the measured overflow', () => {
    const animator = build(markup.replace('travel:1000px', 'travel:200px'))
    const host = el()
    const rail = el('.rail')
    Object.defineProperty(host, 'clientWidth', { value: 300 })
    Object.defineProperty(rail, 'offsetWidth', { value: 800 })

    animator.start()
    stubRectWithSpacer(host, -400)
    scheduler.emit(400)

    expect(rail.style.translate).toBe('-200px 0')
    animator.destroy()
  })

  it('hands every element back untouched on destroy, spacer included', () => {
    const animator = build(`<div class="outer">${markup}</div>`)
    const host = el()
    const rail = host.querySelector('.rail') as HTMLElement
    animator.start()
    stubRectWithSpacer(host, -200)
    scheduler.emit(200)
    animator.destroy()
    // Every property the library wrote, on both elements, and the node it inserted.
    expect(rail.style.display).toBe('')
    expect(rail.style.width).toBe('')
    expect(rail.style.translate).toBe('')
    expect(host.style.position).toBe('')
    expect(host.style.overflow).toBe('')
    expect(host.style.height).toBe('')
    expect(document.querySelector('[data-kui-spacer]')).toBeNull()
  })

  it('warns and does nothing when target: matches nothing, rather than sliding the wrapper', () => {
    const animator = build(
      '<div data-kui="horizontal-scroll distance:400px target:.missing"><div></div></div>',
    )
    stubRect(el(), -200)
    animator.start()
    scheduler.emit(200)
    expect(el().style.position).toBe('')
    expect(reporter.messages.join(' ')).toContain('matched nothing')
  })

  it('refuses the extra matches out loud when target: names more than one row, and drives the first', () => {
    /*
     * One window, one row. The host is the sticky, clipping, spacer-reserved window, and two rows
     * inside it would each measure their own travel while sharing that one window — they would
     * translate at different rates behind a single clip, which is not "all matches" behaviour, it
     * is a plural selector quietly producing a bug. Before the warning, a too-broad selector simply
     * *looked* like it had worked, because the first row moved.
     */
    const animator = build(
      '<div data-kui="horizontal-scroll distance:400px travel:1000px target:.rail">' +
        '<div class="rail" id="first"><i></i></div>' +
        '<div class="rail" id="second"><i></i></div></div>',
    )
    const host = el()
    animator.start()
    stubRectWithSpacer(host, -200)
    scheduler.emit(200)

    const messages = reporter.messages.join(' ')
    expect(messages).toContain('matched 2 elements')
    expect(messages).toContain('only the first is used')
    // Said, not silently obeyed and not silently dropped: the first row is still driven, so the
    // page the author has is the page they see, with a diagnostic pointing at the selector.
    const first = document.getElementById('first') as HTMLElement
    const second = document.getElementById('second') as HTMLElement
    expect(first.style.translate).not.toBe('')
    // The second row is not this instance's to touch — laying it out too would give the clip two
    // rows to hold at once.
    expect(second.style.translate).toBe('')
    expect(second.style.width).toBe('')
  })

  it.each(['auto', ''])('measures travel %j and tears down on a detached host', (travel) => {
    const registry = catalogRegistry()
    const resolved = registry.resolve('horizontal-scroll')!
    const detached = document.createElement('div')
    detached.innerHTML = '<div class="rail"><i></i></div>'
    // Never appended to the document, so parentElement is null. This used to be the case that
    // needed a `?? host` fallback, because the tracker was pointed at the parent; it now always
    // measures the host against its own spacer, so there is no parent to be missing. Kept as a
    // guard that the no-parent path still drives frames and releases its subscription and styles.
    expect(detached.parentElement).toBeNull()
    const sched = fakeScheduler()
    const style = createStyleLedger(detached)
    const ctx = {
      win: window,
      doc: document,
      scheduler: sched,
      rootFor: () => fakeRoot,
      invalidate: () => {},
      warn: () => {},
      style,
    } as unknown as PrepareContext
    const rail = detached.querySelector('.rail') as HTMLElement
    Object.defineProperty(detached, 'clientWidth', { value: 300 })
    Object.defineProperty(rail, 'offsetWidth', { value: 1300 })
    const instance = resolved.primitive.prepare!(detached, createParams({
      target: '.rail', distance: '400px', travel, 'offset-top': '0px',
    }), ctx)
    instance.activate()
    expect(detached.parentElement).toBeNull()
    expect(detached.nextElementSibling).toBeNull()
    expect(detached.style.position).toBe('sticky')
    expect(rail.style.display).toBe('flex')
    expect(rail.style.width).toBe('max-content')
    expect(sched.subscriberCount()).toBe(1)
    // Detached boxes have zero rects in this harness. Cache the starting offset, then advance
    // half the authored distance in the same geometry epoch to verify an actual frame update.
    sched.emit(0)
    sched.emit(200)
    expect(rail.style.translate).toBe('-500px 0')
    expect(Number(detached.style.getPropertyValue('--kui-progress'))).toBe(0.5)
    instance.destroy()
    style.restore()
    expect(sched.subscriberCount()).toBe(0)
    expect(rail.getAttribute('style') ?? '').toBe('')
    expect(detached.getAttribute('style') ?? '').toBe('')
    sched.emit(400)
    expect(rail.style.translate).toBe('')
  })
})
