// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { ATTR } from '../src/core/attrs.js'
import { collectingReporter } from '../src/core/reporter.js'
import { CAPS, fakeRoot, idleScheduler } from './support/js-effect-harness.js'
import { catalogRegistry } from './support/registry.js'

let animator: Animator

function mount(source: string | null, options = '', observe = false) {
  document.body.innerHTML = `
    <div id="group" data-kui="switcher stage:#stage print:#caption ${options}">
      <button type="button" id="pause">Pause</button>
    </div>
    <div id="stage" data-layout="line" data-open><span class="item"></span></div>
    <code id="caption">Original caption</code>
  `
  const stage = document.querySelector<HTMLElement>('#stage')!
  const group = document.querySelector<HTMLElement>('#group')!
  const caption = document.querySelector('#caption')!
  if (source !== null) stage.setAttribute(ATTR.source, source)
  const add = (value: string) => {
    const button = group.appendChild(document.createElement('button'))
    button.value = value
    button.appendChild(document.createElement('span'))
    return button
  }
  const reporter = collectingReporter()
  animator = new Animator({
    root: document.body,
    registry: catalogRegistry(),
    capabilities: CAPS,
    scheduler: idleScheduler,
    rootResolver: () => fakeRoot,
    reporter,
    observe,
  })
  return { stage, group, caption, add, reporter }
}

afterEach(() => {
  animator.destroy()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('same choice replays forward', async () => {
  const source = 'fade-out 1s on:manual'
  const { stage, add } = mount(source, '', true)
  const button = add(source)
  const start = vi.fn()
  const reverse = vi.fn()
  const set = vi.spyOn(stage.style, 'setProperty')
  Object.defineProperty(stage, 'getAnimations', {
    value: () => [{ animationName: 'kui-out', playState: 'finished', finished: Promise.resolve(), reverse }],
  })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 0 })
  stage.addEventListener('kui:start', start)
  animator.start()

  expect(button.getAttribute('aria-pressed')).toBe('true')
  button.click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(stage.getAttribute(ATTR.state)).toBe('finished')
  button.click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const clears = set.mock.calls.filter(([key, value]) => key === 'animation-name' && value === 'none')
  // Each activation restarts the track. The second click also clears the old track on teardown.
  expect(clears).toHaveLength(3)
  expect(start).toHaveBeenCalledTimes(2)
  expect(reverse).not.toHaveBeenCalled()
})

it('switcher replays current declarations after an entrance', async () => {
  vi.stubGlobal('IntersectionObserver', undefined)
  const { stage, group } = mount('fade-up 400ms on:enter')
  const button = document.createElement('button')
  button.setAttribute(ATTR.source, 'switcher stage:.replay-stage')
  button.className = 'replay-stage'
  group.replaceWith(button)
  stage.className = 'replay-stage'
  const second = document.createElement('div')
  second.className = 'replay-stage'
  second.setAttribute(ATTR.source, 'zoom-in on:enter')
  stage.after(second)
  animator.start()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(stage.getAttribute(ATTR.state)).toBe('finished')
  expect(second.getAttribute(ATTR.state)).toBe('finished')

  stage.setAttribute(ATTR.source, 'fade-up 900ms on:enter')
  const replay = vi.spyOn(animator, 'replay')
  button.click()

  expect(replay.mock.calls).toEqual([
    [stage, 'fade-up 900ms on:enter'],
    [second, 'zoom-in on:enter'],
  ])
  expect(stage.style.animationDuration).toBe('900ms')
  expect(button.hasAttribute('aria-pressed')).toBe(false)
  animator.reset(button)
  button.click()
  expect(replay).toHaveBeenCalledTimes(2)
})

