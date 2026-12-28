// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  defaultGestureDeps,
  recognise,
  rubberBand,
  swipeDirection,
  velocityFrom,
} from '../src/core/gesture.js'
import type { GestureDeps, GestureVector } from '../src/core/gesture.js'

/**
 * Gestures are driven with synthetic pointer events and a fake clock, so timing-dependent
 * behaviour (velocity windows, long-press) is deterministic rather than flaky.
 */

let clock = 0
const timers = new Map<number, () => void>()
let nextTimer = 1

const deps: GestureDeps = {
  now: () => clock,
  // The duration is ignored: `runTimers` fires everything pending, which is what makes
  // long-press deterministic instead of dependent on real elapsed time.
  setTimer(callback) {
    const handle = nextTimer++
    timers.set(handle, callback)
    return handle
  },
  clearTimer: (handle) => timers.delete(handle),
}

/** Fire every pending timer, as if their durations elapsed. */
function runTimers(): void {
  for (const callback of Array.from(timers.values())) callback()
  timers.clear()
}

function pointer(type: string, x: number, y: number): PointerEvent {
  const event = new Event(type, { bubbles: true }) as PointerEvent
  Object.defineProperty(event, 'clientX', { value: x })
  Object.defineProperty(event, 'clientY', { value: y })
  return event
}

function drag(el: Element, path: Array<[number, number, number]>): void {
  const [start, ...rest] = path
  clock = start![2]
  el.dispatchEvent(pointer('pointerdown', start![0], start![1]))
  for (const [x, y, time] of rest) {
    clock = time
    el.dispatchEvent(pointer('pointermove', x, y))
  }
  const last = path[path.length - 1]!
  el.dispatchEvent(pointer('pointerup', last[0], last[1]))
}

beforeEach(() => {
  clock = 0
  timers.clear()
})

describe('velocityFrom', () => {
  it('is zero with fewer than two samples', () => {
    expect(velocityFrom([{ x: 0, y: 0, time: 0 }])).toEqual({ vx: 0, vy: 0 })
  })

  it('computes pixels per second', () => {
    const samples = [
      { x: 0, y: 0, time: 0 },
      { x: 100, y: 50, time: 100 },
    ]
    expect(velocityFrom(samples)).toEqual({ vx: 1000, vy: 500 })
  })

  it('ignores samples older than the window, so an early pause does not damp a late flick', () => {
    const samples = [
      { x: 0, y: 0, time: 0 },
      { x: 0, y: 0, time: 400 },
      { x: 100, y: 0, time: 500 },
    ]
    // Over the whole gesture this averages 200px/s; over the trailing window it is 1000px/s.
    expect(velocityFrom(samples).vx).toBeCloseTo(1000)
  })

  it('returns zero when two samples share a timestamp', () => {
    // Consecutive pointer events can land in the same millisecond; dividing by that span
    // produces an enormous speed that would throw an element off screen.
    const samples = [
      { x: 0, y: 0, time: 5 },
      { x: 60, y: 0, time: 5 },
    ]
    expect(velocityFrom(samples)).toEqual({ vx: 0, vy: 0 })
  })

  it('does not throw when the injected clock reports NaN, which fails every "at least as recent as the cutoff" comparison', () => {
    // `GestureDeps.now` is injectable, so a broken custom clock — not the default `Date.now()`/
    // `performance.now()` — is the only realistic way this happens: `cutoff` becomes NaN too, and
    // `NaN >= NaN` is always false, so `.find` exhausts the array and falls back to `samples[0]`.
    const samples = [
      { x: 0, y: 0, time: 5 },
      { x: 1, y: 1, time: Number.NaN },
    ]
    expect(() => velocityFrom(samples)).not.toThrow()
  })
})

