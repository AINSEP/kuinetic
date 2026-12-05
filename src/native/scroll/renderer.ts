import { SCROLL_PROGRESS_DESCRIPTOR } from '../../shared/scroll/mechanics.js'
import { SCROLL_PROGRESS_RING_TRACK } from '../../shared/scroll/tracks.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { prepareNavigation } from './navigation.js'
import { preparePinRenderer } from './pin.js'
import { prepareScrub } from './scrub.js'
import { prepareProgress } from './timeline.js'

export function prepareScrollRenderer(effect: ResolvedEffect) {
  if (effect.primitive.id === SCROLL_PROGRESS_DESCRIPTOR.id) {
    const { progress, problems, channels } = prepareProgress(effect)
    return { renderer: 'scroll-progress' as const, style: { channels: [], scrollProgress: progress }, channels, problems }
  }
  if (effect.tracks.includes(SCROLL_PROGRESS_RING_TRACK)) {
    const length = Number(effect.params.length)
    if (!(length > 0 && Number.isFinite(length))) return { renderer: null, style: { channels: [] },
      channels: [], problems: ['"scroll-progress-ring": length must be positive and finite'] }
    return { renderer: 'scroll-ring' as const, style: { channels: [], scrollRing: length },
      channels: [...effect.primitive.channels], problems: [] }
  }
  return preparePinRenderer(effect) ?? prepareNavigation(effect) ?? prepareScrub(effect)
}
