import type { ViewStyle } from 'react-native'
import { nextStep, prevStep } from '../../shared/carousel/indexing.js'
import { fadeOpacity, slideOffsetPercent } from '../../shared/carousel/transition.js'
import { autoplayPlan } from '../../shared/showcase/slides.js'
import { toMilliseconds } from '../../shared/js-params.js'
import { DEPTH_RING_NAMES, prepareRing } from './ring.js'
import { prepareDepth } from './stack-orbit.js'
import type { DepthTrack } from './stack-orbit.js'

type Transition = { transition: 'slide' | 'fade' | 'warp' | 'loop' } | DepthTrack
export type CarouselTrack = Transition & {
  controls: string
  intervalMs: number
  swipe: boolean
  activeVideo?: true
}

export type Destination = number | 'next' | 'previous'
export type Move = (destination: Destination, pickup?: number) => boolean

export function destinationIndex(destination: Destination, from: number, count: number, bounded: boolean): number {
  if (typeof destination === 'number') return destination
  const next = destination === 'next'
  if (bounded) return Math.max(0, Math.min(count - 1, from + (next ? 1 : -1)))
  return (next ? nextStep : prevStep)(from, count)
}

export function prepareCarousel(params: Record<string, string>, name: string): { carousel?: CarouselTrack; warnings: string[] } {
  const { track, warnings } = prepareTransition(params, name)
  if (!track) return { warnings }
  const { controls, autoplay, swipe, grab } = params
  const auto = autoplayPlan(toMilliseconds(autoplay!, 0), controls!)
  const linear = track.transition === 'slide' || track.transition === 'fade' || track.transition === 'warp'
  return { carousel: { ...track, controls: controls!, intervalMs: auto.intervalMs, swipe: (linear ? swipe : grab) === 'true',
    ...(params.media === 'active' && { activeVideo: true as const }) },
    warnings: [...auto.warnings] }
}

function prepareTransition(params: Record<string, string>, name: string): { track?: Transition; warnings: string[] } {
  if (name === 'carousel-stack' || name === 'carousel-orbit') return prepareDepth(params, name)
  if (DEPTH_RING_NAMES.includes(name)) return prepareRing(params, name)
  const loop = name === 'carousel-loop'
  const transition = loop ? 'loop' : params.transition
  if (loop && params.shape !== 'row') return { warnings: ['carousel-loop: only shape:row is supported here'] }
  if (name === 'carousel-warp' && transition === 'warp') return { track: { transition }, warnings: [] }
  if (!isLinearTransition(transition)) {
    return { warnings: ['carousel: only slide and fade transitions are supported here'] }
  }
  return { track: { transition }, warnings: [] }
}

function isLinearTransition(transition: string | undefined): transition is 'loop' | 'slide' | 'fade' {
  return transition === 'loop' || transition === 'slide' || transition === 'fade'
}

export function carouselPose(transition: CarouselTrack['transition'], distance: number) {
  return transition === 'slide'
    ? { x: slideOffsetPercent(distance), opacity: 1 }
    : { x: 0, opacity: fadeOpacity(distance === 0) }
}

export type LinearPose = ReturnType<typeof carouselPose>

export function mixCarouselPose(from: LinearPose, to: LinearPose, progress: number): LinearPose {
  'worklet'
  const x = from.x + (to.x - from.x) * progress
  const opacity = from.opacity + (to.opacity - from.opacity) * progress
  return { x, opacity: Math.max(0, Math.min(1, opacity)) }
}

export function carouselStyle(from: LinearPose, to: LinearPose, progress: number, direction: number): ViewStyle {
  'worklet'
  const { x, opacity } = mixCarouselPose(from, to, progress)
  return { transform: [{ translateX: `${x * direction}%` }], opacity }
}
