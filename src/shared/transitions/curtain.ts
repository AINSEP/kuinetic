import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from '../motion/descriptors.js'
import { VIEW_SWAP_DESCRIPTOR } from './view.js'

/**
 * Live colour curtains: the shapes a cover or reveal can take, the value a click moves to, where
 * the iris opens from, the tile grid behind `pixels`, and the `@keyframes` the panel plays.
 * The panel element, its timers, the popover and every measurement stay web; a measurement is an
 * input here.
 */

export const CURTAIN_SHAPES: string[] = ['wipe', 'clip-wipe', 'fade', 'iris', 'doors', 'blinds', 'stagger-wipe', 'shutter', 'pixels']

const text = (cssProperty: string) => ({ type: 'text' as const, default: '', cssProperty })

/** Shares `view-swap`'s targeting parameters, so a curtain control reads like a view-swap one. */
export const CURTAIN_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'curtain',
  channels: ['view-transition-run'],
  parameters: {
    controls: VIEW_SWAP_DESCRIPTOR.parameters.controls!,
    attribute: VIEW_SWAP_DESCRIPTOR.parameters.attribute!,
    value: VIEW_SWAP_DESCRIPTOR.parameters.value!,
    values: VIEW_SWAP_DESCRIPTOR.parameters.values!,
    scenes: text('--kui-curtain-scenes'),
    cover: { type: 'keyword', default: 'wipe', keywords: CURTAIN_SHAPES, cssProperty: '--kui-curtain-cover' },
    reveal: { type: 'keyword', default: 'wipe', keywords: CURTAIN_SHAPES, cssProperty: '--kui-curtain-reveal' },
    color: { type: 'color', default: 'var(--accent)', cssProperty: '--kui-curtain-color' },
    colors: text('--kui-curtain-colors'),
    origin: { type: 'keyword', default: 'center', keywords: ['center', 'click'], cssProperty: '--kui-curtain-origin' },
    scope: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-curtain-scope' },
    duration: { type: 'time', default: '450ms', cssProperty: '--kui-curtain-duration' },
  } as const satisfies ParameterSchema,
  timelines: ['time'],
  activations: ['load', 'manual'],
  perfClass: 'paint',
  reducedMotion: 'shorten',
}

export const CURTAIN_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'curtain', primitive: CURTAIN_DESCRIPTOR.id, phase: 'state' },
]

/**
 * The value a click writes. `next` walks `values` and wraps (a current value not in the list
 * starts from the first); a fixed `value` writes itself; with neither, the attribute toggles
 * between present (`''`) and removed (`null`).
 */
export function curtainDestination(keyed: { value: string; values: readonly string[] }, current: string | null): string | null {
  if (keyed.value === 'next') return keyed.values[(keyed.values.indexOf(current ?? '') + 1) % keyed.values.length]!
  return keyed.value || (current === null ? '' : null)
}

/** `value:next` has nowhere to go with fewer than two values. */
export const curtainNextUnderfilled = (keyed: { value: string; values: readonly string[] }): boolean =>
  keyed.value === 'next' && keyed.values.length < 2

/**
 * Where the iris opens and how far it must grow to cover `rect`. `x`/`y` are fractions of the
 * rect (the centre for a negative point, i.e. a keyboard activation); `radius` is a percentage.
 */
export function curtainOrigin(
  point: { x: number; y: number },
  rect: { left: number; top: number; width: number; height: number },
): { x: number; y: number; radius: number } {
  const x = point.x < 0 ? 0.5 : Math.max(0, Math.min(1, (point.x - rect.left) / (rect.width || 1)))
  const y = point.y < 0 ? 0.5 : Math.max(0, Math.min(1, (point.y - rect.top) / (rect.height || 1)))
  const radius = Math.hypot(Math.max(x, 1 - x) * rect.width, Math.max(y, 1 - y) * rect.height) / (Math.hypot(rect.width, rect.height) || 1) * 141.43 + 1
  return { x, y, radius }
}

/**
 * The `pixels` tile grid for a panel of `width` by `height`: about 180 tiles at the panel's
 * aspect, each side clamped to 2..24, and a delay per tile in 0..1 (rows sweep down over 80%, a
 * per-tile hash scatters the other 20% so the row width cannot create a phase lattice).
 */
export function curtainPixelGrid(width: number, height: number): { columns: number; rows: number; delays: number[] } {
  const aspect = (width || 1) / (height || 1)
  const columns = Math.max(2, Math.min(24, Math.round(Math.sqrt(180 * aspect))))
  const rows = Math.max(2, Math.min(24, Math.round(columns / aspect)))
  const delays: number[] = []
  for (let i = 0; i < columns * rows; i++) {
    let hash = i + 1
    hash = Math.imul(hash ^ (hash >>> 16), 0x21f0aaad)
    hash = Math.imul(hash ^ (hash >>> 15), 0x735a2d97)
    const scatter = ((hash ^ (hash >>> 15)) >>> 0) / 2 ** 32
    delays.push(Math.floor(i / columns) / (rows - 1) * .8 + scatter * .2)
  }
  return { columns, rows, delays }
}

const literal = (value: string) => ({ literal: value })
const clip = (id: string, from: string, to: string): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [{ property: 'clip-path', values: [literal(from)] }] },
    { at: 'to', declarations: [{ property: 'clip-path', values: [literal(to)] }] },
  ],
})
const pair = (id: string, property: string, from: readonly string[], to: readonly string[]): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [{ property, values: from.map(literal) }] },
    { at: 'to', declarations: [{ property, values: to.map(literal) }] },
  ],
})

const IRIS_AT = 'at var(--kui-curtain-x) var(--kui-curtain-y)'

/** The panel's cover (`-in`) and reveal (`-out`) motions; the stylesheet picks one per shape. */
export const CURTAIN_TRACKS: readonly TrackDescriptor[] = [
  clip('kui-panel-wipe-in', 'polygon(0 0, -20% 0, 0 100%, 0 100%)', 'polygon(0 0, 100% 0, 120% 100%, 0 100%)'),
  clip('kui-panel-wipe-out', 'polygon(-20% 0, 100% 0, 100% 100%, 0 100%)', 'polygon(100% 0, 100% 0, 100% 100%, 120% 100%)'),
  clip('kui-panel-curve-in', 'ellipse(0% 100% at 0% 50%)', 'ellipse(150% 150% at 0% 50%)'),
  clip('kui-panel-curve-out', 'ellipse(150% 150% at 100% 50%)', 'ellipse(0% 100% at 100% 50%)'),
  pair('kui-panel-fade-out', 'opacity', ['1'], ['0']),
  clip('kui-panel-iris-in', `circle(0 ${IRIS_AT})`, `circle(var(--kui-curtain-radius) ${IRIS_AT})`),
  clip('kui-panel-iris-out', `circle(var(--kui-curtain-radius) ${IRIS_AT})`, `circle(0 ${IRIS_AT})`),
  pair('kui-panel-door-in', 'translate', ['var(--kui-door)'], ['0', '0']),
  pair('kui-panel-door-out', 'translate', ['0', '0'], ['var(--kui-door)']),
  pair('kui-panel-blind-in', 'scale', ['1', '0'], ['1', '1']),
  pair('kui-panel-blind-out', 'scale', ['1', '1'], ['1', '0']),
  pair('kui-panel-step-in', 'translate', ['0', '-102%'], ['0', '0']),
  pair('kui-panel-step-out', 'translate', ['0', '0'], ['0', '102%']),
]
