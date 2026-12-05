import { Children } from 'react'
import type { ReactNode } from 'react'
import type { StyleProp } from 'react-native'
import { prepareCarousel } from './carousel/poses.js'
import { browserOnlyValues } from './compile/capabilities.js'
import type { ResolvedEffect } from './compile/resolve.js'
import { styleTrackOf } from './compile/styles.js'
import { bindTweenStyle, prepareTween } from './compile/tween.js'
import type { CompiledStep, RendererName, StyleTrack } from './compile/types.js'
import { DRAGGABLE_DESCRIPTOR, PRESSABLE_DESCRIPTOR, SWIPEABLE_DESCRIPTOR } from '../shared/gesture/descriptors.js'
import type { Axis } from '../shared/gesture/math.js'
import type { Timeline } from '../shared/types.js'
import { FLIP_CONTAINER_DESCRIPTOR, flipVariantPlan } from '../shared/layout/flip.js'
import { FLIP_INDICATOR_DESCRIPTOR } from '../shared/layout/indicator.js'
import { AUTO_HEIGHT_DESCRIPTOR, sizeAxisFor } from '../shared/layout/size.js'
import { MOTION_PATH_DESCRIPTOR } from '../shared/path/motion-path.js'
import { preparePan } from './gesture/pan.js'
import { prepareReveal, revealParts } from './interaction/reveals.js'
import { prepareTouch, touchPreset } from './interaction/touch.js'
import { bindInteraction, interactionPreset, prepareInteraction } from './interaction/tracks.js'
import { prepareTravel } from './path/travel.js'
import { bindSvg, svgPresets } from './svg/draw.js'
import type { SvgInputs } from './svg/draw.js'

export type HostKind = 'view' | 'text' | 'pressable' | 'scroll' | 'carousel'
export type KuiParts = Readonly<Record<string, ReactNode>>

export interface Attachment {
  kind: HostKind
  parts: KuiParts | undefined
  svg?: SvgInputs
  styleFunction: boolean
  style?: StyleProp<object>
}

interface Requirements {
  hosts: readonly HostKind[]
  parts: readonly string[]
  timeOnly?: true
}

const RENDERERS: Readonly<Record<RendererName, Requirements>> = {
  style: { hosts: ['view', 'text', 'pressable', 'scroll', 'carousel'], parts: [] },
  pan: { hosts: ['view', 'pressable'], parts: [] },
  swipe: { hosts: ['view', 'pressable'], parts: [] },
  hold: { hosts: ['view', 'pressable'], parts: [] },
  carousel: { hosts: ['carousel'], parts: [] },
  reveal: { hosts: ['view', 'pressable'], parts: [], timeOnly: true },
  touch: { hosts: ['view', 'pressable'], parts: [] },
  interaction: { hosts: ['view', 'pressable'], parts: [] },
  svg: { hosts: ['view', 'pressable'], parts: [] },
  flip: { hosts: ['view'], parts: [], timeOnly: true },
  accordion: { hosts: ['view'], parts: ['content'], timeOnly: true },
  expand: { hosts: ['view'], parts: ['anchor', 'destination'], timeOnly: true },
  indicator: { hosts: ['view'], parts: ['indicator'], timeOnly: true },
}

const EMPTY_STYLE: StyleTrack = { channels: [] }

/** Check a family's required surfaces where the declaration is attached. */
export function attachmentProblem(requirements: Requirements, host: Attachment): string | undefined {
  if (!requirements.hosts.includes(host.kind)) return `no renderer for the "${host.kind}" host`
  const missing = requirements.parts.filter((key) => !Object.hasOwn(host.parts ?? {}, key) || Children.toArray(host.parts![key]).length === 0)
  if (missing.length > 0) return `missing required parts: "${missing.join('", "')}"`
  if (host.styleFunction) return '`style` is a function: Reanimated needs an object or array style to paint this effect'
}

function refuse(problems: string[]) {
  return { renderer: null, style: EMPTY_STYLE, channels: [], problems }
}

function prepareTweenRenderer(effect: ResolvedEffect) {
  const { track, channels, problems } = prepareTween(effect)
  if (problems.length > 0) return refuse(problems)
  if (track.channels.length === 0) return refuse([`"${effect.spec.name}": no tween properties to animate`])
  return { renderer: 'style' as const, style: track, channels, problems }
}

function preparePathRenderer(effect: ResolvedEffect) {
  const path = prepareTravel(effect.params)
  if (!path) return refuse([`"${effect.spec.name}": viewbox expects four finite numbers with positive width and height`])
  return { renderer: 'style' as const, style: { channels: [], path }, channels: [...MOTION_PATH_DESCRIPTOR.channels], problems: [] }
}

