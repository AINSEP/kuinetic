import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
import { progressBetween } from '../scroll/progress.js'

/**
 * Scene steps: how a step's progress window and transitions are read from authored text, and what
 * a step's transform is at a given progress. The scroll position or clock that produces the
 * progress, and the element the result is written to, stay with the host.
 */

/** One transitioned value: the two ends and the CSS unit they share. */
export interface TransitionValue {
  from: number
  to: number
  unit: string
}

/** What a step animates, and over which part of the scene's progress. */
export interface StepConfig {
  range: [number, number]
  opacity?: TransitionValue | null
  x?: TransitionValue | null
  y?: TransitionValue | null
  scale?: TransitionValue | null
}

/**
 * The core's own number spelling (`NUM` in `core/params.ts`), kept character-for-character: the
 * window is read off the raw attribute, so the two readings of one text have to agree.
 */
const NUM = String.raw`-?(?:\d+(?:\.\d+)?|\.\d+)`
const FROM_REGEX = new RegExp(String.raw`\bfrom:(${NUM})`)
const TO_REGEX = new RegExp(String.raw`\bto:(${NUM})`)

/**
 * One end of a window, or its default. Out of range falls back rather than clamping, because
 * `core/params.ts` rejects out-of-range numbers the same way and the two readings must agree.
 */
function readEnd(pattern: RegExp, kui: string, fallback: number): number {
  const match = pattern.exec(kui)
  if (!match) return fallback
  const value = parseFloat(match[1]!)
  return value >= 0 && value <= 1 ? value : fallback
}

/**
 * Read a step's progress window off its raw `data-kui`. Each end defaults independently: `from:`
 * to 0, `to:` to 1.
 *
 * @complexity O(n) time in the attribute's length; O(1) space.
 */
export function parseWindow(kui: string): [number, number] {
  return [readEnd(FROM_REGEX, kui, 0), readEnd(TO_REGEX, kui, 1)]
}

/** The CSS unit suffix of a dimension string (`'100px'` is `'px'`, `'50%'` is `'%'`). */
function extractUnit(str: string): string {
  let i = str.length - 1
  while (i >= 0 && ((str[i]! >= 'a' && str[i]! <= 'z') || (str[i]! >= 'A' && str[i]! <= 'Z') || str[i] === '%')) {
    i--
  }
  return str.slice(i + 1)
}

/** Parse a transition expression like `0->1`, `0->100px` or `40px->0px`; null when unreadable. */
export function parseTransitionValue(str?: string | null): TransitionValue | null {
  if (!str) return null
  const arrowIdx = str.indexOf('->')
  if (arrowIdx === -1) return null
  const fromStr = str.slice(0, arrowIdx).trim()
  const toStr = str.slice(arrowIdx + 2).trim()
  const fromNum = parseFloat(fromStr)
  const toNum = parseFloat(toStr)
  if (Number.isNaN(fromNum) || Number.isNaN(toNum)) return null

  const unit = extractUnit(fromStr) || extractUnit(toStr)
  return { from: fromNum, to: toNum, unit }
}

/** Linear interpolation. */
export function lerp(start: number, end: number, progress: number): number {
  'worklet'
  return start + (end - start) * progress
}

/**
 * A step's own 0..1 progress inside its window: 0 before it opens, 1 after it closes. An empty or
 * inverted window reads 0; the host decides whether to write anything for one.
 */
export function stepLocalProgress(range: readonly [number, number], globalProgress: number): number {
  'worklet'
  return progressBetween(range[0], range[1], globalProgress)
}

/** The transform list for a step at local progress `localT`, or `''` when it moves nothing. */
export function buildStepTransforms(cfg: StepConfig, localT: number): string {
  const transforms: string[] = []
  if (cfg.x) {
    transforms.push(`translateX(${lerp(cfg.x.from, cfg.x.to, localT)}${cfg.x.unit})`)
  }
  if (cfg.y) {
    transforms.push(`translateY(${lerp(cfg.y.from, cfg.y.to, localT)}${cfg.y.unit})`)
  }
  if (cfg.scale) {
    transforms.push(`scale(${lerp(cfg.scale.from, cfg.scale.to, localT)})`)
  }
  return transforms.join(' ')
}

export const SCENE_PARAMETERS = {
  progress: {
    type: 'keyword' as const,
    default: 'scroll',
    keywords: ['scroll', 'time'],
    cssProperty: '--kui-scene-progress',
  },
  duration: {
    type: 'number' as const,
    default: '1000',
    minimum: 100,
    maximum: 60000,
    cssProperty: '--kui-scene-duration',
  },
}

export const SCENE_STEP_PARAMETERS = {
  from: { type: 'number' as const, default: '0', minimum: 0, maximum: 1, cssProperty: '--kui-scene-step-from' },
  to: { type: 'number' as const, default: '1', minimum: 0, maximum: 1, cssProperty: '--kui-scene-step-to' },
  opacity: { type: 'text' as const, default: '', cssProperty: '--kui-scene-step-opacity' },
  x: { type: 'text' as const, default: '', cssProperty: '--kui-scene-step-x' },
  y: { type: 'text' as const, default: '', cssProperty: '--kui-scene-step-y' },
  scale: { type: 'text' as const, default: '', cssProperty: '--kui-scene-step-scale' },
}

export const SCENE_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'scene',
  channels: ['opacity', 'skew'],
  parameters: SCENE_PARAMETERS,
  timelines: ['scroll', 'time'],
  activations: ['load', 'enter'],
  defaultActivation: 'load',
  perfClass: 'continuous',
  // Still `disable`: it is what stops `openGate` activating the instance, which is precisely
  // what makes the held last keyframe in `prepareScene` the only thing that runs.
  reducedMotion: 'disable',
}

export const SCENE_STEP_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'scene-step',
  // The same pair the parent declares, and for the same reason: `updateElement` writes `opacity`
  // and the `transform` *shorthand*, and per `core/types.ts`'s `CHANNEL` note anything writing
  // the shorthand is on the `skew` channel whatever the transform is for. Not `translate`/`scale`
  // — those are the independent transform properties, which this module never writes.
  channels: ['opacity', 'skew'],
  parameters: SCENE_STEP_PARAMETERS,
  timelines: ['scroll', 'time'],
  activations: ['load', 'enter'],
  defaultActivation: 'load',
  perfClass: 'dom-transform',
  reducedMotion: 'disable',
}

export const SCENE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'scene', primitive: 'scene' },
  { name: SCENE_STEP_DESCRIPTOR.id, primitive: SCENE_STEP_DESCRIPTOR.id },
]
