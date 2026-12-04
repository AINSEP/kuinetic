import type { ViewStyle } from 'react-native'
import { nextStep, prevStep } from '../../shared/carousel/indexing.js'
import { fadeOpacity, slideOffsetPercent } from '../../shared/carousel/transition.js'
import { autoplayPlan } from '../../shared/showcase/slides.js'
import { toMilliseconds } from '../../shared/js-params.js'

export interface CarouselTrack {
  transition: 'slide' | 'fade' | 'loop'
  controls: string
  intervalMs: number
  swipe: boolean
}

export type Destination = number | 'next' | 'previous'
export type Move = (destination: Destination, pickup?: number) => boolean

export function destinationIndex(destination: Destination, from: number, count: number, bounded: boolean): number {
  if (typeof destination === 'number') return destination
  const next = destination === 'next'
  if (bounded) return Math.max(0, Math.min(count - 1, from + (next ? 1 : -1)))
  return (next ? nextStep : prevStep)(from, count)
}

export function prepareCarousel(params: Record<string, string>, loop: boolean): { carousel?: CarouselTrack; warnings: string[] } {
  const { controls, autoplay, swipe, grab, shape } = params
  const transition = loop ? 'loop' : params.transition
  if (loop && shape !== 'row') return { warnings: ['carousel-loop: only shape:row is supported here'] }
  if (transition !== 'loop' && transition !== 'slide' && transition !== 'fade') {
    return { warnings: ['carousel: only slide and fade transitions are supported here'] }
  }
  const { intervalMs, warnings } = autoplayPlan(toMilliseconds(autoplay!, 0), controls!)
  return { carousel: { transition, controls: controls!, intervalMs, swipe: (loop ? grab : swipe) === 'true' }, warnings: [...warnings] }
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
