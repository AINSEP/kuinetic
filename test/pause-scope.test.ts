// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createMorph } from '../src/core/path-morph.js'
import { PAUSE_SCOPE_ATTR, PAUSE_SCOPE_EVENT, isPausedByScope } from '../src/core/pause-scope.js'
import { build, el } from './support/js-effect-harness.js'

function script(state: { playState: string }): Animation {
  const animation = {
    playState: state.playState,
    pause: vi.fn(() => {
      animation.playState = 'paused'
    }),
    play: vi.fn(() => {
      animation.playState = 'running'
    }),
  }
  return animation as unknown as Animation
}

const css = (): Animation => ({ playState: 'running', animationName: 'fade', pause: vi.fn(), play: vi.fn() }) as unknown as Animation

describe('pause-scope', () => {
  it('pause control mirrors state and label', () => {
    const animator = build(
      '<section data-kui="pause-scope pause:.stop"><button class="stop" aria-label="Authored"><span>Original</span></button></section>',
    )
    const button = el().querySelector('button')!
    const original = button.firstChild
    animator.start()
    for (const [pressed, text] of [['false', 'Pause'], ['true', 'Play'], ['false', 'Pause']]) {
      expect(button.textContent).toBe(text)
      expect(button.getAttribute('aria-label')).toBe('Pause motion')
      expect(button.getAttribute('aria-pressed')).toBe(pressed)
      button.click()
    }
    animator.destroy()
    expect(button.firstChild).toBe(original)
    expect(button.getAttribute('aria-label')).toBe('Authored')
    expect(button.hasAttribute('aria-pressed')).toBe(false)
  })

  it('typing resumes remaining delay', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] })
    const declaration = 'typewriter on:load delay:30ms step:100ms'
    const animator = build(
      `<section data-kui="pause-scope pause:#stop paused:true"><button id="stop"></button><p data-kui="${declaration}">ABC</p></section>`,
    )
    try {
      animator.start()
      const button = el().querySelector('button')!
      const visual = el().querySelector('.kui-typewriter')!
      vi.advanceTimersByTime(1000)
      expect(visual.textContent).toBe('')
      button.click()
      vi.advanceTimersByTime(10)
      button.click()
      vi.advanceTimersByTime(1000)
      expect(visual.textContent).toBe('')
      button.click()
      vi.advanceTimersByTime(119)
      expect(visual.textContent).toBe('')
      vi.advanceTimersByTime(1)
      expect(visual.textContent).toBe('A')

      vi.advanceTimersByTime(30)
      button.click()
      vi.advanceTimersByTime(1000)
      expect(visual.textContent).toBe('A')
      expect(visual.parentElement?.getAttribute('data-kui')).toBe(declaration)
      button.click()
      vi.advanceTimersByTime(69)
      expect(visual.textContent).toBe('A')
      vi.advanceTimersByTime(1)
      expect(visual.textContent).toBe('AB')
      vi.advanceTimersByTime(100)
      expect(visual.textContent).toBe('ABC')
    } finally {
      animator.destroy()
      vi.useRealTimers()
    }
  })

  it('scatter and morph resume without jumping', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] })
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    const from = 'M0 0 L100 0'
    const to = 'M0 0 L100 100'
    const morph = createMorph(from, to).morph!
    const animator = build(`
      <section data-kui="pause-scope pause:#stop"><button id="stop"></button>
        <p data-kui="typewriter words:'AB|CD' erase:scatter step:10ms interval:20ms on:load">AB</p>
        <svg><path d="${from}" data-kui="icon-morph loop:true to:'${to}' 1000ms ease:linear" /></svg>
      </section>
    `)
    try {
      animator.start()
      const button = el().querySelector('button')!
      const visual = el().querySelector<HTMLElement>('.kui-typewriter')!
      const path = el().querySelector('path')!
      vi.advanceTimersByTime(80)
      const letter = visual.querySelector('.kui-typewriter-letter')
      expect(visual.dataset.kuiTypewriterPhase).toBe('scatter')
      expect(path.getAttribute('d')).toBe(morph.at(.08))

      button.click()
      vi.advanceTimersByTime(1600)
      expect(path.getAttribute('d')).toBe(morph.at(.08))
      expect(visual.querySelector('.kui-typewriter-letter')).toBe(letter)

      button.click()
      vi.advanceTimersByTime(16)
      expect(path.getAttribute('d')).toBe(morph.at(.096))
      vi.advanceTimersByTime(343)
      expect(visual.dataset.kuiTypewriterPhase).toBe('scatter')
      vi.advanceTimersByTime(1)
      expect(visual.textContent).toBe('')
      vi.advanceTimersByTime(10)
      expect(visual.textContent).toBe('C')
    } finally {
      animator.destroy()
      hidden.mockRestore()
      vi.useRealTimers()
    }
  })

  it('toggles the marker, aria-pressed and the event, and holds only script animations', () => {
    const animator = build(
      '<section data-kui="pause-scope pause:.stop"><div class="child"></div><button class="stop">Pause</button></section>',
    )
    const host = el()
    const scripted = script({ playState: 'running' })
    const alreadyPaused = script({ playState: 'paused' })
    const stylesheet = css()
    host.getAnimations = vi.fn(() => [scripted, alreadyPaused, stylesheet])
    const heard = vi.fn()
    document.addEventListener(PAUSE_SCOPE_EVENT, heard)
    animator.start()

    const button = host.querySelector('.stop') as HTMLButtonElement
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(host.hasAttribute(PAUSE_SCOPE_ATTR)).toBe(false)

    button.click()
    expect(host.hasAttribute(PAUSE_SCOPE_ATTR)).toBe(true)
    expect(isPausedByScope(host.querySelector('.child')!)).toBe(true)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    expect(scripted.pause).toHaveBeenCalledTimes(1)
    expect(alreadyPaused.pause).not.toHaveBeenCalled()
    expect(stylesheet.pause).not.toHaveBeenCalled()
    expect(heard).toHaveBeenCalledTimes(1)

    button.click()
    expect(host.hasAttribute(PAUSE_SCOPE_ATTR)).toBe(false)
    expect(button.getAttribute('aria-pressed')).toBe('false')
    expect(scripted.play).toHaveBeenCalledTimes(1)
    expect(alreadyPaused.play).not.toHaveBeenCalled()
    expect(heard).toHaveBeenCalledTimes(2)

    document.removeEventListener(PAUSE_SCOPE_EVENT, heard)
    animator.destroy()
  })

  it('reaches a page-level control and starts paused on paused:true', () => {
    const animator = build(
      '<button class="outside">Pause</button><section data-kui="pause-scope pause:.outside paused:true"></section>',
    )
    animator.start()
    const host = el()
    const button = document.querySelector('.outside') as HTMLButtonElement
    expect(host.hasAttribute(PAUSE_SCOPE_ATTR)).toBe(true)
    expect(button.getAttribute('aria-pressed')).toBe('true')
    button.click()
    expect(host.hasAttribute(PAUSE_SCOPE_ATTR)).toBe(false)
    animator.destroy()
  })

  it('releasing one scope does not release another script hold', () => {
    const animator = build(`
      <section data-kui="pause-scope pause:#outer"><button id="outer"></button>
        <div data-kui="pause-scope pause:#inner"><button id="inner"></button></div>
      </section>
    `)
    const animation = script({ playState: 'running' })
    const inner = el().querySelector('div')!
    el().getAnimations = inner.getAnimations = () => [animation]
    try {
      animator.start()
      const outer = el().querySelector<HTMLButtonElement>('#outer')!
      const innerButton = inner.querySelector('button')!
      outer.click()
      innerButton.click()
      outer.click()
      expect(animation.pause).toHaveBeenCalledOnce()
      expect(animation.play).not.toHaveBeenCalled()
      innerButton.click()
      expect(animation.play).toHaveBeenCalledOnce()
    } finally {
      animator.destroy()
    }
  })

  it('teardown resumes held animations, restores the marker and the control, and announces', () => {
    const animator = build('<section data-kui="pause-scope pause:.stop"><button class="stop">Pause</button></section>')
    const host = el()
    const scripted = script({ playState: 'running' })
    host.getAnimations = vi.fn(() => [scripted])
    animator.start()
    const button = host.querySelector('.stop') as HTMLButtonElement
    button.click()
    const heard = vi.fn()
    document.addEventListener(PAUSE_SCOPE_EVENT, heard)

    animator.destroy()
    expect(host.hasAttribute(PAUSE_SCOPE_ATTR)).toBe(false)
    expect(button.hasAttribute('aria-pressed')).toBe(false)
    expect(scripted.play).toHaveBeenCalledTimes(1)
    expect(heard).toHaveBeenCalledTimes(1)
    document.removeEventListener(PAUSE_SCOPE_EVENT, heard)
  })
})