function preparePanRenderer(effect: ResolvedEffect) {
  const { pan, problems } = preparePan(effect.params)
  return { renderer: 'pan' as const, style: { channels: [], pan }, channels: ['translate'],
    problems: problems.map((message) => `"${effect.spec.name}": ${message}`) }
}

function prepareGestureRenderer(effect: ResolvedEffect) {
  switch (effect.primitive.id) {
    case DRAGGABLE_DESCRIPTOR.id:
      return preparePanRenderer(effect)
    case SWIPEABLE_DESCRIPTOR.id:
      return {
        renderer: 'swipe' as const,
        style: { channels: [], swipe: { axis: effect.params.axis as Axis, velocity: Number(effect.params.velocity) } },
        channels: [...SWIPEABLE_DESCRIPTOR.channels], problems: [],
      }
    case PRESSABLE_DESCRIPTOR.id:
      return { renderer: 'hold' as const, style: EMPTY_STYLE, channels: [...PRESSABLE_DESCRIPTOR.channels], problems: [] }
  }
}

function prepareFlipRenderer(effect: ResolvedEffect) {
  const { attribute, nested, leave } = effect.params
  const variant = flipVariantPlan(nested === 'true', leave === 'fade')
  if (attribute) return refuse([`"${effect.spec.name}": parameter "attribute" watches the DOM; update keyed children on native`])
  if (nested === 'true') return refuse([`"${effect.spec.name}": ${variant.warning ?? 'native FLIP measures direct children'}`])
  return { renderer: 'flip' as const, style: EMPTY_STYLE,
    channels: [...effect.primitive.channels, ...(variant.channels ?? [])], problems: [] }
}

function prepareExpansion(effect: ResolvedEffect) {
  const { attribute, nested, leave } = effect.params
  if (attribute || nested === 'true' || leave === 'fade') {
    return refuse(['"expand-to-modal": native expansion uses controlled open and sibling anchor and destination parts'])
  }
  return { renderer: 'expand' as const, style: EMPTY_STYLE, channels: [...effect.primitive.channels], problems: [] }
}

function prepareLayoutRenderer(effect: ResolvedEffect) {
  const { spec, primitive, params } = effect
  const layout = (renderer: RendererName, channels = [...primitive.channels]) =>
    ({ renderer, style: EMPTY_STYLE, channels, problems: [] })
  switch (primitive.id) {
    case FLIP_CONTAINER_DESCRIPTOR.id:
      return spec.name === 'expand-to-modal' ? prepareExpansion(effect) : prepareFlipRenderer(effect)
    case AUTO_HEIGHT_DESCRIPTOR.id:
      if (spec.params.attribute) return refuse([`"${spec.name}": use inputs.open instead of attribute:`])
      return layout('accordion', [...primitive.channels, sizeAxisFor(params.axis === 'width')])
    case FLIP_INDICATOR_DESCRIPTOR.id:
      if (params.follow || spec.params.attribute) return refuse([`"${spec.name}": use inputs.activeKey instead of follow: or attribute:`])
      return layout('indicator')
  }
}

function prepareStyleRenderer(effect: ResolvedEffect) {
  if (!effect.keyframed && effect.primitive.id !== 'rotate-static') {
    return refuse([`"${effect.spec.name}": unsupported on native (no renderer)`])
  }
  const { track, problems } = styleTrackOf(effect)
  if (problems.length > 0) return refuse(problems)
  // A bare rotate-static is an intentional no-op. Every other style binding must paint.
  if (effect.keyframed && track.channels.length === 0) {
    return refuse([`"${effect.spec.name}": native style renderer has no output`])
  }
  const channels = new Set<string>(track.channels.map(({ channel }) =>
    channel === 'translateX' || channel === 'translateY' ? 'translate' : channel))
  if (track.origin) channels.add('transform-origin')
  return { renderer: 'style' as const, style: track, channels: [...channels], problems }
}

/** Route shared presets and tracks to a native renderer. */
export function prepareRenderer(effect: ResolvedEffect) {
  const browserOnly = browserOnlyValues(effect)
  if (browserOnly.length > 0) return refuse(browserOnly)
  if (effect.primitive.id === MOTION_PATH_DESCRIPTOR.id) return preparePathRenderer(effect)
  if (['carousel', 'carousel-slide', 'carousel-fade'].includes(effect.spec.name)) {
    const { carousel, warnings } = prepareCarousel(effect.params)
    if (!carousel) return refuse(warnings)
    return { renderer: 'carousel' as const, style: { channels: [], carousel },
      channels: [...effect.primitive.channels], problems: warnings }
  }
  return prepareSpecialized(effect) ?? prepareStyleRenderer(effect)
}

