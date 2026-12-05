import { flyImage, flightImageReady } from '../core/image-flight.js'
import type { ImageFlight } from '../core/image-flight.js'
import { createStyleLedger } from '../core/owned-styles.js'
import { boxVisible, coverFrames, fillFrames, percentPosition } from '../shared/showcase/lightbox-flight.js'
import type { FlightView, FlightViewport } from '../shared/showcase/lightbox-flight.js'
import type { ModalMotion } from './modal-shell.js'

interface LightboxFlightOptions {
  source: () => HTMLImageElement | null
  view: HTMLImageElement
  duration: number
  easing: string
  warn(message: string): void
}

const viewportOf = (win: Window): FlightViewport => ({ width: win.innerWidth, height: win.innerHeight })

/** Uniform cover crops and tall viewers clip the full image without changing its proportions. */
function endpoints(source: HTMLImageElement, view: HTMLImageElement, win: Window): { from: DOMRect; to: DOMRect; frames: Keyframe[] } | undefined {
  const from = source.getBoundingClientRect()
  const to = view.getBoundingClientRect()
  const viewport = viewportOf(win)
  if (!boxVisible(from, viewport) || !boxVisible(to, viewport)) return
  const css = win.getComputedStyle(source)
  if (!['cover', 'fill'].includes(css.objectFit) || css.borderRadius.includes('%')) return
  const target: FlightView = { box: to, viewport, radius: win.getComputedStyle(view).borderRadius }
  if (css.objectFit === 'fill') return { from, to, frames: fillFrames(from, target, view.classList.contains('is-tall')) }
  const position = percentPosition(css.objectPosition)
  if (!position) return
  return { from, to, frames: coverFrames(from, target, position, Number.parseFloat(css.borderRadius) || 0) }
}

// The current run guards visibility restoration when navigation or dismissal replaces a flight.
function createFlightPlayback(
  dialog: HTMLElement, options: Omit<LightboxFlightOptions, 'warn'>, win: Window, style: ReturnType<typeof createStyleLedger>,
) {
  const { view, duration, easing } = options
  let run: ImageFlight | undefined
  const stopRun = (): void => {
    run?.cancel()
    run = undefined
    style.restore()
  }
  const play = (reverse: boolean): ImageFlight | undefined => {
    const source = options.source()
    if (!source?.isConnected || !view.isConnected) return
    const boxes = endpoints(source, view, win)
    if (!boxes) return
    dialog.classList.add('kui-lightbox-flight')
    style.set('visibility', 'hidden')
    const flight = flyImage({ image: view, parent: dialog, ...boxes, duration, easing,
      frames: reverse ? [...boxes.frames].reverse() : boxes.frames })
    run = flight
    void flight.finished.then(() => { if (run === flight) style.restore() })
    return flight
  }
  const reverse = (): ImageFlight['finished'] | undefined => {
    if (run && options.source()?.isConnected && run.reverse()) return run.finished
  }
  return { stopRun, play, reverse }
}

/** The shell owns this handle across decode, open, reverse, re-entry and release. */
export function lightboxFlight(dialog: HTMLElement, options: LightboxFlightOptions): ModalMotion {
  const { view, duration, easing } = options
  const win = view.ownerDocument.defaultView!
  const controller = new AbortController()
  const style = createStyleLedger(view)
  const { stopRun, play, reverse } = createFlightPlayback(dialog, {
    view, duration, easing, source: () => options.source(),
  }, win, style)
  let closing = false
  let navigated = false
  const changes = new MutationObserver(() => { navigated = true; stopRun() })
  const cancel = (): void => {
    controller.abort()
    stopRun()
    dialog.classList.remove('kui-lightbox-flight')
    changes.disconnect()
    win.visualViewport?.removeEventListener('resize', cancel)
  }
  style.set('visibility', 'hidden')
  void flightImageReady(view, controller.signal).then((decoded) => {
    if (controller.signal.aborted || closing || navigated) return
    if (decoded && play(false)) return
    style.restore()
    dialog.classList.remove('kui-lightbox-flight')
  }).catch((error: unknown) => { cancel(); options.warn(`lightbox flight failed: ${String(error)}`) })
  win.addEventListener('resize', cancel, { signal: controller.signal })
  win.addEventListener('scroll', cancel, { capture: true, signal: controller.signal })
  win.visualViewport?.addEventListener('resize', cancel)
  changes.observe(view, { attributes: true, attributeFilter: ['src'] })
  changes.observe(view.parentElement!, { childList: true })
  return {
    cancel,
    dismiss() {
      closing = true
      const reversed = reverse()
      if (reversed) return reversed
      stopRun()
      if (controller.signal.aborted || !view.complete || !view.naturalWidth) { cancel(); return }
      const flight = play(true)
      if (!flight) cancel()
      return flight?.finished
    },
  }
}
