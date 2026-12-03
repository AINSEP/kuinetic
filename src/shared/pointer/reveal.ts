/**
 * The pure models behind the anchored and intent reveals: `masked-label-swap`, `hover-intent`,
 * `anchored-preview` and `search-expand`.
 *
 * Rects, layout offsets, the viewport size and which events arrived are inputs. Listeners, timers,
 * the popover/anchor DOM and every measurement stay web; this file only decides.
 */

export type Side = 'top' | 'bottom' | 'left' | 'right'

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }

const VIEWPORT_MARGIN = 8

/** Whether a stamped attribute value names one of the four sides. */
export function isSide(value: string | null): value is Side {
  return value !== null && Object.hasOwn(OPPOSITE, value)
}

/**
 * Pick the side a part should sit on, given the room around its trigger.
 *
 * The preferred side wins whenever the part fits there. When it does not, the opposite side is
 * taken only if it has *more* room, so a part too big for either side lands where the least of it
 * is clipped rather than flipping to a side that clips more.
 *
 * @param preferred - The side to try first.
 * @param room - Free space, in CSS px, between each edge of the trigger and the viewport.
 * @param extent - How far the part reaches from the trigger along its axis, gap included.
 * @complexity O(1) time and space.
 */
export function chooseSide(preferred: Side, room: Record<Side, number>, extent: number): Side {
  if (room[preferred] >= extent) return preferred
  const opposite = OPPOSITE[preferred]
  return room[opposite] > room[preferred] ? opposite : preferred
}

/**
 * How far to move a span on one axis so it sits inside `[margin, viewport - margin]`.
 *
 * A span longer than that room cannot fit either way, so it is aligned to the start edge, the
 * reading edge, where its first words are.
 *
 * @param start - The span's start coordinate in the viewport, unshifted, in CSS px.
 * @param size - Its length on the same axis.
 * @param viewport - The viewport's length on that axis.
 * @returns The signed offset to add, `0` when it already fits.
 * @complexity O(1) time and space.
 */
export function shiftWithin(start: number, size: number, viewport: number, margin = VIEWPORT_MARGIN): number {
  const low = margin
  const high = viewport - margin
  if (start < low || size > high - low) return low - start
  if (start + size > high) return high - start - size
  return 0
}

/** The resting layout box of a revealed part, as the host reads it from its offsets. */
export interface PartOffsets {
  readonly offsetTop: number
  readonly offsetLeft: number
  readonly offsetWidth: number
  readonly offsetHeight: number
}

/** The host's inner box. */
export interface HostClientBox {
  readonly clientWidth: number
  readonly clientHeight: number
}

/**
 * How far a part reaches out of its host on the side it currently sits on, from layout offsets
 * (the resting box, gap included, not a rect that carries a mid-transition `translate`/`scale`).
 *
 * @complexity O(1) time and space.
 */
export function partExtent(side: Side, part: PartOffsets, host: HostClientBox): number {
  switch (side) {
    case 'top':
      return -part.offsetTop
    case 'bottom':
      return part.offsetTop + part.offsetHeight - host.clientHeight
    case 'left':
      return -part.offsetLeft
    case 'right':
      return part.offsetLeft + part.offsetWidth - host.clientWidth
  }
}

/** One axis of a part's measurement, in viewport coordinates unless noted. */
export interface ShiftMeasure {
  /** The host's rect start on the axis. */
  readonly hostStart: number
  /** The host's rect length on the axis (includes any ancestor scale). */
  readonly hostSize: number
  /** The host's unscaled layout length on the axis. */
  readonly hostLayoutSize: number
  /** The host's border on the axis start edge, in layout px. */
  readonly border: number
  /** The part's layout offset on the axis start edge, in layout px. */
  readonly partOffset: number
  /** The part's rect length on the axis, entrance scale included. */
  readonly partRectSize: number
  /** The part's entrance `scale`, `1` when none. */
  readonly entranceScale: number
  /** The viewport's length on the axis. */
  readonly viewport: number
}

/**
 * The cross-axis shift that keeps a part centred on its anchor inside the viewport, in the host's
 * local CSS px (an ancestor scale scales the shift too, so it is divided back out).
 *
 * @returns `undefined` when the host has a non-positive zoom (not laid out); callers leave the
 *   last written shift alone.
 * @complexity O(1) time and space.
 */
export function anchoredShift(measure: ShiftMeasure): number | undefined {
  const zoom = measure.hostLayoutSize > 0 ? measure.hostSize / measure.hostLayoutSize : 1
  if (zoom <= 0) return undefined
  const size = measure.partRectSize / measure.entranceScale
  const start = measure.hostStart + (measure.border + measure.partOffset) * zoom - size / 2
  return shiftWithin(start, size, measure.viewport) / zoom
}

/** The side an `anchored-preview*` name asks for, read from a host's normalized `data-kui` tokens. */
export function previewSide(normalized: string | null): Side {
  for (const token of (normalized ?? '').split(/\s+/)) {
    const side = /^anchored-preview(?:-(bottom|left|right))?$/.exec(token)
    if (side) return (side[1] as Side | undefined) ?? 'top'
  }
  return 'top'
}

/** What holds a revealed part open: hover, focus, or a running tease. */
export interface ShownState {
  readonly hovered: boolean
  readonly focused: boolean
  readonly teasing: boolean
}

export type ShownEvent =
  | { readonly type: 'enter' | 'leave' | 'focusin' | 'tease-start' | 'tease-end' }
  /** `within` is whether the element focus moved to is still inside the host. */
  | { readonly type: 'focusout'; readonly within: boolean }

export const HIDDEN: ShownState = { hovered: false, focused: false, teasing: false }

/**
 * Fold one event into the shown state. Focus moving between two of the host's own descendants
 * keeps it focused, which is why `focusout` carries `within` instead of clearing the flag.
 *
 * @complexity O(1) time and space.
 */
export function nextShown(state: ShownState, event: ShownEvent): ShownState {
  switch (event.type) {
    case 'enter':
      return { ...state, hovered: true }
    case 'leave':
      return { ...state, hovered: false }
    case 'focusin':
      return { ...state, focused: true }
    case 'focusout':
      return { ...state, focused: event.within }
    case 'tease-start':
      return { ...state, teasing: true }
    case 'tease-end':
      return { ...state, teasing: false }
  }
}

/** Whether anything holds the part open. */
export function isShown(state: ShownState): boolean {
  return state.hovered || state.focused || state.teasing
}

/** The next tap state of a `masked-label-swap` on a touch click: shown becomes hidden, anything else shown. */
export function nextLabelTap(current: string | null): 'shown' | 'hidden' {
  return current === 'shown' ? 'hidden' : 'shown'
}
