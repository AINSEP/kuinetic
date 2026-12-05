import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
/**
 * The fluid trail's drop: how one is created and how it advances a frame. The pointer, the canvas
 * and the frame loop stay with the host.
 */

export interface FluidDrop {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  alpha: number
  color: string
  viscosity?: number
}

/** A fresh drop: fully set, at the starting opacity every drop begins with. */
// eslint-disable-next-line max-params -- (x, y, vx, vy, style) is the established drop coordinate and velocity signature
export function createFluidDrop(
  x: number,
  y: number,
  vx: number,
  vy: number,
  style: { size: number; color: string; viscosity: number },
): FluidDrop {
  'worklet'
  return { x, y, vx, vy, size: style.size, alpha: 0.8, color: style.color, viscosity: style.viscosity }
}

/** Advance one drop a frame in place; `true` once it has faded enough to be removed. */
export function stepFluidDrop(drop: FluidDrop, friction: number): boolean {
  'worklet'
  drop.x += drop.vx
  drop.y += drop.vy
  drop.vx *= friction
  drop.vy *= friction
  drop.alpha *= 0.94
  return drop.alpha < 0.02
}

export const FLUID_PARAMETERS = {
  size: { type: 'number' as const, default: '28', minimum: 4, maximum: 120, cssProperty: '--kui-fluid-size' },
  viscosity: { type: 'number' as const, default: '0.88', minimum: 0.1, maximum: 0.99, cssProperty: '--kui-fluid-viscosity' },
  color: { type: 'color' as const, default: '#e4f222', cssProperty: '--kui-fluid-color' },
}

export const FLUID_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'fluid-trail',
  channels: [], parameters: FLUID_PARAMETERS,
  timelines: ['time'], activations: ['load', 'hover'], defaultActivation: 'load',
  perfClass: 'continuous', reducedMotion: 'disable',
}

export const FLUID_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: FLUID_DESCRIPTOR.id, primitive: FLUID_DESCRIPTOR.id },
  { name: 'cursor-fluid', primitive: FLUID_DESCRIPTOR.id },
  { name: 'fluid-cursor', primitive: FLUID_DESCRIPTOR.id },
]
