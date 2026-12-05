import { Children } from 'react'
import type { ReactNode } from 'react'
import type { StyleProp } from 'react-native'
import { ambientChannels, prepareAmbient } from './ambient.js'
import { prepareCarousel } from './carousel/poses.js'
import { SLIDESHOW_PRESET_DESCRIPTORS } from '../shared/showcase/slides.js'
import type { KuiVideoClip } from './media/video.js'
import { DEPTH_RING_NAMES } from './carousel/ring.js'
import { browserOnlyValues } from './compile/capabilities.js'
import type { ResolvedEffect } from './compile/resolve.js'
import { styleTrackOf } from './compile/styles.js'
import { bindTweenStyle, prepareTween } from './compile/tween.js'
import type { CompiledStep, RendererName, StyleTrack } from './compile/types.js'
import { feedbackStyle, prepareFeedback } from './feedback/index.js'
import { DRAGGABLE_DESCRIPTOR, PRESSABLE_DESCRIPTOR, SWIPEABLE_DESCRIPTOR } from '../shared/gesture/descriptors.js'
import type { Axis } from '../shared/gesture/math.js'
import type { Timeline } from '../shared/types.js'
import { FLIP_CONTAINER_DESCRIPTOR, flipVariantPlan } from '../shared/layout/flip.js'
import { FLIP_INDICATOR_DESCRIPTOR } from '../shared/layout/indicator.js'
import { AUTO_HEIGHT_DESCRIPTOR, sizeAxisFor } from '../shared/layout/size.js'
import { MOTION_PATH_DESCRIPTOR } from '../shared/path/motion-path.js'
import { AUDIO_SOURCE_DESCRIPTOR } from '../shared/simulation/audio.js'
import { formParts, isSubmit, prepareField } from './forms/index.js'
import { prepareNavigationRenderer } from './navigation.js'
import { preparePan } from './gesture/pan.js'
import { mediaProblem, mediaTimelineProblem, prepareMedia } from './media/index.js'
import type { MediaInputs } from './media/index.js'
import { bindReveal, prepareReveal, revealParts } from './interaction/reveals.js'
import { prepareTouch, touchPreset } from './interaction/touch.js'
import { bindInteraction, interactionPreset, prepareInteraction } from './interaction/tracks.js'
import { prepareTravel } from './path/travel.js'
import { bindCube } from './spatial/cube.js'
import { prepareSpatial } from './spatial/flip.js'
import { bindTextPlayback, prepareTextPlayback } from './text/playback.js'
import { numbersProblem, prepareNumbers } from './text/numbers.js'
import { prepareSplit, splitProblem } from './text/split.js'
import { navigationProblem } from './scroll/navigation.js'
import { prepareScrollRenderer } from './scroll/renderer.js'
import { prepareScene, sceneTimelineProblem } from './scene-track.js'
import { prepareSimulation } from './simulation.js'
import { bindPlaybackControl, preparePlaybackControl } from './showcase-widgets/playback-controls.js'
import { bindShowcase, showcaseRenderer } from './showcase-widgets/index.js'
import type { ShowcaseInputs } from './showcase-widgets/index.js'
import { bindSvg, svgPresets } from './svg/draw.js'
import type { SvgInputs } from './svg/draw.js'
import { bindMeter, meterPresets } from './svg/meters.js'
import { preparePaint } from './text/paint.js'
import { movingProblem, movingTimelineProblem, prepareMoving } from './text/moving.js'
import { pageParts, preparePageRenderer } from './transitions/compile.js'
import { unsupportedNative } from './catalog-status.js'

export type HostKind = 'view' | 'text' | 'pressable' | 'scroll' | 'carousel'
export type KuiParts = Readonly<Record<string, ReactNode>>

export interface Attachment {
  kind: HostKind
  parts: KuiParts | undefined
  svg?: SvgInputs
  media?: MediaInputs
  video?: KuiVideoClip
  showcase?: ShowcaseInputs
  styleFunction: boolean
  style?: StyleProp<object>
  text?: string
  textLines?: number
  inline?: boolean
  scrollAxis?: 'x' | 'y'
}

interface Requirements {
  hosts: readonly HostKind[]
  parts: readonly string[]
}

