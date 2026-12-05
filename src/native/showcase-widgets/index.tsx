import { Children } from 'react'
import type { ReactNode } from 'react'
import { COMPARE_DESCRIPTOR, resolvePositions } from '../../shared/showcase/compare.js'
import { DEVICE_FRAME_KINDS, DEVICE_FRAME_PRESET_DESCRIPTORS, HOTSPOTS_PRESET_DESCRIPTORS } from '../../shared/showcase/controls.js'
import { SUBTREE_CHANNEL } from '../../shared/types.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { quantity } from '../compile/styles.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import type { KuiDeclaration } from '../context.js'
import type { KuiController } from '../playhead/index.js'
import type { Attachment, KuiParts } from '../renderers.js'
import { animatesOpening, bindLightbox, Lightbox, prepareLightbox } from './lightbox.js'
import type { LightboxInputs, VideoLightboxInputs } from './lightbox.js'
import { Widgets } from './widgets.js'
import type { CompareTrack, FrameTrack, HotspotsTrack, ShowcaseTrack } from './widgets.js'

export interface ShowcaseInputs {
  lightbox?: LightboxInputs
  videoLightbox?: VideoLightboxInputs
  /** Ordered keys into parts for compare. Each part renders into the same full-size box. */
  media?: readonly string[]
  /** Note keys into parts, with coordinates in whole or fractional percentages of the media box. */
  hotspots?: Readonly<Record<string, { x: number; y: number; label?: string }>>
}

const presets = new Set([COMPARE_DESCRIPTOR.id, ...[...DEVICE_FRAME_PRESET_DESCRIPTORS, ...HOTSPOTS_PRESET_DESCRIPTORS].map(p => p.name)])

export function showcaseRenderer(effect: ResolvedEffect) {
  const { spec, primitive } = effect
  if (!presets.has(spec.name)) return prepareLightbox(effect)
  return {
    renderer: 'showcase' as const, style: { channels: [] },
    channels: primitive.channels.map(channel => channel === SUBTREE_CHANNEL ? `showcase:${spec.name}` : channel),
    problems: [],
  }
}

const FRAME: Record<typeof DEVICE_FRAME_KINDS[number], [radius: number, top: number, side: number, bottom: number]> = {
  browser: [10, 30, 14, 14], phone: [36, 16, 8, 16], tablet: [22, 18, 18, 18], laptop: [12, 10, 10, 34],
}

function radius(value: string, fallback: number, field: string, diagnostics: string[]) {
  if (!value) return fallback
  const parsed = quantity(value, 'length')
  if ('value' in parsed && parsed.value.unit === 'px' && Number.isFinite(parsed.value.value) && parsed.value.value >= 0) return parsed.value.value
  diagnostics.push(`"device-frame": ${field} needs a nonnegative native length; using ${fallback}`)
  return fallback
}

function frame(params: Record<string, string>, diagnostics: string[]): FrameTrack {
  const kind = params.kind as FrameTrack['kind']
  const [outer, top, side, bottom] = FRAME[kind]
  const borderRadius = radius(params.radius!, outer, 'radius', diagnostics)
  const screenRadius = radius(params['screen-radius']!, Math.max(Math.min(borderRadius, 8), borderRadius - Math.min(top, side) - 1),
    'screen-radius', diagnostics)
  return { type: 'frame', kind, screenRadius, chrome: {
    backgroundColor: params.color, borderRadius, paddingTop: top, paddingHorizontal: side, paddingBottom: bottom,
  } }
}

function hasPart(parts: KuiParts | undefined, key: string) {
  return Object.hasOwn(parts ?? {}, key) && Children.toArray(parts![key]).length > 0
}

function bindCompare({ params }: CompiledStep, { parts, showcase }: Attachment, diagnostics: string[]): CompareTrack | undefined {
  const media = showcase?.media ?? []
  if (media.length < 2 || new Set(media).size !== media.length || !media.every(key => hasPart(parts, key))) {
    diagnostics.push('"compare": inputs.showcase.media needs at least two distinct keys with content in parts')
    return
  }
  const pair = media.length === 2 && !params.positions
  const { positions, warning } = resolvePositions(pair ? params.position! : params.positions!, media.length - 1)
  if (warning) diagnostics.push(warning)
  return { type: 'compare', media, positions, vertical: params.axis === 'y', reverse: params.reverse === 'true',
    autoplay: params.autoplay as 'always' | 'never' | 'in-view' }
}

function bindHotspots({ params }: CompiledStep, { parts, showcase }: Attachment, diagnostics: string[]): HotspotsTrack | undefined {
  const notes = Object.entries(showcase?.hotspots ?? {})
  if (!notes.length || !notes.every(([key, { x, y }]) => hasPart(parts, key) && [x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 100))) {
    diagnostics.push('"hotspots": inputs.showcase.hotspots needs coordinates from 0 to 100 and note content in parts')
    return
  }
  return { type: 'hotspots', marker: params.marker!, notes }
}

export function bindShowcase(step: CompiledStep, host: Attachment, diagnostics: string[]): ShowcaseTrack | undefined {
  if (step.style.showcase?.type === 'lightbox') return bindLightbox(step, step.style.showcase.video ? host.showcase?.videoLightbox : host.showcase?.lightbox, diagnostics)
  if (step.effect === 'device-frame') return frame(step.params, diagnostics)
  return step.effect === 'compare' ? bindCompare(step, host, diagnostics) : bindHotspots(step, host, diagnostics)
}

export function showcaseActivation(bound: CompiledDeclaration | undefined) {
  if (bound?.steps.some(({ style }) => style.showcase?.type === 'compare' && style.showcase.autoplay === 'in-view')) return 'enter'
  if (bound?.steps.some(({ style }) => style.showcase?.type === 'lightbox' && animatesOpening(style.showcase))) return 'manual'
}

/** A locally owned opening resets on press, but starts only when the modal can paint it. */
export function defaultShowcaseOpening(local: KuiDeclaration | undefined, start: () => void, reset: () => void) {
  if (local && local.parsed.activation === undefined) return { start, reset }
}

type Runtime = {
  parts: KuiParts | undefined; playhead: KuiController; active: boolean; testID: string | undefined
  inputs?: ShowcaseInputs; startOpening?: ReturnType<typeof defaultShowcaseOpening>
}

export function showcaseContent(children: ReactNode, bound: CompiledDeclaration | undefined, { parts, playhead, active, testID, inputs, startOpening }: Runtime) {
  const steps = (bound?.steps ?? []).flatMap(({ style }, step) => style.showcase ? [{ track: style.showcase, step }] : [])
  if (!steps.length) return { children }
  const frameTrack = steps.find(({ track }) => track.type === 'frame')?.track as FrameTrack | undefined
  const compare = steps.find(({ track }) => track.type === 'compare') as { track: CompareTrack; step: number } | undefined
  const hotspots = steps.find(({ track }) => track.type === 'hotspots')?.track as HotspotsTrack | undefined
  const lightbox = steps.find(({ track }) => track.type === 'lightbox')
  const { samples } = playhead
  const widgets = <Widgets frame={frameTrack} compare={compare} hotspots={hotspots} parts={parts} samples={samples} active={active} testID={testID}>
    {children}
  </Widgets>
  if (lightbox?.track.type !== 'lightbox') return { children: widgets }
  const { track, step } = lightbox
  const gallery = track.video ? inputs!.videoLightbox! : inputs!.lightbox!
  return { children: <Lightbox opening={{ track, step, samples }} gallery={gallery}
    startOpening={animatesOpening(track) ? startOpening : undefined}>{widgets}</Lightbox> }
}
