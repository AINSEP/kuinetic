import type { ParameterSchema } from '../types.js'
import { attributeChannel } from '../types.js'
import { clamp01 } from '../scroll/progress.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor, TrackSet } from './descriptors.js'

/**
 * Navigation (catalog section M) as data and decisions: the five menu and drawer names that play
 * `@keyframes` in `navigation.css`, the three that react to raw scroll position, and what each
 * scroll reaction decides given a position. Subscribing to scroll, the attribute ledger and the
 * `header-shrink` / `header-hide-on-scroll` / `back-to-top-fade` host rules stay web.
 */

const noParameters = {} as const satisfies ParameterSchema

/** A menu or drawer entrance: a `css-keyframes` primitive on the shared timing slots. */
const entrance = (id: string, channels: readonly string[]): PrimitiveDescriptor => ({
  id,
  channels,
  parameters: noParameters,
})

export const NAV_REVEAL_DESCRIPTOR = entrance('nav-reveal', ['opacity', 'translate'])
export const MENU_FULLSCREEN_DESCRIPTOR = entrance('menu-fullscreen', ['clip', 'opacity'])
export const PANEL_REVEAL_DESCRIPTOR = entrance('panel-reveal', ['opacity', 'translate'])
/** Opened by a click rather than shown on load; the default activation is the web binding's. */
export const DRAWER_SLIDE_DESCRIPTOR = entrance('drawer-slide', ['translate'])

export const NAV_CSS_PRIMITIVE_DESCRIPTORS: readonly PrimitiveDescriptor[] = [
  NAV_REVEAL_DESCRIPTOR,
  MENU_FULLSCREEN_DESCRIPTOR,
  PANEL_REVEAL_DESCRIPTOR,
  DRAWER_SLIDE_DESCRIPTOR,
]

/** The travel a gate can rescale, read through the gate indirection with its own resting length. */
const gated = (length: string): string => `var(--kui-gate-distance, var(--kui-distance, ${length}))`
const FULLSCREEN_ORIGIN = 'var(--kui-origin, 100% 0%)'

const literal = (value: string) => ({ literal: value })

/** Rises from below: a bare `from`, so opacity and translate release to the cascade. */
export const NAV_REVEAL_TRACK: TrackDescriptor = {
  id: 'kui-nav-reveal',
  stops: [
    { at: 'from', declarations: [{ property: 'opacity', values: [literal('0')] }, { property: 'translate', values: [literal('0'), literal(gated('16px'))] }] },
  ],
}

/** The one closed track: a real `to`, so both channels are pinned at the authored endpoint. */
export const MENU_FULLSCREEN_TRACK: TrackDescriptor = {
  id: 'kui-menu-fullscreen',
  stops: [
    {
      at: 'from',
      declarations: [{ property: 'opacity', values: [literal('0')] }, { property: 'clip-path', values: [literal(`circle(0% at ${FULLSCREEN_ORIGIN})`)] }],
    },
    {
      at: 'to',
      declarations: [{ property: 'opacity', values: [literal('1')] }, { property: 'clip-path', values: [literal(`circle(150% at ${FULLSCREEN_ORIGIN})`)] }],
    },
  ],
}

/** Drops from above, so the distance is negated. */
export const PANEL_REVEAL_TRACK: TrackDescriptor = {
  id: 'kui-panel-reveal',
  stops: [
    {
      at: 'from',
      declarations: [
        { property: 'opacity', values: [literal('0')] },
        { property: 'translate', values: [literal('0'), literal(`calc(${gated('10px')} * -1)`)] },
      ],
    },
  ],
}

export const DRAWER_SLIDE_TRACK: TrackDescriptor = {
  id: 'kui-drawer-slide-right',
  stops: [{ at: 'from', declarations: [{ property: 'translate', values: [literal('100%'), literal('0')] }] }],
}

export const NAV_TRACK_SETS: readonly TrackSet[] = [
  { primitive: NAV_REVEAL_DESCRIPTOR, tracks: [NAV_REVEAL_TRACK] },
  { primitive: MENU_FULLSCREEN_DESCRIPTOR, tracks: [MENU_FULLSCREEN_TRACK] },
  { primitive: PANEL_REVEAL_DESCRIPTOR, tracks: [PANEL_REVEAL_TRACK] },
  { primitive: DRAWER_SLIDE_DESCRIPTOR, tracks: [DRAWER_SLIDE_TRACK] },
]