describe('opt-in drag axis and cancellation contracts', () => {
  it('ends a second-pointer interruption once and suppresses velocity only for opted-in consumers', () => {
    for (const cancelVelocity of [true, false]) {
      const el = document.createElement('div')
      const onEnd = vi.fn()
      const stop = recognise(el, { onEnd }, { cancelVelocity }, deps)
      const send = (type: string, id: number, x: number, y: number) => {
        const event = pointer(type, x, y)
        Object.defineProperty(event, 'pointerId', { value: id })
        el.dispatchEvent(event)
      }
      clock = 0
      send('pointerdown', 1, 0, 0)
      clock = 100
      send('pointermove', 1, 50, 20)
      send('pointerdown', 2, 70, 30)
      send('pointerup', 1, 50, 20)
      expect(onEnd).toHaveBeenCalledOnce()
      expect(onEnd.mock.calls[0]![0]).toMatchObject({ vx: cancelVelocity ? 0 : 500, vy: cancelVelocity ? 0 : 200 })
      stop()
    }
  })
  it('locks ties to x, preserves that axis in release velocity, and resets for a new gesture', () => {
    const el = document.createElement('div')
    const onMove = vi.fn()
    const onEnd = vi.fn()
    const stop = recognise(el, { onMove, onEnd }, { lock: 'dominant' }, deps)
    drag(el, [[0, 0, 0], [3, 3, 10], [10, 50, 30]])
    expect(onMove.mock.calls[0]![0]).toMatchObject({ dx: 3, dy: 0, vy: 0 })
    expect(onEnd.mock.calls[0]![0]).toMatchObject({ dx: 10, dy: 0, vy: 0 })
    drag(el, [[0, 0, 100], [2, 6, 110]])
    expect(onEnd.mock.calls[1]![0]).toMatchObject({ dx: 0, dy: 6, vx: 0 })
    stop()
  })
  it('only opts new users into zero velocity on cancellation', () => {
    for (const cancelVelocity of [true, false]) {
      const el = document.createElement('div')
      const onEnd = vi.fn()
      const stop = recognise(el, { onEnd }, { cancelVelocity }, deps)
      clock = 0
      el.dispatchEvent(pointer('pointerdown', 0, 0))
      clock = 100
      el.dispatchEvent(pointer('pointermove', 50, 20))
      el.dispatchEvent(pointer('pointercancel', 50, 20))
      expect(onEnd).toHaveBeenCalledOnce()
      expect(onEnd.mock.calls[0]![0]).toMatchObject({ vx: cancelVelocity ? 0 : 500, vy: cancelVelocity ? 0 : 200 })
      stop()
    }
  })
})

describe('swipeDirection', () => {
  const vector = (vx: number, vy: number): GestureVector => ({ dx: 0, dy: 0, vx, vy })

  it.each([
    [800, 0, 'right'],
    [-800, 0, 'left'],
    [0, 800, 'down'],
    [0, -800, 'up'],
  ])('classifies (%s, %s) as %s', (vx, vy, expected) => {
    expect(swipeDirection(vector(vx, vy), 300)).toBe(expected)
  })

  it('returns null below the velocity threshold', () => {
    expect(swipeDirection(vector(100, 100), 300)).toBeNull()
  })

  it('picks the dominant axis', () => {
    expect(swipeDirection(vector(800, 400), 300)).toBe('right')
    expect(swipeDirection(vector(400, 800), 300)).toBe('down')
  })
})

describe('rubberBand', () => {
  it('is zero at the origin', () => {
    expect(rubberBand(0, 100)).toBe(0)
  })

  it('damps: output is always less than input', () => {
    expect(rubberBand(100, 100)).toBeLessThan(100)
    expect(rubberBand(500, 100)).toBeLessThan(500)
  })

  it('approaches the limit asymptotically rather than clamping', () => {
    // Hard clamping reads as broken; native scrollers all damp instead.
    const far = rubberBand(10000, 100)
    expect(far).toBeLessThan(100)
    expect(far).toBeGreaterThan(90)
  })

  it('preserves sign', () => {
    expect(rubberBand(-200, 100)).toBeLessThan(0)
  })

  it('returns zero for a non-positive limit instead of dividing by it', () => {
    expect(rubberBand(50, 0)).toBe(0)
  })
})