function prepareSpecialized(effect: ResolvedEffect) {
  const layout = prepareLayoutRenderer(effect)
  if (layout) return layout
  const gesture = prepareGestureRenderer(effect)
  if (gesture) return gesture
  if (svgPresets.has(effect.spec.name)) {
    return { renderer: 'svg' as const, style: EMPTY_STYLE,
      channels: effect.primitive.channels.map((channel) => `svg:${channel}`), problems: [] }
  }
  if (touchPreset(effect.spec.name)) return prepareTouch(effect)
  if (interactionPreset(effect.spec.name)) return prepareInteraction(effect)
  if (effect.tween) return prepareTweenRenderer(effect)
  return prepareReveal(effect)
}

/** Bind the renderer to the host before it can claim channels. */
export function bindRenderer(step: CompiledStep, host: Attachment, timeline: Timeline, diagnostics: string[]): CompiledStep {
  diagnostics.push(...step.bindingProblems)
  if (step.renderer === null) return step
  const inputOnly = step.renderer === 'swipe' || step.renderer === 'hold'
  const requirements = RENDERERS[step.renderer]
  const surface = step.renderer === 'reveal' ? { ...requirements, parts: revealParts(step) } : requirements
  const problem = attachmentProblem(surface, inputOnly ? { ...host, styleFunction: false } : host)
  if (problem) {
    diagnostics.push(`"${step.effect}": ${problem}`)
    return withoutRenderer(step, 'unsupported')
  }
  const specialized = SPECIALIZED[step.renderer]
  if (specialized) return specialized(step, host, timeline, diagnostics)
  const problems: string[] = []
  if (requirements.timeOnly && timeline !== 'time') problems.push(`timeline:${timeline} has no native driver`)
  const style = bindStyle(step.style, host, timeline, problems)
  if (problems.length === 0) return { ...step, style, target: { kind: 'host' } }
  diagnostics.push(...problems.map((message) => `"${step.effect}": ${message}`))
  return withoutRenderer(step, 'unsupported')
}

const SPECIALIZED: Partial<Record<RendererName, typeof bindInteractionRenderer>> = {
  touch: bindTouchRenderer, svg: bindSvgRenderer, interaction: bindInteractionRenderer,
}

function bindTouchRenderer(step: CompiledStep, _host: Attachment, timeline: Timeline, diagnostics: string[]): CompiledStep {
  if (timeline === 'time' || timeline === 'pointer') return { ...step, target: { kind: 'host' } }
  diagnostics.push(`"${step.effect}": timeline:${timeline} has no native touch driver`)
  return withoutRenderer(step, 'unsupported')
}

function bindInteractionRenderer(step: CompiledStep, host: Attachment, timeline: Timeline, diagnostics: string[]): CompiledStep {
  if (timeline !== 'time') {
    diagnostics.push(`"${step.effect}": timeline:${timeline} has no native driver`)
    return withoutRenderer(step, 'unsupported')
  }
  const problems: string[] = []
  const style = bindInteraction(step.style, host.style, problems)
  diagnostics.push(...problems.map((message) => `"${step.effect}": ${message}`))
  const { decoration, shadow } = style.interaction!
  return style.channels.length || decoration || shadow ? { ...step, style, target: { kind: 'host' } }
    : withoutRenderer(step, 'unsupported')
}

function bindSvgRenderer(step: CompiledStep, host: Attachment, timeline: Timeline, diagnostics: string[]): CompiledStep {
  const problems: string[] = []
  if (timeline !== 'time') problems.push(`timeline:${timeline} has no native driver`)
  const svg = timeline === 'time' ? bindSvg(step, host.svg, host.parts, problems) : undefined
  diagnostics.push(...problems.map((message) => `"${step.effect}": ${message}`))
  return svg ? { ...step, style: { ...step.style, svg }, target: { kind: 'host' } } : withoutRenderer(step, 'unsupported')
}

function bindStyle(style: StyleTrack, host: Attachment, timeline: Timeline, problems: string[]): StyleTrack {
  if (style.path && timeline !== 'time') problems.push(`timeline:${timeline} has no native driver`)
  if (!style.tween) return style
  if (host.kind !== 'text' && style.channels.some(({ channel }) => channel === 'color')) problems.push('parameter "color" requires Kui.Text')
  return bindTweenStyle(style, host.style, problems)
}

export function withoutRenderer(step: CompiledStep, support: 'unsupported' | 'dropped'): CompiledStep {
  return { ...step, support, renderer: null, style: EMPTY_STYLE, channels: [], target: null, bindingProblems: [] }
}

export function bindGestureAxes(steps: CompiledStep[], diagnostics: string[]) {
  const drag = steps.find((step) => step.style.pan)?.style.pan?.axis
  return steps.map((step) => {
    const swipe = step.style.swipe?.axis
    if (!swipe || !drag || drag === 'both' || drag === swipe) return step
    diagnostics.push(`"${step.effect}": swipe axis "${swipe}" is incompatible with drag axis "${drag}"`)
    return withoutRenderer(step, 'unsupported')
  })
}
