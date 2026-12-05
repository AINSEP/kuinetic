import { attributeChannel } from '../types.js'
import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'

/**
 * Text on a path: the `startOffset` a progress maps to, and the layout arithmetic for a curve
 * drawn from a plain label. Measuring (`getBBox`, `getTotalLength`, `getComputedTextLength`),
 * the SVG clock and every DOM write stay web; the measurements arrive as numbers.
 */

/** The longest curved label the web will build, in characters. */
export const MAX_CURVED_TEXT = 16_384

export const TEXT_PATH_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'text-path',
  channels: [attributeChannel('startOffset')],
  parameters: {
    curve: { type: 'path', default: '', cssProperty: '' },
    from: { type: 'length', default: '0%', cssProperty: '--kui-text-path-from' },
    to: { type: 'length', default: '100%', cssProperty: '--kui-text-path-to' },
    duration: { type: 'time', default: '8s', cssProperty: '--kui-duration' },
    delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
    ease: { type: 'easing', default: 'linear', cssProperty: '--kui-ease' },
    loop: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-text-path-loop' },
    distance: { type: 'length', default: '100vh', cssProperty: '--kui-distance' },
  } as const satisfies ParameterSchema,
  timelines: ['time', 'scroll'],
  activations: ['load', 'enter', 'manual', 'click'],
  perfClass: 'paint',
  reducedMotion: 'shorten',
}

export const TEXT_PATH_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'text-path', primitive: TEXT_PATH_DESCRIPTOR.id },
]

/** A `startOffset` range: two numbers and the one unit they share. */
export interface OffsetRange {
  readonly from: number
  readonly to: number
  readonly unit: string
}

const LENGTH_NUMBER = /^[+-]?(?:\d*\.)?\d+/

/** `from:` and `to:` as a range; `undefined` unless both are finite and spelled in the same unit. */
export function parseOffsetRange(from: string, to: string): OffsetRange | undefined {
  const unit = from.replace(LENGTH_NUMBER, '')
  const range = { from: parseFloat(from), to: parseFloat(to), unit }
  const valid = Number.isFinite(range.from) && Number.isFinite(range.to) && unit === to.replace(LENGTH_NUMBER, '')
  return valid ? range : undefined
}

/** The `startOffset` attribute at `progress`; not clamped, so 0 and 1 are the ends and beyond extrapolates. */
export function startOffsetAt(range: OffsetRange, progress: number): string {
  'worklet'
  return `${range.from + (range.to - range.from) * progress}${range.unit}`
}

/** A native `<animate>`'s `values` list: the eased offset at `steps + 1` evenly spaced progress points. */
export function startOffsetValues(range: OffsetRange, ease: (t: number) => number, steps = 32): string[] {
  return Array.from({ length: steps + 1 }, (_, i) => startOffsetAt(range, ease(i / steps)))
}

/** What a curve's measured geometry says about the generated svg. */
export interface CurveLayout {
  /** `viewBox` as left, top, width, height: the origin and the curve's box, never smaller than 1. */
  readonly box: number[]
  /** How many copies of the unit fill the curve, plus one to scroll in from. */
  readonly count: number
}

/**
 * The viewBox and repeat count for a label of `unitLength` characters, `advance` wide, on a curve
 * `length` long whose bounding box is `bbox`. `undefined` when a measurement is not a positive
 * finite number or the repeated text would pass {@link MAX_CURVED_TEXT}.
 */
export function curveLayout(
  bbox: { x: number; y: number; width: number; height: number },
  length: number,
  advance: number,
  unitLength: number,
): CurveLayout | undefined {
  const { x, y, width, height } = bbox
  const left = Math.min(0, x)
  const top = Math.min(0, y)
  const box = [left, top, Math.max(1, Math.max(0, x + width) - left), Math.max(1, Math.max(0, y + height) - top)]
  const count = Math.ceil(length / advance) + 1
  const measurable = [length, advance].every((size) => size > 0 && Number.isFinite(size))
  return measurable && box.every(Number.isFinite) && count * unitLength <= MAX_CURVED_TEXT ? { box, count } : undefined
}
