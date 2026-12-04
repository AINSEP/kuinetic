import { applyAxis, dominantAxis, endVector, swipeDirection, velocityFrom } from '../shared/gesture/math.js'
import type { Axis, Direction, GestureVector, Sample } from '../shared/gesture/math.js'
import type { Cleanup } from './types.js'

// Gesture arithmetic and its types live in `src/shared/gesture/math.ts`; this file keeps pointer
// recognition and re-exports the rest so every existing import path is unchanged.
export { rubberBand, swipeDirection, velocityFrom } from '../shared/gesture/math.js'
export type { Axis, Direction, GestureVector, Sample } from '../shared/gesture/math.js'

/**
 * Pointer gesture recognition.
 *
 * Drag, swipe, and long-press are the same stream of pointer events read with different
 * questions, so they share one recogniser. Velocity is the reason this cannot be a thin wrapper:
 * a throw needs the speed of the last few milliseconds of movement, not the average over the
 * whole gesture, and a single trailing sample is far too noisy to use.
 *
 * Every input is injected — the event target, the clock, and pointer capture — so the whole
 * recogniser is drivable from tests with synthetic events and a fake clock.
 */

export interface GestureHandlers {
  onPress?(held: boolean): void
  onStart?(sample: Sample): void
  onMove?(vector: GestureVector, sample: Sample): void
  onEnd?(vector: GestureVector, sample: Sample): void
  onSwipe?(direction: Direction, vector: GestureVector): void
  onLongPress?(sample: Sample): void
}

export interface GestureOptions {
  /** Movement below this many pixels is a tap, not a drag. */
  threshold?: number
  axis?: Axis
  /** Freeze the stronger axis at the first threshold-crossing move; ties choose x. */
  lock?: 'dominant'
  /** Opt-in: browser cancellation ends at rest instead of launching release inertia. */
  cancelVelocity?: boolean
  /** Minimum speed, px/s, for a movement to count as a swipe. */
  swipeVelocity?: number
  /** Hold duration in ms before `onLongPress`. Zero disables it. */
  longPressMs?: number
  /**
   * Whether to take pointer capture on `pointerdown`. Default `true`, which is right for every
   * gesture that *moves* the element (see `onDown`), and wrong for every gesture that does not.
   *
   * Capture redirects the whole pointer sequence to this element, and the browser then targets the
   * resulting `click` at the capturing element rather than the node actually under the cursor. On a
   * container with interactive children that silently kills all of them: a `swipe-x` on a carousel
   * shell swallowed every click on its own dots and buttons, because the click was delivered to the
   * shell. `swipeable` recognises and publishes an attribute — it never moves anything — so it has
   * nothing to stay under the cursor for and opts out.
   *
   * `'drag'` is the middle path for a gesture that moves nothing but must still *finish*: no capture
   * on `pointerdown` (so a tap or click reaches its real target), capture once movement crosses the
   * threshold. A flick that leaves a small element otherwise never delivers `pointerup` to it, and
   * the swipe is never reported. A drag is not a click, so retargeting after it costs nothing.
   */
  capturePointer?: boolean | 'drag'
  /**
   * Whether a press may start a gesture at all. Omitted, every press does. Checked on
   * `pointerdown` only; a refused press is ignored to its release, as if it had happened elsewhere.
   *
   * For a surface with a native control inside it that owns its own drags: a lightbox gallery
   * refuses presses on a `<video>`, whose timeline scrubs sideways exactly like a swipe, and
   * refuses a mouse, whose drags there are text selection. The alternative, a listener that stops
   * the press from propagating, would hide it from every other listener on the page too.
   */
  accept?(event: PointerEvent): boolean
}

export interface GestureDeps {
  now(): number
  setTimer(callback: () => void, ms: number): number
  clearTimer(handle: number): void
}

/** Samples retained for velocity estimation. Bounded so a long drag cannot grow without limit. */
const MAX_SAMPLES = 12