const RENDERERS: Readonly<Record<RendererName, Requirements>> = {
  style: { hosts: ['view', 'text', 'pressable', 'scroll', 'carousel'], parts: [] },
  pan: { hosts: ['view', 'pressable'], parts: [] },
  swipe: { hosts: ['view', 'pressable'], parts: [] },
  hold: { hosts: ['view', 'pressable'], parts: [] },
  carousel: { hosts: ['carousel'], parts: [] },
  'flip-card': { hosts: ['view'], parts: ['front', 'back'] },
  cube: { hosts: ['view'], parts: [] },
  split: { hosts: ['text'], parts: [] },
  'scroll-pin': { hosts: ['view'], parts: [] },
  'scroll-ring': { hosts: ['view'], parts: [] },
  'scroll-progress': { hosts: ['view', 'text', 'pressable', 'scroll', 'carousel'], parts: [] },
  flip: { hosts: ['view'], parts: [] },
  form: { hosts: ['view', 'pressable'], parts: [] },
  scene: { hosts: ['view'], parts: [] },
  reveal: { hosts: ['view', 'pressable'], parts: [] },
  touch: { hosts: ['view', 'pressable'], parts: [] },
  interaction: { hosts: ['view', 'pressable'], parts: [] },
  'playback-control': { hosts: ['view'], parts: [] },
  showcase: { hosts: ['view'], parts: [] },
  svg: { hosts: ['view', 'pressable'], parts: [] },
  audio: { hosts: ['view', 'text', 'pressable', 'scroll', 'carousel'], parts: [] },
  'text-playback': { hosts: ['text'], parts: [] },
  'text-paint': { hosts: ['text'], parts: [] },
  'text-moving': { hosts: ['text'], parts: [] },
  numbers: { hosts: ['text'], parts: [] },
  accordion: { hosts: ['view'], parts: ['content'] },
  expand: { hosts: ['view'], parts: ['anchor', 'destination'] },
  indicator: { hosts: ['view'], parts: ['indicator'] },
  'navigation-scroll': { hosts: ['view', 'text', 'pressable'], parts: [] },
  'scroll-navigation': { hosts: ['scroll'], parts: [] },
  'scroll-scrub': { hosts: ['view'], parts: [] },
  ambient: { hosts: ['view', 'pressable'], parts: [] },
  feedback: { hosts: ['view', 'pressable', 'scroll'], parts: [] },
  simulation: { hosts: ['view', 'pressable'], parts: [] },
  page: { hosts: ['view'], parts: [] },
}

const EMPTY_STYLE: StyleTrack = { channels: [] }
const INPUT_RENDERERS = new Set<RendererName>(['swipe', 'hold', 'scroll-progress', 'audio'])

const TIME_RENDERERS = new Set<RendererName>(['flip', 'form', 'split', 'svg', 'audio', 'text-playback', 'text-paint', 'numbers', 'accordion', 'expand', 'indicator', 'interaction', 'simulation', 'page', 'showcase', 'reveal', 'playback-control'])
const SCROLL_RENDERERS = new Set<RendererName>(['style', 'scroll-progress', 'scroll-ring', 'scroll-pin', 'ambient', 'text-moving'])
const SCROLL_TIMELINES = new Set<Timeline>(['scroll', 'view'])

function controlledTimelineProblem(renderer: RendererName, style: StyleTrack, timeline: Timeline): string | undefined {
  const timed = timeline === 'time'
  if (!timed && style.navigationOpen) return `timeline:${timeline} has no native driver for controlled presence`
  if (!timed && renderer === 'navigation-scroll') return `timeline:${timeline} has no native driver for this renderer`
  const spatial = style.turn ?? style.flipCard ?? style.cube
  if (spatial && !timed) return `timeline:${timeline} has no native spatial driver`
}

function rendererDriverProblem(renderer: RendererName, style: StyleTrack, timeline: Timeline): string | undefined {
  if (renderer === 'touch' && timeline !== 'time' && timeline !== 'pointer') return `timeline:${timeline} has no native touch driver`
  if (style.moving) return movingTimelineProblem(style.moving, timeline)
  return controlledTimelineProblem(renderer, style, timeline) ?? mediaTimelineProblem(style.framing, timeline)
}

