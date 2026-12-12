// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createActivationBinder } from '../src/core/activation.js'
import { Animator } from '../src/core/animator.js'
import { CAPS } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

let animator: Animator | undefined
afterEach(() => {
  animator?.destroy()
  document.body.replaceChildren()
})

function setup(): { target: HTMLElement; enter(): void; finish(): void; reverse: ReturnType<typeof vi.fn> } {
  document.body.innerHTML = '<div data-kui="fade-up on:enter-hover"></div>'
  const target = document.body.firstElementChild as HTMLElement
  const reverse = vi.fn()
  let finish!: () => void
  const makeCompletion = (): Promise<void> => new Promise<void>((resolve) => { finish = resolve })
  let finished = makeCompletion()
  target.getAnimations = () => [{ animationName: 'kui-in-up', playState: 'finished', finished, reverse }] as unknown as Animation[]
  target.addEventListener('kui:start', () => {
    // A new CSS run gives the replay its own promise.
    queueMicrotask(() => { finished = makeCompletion() })
  })
  let enter!: () => void
  const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() } as unknown as IntersectionObserver
  const binder = createActivationBinder({
    createObserver(callback) {
      enter = () => callback([{ target, isIntersecting: true }] as unknown as IntersectionObserverEntry[], observer)
      return observer
    },
  })
  animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS, binder })
  animator.start()
  const firstFinish = finish
  return { target, enter, finish: firstFinish, reverse }
}

it('waits for the entrance to finish, restarts on hover, and tears down the replay listener', async () => {
  const { target, enter, finish, reverse } = setup()
  const starts = vi.fn()
  const finished = new Promise<void>((resolve) => target.addEventListener('kui:finish', () => resolve(), { once: true }))
  target.addEventListener('kui:start', starts)
  const hover = (): void => { target.dispatchEvent(new Event('pointerenter')) }

  hover()
  expect(starts).not.toHaveBeenCalled()
  enter()
  hover()
  expect(starts).toHaveBeenCalledOnce()

  finish()
  await finished
  hover()
  expect(starts).toHaveBeenCalledTimes(2)
  expect(reverse).not.toHaveBeenCalled()

  animator!.destroy()
  animator = undefined
  hover()
  expect(starts).toHaveBeenCalledTimes(2)
})