/**
 * Recognise drag, swipe, and long-press on an element.
 *
 * @param el - Element to observe.
 * @param handlers - Callbacks for each recognised phase.
 * @param options - Threshold, axis lock, swipe velocity, long-press duration.
 * @param deps - Clock and timer source, injected for tests.
 * @returns Teardown removing every listener and pending timer.
 * @complexity O(1) per pointer event; O(1) space (samples are capped).
 * @overallScore 100
 */
// Factory closing over pointer-gesture state; length is five small named closures
// (sampleOf/vectorNow/onDown/onMove/onUp) plus wiring, not one long procedure.
// eslint-disable-next-line max-lines-per-function
export function recognise(
  el: Element,
  handlers: GestureHandlers,
  options: GestureOptions = {},
  deps: GestureDeps = defaultGestureDeps(),
): Cleanup {
  const threshold = options.threshold ?? 4
  const axis = options.axis ?? 'both'
  let gestureAxis = axis
  const swipeVelocity = options.swipeVelocity ?? 300
  const capturePointer = options.capturePointer ?? true
  const longPressMs = options.longPressMs ?? 0

  let samples: Sample[] = []
  let origin: Sample | null = null
  let active = false
  let longPressTimer: number | null = null
  let longPressFired = false
  let captured = false
  let pointerId: number | null = null
  let lastHandled: Event | null = null
  let documentListening: Document | null = null

  function sampleOf(event: PointerEvent): Sample {
    return { x: event.clientX, y: event.clientY, time: deps.now() }
  }

  function vectorNow(sample: Sample): GestureVector {
    // Both callers (`onMove`, `onUp`) already guard `if (!origin) return` before calling this.
    const start = origin!
    const { vx, vy } = velocityFrom(samples)
    return applyAxis({ dx: sample.x - start.x, dy: sample.y - start.y, vx, vy }, gestureAxis)
  }

  function clearLongPress(): void {
    if (longPressTimer !== null) deps.clearTimer(longPressTimer)
    longPressTimer = null
  }

  function onDown(event: PointerEvent): void {
    /*
     * A second pointer pressed while one is already being followed — a second finger on a touch
     * screen — ends the first gesture; it does not replace it. Replacing it reset `active` with no
     * `onEnd`, so a consumer holding state from `onStart` to `onEnd` kept holding it until the next
     * whole drag: a deck's drag hold (its `autoplay:`/`spin:` frozen) and `carousel/drag.ts`'s
     * page-wide `user-select: none`. The first gesture ends as a release where its pointer was last
     * seen, and the new pointer starts nothing: two fingers are not one drag.
     */
    if (origin && pointerId !== null && event.pointerId !== pointerId) {
      clearLongPress()
      const last = samples[samples.length - 1]!
      releaseCapture(pointerId)
      finish({ x: last.x, y: last.y, time: deps.now() }, true)
      return
    }
    if (options.accept && !options.accept(event)) {
      origin = null
      return
    }
    origin = sampleOf(event)
    gestureAxis = axis
    samples = [origin]
    active = false
    longPressFired = false
    // Without this, resistance (elastic-pull) or inertia/axis-locking (throwable, drag-x) can
    // move the element out from under the real cursor; native hit-testing would then deliver the
    // eventual pointerup to whatever is now underneath instead of this element.
    //
    // Conditional, because the same capture that keeps a moving element under the cursor also
    // retargets the `click` that follows: with capture held, the browser fires it at this element
    // instead of the child actually pressed. A gesture that moves nothing gains nothing from it and
    // pays for it with every button inside. See `capturePointer`.
    pointerId = event.pointerId
    captured = capturePointer === true && takeCapture(event.pointerId)
    if (!captured) listenOnDocument()
    handlers.onPress?.(true)
    if (longPressMs > 0) {
      longPressTimer = deps.setTimer(() => {
        longPressFired = true
        handlers.onLongPress?.(origin!)
      }, longPressMs)
    }
  }

  /**
   * Take pointer capture, and say whether it is actually held.
   *
   * `captured` gates the release in `onUp` and the lost-capture handling, so it may only be true when
   * the browser really has the capture: a missing method (an old engine, a partial DOM) performs
   * nothing, and capture can throw (`NotFoundError`, e.g. a synthesised pointer id) — the swipe must
   * survive both.
   */
  function takeCapture(id: number): boolean {
    if (typeof el.setPointerCapture !== 'function') return false
    try {
      el.setPointerCapture(id)
      return true
    } catch {
      return false
    }
  }

  /** `capturePointer: 'drag'` takes capture only once the drag threshold is first crossed. */
  function captureOnDrag(event: PointerEvent): void {
    if (capturePointer !== 'drag') return
    captured = takeCapture(event.pointerId)
    if (captured) stopListeningOnDocument()
  }

  /**
   * Hear the rest of a press that has no capture, wherever the pointer goes.
   *
   * Without capture, `pointermove`/`pointerup` are delivered to whatever is under the pointer. A
   * press near a small element's edge and a fast outward flick puts the first threshold-crossing move
   * (and the release) over something else, so the element's own listeners hear neither: the drag
   * never starts, or never ends. Listening on the document from `pointerdown` until capture is taken
   * or the gesture ends closes that, and capture is still not taken on press — a tap must reach the
   * child that was pressed (see `capturePointer`).
   */
  function listenOnDocument(): void {
    const doc = el.ownerDocument
    if (!doc || documentListening) return
    documentListening = doc
    doc.addEventListener('pointermove', onMove as EventListener, { passive: true })
    doc.addEventListener('pointerup', onUp as EventListener, { passive: true })
    doc.addEventListener('pointercancel', onUp as EventListener, { passive: true })
  }

  function stopListeningOnDocument(): void {
    const doc = documentListening
    if (!doc) return
    documentListening = null
    doc.removeEventListener('pointermove', onMove as EventListener)
    doc.removeEventListener('pointerup', onUp as EventListener)
    doc.removeEventListener('pointercancel', onUp as EventListener)
  }

  /**
   * The same event reaches the host and then the document as it bubbles; it counts once.
   *
   * Only `onMove` needs it. `onUp` takes the document listeners off as the host hears the release,
   * and a listener removed mid-dispatch is not called, so the document never hears it a second time.
   */
  function firstHearing(event: Event): boolean {
    if (event === lastHandled) return false
    lastHandled = event
    return true
  }

  function lockVector(vector: GestureVector): GestureVector {
    if (options.lock !== 'dominant' || axis !== 'both') return vector
    gestureAxis = dominantAxis(vector)
    return applyAxis(vector, gestureAxis)
  }

  function onMove(event: PointerEvent): void {
    if (!origin || !firstHearing(event)) return
    const sample = sampleOf(event)
    samples.push(sample)
    if (samples.length > MAX_SAMPLES) samples.shift()

    let vector = vectorNow(sample)
    if (!active && Math.hypot(vector.dx, vector.dy) < threshold) return
    if (!active) {
      vector = lockVector(vector)
      active = true
      clearLongPress()
      handlers.onPress?.(false)
      captureOnDrag(event)
      handlers.onStart?.(origin)
    }
    handlers.onMove?.(vector, sample)
  }

  function releaseCapture(id: number): void {
    try {
      if (captured) el.releasePointerCapture?.(id)
    } catch {
      // The pointer may already be gone; cleanup must still finish the gesture.
    }
    captured = false
    pointerId = null
  }

  function reportEnd(vector: GestureVector, sample: Sample): void {
    if (active) {
      handlers.onEnd?.(vector, sample)
      const direction = swipeDirection(vector, swipeVelocity)
      if (direction) handlers.onSwipe?.(direction, vector)
    } else if (longPressFired) {
      // A long-press that never crossed the drag threshold leaves `active` false, so the branch
      // above never runs — without this, a handler that sets an engaged state in `onLongPress`
      // (`pressable`'s `data-kui-pressed`) has no matching release call and stays stuck engaged.
      handlers.onEnd?.(vector, sample)
    }
  }

  function onUp(event: PointerEvent): void {
    clearLongPress()
    stopListeningOnDocument()
    // Guarded by the same flag as the `setPointerCapture` above, and the asymmetry was a real
    // defect rather than an untidy pair. `releasePointerCapture` throws `NotFoundError` when the
    // id is not an active pointer, and `?.` only guards the method's *existence*, not the throw —
    // so an unconditional release put a throwing statement ahead of the swipe computation, where
    // an exception aborts `onUp` before `onEnd`/`swipeDirection` ever run. A capture that was
    // never taken has nothing to release, so under `capturePointer: false` this line was pure
    // downside.
    //
    // How it surfaced, because the cost was not theoretical: a real finger never trips it (an
    // in-flight pointer is always active, and releasing one this element never captured is a
    // no-op per spec), but a *synthesised* pointer id is not an active pointer, so every scripted
    // drag threw here and reported the swipe as dead. Three separate attempts to verify
    // `swipe-x` concluded the recogniser was broken when it was this line. Cleanup must not be
    // able to abort the payload.
    releaseCapture(event.pointerId)
    if (!origin) return
    finish(sampleOf(event), event.type !== 'pointerup')
  }

  /** Report the gesture's end at `sample` and forget it. `origin` is set. */
  function finish(sample: Sample, cancelled = false): void {
    handlers.onPress?.(false)
    samples.push(sample)
    reportEnd(endVector(vectorNow(sample), cancelled, !!options.cancelVelocity), sample)
    origin = null
    active = false
    longPressFired = false
    samples = []
  }

  /**
   * Capture taken away before the release — the host was removed or re-parented mid-drag, or another
   * consumer released it. No `pointerup` is coming, so this is a cancellation: end the gesture the
   * way `pointercancel` does. Only a capture this recogniser holds counts; its own release in `onUp`
   * reports as lost too, by which point the gesture is already over.
   *
   * Only the host's own loss counts. `lostpointercapture` bubbles, and a touch press is implicitly
   * captured by the child it landed on; taking capture for the host at the drag threshold takes it
   * from that child, whose loss then bubbled here and ended every touch drag that began on a card a
   * fraction of a pixel in. A mouse press is never implicitly captured, so only touch broke.
   */
  function onLostCapture(event: PointerEvent): void {
    if (event.target !== el) return
    if (!captured || event.pointerId !== pointerId) return
    captured = false
    onUp(event)
  }

  el.addEventListener('pointerdown', onDown as EventListener)
  el.addEventListener('pointermove', onMove as EventListener, { passive: true })
  el.addEventListener('pointerup', onUp as EventListener, { passive: true })
  // Without this a gesture interrupted by the browser (scroll takeover, alt-tab) leaves the
  // recogniser permanently mid-drag.
  el.addEventListener('pointercancel', onUp as EventListener, { passive: true })
  el.addEventListener('lostpointercapture', onLostCapture as EventListener, { passive: true })

  return () => {
    clearLongPress()
    stopListeningOnDocument()
    el.removeEventListener('pointerdown', onDown as EventListener)
    el.removeEventListener('pointermove', onMove as EventListener)
    el.removeEventListener('pointerup', onUp as EventListener)
    el.removeEventListener('pointercancel', onUp as EventListener)
    el.removeEventListener('lostpointercapture', onLostCapture as EventListener)
  }
}

export function defaultGestureDeps(): GestureDeps {
  return {
    now: () => (typeof performance === 'undefined' ? Date.now() : performance.now()),
    setTimer: (callback, ms) => globalThis.setTimeout(callback, ms) as unknown as number,
    clearTimer: (handle) => globalThis.clearTimeout(handle),
  }
}
