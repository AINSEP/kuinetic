import type { ViewStyle } from 'react-native'
import { fadeOpacity, slideOffsetPercent } from '../../shared/carousel/transition.js'
// The native import rule's showcase glob also matches the host-free shared directory.
// eslint-disable-next-line no-restricted-imports
import { autoplayPlan } from '../../shared/showcase/slides.js'
import { toMilliseconds } from '../../shared/js-params.js'

export interface CarouselTrack {
  transition: 'slide' | 'fade'
  controls: string
  intervalMs: number
  swipe: boolean
}

export function prepareCarousel(params: Record<string, string>): { carousel?: CarouselTrack; warnings: string[] } {
  const { transition, controls, autoplay, swipe } = params
  if (transition !== 'slide' && transition !== 'fade') {
    return { warnings: ['carousel: only slide and fade transitions are supported here'] }
  }
  const { intervalMs, warnings } = autoplayPlan(toMilliseconds(autoplay!, 0), controls!)
  return { carousel: { transition, controls: controls!, intervalMs, swipe: swipe === 'true' }, warnings: [...warnings] }
}

export function carouselPose(transition: CarouselTrack['transition'], distance: number) {
  return transition === 'slide'
    ? { x: slideOffsetPercent(distance), opacity: 1 }
    : { x: 0, opacity: fadeOpacity(distance === 0) }
}

type Pose = ReturnType<typeof carouselPose>

export function carouselStyle(from: Pose, to: Pose, progress: number): ViewStyle {
  'worklet'
  const x = from.x + (to.x - from.x) * progress
  const opacity = from.opacity + (to.opacity - from.opacity) * progress
  return { transform: [{ translateX: `${x}%` }], opacity: Math.max(0, Math.min(1, opacity)) }
}