function timelineProblem(renderer: RendererName, style: StyleTrack, timeline: Timeline): string | undefined {
  const controlled = rendererDriverProblem(renderer, style, timeline)
  if (controlled) return controlled
  const scroll = SCROLL_TIMELINES.has(timeline)
  const timed = timeline === 'time'
  const timeOnly = TIME_RENDERERS.has(renderer) || (style.path && !scroll) || (style.ambient && style.ambient.kind !== 'glass')
  if (timeOnly && !timed) return `timeline:${timeline} has no native driver`
  const driven = scroll ? SCROLL_RENDERERS.has(renderer) : renderer !== 'scroll-ring'
  if (!driven) return `timeline:${timeline} has no native driver for this renderer`
}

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
  if (track.channels.length === 0 && !track.filter) return refuse([`"${effect.spec.name}": no tween properties to animate`])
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

const deckNames = new Set([...SLIDESHOW_PRESET_DESCRIPTORS.map(({ name }) => name), 'carousel-loop', 'carousel-stack', 'carousel-orbit', ...DEPTH_RING_NAMES])

function prepareContentRenderer(effect: ResolvedEffect) {
  if (effect.primitive.id === 'split-text' || effect.primitive.id === 'split-text-motion') return prepareSplit(effect)
  const numbers = prepareNumbers(effect)
  if (numbers) return numbers
  const paint = preparePaint(effect)
  if (paint) return paint
  const moving = prepareMoving(effect)
  if (moving) return moving
  const textPlayback = prepareTextPlayback(effect)
  if (textPlayback) return textPlayback
  if (deckNames.has(effect.spec.name)) {
    return prepareDeck(effect.params, effect.spec.name, [...effect.primitive.channels])
  }
  return preparePageRenderer(effect)
}

function prepareSourceRenderer(effect: ResolvedEffect) {
  if (effect.primitive.id === AUDIO_SOURCE_DESCRIPTOR.id) {
    return { renderer: 'audio' as const, style: EMPTY_STYLE, channels: [...AUDIO_SOURCE_DESCRIPTOR.channels], problems: [] }
  }
  const scroll = prepareScrollRenderer(effect)
  if (scroll) return scroll
  const navigation = prepareNavigationRenderer(effect)
  if (navigation) return navigation
  if (effect.primitive.id === MOTION_PATH_DESCRIPTOR.id) return preparePathRenderer(effect)
}

function prepareArtworkRenderer(effect: ResolvedEffect) {
  if (meterPresets.has(effect.spec.name)) {
    return { renderer: 'svg' as const, style: EMPTY_STYLE, channels: [`svg:meter:${effect.spec.name}`], problems: [] }
  }
  if (svgPresets.has(effect.spec.name)) {
    return { renderer: 'svg' as const, style: EMPTY_STYLE,
      channels: effect.primitive.channels.map((channel) => `svg:${channel}`), problems: [] }
  }
  const ambient = prepareAmbient(effect)
  if (ambient) return { renderer: 'ambient' as const, style: { channels: [], ambient }, channels: ambientChannels(ambient), problems: [] }
  if (touchPreset(effect.spec.name)) return prepareTouch(effect)
  if (interactionPreset(effect.spec.name)) return prepareInteraction(effect)
  const simulation = prepareSimulation(effect.spec.name, effect.params)
  if (simulation) return { renderer: 'simulation' as const, style: { channels: [], simulation },
    channels: ['svg:simulation'], problems: [] }
}

/** Route shared presets and tracks to a native renderer. */
export function prepareRenderer(effect: ResolvedEffect) {
  const reason = unsupportedNative.get(effect.spec.name)
  if (reason) return refuse([`"${effect.spec.name}": unsupported on native (${reason})`])
  const browserOnly = browserOnlyValues(effect)
  if (browserOnly.length > 0) return refuse(browserOnly)
  return prepareScene(effect) ?? prepareSourceRenderer(effect) ?? prepareContentRenderer(effect) ?? prepareLayoutRenderer(effect)
    ?? prepareGestureRenderer(effect) ?? prepareArtworkRenderer(effect) ?? prepareTrackRenderer(effect)
}

