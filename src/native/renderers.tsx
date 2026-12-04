import { Children } from 'react'
import type { ReactNode } from 'react'
import type { StyleProp } from 'react-native'
import { browserOnlyValues } from './compile/capabilities.js'
import type { ResolvedEffect } from './compile/resolve.js'
import { styleTrackOf } from './compile/styles.js'
import { bindTweenStyle, prepareTween } from './compile/tween.js'
import type { CompiledDeclaration, RendererName, StyleTrack } from './compile/types.js'
import { MOTION_PATH_DESCRIPTOR } from '../shared/path/motion-path.js'
import { prepareTravel } from './path/travel.js'

export type HostKind = 'view' | 'text' | 'pressable' | 'scroll'
export type KuiParts = Readonly<Record<string, ReactNode>>

interface Attachment {
  kind: HostKind
  parts: KuiParts | undefined
  styleFunction: boolean
  style?: StyleProp<object>
}

interface Requirements {
  hosts: readonly HostKind[]
  parts: readonly string[]
}

interface Renderer extends Requirements {
  prepare(effect: ResolvedEffect): { track: StyleTrack; problems: string[] }
}

const RENDERERS: Readonly<Record<RendererName, Renderer>> = {
  style: { hosts: ['view', 'text', 'pressable', 'scroll'], parts: [], prepare: styleTrackOf },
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

/** Route path travel, tween variants and shared style tracks into the style renderer. */
export function prepareRenderer(effect: ResolvedEffect) {
  const browserOnly = browserOnlyValues(effect)
  if (browserOnly.length > 0) return refuse(browserOnly)
  if (effect.primitive.id === MOTION_PATH_DESCRIPTOR.id) return preparePathRenderer(effect)
  if (effect.tween) return prepareTweenRenderer(effect)
  if (!effect.keyframed && effect.primitive.id !== 'rotate-static') {
    return refuse([`"${effect.spec.name}": unsupported on native (no renderer)`])
  }
  const { track, problems } = RENDERERS.style.prepare(effect)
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

/**
 * Bind only the attached host's copy. A controller's elapsed time and step indices stay shared
 * across its attachments, even when one host cannot paint a step.
 */
export function bindRenderers(compiled: CompiledDeclaration, host: Attachment) {
  const diagnostics: string[] = []
  const steps = compiled.steps.map((step) => {
    if (step.renderer === null) {
      diagnostics.push(...step.bindingProblems)
      return step
    }
    const problem = attachmentProblem(RENDERERS[step.renderer], host)
    const problems = problem ? [problem] : []
    let style = step.style
    if (!problem && style.tween) {
      if (host.kind !== 'text' && style.channels.some(({ channel }) => channel === 'color')) problems.push('parameter "color" requires Kui.Text')
      style = bindTweenStyle(style, host.style, problems)
    }
    if (problems.length === 0) return { ...step, style, target: { kind: 'host' as const } }
    diagnostics.push(...problems.map((message) => `"${step.effect}": ${message}`))
    return { ...step, support: 'unsupported' as const, renderer: null, style: EMPTY_STYLE, channels: [] }
  })
  return { compiled: { ...compiled, steps }, diagnostics }
}
