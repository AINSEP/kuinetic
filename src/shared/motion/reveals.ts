import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor, TrackSet } from './descriptors.js'

/**
 * Wipe descriptors: the four rectangular wipes, which reveal an element by shrinking an inset
 * `clip-path` to nothing. The clip is paint only, so the layout box never moves; the element keeps
 * its full size and neighbours do not reflow. `wipe-circle`, `wipe-diagonal` and the curtains stay
 * in `media.css` for now.
 *
 * `wipe-up` starts with a 100% top inset, so the reveal opens upward from the bottom edge;
 * `wipe-down` insets the bottom, `wipe-left` the right, `wipe-right` the left.
 */

export const WIPE_PARAMETERS = {
  'start-inset': { type: 'percentage', default: '50%', cssProperty: '--kui-wipe-start-inset' },
  'start-size': { type: 'length', default: '60vmin', cssProperty: '--kui-wipe-start-size' },
} as const satisfies ParameterSchema

export const WIPE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'media-wipe',
  channels: ['clip'],
  parameters: WIPE_PARAMETERS,
  timelines: ['time', 'view', 'scroll', 'pin'],
}

const clip = (id: string, from: string, to: string): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [{ property: 'clip-path', values: [{ literal: from }] }] },
    { at: 'to', declarations: [{ property: 'clip-path', values: [{ literal: to }] }] },
  ],
})

// The shorthand spellings differ between the four on purpose: they are the shipped bytes.
export const WIPE_UP_TRACK = clip('kui-wipe-up', 'inset(100% 0 0)', 'inset(0 0 0)')
export const WIPE_DOWN_TRACK = clip('kui-wipe-down', 'inset(0 0 100%)', 'inset(0 0 0)')
export const WIPE_LEFT_TRACK = clip('kui-wipe-left', 'inset(0 100% 0 0)', 'inset(0 0 0 0)')
export const WIPE_RIGHT_TRACK = clip('kui-wipe-right', 'inset(0 0 0 100%)', 'inset(0 0 0 0)')

export const WIPE_TRACK_SETS: readonly TrackSet[] = [
  { primitive: WIPE_DESCRIPTOR, tracks: [WIPE_UP_TRACK, WIPE_DOWN_TRACK, WIPE_LEFT_TRACK, WIPE_RIGHT_TRACK] },
]

const wipe = (name: string, track: TrackDescriptor): PresetDescriptor => ({
  name,
  primitive: WIPE_DESCRIPTOR.id,
  track: track.id,
  cloak: true,
})

export const WIPE_PRESETS: readonly PresetDescriptor[] = [
  wipe('wipe-up', WIPE_UP_TRACK),
  wipe('wipe-down', WIPE_DOWN_TRACK),
  wipe('wipe-left', WIPE_LEFT_TRACK),
  wipe('wipe-right', WIPE_RIGHT_TRACK),
]
