import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor, TrackSet } from './descriptors.js'

/**
 * The rectangular wipes animate the edge of a hard mask. The direction of each mask is defined
 * in `media.css`, alongside the circular and diagonal masks.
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

export const wipeTrack = (id: string): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [{ property: '--kui-wipe-progress', values: [{ literal: '0%' }] }] },
    { at: 'to', declarations: [{ property: '--kui-wipe-progress', values: [{ literal: '100%' }] }] },
  ],
})

export const WIPE_UP_TRACK = wipeTrack('kui-wipe-up')
export const WIPE_DOWN_TRACK = wipeTrack('kui-wipe-down')
export const WIPE_LEFT_TRACK = wipeTrack('kui-wipe-left')
export const WIPE_RIGHT_TRACK = wipeTrack('kui-wipe-right')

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