/**
 * `menu-fullscreen` is left unphased: its keyframe closes with a real `to`, so declaring it an
 * entrance would let a composed hover on `clip-path` or `opacity` compile and then never show.
 */
export const NAV_CSS_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'menu-stagger-open', primitive: 'nav-reveal', track: NAV_REVEAL_TRACK.id, phase: 'entrance', cloak: true },
  { name: 'menu-fullscreen', primitive: 'menu-fullscreen', track: MENU_FULLSCREEN_TRACK.id, cloak: true },
  { name: 'dropdown-open', primitive: 'panel-reveal', track: PANEL_REVEAL_TRACK.id, phase: 'entrance', cloak: true },
  { name: 'mega-menu-drop', primitive: 'panel-reveal', track: PANEL_REVEAL_TRACK.id, params: { duration: '550ms' }, phase: 'entrance', cloak: true },
  { name: 'drawer-slide', primitive: 'drawer-slide', track: DRAWER_SLIDE_TRACK.id, phase: 'entrance', cloak: true },
]

/** What a scroll reaction publishes: a custom property or an attribute, never a clock. */
const scrollPrimitive = (id: string, channels: readonly string[], offset: string): PrimitiveDescriptor => ({
  id,
  channels,
  parameters: { offset: { type: 'number', default: offset, cssProperty: '--kui-offset' } },
  timelines: ['time'],
  activations: ['load'],
  reducedMotion: 'disable',
  perfClass: 'compositor',
})

export const HEADER_SHRINK_DESCRIPTOR = scrollPrimitive(
  'header-shrink',
  // `padding` and `font-size` each under their own name, and `shadow` on the channel every other
  // box-shadow writer shares, so composing with one of those is a refused conflict.
  ['padding', 'font-size', 'shadow', attributeChannel('data-kui-shrunk')],
  '120',
)
export const HEADER_HIDE_DESCRIPTOR = scrollPrimitive('header-hide-on-scroll', ['translate', attributeChannel('data-kui-hidden')], '8')
export const BACK_TO_TOP_DESCRIPTOR = scrollPrimitive('back-to-top-fade', ['opacity', 'translate', attributeChannel('data-kui-visible')], '400')

export const NAV_JS_PRIMITIVE_DESCRIPTORS: readonly PrimitiveDescriptor[] = [
  HEADER_SHRINK_DESCRIPTOR,
  HEADER_HIDE_DESCRIPTOR,
  BACK_TO_TOP_DESCRIPTOR,
]

export const NAV_JS_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = NAV_JS_PRIMITIVE_DESCRIPTORS.map(({ id }) => ({
  name: id,
  primitive: id,
}))

/** The state `header-shrink` publishes: how far through the shrink, and whether it has finished. */
export interface HeaderShrink {
  readonly progress: number
  readonly shrunk: boolean
}

/** Progress through `offset` pixels of scroll; a non-positive offset is shrunk from the first frame. */
export function headerShrinkAt(scrollTop: number, offset: number): HeaderShrink {
  'worklet'
  const progress = offset > 0 ? clamp01(scrollTop / offset) : 1
  return { progress, shrunk: progress >= 1 }
}

/** A `header-hide-on-scroll` decision: whether the header is hidden, and the position it was made at. */
export interface HeaderHide {
  readonly hidden: boolean
  readonly last: number
}

/**
 * Hide on a downward move past `minDelta`, reveal on an upward one. A move smaller than `minDelta`
 * from the last decided position is jitter and decides nothing (`null`), so `last` holds.
 */
export function headerHideAt(scrollTop: number, last: number, minDelta: number): HeaderHide | null {
  'worklet'
  const delta = scrollTop - last
  if (Math.abs(delta) < minDelta) return null
  return { hidden: delta > 0 && scrollTop > minDelta, last: scrollTop }
}

/** `back-to-top-fade` shows once the page has scrolled strictly past `offset`. */
export function backToTopVisible(scrollTop: number, offset: number): boolean {
  'worklet'
  return scrollTop > offset
}