function prepareTrackRenderer(effect: ResolvedEffect) {
  if (effect.tween) return prepareTweenRenderer(effect)
  return prepareReveal(effect) ?? prepareSpatial(effect) ?? prepareField(effect) ?? preparePlaybackControl(effect) ?? showcaseRenderer(effect) ?? prepareMediaRenderer(effect) ?? prepareFeedback(effect) ?? prepareStyleRenderer(feedbackStyle(effect))
}

function prepareMediaRenderer(effect: ResolvedEffect) {
  const media = prepareMedia(effect)
  if (!media) return
  if (media.problems.length > 0) return refuse(media.problems)
  const artwork = media.track.framing ? ['media:artwork'] : undefined
  const channels = artwork ?? (media.track.mask ? ['clip'] : [...effect.primitive.channels])
  return { renderer: 'style' as const, style: media.track, channels, problems: [] }
}

function prepareDeck(params: Record<string, string>, name: string, channels: string[]) {
  const { carousel, warnings } = prepareCarousel(params, name)
  if (!carousel) return refuse(warnings)
  return { renderer: 'carousel' as const, style: { channels: [], carousel }, channels, problems: warnings }
}

function bindDeckAlias(step: CompiledStep, kind: HostKind, diagnostics: string[]): CompiledStep {
  if (step.renderer !== 'form' || step.effect !== 'carousel' || kind !== 'carousel') return step
  const deck = prepareDeck(step.params, step.effect, step.channels)
  diagnostics.push(...deck.problems)
  if (deck.renderer === null) return withoutRenderer(step, 'unsupported')
  return { ...step, renderer: deck.renderer, style: deck.style, channels: deck.channels }
}

function feedbackProblem(mark: NonNullable<StyleTrack['feedback']>, host: Attachment, timeline: Timeline) {
  if (timeline !== 'time') return `timeline:${timeline} has no native driver`
  if (mark.kind === 'refresh') return host.kind === 'scroll' ? undefined : 'requires a Kui scroll host'
  if (mark.kind === 'copy') return host.kind === 'pressable' ? undefined : 'requires Kui.Pressable'
  if (host.kind === 'scroll') return 'no feedback overlay for a Kui scroll host'
}

function bindFeedbackRenderer(step: CompiledStep, host: Attachment, timeline: Timeline, diagnostics: string[]): CompiledStep {
  const mark = step.style.feedback!
  const problem = attachmentProblem(RENDERERS.feedback, { ...host, styleFunction: mark.kind === 'particles' && host.styleFunction })
    ?? feedbackProblem(mark, host, timeline)
  if (!problem) return { ...step, target: { kind: 'host' } }
  diagnostics.push(`"${step.effect}": ${problem}`)
  return withoutRenderer(step, 'unsupported')
}

/** Bind the renderer to the host before it can claim channels. */
export function bindRenderer(prepared: CompiledStep, host: Attachment, timeline: Timeline, diagnostics: string[]): CompiledStep {
  const step = bindDeckAlias(prepared, host.kind, diagnostics)
  diagnostics.push(...step.bindingProblems)
  if (step.renderer === null) return step
  if (step.renderer === 'feedback') return bindFeedbackRenderer(step, host, timeline, diagnostics)
  const { problem, problems } = rendererProblems(step, step.renderer, host, timeline)
  const part = problems.length === 0 && bindPartRenderer(step, host, diagnostics)
  if (part) return part
  const style = problem ? step.style : bindStyle(step, host, problems)
  if (problems.length === 0) return { ...step, style, target: { kind: 'host' } }
  diagnostics.push(...problems.map((message) => `"${step.effect}": ${message}`))
  return withoutRenderer(step, 'unsupported')
}

function rendererProblems(step: CompiledStep, renderer: RendererName, host: Attachment, timeline: Timeline) {
  const inputOnly = INPUT_RENDERERS.has(renderer)
  const requirements = isSubmit(step) ? { hosts: ['pressable'] as const, parts: [] } : requirementsOf(renderer, step)
  const problem = attachmentProblem(requirements, inputOnly ? { ...host, styleFunction: false } : host)
  const problems = problem ? [problem] : []
  const driver = renderer === 'scene' ? sceneTimelineProblem(timeline) : timelineProblem(renderer, step.style, timeline)
  if (driver) problems.push(driver)
  return { problem, problems }
}