it('warns on a replay click with an invalid stage selector', () => {
  const { stage, group, reporter } = mount('fade-up on:manual')
  const button = document.createElement('button')
  button.setAttribute(ATTR.source, 'switcher stage:"["')
  group.replaceWith(button)
  animator.start()
  const replay = vi.spyOn(animator, 'replay')

  expect(reporter.messages).toEqual([])
  button.click()
  expect(reporter.messages).toEqual(['switcher cannot use selector "["'])
  expect(replay).not.toHaveBeenCalled()
  expect(stage.getAttribute(ATTR.source)).toBe('fade-up on:manual')
})

it('ignores a dispatched click on a disabled replay button', () => {
  const source = 'fade-up on:manual'
  const { stage, group } = mount(source)
  const button = document.createElement('button')
  button.setAttribute(ATTR.source, 'switcher stage:#stage')
  group.replaceWith(button)
  animator.start()
  const replay = vi.spyOn(animator, 'replay')
  const click = () => button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))

  button.disabled = true
  click()
  expect(replay).not.toHaveBeenCalled()

  button.disabled = false
  click()
  expect(replay.mock.calls).toEqual([[stage, source]])
})

it('quoted multi-step choice round-trips', async () => {
  const { stage, caption, add, reporter } = mount('fade-out 1s target:.item on:manual', '', true)
  const source = "fade-out-left 1s target:.item, tween x:'0,0' opacity:'0,1' 500ms at:+400ms target:.item"
  const button = add(source)
  const item = stage.querySelector<HTMLElement>('.item')!
  const start = vi.fn()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 0 })
  animator.start()
  item.addEventListener('kui:start', start)
  button.firstElementChild!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(stage.getAttribute(ATTR.source)).toBe(source)
  expect(caption.textContent).toBe(`data-kui="${source}"`)
  expect(item.getAttribute(ATTR.normalized)).toBe('fade-out-left tween')
  expect(start).toHaveBeenCalledTimes(1)
  expect(reporter.messages).toEqual([])
})

it('latest choice cancels pending return', async () => {
  const source = 'fade-out 1s, fade-in 500ms at:+400ms on:manual'
  const { stage, add } = mount(source)
  const first = add(source)
  const second = add('zoom-out 1s on:manual')
  let finish!: () => void
  const oldReturn = new Promise<void>((resolve) => { finish = resolve })
  const completed = vi.fn()
  stage.addEventListener('kui:finish', completed)
  Object.defineProperty(stage, 'getAnimations', {
    value: () => ['kui-out', 'kui-in', 'kui-zoom-out'].map((name) => ({
      animationName: name, finished: name === 'kui-in' ? oldReturn : new Promise(() => {}),
    })),
  })
  animator.start()

  first.click()
  expect(stage.style.animationName).toContain('kui-in')
  second.click()
  expect(stage.style.animationName).toBe('kui-zoom-out')
  finish()
  await oldReturn
  expect(stage.getAttribute(ATTR.source)).toBe(second.value)
  expect(stage.getAttribute(ATTR.state)).toBe('running')
  expect(completed).not.toHaveBeenCalled()
})

function closing(stage: HTMLElement) {
  let finish!: () => void
  let cancel!: () => void
  const finished = new Promise<void>((resolve, reject) => { finish = resolve; cancel = reject })
  Object.defineProperty(stage, 'getAnimations', {
    value: () => [{ animationName: 'unrelated' }, { transitionProperty: 'opacity' }, { transitionProperty: 'display', finished }],
  })
  return { finish, cancel, finished }
}

it('reopen uses new effect', async () => {
  const { stage, caption, add } = mount('fade-open', 'reopen:true')
  const first = add('scale-open 500ms scale:0.6')
  const latest = add('pop-open 600ms scale:0.7')
  const close = closing(stage)
  animator.start()
  const replay = vi.spyOn(animator, 'replay')

  first.click()
  latest.click()
  expect(stage.hasAttribute('data-open')).toBe(false)
  expect(caption.textContent).toBe('data-kui="fade-open"')
  close.finish()
  await close.finished

  expect(replay.mock.calls).toEqual([[stage, latest.value]])
  expect(stage.getAttribute(ATTR.normalized)).toBe('pop-open')
  expect(stage.hasAttribute('data-open')).toBe(true)
  expect(caption.textContent).toBe(`data-kui="${latest.value}"`)
  expect(first.getAttribute('aria-pressed')).toBe('false')
  expect(latest.getAttribute('aria-pressed')).toBe('true')
})

