// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { announcePauseScope } from '../src/core/pause-scope.js'
import { autoplayInView, startPlayback } from '../src/effects/catalog/background-media.js'
import type {
  AutoplayMode,
  BackgroundMediaOptions,
} from '../src/effects/catalog/background-media.js'
import { build } from './support/js-effect-harness.js'

/**
 * jsdom implements no `IntersectionObserver`, so the real environment's branch is exercised by a
 * fake — the same technique `catalog-media-js.test.ts` uses for `ResizeObserver`.
 */
describe('autoplayInView', () => {
  class FakeIntersectionObserver {
    static readonly instances: FakeIntersectionObserver[] = []
    callback: (entries: { isIntersecting: boolean }[]) => void
    observed: Element[] = []
    disconnected = false
    options: unknown
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void, options?: unknown) {
      this.callback = callback
      this.options = options
      FakeIntersectionObserver.instances.push(this)
    }
    observe(target: Element): void {
      this.observed.push(target)
    }
    disconnect(): void {
      this.disconnected = true
    }
  }

  type ObserverHost = Window & { IntersectionObserver?: unknown }

  function withFakeObserver(run: () => void): void {
    const win = window as ObserverHost
    const original = win.IntersectionObserver
    win.IntersectionObserver = FakeIntersectionObserver
    try {
      run()
    } finally {
      win.IntersectionObserver = original
    }
  }

  /** jsdom's `play()`/`pause()` are unimplemented, so both are stubbed and observed. */
  function fakeVideo(element = document.createElement('video')): HTMLVideoElement & { plays: number; pauses: number } {
    const video = element as HTMLVideoElement & {
      plays: number
      pauses: number
    }
    video.plays = 0
    video.pauses = 0
    let paused = true
    Object.defineProperty(video, 'paused', { get: () => paused, configurable: true })
    video.play = vi.fn(() => {
      video.plays++
      paused = false
      return Promise.resolve()
    })
    video.pause = vi.fn(() => {
      video.pauses++
      paused = true
    })
    return video
  }

  it('plays on any intersection at all and pauses when the clip leaves', () => {
    withFakeObserver(() => {
      const video = fakeVideo()
      const stop = autoplayInView(video, window)
      const observer = FakeIntersectionObserver.instances.at(-1)!

      expect(observer.observed).toEqual([video])
      /*
       * `threshold: 0`, not the `0.25` a card-sized video would use. `intersectionRatio` is
       * measured against the target, and this target is usually a whole section: one taller than
       * four viewports can never reach 0.25 at any scroll position, so a fractional threshold is a
       * clip that silently never plays.
       */
      expect(observer.options).toEqual({ threshold: 0 })

      observer.callback([{ isIntersecting: true }])
      expect(video.plays).toBe(1)
      observer.callback([{ isIntersecting: false }])
      expect(video.pauses).toBe(1)

      stop()
      expect(observer.disconnected).toBe(true)
    })
  })

  it('never starts an already-paused clip a second time on leaving', () => {
    withFakeObserver(() => {
      const video = fakeVideo()
      const stop = autoplayInView(video, window)
      const observer = FakeIntersectionObserver.instances.at(-1)!
      observer.callback([{ isIntersecting: false }])
      expect(video.pauses).toBe(0)
      stop()
    })
  })

  it('swallows the rejection a pause-during-load race produces', async () => {
    const rejecting = vi.fn(() => Promise.reject(new Error('interrupted by pause')))
    let stop = (): void => {}
    withFakeObserver(() => {
      const video = fakeVideo()
      video.play = rejecting
      stop = autoplayInView(video, window)
      FakeIntersectionObserver.instances.at(-1)!.callback([{ isIntersecting: true }])
    })
    // Scrolling quickly past a clip rejects the play promise. Left unhandled it surfaces as an
    // `unhandledrejection` on the consumer's page, which is a library bug report for something
    // that is not an error at all.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(rejecting).toHaveBeenCalledTimes(1)
    expect(() => stop()).not.toThrow()
  })

  it('is inert where the environment has no IntersectionObserver', () => {
    const video = fakeVideo()
    expect(() => autoplayInView(video, window)()).not.toThrow()
    expect(video.plays).toBe(0)
  })

  it('pauses a still-playing clip on teardown, not just on leaving the viewport', () => {
    withFakeObserver(() => {
      const video = fakeVideo()
      const stop = autoplayInView(video, window)
      FakeIntersectionObserver.instances.at(-1)!.callback([{ isIntersecting: true }])
      stop()
      expect(video.pauses).toBe(1)
    })
  })

  describe('authored video playback', () => {
    let animator: ReturnType<typeof build> | undefined

    function mount(html: string) {
      animator = build(html)
      const videos = Array.from(document.querySelectorAll('video'), (element) => {
        element.muted = element.defaultMuted
        return fakeVideo(element)
      })
      animator.start()
      return videos
    }

    function observerFor(video: HTMLVideoElement) {
      return FakeIntersectionObserver.instances.find((observer) => observer.observed.includes(video))
    }

    function intersect(video: HTMLVideoElement, isIntersecting: boolean): void {
      observerFor(video)!.callback([{ isIntersecting }])
    }

    afterEach(() => {
      animator?.destroy()
      animator = undefined
      document.body.innerHTML = ''
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    it('offscreen video never starts', () => {
      withFakeObserver(() => {
        const [managed, unmanaged, audible, copy, viewer] = mount(`
          <video muted data-kui="parallax-scale from:0.2 to:1 timeline:view, video"></video>
          <video muted></video>
          <video data-kui="video"></video>
          <div data-kui-ring-copy><video muted data-kui="video"></video></div>
          <dialog class="kui-lightbox"><video muted data-kui="video"></video></dialog>
          <div data-kui="video"></div>
        `)
        expect(observerFor(managed!)?.observed).toEqual([managed])
        expect(managed!.getAttribute('data-kui-fx')).toBe('parallax-scale video')
        for (const video of [unmanaged!, audible!, copy!, viewer!]) {
          expect(observerFor(video)).toBeUndefined()
        }
        expect(managed!.plays).toBe(0)
        observerFor(managed!)!.callback([])
        intersect(managed!, false)
        expect(managed!.plays).toBe(0)
        intersect(managed!, true)
        expect(managed!.plays).toBe(1)
        intersect(managed!, false)
        expect(managed!.pauses).toBe(1)
      })
      animator!.destroy()
      const [unsupported] = mount('<video muted data-kui="video"></video>')
      expect(observerFor(unsupported!)).toBeUndefined()
      expect(unsupported!.plays).toBe(0)
    })

    it('only active visible slide plays', () => {
      withFakeObserver(() => {
        const [first, second] = mount(`
          <section data-kui="carousel-slide media:active target:.slide" aria-label="Clips">
            <div><div class="slide"><video muted data-kui="video"></video></div><video class="slide" muted></video></div>
          </section>
        `)
        expect(FakeIntersectionObserver.instances.filter((observer) => observer.observed.includes(first!))).toHaveLength(1)
        intersect(first!, true)
        intersect(second!, true)
        expect(second!.plays).toBe(0)
        intersect(second!, false)
        expect(first!.plays).toBe(1)
        document.querySelector<HTMLButtonElement>('[aria-label="Next slide"]')!.click()
        expect(first!.pauses).toBe(1)
        expect(second!.plays).toBe(0)
        intersect(first!, true)
        intersect(second!, true)
        expect(first!.plays).toBe(1)
        expect(second!.plays).toBe(1)
      })
    })

    it('user pause and reduced motion beat resume', () => {
      const motion = Object.assign(new EventTarget(), { matches: false })
      vi.stubGlobal('matchMedia', () => motion)
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
      withFakeObserver(() => {
        const [video] = mount(`
          <section data-kui="carousel-fade media:active autoplay:4s hover:none" aria-label="Clips">
            <ul><li><video muted></video></li><li>A still</li></ul>
          </section>
        `)
        const host = document.querySelector('section')!
        const pause = host.querySelector<HTMLButtonElement>('[aria-label="Pause slideshow"]')!
        intersect(video!, true)
        pause.click()
        expect(video!.pauses).toBe(1)
        motion.matches = true
        motion.dispatchEvent(new Event('change'))
        pause.click()
        expect(video!.plays).toBe(1)
        host.setAttribute('data-kui-paused', '')
        announcePauseScope(document, host)
        motion.matches = false
        motion.dispatchEvent(new Event('change'))
        expect(video!.plays).toBe(1)
        hidden.mockReturnValue(true)
        document.dispatchEvent(new Event('visibilitychange'))
        host.removeAttribute('data-kui-paused')
        announcePauseScope(document, host)
        expect(video!.plays).toBe(1)
        hidden.mockReturnValue(false)
        document.dispatchEvent(new Event('visibilitychange'))
        expect(video!.plays).toBe(2)
        video!.muted = false
        video!.dispatchEvent(new Event('volumechange'))
        expect(video!.pauses).toBe(2)
      })
    })

    it('hidden flip face cannot restart', async () => {
      let toggle!: HTMLButtonElement
      let front!: ReturnType<typeof fakeVideo>
      let back!: ReturnType<typeof fakeVideo>
      withFakeObserver(() => {
        const videos = mount(`
          <div data-kui="flip-card">
            <div><video muted data-kui="video"></video></div>
            <div><video muted data-kui="video"></video></div>
          </div>
        `)
        front = videos[0]!
        back = videos[1]!
        toggle = document.querySelector<HTMLButtonElement>('.kui-flip-control')!
        intersect(front, true)
        intersect(back, true)
      })
      expect(front.plays).toBe(1)
      expect(back.plays).toBe(0)
      toggle.click()
      await Promise.resolve()
      expect(front.pauses).toBe(1)
      expect(back.plays).toBe(1)
      intersect(front, false)
      intersect(front, true)
      expect(front.plays).toBe(1)
    })

    it('teardown pauses pending playback', async () => {
      let reject!: (reason: Error) => void
      withFakeObserver(() => {
        const [video] = mount('<video muted data-kui="video"></video>')
        video!.play = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
        intersect(video!, true)
        intersect(video!, true)
        expect(video!.play).toHaveBeenCalledTimes(1)
        animator!.destroy()
        animator = undefined
        expect(video!.pause).toHaveBeenCalledTimes(1)
        expect(observerFor(video!)?.disconnected).toBe(true)
        intersect(video!, true)
        expect(video!.play).toHaveBeenCalledTimes(1)
      })
      reject(new Error('interrupted by pause'))
      await Promise.resolve()
    })
  })

  /** The `autoplay:` opt-out, exercised through the same fake. */
  describe('autoplay modes', () => {
    const options = (autoplay: AutoplayMode, reducedMotion = false): BackgroundMediaOptions => ({
      src: '/hero.mp4',
      poster: '',
      fit: 'cover',
      position: '50% 50%',
      overlay: 'transparent',
      overlayOpacity: 1,
      autoplay,
      rate: 1,
      loop: true,
      reducedMotion,
    })

    it('always: plays at once and observes nothing, so a short hero clip never stalls', () => {
      withFakeObserver(() => {
        const before = FakeIntersectionObserver.instances.length
        const video = fakeVideo()
        const stop = startPlayback(video, window, options('always'))
        expect(video.plays).toBe(1)
        expect(FakeIntersectionObserver.instances).toHaveLength(before)
        stop()
        expect(video.pauses).toBe(1)
      })
    })

    it('never: installs the clip and leaves it on its poster', () => {
      withFakeObserver(() => {
        const before = FakeIntersectionObserver.instances.length
        const video = fakeVideo()
        startPlayback(video, window, options('never'))()
        expect(video.plays).toBe(0)
        expect(FakeIntersectionObserver.instances).toHaveLength(before)
      })
    })

    it('in-view: pairs the clip with the viewport', () => {
      withFakeObserver(() => {
        const video = fakeVideo()
        const stop = startPlayback(video, window, options('in-view'))
        FakeIntersectionObserver.instances.at(-1)!.callback([{ isIntersecting: true }])
        expect(video.plays).toBe(1)
        stop()
      })
    })

    it('lands every mode on the poster under reduced motion, including always', () => {
      withFakeObserver(() => {
        const before = FakeIntersectionObserver.instances.length
        for (const mode of ['in-view', 'always', 'never'] as AutoplayMode[]) {
          const video = fakeVideo()
          startPlayback(video, window, options(mode, true))()
          expect(video.plays, mode).toBe(0)
        }
        /*
         * Not merely "never played": `in-view` under reduced motion must not install an observer
         * at all. An observer that exists is a clip that starts the moment the section scrolls
         * into view, which is the whole thing the preference asked not to happen — and this is the
         * only assertion that can tell the two apart, since both leave `plays` at 0 on the frame
         * the guard runs.
         */
        expect(FakeIntersectionObserver.instances).toHaveLength(before)
      })
    })
  })

  describe('background video pause controls', () => {
    afterEach(() => {
      document.body.replaceChildren()
      vi.restoreAllMocks()
    })

    it.each(['video-hero', 'video-backdrop'] as const)('gates %s playback through the scope and its button', (effect) => {
      withFakeObserver(() => {
        const playing = new WeakSet<HTMLMediaElement>()
        vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
          return !playing.has(this)
        })
        const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
          playing.add(this)
          return Promise.resolve()
        })
        vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
          playing.delete(this)
        })
        const animator = build(`
          <section data-kui="pause-scope pause:#pause paused:true, ${effect} src:/hero.mp4">
            <button type="button" id="pause"></button>
          </section>
        `).start()
        const video = document.querySelector('video')!
        const button = document.querySelector('button')!
        const observer = FakeIntersectionObserver.instances.find((item) => item.observed.includes(video))
        const markVisible = (isIntersecting: boolean): void => observer?.callback([{ isIntersecting }])

        expect(Boolean(observer)).toBe(effect === 'video-backdrop')
        markVisible(true)
        expect(play).not.toHaveBeenCalled()
        expect(button.getAttribute('aria-pressed')).toBe('true')
        expect(button.textContent).toBe('Play')

        button.click()
        expect(video.paused).toBe(false)
        expect(button.textContent).toBe('Pause')
        button.click()
        expect(video.paused).toBe(true)
        markVisible(false)
        markVisible(true)
        expect(play).toHaveBeenCalledTimes(1)

        markVisible(false)
        button.click()
        expect(video.paused).toBe(effect === 'video-backdrop')
        markVisible(true)
        expect(video.paused).toBe(false)
        animator.destroy()
        expect(video.paused).toBe(true)
        expect(video.isConnected).toBe(false)
        announcePauseScope(document, document.querySelector('section')!)
        markVisible(true)
        expect(play).toHaveBeenCalledTimes(2)
      })
    })
  })
})