function bindShowcaseRenderer(step: CompiledStep, host: Attachment, diagnostics: string[]): CompiledStep {
  const showcase = bindShowcase(step, host, diagnostics)
  return showcase ? { ...step, style: { ...step.style, showcase }, target: { kind: 'host' } } : withoutRenderer(step, 'unsupported')
}

function requirementsOf(renderer: RendererName, step: CompiledStep): Requirements {
  const requirements = RENDERERS[renderer]
  const { effect } = step
  if (renderer === 'reveal') return { ...requirements, parts: revealParts(step) }
  if (renderer === 'page') return { ...requirements, parts: pageParts(effect) }
  return renderer === 'form' ? { ...requirements, parts: formParts(effect) } : requirements
}

function bindInteractionRenderer(step: CompiledStep, host: Attachment, diagnostics: string[]): CompiledStep {
  const problems: string[] = []
  const style = bindInteraction(step.style, host.style, problems)
  diagnostics.push(...problems.map((message) => `"${step.effect}": ${message}`))
  const { decoration, shadow } = style.interaction!
  return style.channels.length || decoration || shadow ? { ...step, style, target: { kind: 'host' } }
    : withoutRenderer(step, 'unsupported')
}

function bindPartRenderer(step: CompiledStep, host: Attachment, diagnostics: string[]): CompiledStep | undefined {
  if (step.renderer === 'svg') return bindSvgRenderer(step, host, diagnostics)
  if (step.renderer === 'playback-control') {
    return bindPlaybackControl(step, host.parts, diagnostics) ? { ...step, target: { kind: 'host' } } : withoutRenderer(step, 'unsupported')
  }
  if (step.renderer === 'showcase') return bindShowcaseRenderer(step, host, diagnostics)
  if (step.renderer === 'interaction') return bindInteractionRenderer(step, host, diagnostics)
  if (step.renderer === 'reveal') return bindReveal(step, diagnostics)
  if (step.style.cube) {
    const cube = bindCube(step.style.cube, host.parts, diagnostics)
    return { ...step, channels: cube.flat ? [] : step.channels, style: { ...step.style, cube }, target: { kind: 'host' } }
  }
}

function bindSvgRenderer(step: CompiledStep, host: Attachment, diagnostics: string[]): CompiledStep {
  const problems: string[] = []
  if (step.primitive === 'icon-toggle' && step.params.toggle === 'click' && host.kind !== 'pressable') {
    problems.push('toggle:click requires Kui.Pressable')
  }
  const artwork = meterPresets.has(step.effect) ? { meter: bindMeter(step, host.svg, problems) }
    : { svg: problems.length === 0 ? bindSvg(step, host.svg, host.parts, problems) : undefined }
  diagnostics.push(...problems.map((message) => `"${step.effect}": ${message}`))
  return artwork.meter || artwork.svg
    ? { ...step, style: { ...step.style, ...artwork }, target: { kind: 'host' } }
    : withoutRenderer(step, 'unsupported')
}

function bindStyle(step: CompiledStep, host: Attachment, problems: string[]): StyleTrack {
  const { style } = step
  if (style.textPlayback) return { ...style, textPlayback: bindTextPlayback(step, host.text, problems) }
  checkTextStyle(style, host, problems)
  if (style.navigation) {
    const problem = navigationProblem(style.navigation, host.scrollAxis)
    if (problem) problems.push(problem)
  }
  const media = mediaProblem(style, host)
  if (media) problems.push(media)
  if (!style.tween) return style
  if (host.kind !== 'text' && style.channels.some(({ channel }) => channel === 'color')) problems.push('parameter "color" requires Kui.Text')
  return bindTweenStyle(style, host.style, problems)
}

function checkTextStyle(style: StyleTrack, host: Attachment, problems: string[]) {
  if (style.paint) problems.push(...paintProblems(host))
  if (style.moving) {
    const problem = movingProblem(style.moving, host)
    if (problem) problems.push(problem)
  }
  if (style.split) {
    const problem = splitProblem(style.split, host.text)
    if (problem) problems.push(problem)
  }
  const numberProblem = numbersProblem(style.numbers, host.text)
  if (numberProblem) problems.push(numberProblem)
}

function paintProblems({ inline, text }: Attachment) {
  if (inline) return ['text paint requires a standalone Kui.Text']
  return text === undefined ? ['text paint requires string children'] : []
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