describe('defaultGestureDeps', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('falls back to Date.now() when performance is unavailable', () => {
    vi.stubGlobal('performance', undefined)
    expect(typeof defaultGestureDeps().now()).toBe('number')
  })

  it('reads performance.now() when it is available', () => {
    expect(typeof defaultGestureDeps().now()).toBe('number')
  })

  it('schedules and clears real timers', () => {
    vi.useFakeTimers()
    const deps = defaultGestureDeps()
    const callback = vi.fn()

    const fired = deps.setTimer(callback, 100)
    vi.advanceTimersByTime(100)
    expect(callback).toHaveBeenCalledOnce()

    const cleared = deps.setTimer(callback, 100)
    deps.clearTimer(cleared)
    vi.advanceTimersByTime(100)
    expect(callback).toHaveBeenCalledOnce()
    expect(fired).not.toBe(cleared)
  })
})

describe('recognise accept', () => {
  it('ignores a refused press to its release, and recognises the next accepted one', () => {
    const el = document.createElement('div')
    const swipes: string[] = []
    const onStart = vi.fn()
    let allow = false
    recognise(el, { onStart, onSwipe: (direction) => swipes.push(direction) }, { accept: () => allow }, deps)
    drag(el, [[0, 0, 0], [60, 0, 16], [120, 0, 32]])
    expect(onStart).not.toHaveBeenCalled()
    expect(swipes).toEqual([])
    allow = true
    drag(el, [[0, 0, 100], [60, 0, 116], [120, 0, 132]])
    expect(swipes).toEqual(['right'])
  })

  it('refusing a press drops a gesture a previous press left open', () => {
    const el = document.createElement('div')
    const onMove = vi.fn()
    let allow = true
    recognise(el, { onMove }, { threshold: 1, accept: () => allow }, deps)
    el.dispatchEvent(pointer('pointerdown', 0, 0))
    allow = false
    el.dispatchEvent(pointer('pointerdown', 0, 0))
    el.dispatchEvent(pointer('pointermove', 30, 0))
    expect(onMove).not.toHaveBeenCalled()
  })

  it('hands the press itself to accept', () => {
    const el = document.createElement('div')
    const accept = vi.fn(() => true)
    recognise(el, {}, { accept }, deps)
    const down = pointer('pointerdown', 5, 6)
    el.dispatchEvent(down)
    expect(accept).toHaveBeenCalledWith(down)
  })
})