it('archive choice does not remount', () => {
  const { stage, group, caption, add } = mount('fade-out on:manual', 'attribute:data-layout reopen:true')
  const current = add('line')
  const column = add('column')
  column.setAttribute('aria-pressed', 'mixed')
  animator.start()
  const replay = vi.spyOn(animator, 'replay')
  const writes = vi.spyOn(stage, 'setAttribute')

  expect(current.getAttribute('aria-pressed')).toBe('true')
  group.querySelector('button')!.click()
  expect(group.querySelector('button')!.hasAttribute('aria-pressed')).toBe(false)
  current.click()
  expect(writes).not.toHaveBeenCalled()
  column.click()
  expect(writes.mock.calls).toEqual([['data-layout', 'column']])
  expect(replay).not.toHaveBeenCalled()
  expect(caption.textContent).toBe('data-layout="column"')
  animator.reset(group)
  expect(column.getAttribute('aria-pressed')).toBe('mixed')
  expect(caption.textContent).toBe('Original caption')
  current.click()
  expect(stage.getAttribute('data-layout')).toBe('column')
})

it('runs the curtain scene cycle before replaying the chosen arrival', () => {
  const { stage, group, add } = mount('page-fade on:manual')
  const next = add('page-slide on:manual')
  group.setAttribute(ATTR.source, "curtain 0ms controls:#stage attribute:data-scene value:next values:'one two three', switcher stage:#stage")
  stage.setAttribute('data-scene', 'one')
  const scenes: (string | null)[] = []
  stage.addEventListener('kui:start', () => scenes.push(stage.getAttribute('data-scene')))
  animator.start()
  next.click()
  next.click()
  next.click()
  expect(scenes).toEqual(['two', 'three', 'one'])
})

it('reopens without waiting when there is no display transition', () => {
  const { stage, add } = mount('fade-open', 'reopen:true')
  const next = add('drop-open')
  animator.start()
  next.click()
  expect(stage.getAttribute(ATTR.normalized)).toBe('drop-open')
  expect(stage.hasAttribute('data-open')).toBe(true)
})

it('drops a canceled close callback after teardown', async () => {
  const { stage, group, add } = mount('fade-open', 'reopen:true')
  const next = add('drop-open')
  const close = closing(stage)
  animator.start()
  next.click()
  animator.reset(group)
  close.cancel()
  await close.finished.catch(() => {})
  expect(stage.getAttribute(ATTR.source)).toBe('fade-open')
  expect(stage.hasAttribute('data-open')).toBe(false)
})

it('ignores disabled, detached and non-choice clicks', () => {
  const { stage, group, add, caption } = mount(null)
  const next = add('fade-in')
  animator.start()
  const replay = vi.spyOn(animator, 'replay')
  next.disabled = true
  next.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  group.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  next.disabled = false
  stage.remove()
  next.click()
  expect(caption.textContent).toBe('Original caption')
  expect(replay).not.toHaveBeenCalled()
})

it.each([
  'switcher stage:#missing',
  'switcher stage:#group',
  "switcher stage:'['",
  "switcher stage:#stage attribute:'bad attribute'",
])('ignores an invalid binding in %s', (declaration) => {
  const { group, add, reporter } = mount('fade-out on:manual')
  group.setAttribute(ATTR.source, declaration)
  const next = add('fade-in')
  animator.start()
  next.click()
  expect(next.hasAttribute('aria-pressed')).toBe(false)
  expect(reporter.messages.length).toBeGreaterThan(0)
})