describe('recognise', () => {
  it('does not start a drag below the movement threshold', () => {
    const el = document.createElement('div')
    const onStart = vi.fn()
    recognise(el, { onStart }, { threshold: 10 }, deps)
    drag(el, [
      [0, 0, 0],
      [3, 0, 16],
    ])
    expect(onStart).not.toHaveBeenCalled()
  })

  it('starts once the threshold is crossed, and only once', () => {
    const el = document.createElement('div')
    const onStart = vi.fn()
    recognise(el, { onStart }, { threshold: 10 }, deps)
    drag(el, [
      [0, 0, 0],
      [20, 0, 16],
      [40, 0, 32],
    ])
    expect(onStart).toHaveBeenCalledOnce()
  })

  it('reports cumulative displacement from the origin', () => {
    const el = document.createElement('div')
    const moves: GestureVector[] = []
    recognise(el, { onMove: (v) => moves.push(v) }, { threshold: 1 }, deps)
    drag(el, [
      [0, 0, 0],
      [10, 5, 16],
      [30, 15, 32],
    ])
    expect(moves.at(-1)).toMatchObject({ dx: 30, dy: 15 })
  })

  it('locks to the x axis', () => {
    const el = document.createElement('div')
    const moves: GestureVector[] = []
    recognise(el, { onMove: (v) => moves.push(v) }, { threshold: 1, axis: 'x' }, deps)
    drag(el, [
      [0, 0, 0],
      [30, 40, 16],
    ])
    expect(moves.at(-1)).toMatchObject({ dx: 30, dy: 0 })
  })

  it('locks to the y axis', () => {
    const el = document.createElement('div')
    const moves: GestureVector[] = []
    recognise(el, { onMove: (v) => moves.push(v) }, { threshold: 1, axis: 'y' }, deps)
    drag(el, [
      [0, 0, 0],
      [30, 40, 16],
    ])
    expect(moves.at(-1)).toMatchObject({ dx: 0, dy: 40 })
  })

  it('uses native pointer capture when the element supports it', () => {
    const el = document.createElement('div')
    const setPointerCapture = vi.fn()
    const releasePointerCapture = vi.fn()
    Object.defineProperty(el, 'setPointerCapture', { value: setPointerCapture })
    Object.defineProperty(el, 'releasePointerCapture', { value: releasePointerCapture })
    recognise(el, {}, { threshold: 1 }, deps)
    drag(el, [
      [0, 0, 0],
      [20, 0, 16],
    ])
    expect(setPointerCapture).toHaveBeenCalledOnce()
    expect(releasePointerCapture).toHaveBeenCalledOnce()
  })

  describe("capturePointer: 'drag'", () => {
    function withCapture() {
      const el = document.createElement('div')
      const setPointerCapture = vi.fn()
      const releasePointerCapture = vi.fn()
      Object.defineProperty(el, 'setPointerCapture', { value: setPointerCapture })
      Object.defineProperty(el, 'releasePointerCapture', { value: releasePointerCapture })
      return { el, setPointerCapture, releasePointerCapture }
    }

    it('takes no capture for a tap, so the click still reaches the child that was pressed', () => {
      const { el, setPointerCapture, releasePointerCapture } = withCapture()
      recognise(el, {}, { threshold: 4, capturePointer: 'drag' }, deps)
      drag(el, [
        [0, 0, 0],
        [2, 0, 16],
      ])
      expect(setPointerCapture).not.toHaveBeenCalled()
      expect(releasePointerCapture).not.toHaveBeenCalled()
    })

    it('captures once the movement crosses the threshold, so a flick can leave a small element', () => {
      // A flick longer than its own element leaves it before the button is released. Without a
      // capture the `pointerup` goes to whatever is underneath and the swipe is never reported.
      const { el, setPointerCapture, releasePointerCapture } = withCapture()
      const swipes: string[] = []
      recognise(el, { onSwipe: (direction) => swipes.push(direction) }, { threshold: 4, capturePointer: 'drag' }, deps)
      drag(el, [
        [0, 0, 0],
        [30, 0, 25],
        [60, 0, 50],
        [120, 0, 75],
      ])
      expect(setPointerCapture).toHaveBeenCalledOnce()
      expect(releasePointerCapture).toHaveBeenCalledOnce()
      expect(swipes).toEqual(['right'])
    })

    it('survives a pointer id the browser refuses to capture', () => {
      const el = document.createElement('div')
      Object.defineProperty(el, 'setPointerCapture', {
        value: () => {
          throw new DOMException('no such pointer', 'NotFoundError')
        },
      })
      const swipes: string[] = []
      recognise(el, { onSwipe: (direction) => swipes.push(direction) }, { threshold: 4, capturePointer: 'drag' }, deps)
      drag(el, [
        [0, 0, 0],
        [60, 0, 50],
        [120, 0, 100],
      ])
      expect(swipes).toEqual(['right'])
    })
  })

  describe('a pointer that leaves the element before it is captured', () => {
    // A press near a small element's edge and a fast outward flick: the first threshold-crossing
    // move is already over something else, so `captureOnDrag` never runs and the element's own
    // listeners hear nothing else.
    function mounted(): HTMLElement {
      const el = document.createElement('div')
      document.body.append(el)
      return el
    }

    afterEach(() => {
      document.body.innerHTML = ''
    })

    it('still ends the gesture when the release lands outside the host', () => {
      const el = mounted()
      const onEnd = vi.fn()
      const onSwipe = vi.fn()
      recognise(el, { onEnd, onSwipe }, { threshold: 4, capturePointer: 'drag' }, deps)
      clock = 0
      el.dispatchEvent(pointer('pointerdown', 0, 0))
      clock = 30
      document.body.dispatchEvent(pointer('pointermove', 120, 0))
      clock = 60
      document.body.dispatchEvent(pointer('pointerup', 240, 0))
      expect(onEnd).toHaveBeenCalledOnce()
      expect(onSwipe).toHaveBeenCalledWith('right', expect.anything())
    })

    it('counts one event once when it bubbles from the host to the document', () => {
      const el = mounted()
      const onStart = vi.fn()
      const onEnd = vi.fn()
      recognise(el, { onStart, onEnd }, { threshold: 4, capturePointer: 'drag' }, deps)
      drag(el, [
        [0, 0, 0],
        [30, 0, 16],
        [60, 0, 32],
      ])
      expect(onStart).toHaveBeenCalledOnce()
      expect(onEnd).toHaveBeenCalledOnce()
    })

    it('stops listening on the document once the gesture has ended', () => {
      const el = mounted()
      const onMove = vi.fn()
      recognise(el, { onMove }, { threshold: 4, capturePointer: 'drag' }, deps)
      drag(el, [
        [0, 0, 0],
        [30, 0, 16],
      ])
      onMove.mockClear()
      document.body.dispatchEvent(pointer('pointermove', 90, 0))
      expect(onMove).not.toHaveBeenCalled()
    })

    it('stops listening on the document when torn down mid-press', () => {
      const el = mounted()
      const onStart = vi.fn()
      const stop = recognise(el, { onStart }, { threshold: 4, capturePointer: 'drag' }, deps)
      el.dispatchEvent(pointer('pointerdown', 0, 0))
      stop()
      document.body.dispatchEvent(pointer('pointermove', 90, 0))
      expect(onStart).not.toHaveBeenCalled()
    })

    it('listens on the document once when a second press begins before the first ends', () => {
      const el = mounted()
      const add = vi.spyOn(document, 'addEventListener')
      recognise(el, {}, { threshold: 4, capturePointer: 'drag' }, deps)
      el.dispatchEvent(pointer('pointerdown', 0, 0))
      el.dispatchEvent(pointer('pointerdown', 10, 0))
      const documentMoves = add.mock.calls.filter(([type]) => type === 'pointermove')
      expect(documentMoves).toHaveLength(1)
      add.mockRestore()
    })

    it('ends on the host alone when the element has no document to listen on', () => {
      const listeners = new Map<string, EventListener>()
      const el = {
        ownerDocument: null,
        addEventListener: (type: string, fn: EventListener) => { listeners.set(type, fn) },
        removeEventListener: vi.fn(),
      } as unknown as Element
      const onEnd = vi.fn()
      recognise(el, { onEnd }, { threshold: 4, capturePointer: 'drag' }, deps)

      listeners.get('pointerdown')!(pointer('pointerdown', 0, 0))
      listeners.get('pointermove')!(pointer('pointermove', 30, 0))
      listeners.get('pointerup')!(pointer('pointerup', 30, 0))
      expect(onEnd).toHaveBeenCalledOnce()
    })

    it('reports a release that bubbles from the host to the document once', () => {
      const el = mounted()
      const onEnd = vi.fn()
      // Nothing moves, so no capture is taken and the document is still listening at the release.
      recognise(el, { onEnd }, { threshold: 4, capturePointer: 'drag', longPressMs: 500 }, deps)
      el.dispatchEvent(pointer('pointerdown', 0, 0))
      runTimers()
      el.dispatchEvent(pointer('pointerup', 0, 0))
      expect(onEnd).toHaveBeenCalledOnce()
    })
  })

  describe('capture that is unavailable or lost', () => {
    it.each([['drag' as const], [true as const]])(
      "does not claim a capture it never took when setPointerCapture is missing (%s)",
      (capturePointer) => {
        const el = document.createElement('div')
        const releasePointerCapture = vi.fn()
        Object.defineProperty(el, 'releasePointerCapture', { value: releasePointerCapture })
        recognise(el, {}, { threshold: 4, capturePointer }, deps)
        drag(el, [
          [0, 0, 0],
          [30, 0, 16],
        ])
        expect(releasePointerCapture).not.toHaveBeenCalled()
      },
    )

    function captured(): { el: HTMLElement; lose: (pointerId: number) => void } {
      const el = document.createElement('div')
      Object.defineProperty(el, 'setPointerCapture', { value: vi.fn() })
      Object.defineProperty(el, 'releasePointerCapture', { value: vi.fn() })
      const lose = (pointerId: number): void => {
        const event = pointer('lostpointercapture', 30, 0)
        Object.defineProperty(event, 'pointerId', { value: pointerId })
        el.dispatchEvent(event)
      }
      return { el, lose }
    }

    function press(el: Element, pointerId: number, x: number): void {
      const event = pointer('pointerdown', 0, 0)
      Object.defineProperty(event, 'pointerId', { value: pointerId })
      el.dispatchEvent(event)
      const move = pointer('pointermove', x, 0)
      Object.defineProperty(move, 'pointerId', { value: pointerId })
      el.dispatchEvent(move)
    }

    it('treats a lost capture as the end of the gesture', () => {
      const { el, lose } = captured()
      const onEnd = vi.fn()
      const onMove = vi.fn()
      recognise(el, { onEnd, onMove }, { threshold: 4, capturePointer: 'drag' }, deps)
      press(el, 7, 30)
      lose(7)
      expect(onEnd).toHaveBeenCalledOnce()
      onMove.mockClear()
      el.dispatchEvent(pointer('pointermove', 60, 0))
      el.dispatchEvent(pointer('pointerup', 60, 0))
      expect(onMove).not.toHaveBeenCalled()
      expect(onEnd).toHaveBeenCalledOnce()
    })

    it("ignores another pointer's lost capture", () => {
      const { el, lose } = captured()
      const onEnd = vi.fn()
      recognise(el, { onEnd }, { threshold: 4, capturePointer: 'drag' }, deps)
      press(el, 7, 30)
      lose(8)
      expect(onEnd).not.toHaveBeenCalled()
    })

    it("ignores a bubbled lost capture from a child (touch's implicit capture handing over)", () => {
      const { el } = captured()
      const child = document.createElement('div')
      el.appendChild(child)
      const onEnd = vi.fn()
      const onMove = vi.fn()
      recognise(el, { onEnd, onMove }, { threshold: 4, capturePointer: 'drag' }, deps)
      const down = pointer('pointerdown', 0, 0)
      Object.defineProperty(down, 'pointerId', { value: 7 })
      child.dispatchEvent(down)
      const move = pointer('pointermove', 30, 0)
      Object.defineProperty(move, 'pointerId', { value: 7 })
      child.dispatchEvent(move)
      onMove.mockClear()

      const lost = pointer('lostpointercapture', 30, 0)
      Object.defineProperty(lost, 'pointerId', { value: 7 })
      child.dispatchEvent(lost)
      expect(onEnd).not.toHaveBeenCalled()

      const more = pointer('pointermove', 60, 0)
      Object.defineProperty(more, 'pointerId', { value: 7 })
      child.dispatchEvent(more)
      expect(onMove).toHaveBeenCalled()
      expect(onEnd).not.toHaveBeenCalled()
    })

    it('does not end twice when the capture it released itself reports as lost', () => {
      const { el, lose } = captured()
      const onEnd = vi.fn()
      recognise(el, { onEnd }, { threshold: 4, capturePointer: 'drag' }, deps)
      press(el, 7, 30)
      const up = pointer('pointerup', 30, 0)
      Object.defineProperty(up, 'pointerId', { value: 7 })
      el.dispatchEvent(up)
      lose(7)
      expect(onEnd).toHaveBeenCalledOnce()
    })
  })

  it('drops the oldest sample once the retained window is exceeded', () => {
    const el = document.createElement('div')
    const onMove = vi.fn()
    recognise(el, { onMove }, { threshold: 1 }, deps)
    const path: Array<[number, number, number]> = [[0, 0, 0]]
    for (let i = 1; i <= 15; i++) path.push([i * 5, 0, i * 16])
    drag(el, path)
    expect(onMove).toHaveBeenCalled()
  })

  it('ignores a pointerup that arrives with no preceding pointerdown', () => {
    const el = document.createElement('div')
    const onEnd = vi.fn()
    recognise(el, { onEnd }, { threshold: 1 }, deps)
    expect(() => el.dispatchEvent(pointer('pointerup', 0, 0))).not.toThrow()
    expect(onEnd).not.toHaveBeenCalled()
  })

  it('emits a swipe on a fast release', () => {
    const el = document.createElement('div')
    const onSwipe = vi.fn()
    recognise(el, { onSwipe }, { threshold: 1, swipeVelocity: 300 }, deps)
    drag(el, [
      [0, 0, 0],
      [200, 0, 50],
    ])
    expect(onSwipe).toHaveBeenCalledWith('right', expect.anything())
  })

  it('does not emit a swipe on a slow release', () => {
    const el = document.createElement('div')
    const onSwipe = vi.fn()
    recognise(el, { onSwipe }, { threshold: 1, swipeVelocity: 300 }, deps)
    drag(el, [
      [0, 0, 0],
      [20, 0, 900],
    ])
    expect(onSwipe).not.toHaveBeenCalled()
  })

  it('fires long-press while the pointer is held still', () => {
    const el = document.createElement('div')
    const onLongPress = vi.fn()
    recognise(el, { onLongPress }, { longPressMs: 500 }, deps)
    el.dispatchEvent(pointer('pointerdown', 0, 0))
    runTimers()
    expect(onLongPress).toHaveBeenCalledOnce()
  })

  it('cancels long-press once the pointer moves past the threshold', () => {
    const el = document.createElement('div')
    const onLongPress = vi.fn()
    recognise(el, { onLongPress }, { longPressMs: 500, threshold: 4 }, deps)
    el.dispatchEvent(pointer('pointerdown', 0, 0))
    clock = 16
    el.dispatchEvent(pointer('pointermove', 40, 0))
    runTimers()
    expect(onLongPress).not.toHaveBeenCalled()
  })

  it('fires onEnd on release when a long-press never crossed the drag threshold', () => {
    // Without a matching onEnd, a handler that sets an engaged state in onLongPress (pressable's
    // data-kui-pressed) never gets its release call, because `active` stays false for a long-press
    // that holds still and the main `if (active)` branch above never runs.
    const el = document.createElement('div')
    const onEnd = vi.fn()
    const onLongPress = vi.fn()
    recognise(el, { onEnd, onLongPress }, { longPressMs: 500 }, deps)
    el.dispatchEvent(pointer('pointerdown', 0, 0))
    runTimers()
    expect(onLongPress).toHaveBeenCalledOnce()

    el.dispatchEvent(pointer('pointerup', 0, 0))
    expect(onEnd).toHaveBeenCalledOnce()
  })

  it('ends the gesture on pointercancel, not just pointerup', () => {
    // A gesture interrupted by the browser otherwise leaves the recogniser permanently mid-drag.
    const el = document.createElement('div')
    const onEnd = vi.fn()
    recognise(el, { onEnd }, { threshold: 1 }, deps)
    el.dispatchEvent(pointer('pointerdown', 0, 0))
    clock = 16
    el.dispatchEvent(pointer('pointermove', 40, 0))
    el.dispatchEvent(pointer('pointercancel', 40, 0))
    expect(onEnd).toHaveBeenCalledOnce()
  })

  it('pointercancel after capture still resets and fires onEnd', () => {
    const el = document.createElement('div')
    const setPointerCapture = vi.fn()
    const releasePointerCapture = vi.fn(() => {
      throw new DOMException('no such pointer', 'NotFoundError')
    })
    Object.defineProperty(el, 'setPointerCapture', { value: setPointerCapture })
    Object.defineProperty(el, 'releasePointerCapture', { value: releasePointerCapture })
    const onStart = vi.fn()
    const onMove = vi.fn()
    const onEnd = vi.fn()
    recognise(el, { onStart, onMove, onEnd }, { threshold: 1 }, deps)
    el.dispatchEvent(pointer('pointerdown', 0, 0))
    clock = 16
    el.dispatchEvent(pointer('pointermove', 40, 0))
    expect(setPointerCapture).toHaveBeenCalledOnce()
    expect(onStart).toHaveBeenCalledOnce()

    el.dispatchEvent(pointer('pointercancel', 40, 0))
    expect(releasePointerCapture).toHaveBeenCalledOnce()
    expect(onEnd).toHaveBeenCalledOnce()
    onMove.mockClear()
    el.dispatchEvent(pointer('pointermove', 60, 0))
    el.dispatchEvent(pointer('pointerup', 60, 0))
    expect(onMove).not.toHaveBeenCalled()
    expect(onEnd).toHaveBeenCalledOnce()
    expect(releasePointerCapture).toHaveBeenCalledOnce()
  })

  it('ends a drag when a second pointer lands, and lets that pointer start nothing', () => {
    // Replacing the first gesture used to drop its `onEnd`: a deck's drag hold stayed on forever.
    const el = document.createElement('div')
    const onStart = vi.fn()
    const onEnd = vi.fn()
    recognise(el, { onStart, onEnd }, { threshold: 1, capturePointer: false }, deps)
    const finger = (type: string, x: number, id: number): PointerEvent => {
      const event = pointer(type, x, 0)
      Object.defineProperty(event, 'pointerId', { value: id })
      return event
    }
    el.dispatchEvent(finger('pointerdown', 0, 1))
    clock = 16
    el.dispatchEvent(finger('pointermove', 40, 1))
    expect(onStart).toHaveBeenCalledOnce()
    clock = 32
    el.dispatchEvent(finger('pointerdown', 100, 2))
    expect(onEnd).toHaveBeenCalledOnce()
    expect(onEnd.mock.calls[0]![0].dx).toBe(40)
    el.dispatchEvent(finger('pointermove', 160, 2))
    el.dispatchEvent(finger('pointerup', 160, 2))
    el.dispatchEvent(finger('pointerup', 40, 1))
    expect(onStart).toHaveBeenCalledOnce()
    expect(onEnd).toHaveBeenCalledOnce()
    // The next press is a gesture of its own again.
    clock = 100
    el.dispatchEvent(finger('pointerdown', 0, 3))
    clock = 116
    el.dispatchEvent(finger('pointermove', 30, 3))
    el.dispatchEvent(finger('pointerup', 30, 3))
    expect(onStart).toHaveBeenCalledTimes(2)
    expect(onEnd).toHaveBeenCalledTimes(2)
  })

  it('gives up the first pointer\'s capture when a second pointer ends its drag', () => {
    const el = document.createElement('div')
    const released: number[] = []
    Object.assign(el, {
      setPointerCapture: () => {},
      releasePointerCapture: (id: number) => released.push(id),
    })
    recognise(el, {}, { threshold: 1 }, deps)
    const down = pointer('pointerdown', 0, 0)
    Object.defineProperty(down, 'pointerId', { value: 1 })
    el.dispatchEvent(down)
    const second = pointer('pointerdown', 10, 0)
    Object.defineProperty(second, 'pointerId', { value: 2 })
    el.dispatchEvent(second)
    expect(released).toEqual([1])
  })

  it('does not fire a long-press for a press a second pointer already ended', () => {
    const el = document.createElement('div')
    const onLongPress = vi.fn()
    recognise(el, { onLongPress }, { longPressMs: 500, capturePointer: false }, deps)
    const down = pointer('pointerdown', 0, 0)
    Object.defineProperty(down, 'pointerId', { value: 1 })
    el.dispatchEvent(down)
    const second = pointer('pointerdown', 10, 0)
    Object.defineProperty(second, 'pointerId', { value: 2 })
    el.dispatchEvent(second)
    runTimers()
    expect(onLongPress).not.toHaveBeenCalled()
  })

  it('ignores moves that arrive before any pointerdown', () => {
    const el = document.createElement('div')
    const onMove = vi.fn()
    recognise(el, { onMove }, { threshold: 1 }, deps)
    el.dispatchEvent(pointer('pointermove', 50, 50))
    expect(onMove).not.toHaveBeenCalled()
  })

  it('removes every listener on teardown', () => {
    const el = document.createElement('div')
    const onMove = vi.fn()
    recognise(el, { onMove }, { threshold: 1 }, deps)()
    drag(el, [
      [0, 0, 0],
      [50, 0, 16],
    ])
    expect(onMove).not.toHaveBeenCalled()
  })
})
