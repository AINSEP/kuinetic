import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
/**
 * The particle field's physics: the grid it starts on and the per-frame step. Pointer position,
 * canvas size and drawing stay with the host; they come in as arguments.
 */

export interface Particle {
  x: number
  y: number
  originX: number
  originY: number
  vx: number
  vy: number
  radius: number
  color: string
}

/**
 * Pure physics step for a single particle.
 */
export function stepParticle(p: Particle, mouseX: number, mouseY: number, repelRadius: number): void {
  'worklet'
  const dx = mouseX - p.x
  const dy = mouseY - p.y
  const dist = Math.hypot(dx, dy)

  if (dist < repelRadius && dist > 0) {
    const force = (repelRadius - dist) / repelRadius
    p.vx -= (dx / dist) * force * 5
    p.vy -= (dy / dist) * force * 5
  }

  const ox = p.originX - p.x
  const oy = p.originY - p.y
  p.vx += ox * 0.05
  p.vy += oy * 0.05

  p.vx *= 0.88
  p.vy *= 0.88

  p.x += p.vx
  p.y += p.vy
}

export function spawnParticlesGrid(count: number, color: string, width: number, height: number): Particle[] {
  'worklet'
  const cols = Math.max(1, Math.round(Math.sqrt(count * (width / Math.max(height, 1)))))
  const rows = Math.max(1, Math.ceil(count / cols))
  const particles: Particle[] = []
  for (let i = 0; i < count; i++) {
    const originX = (i % cols) * (width / cols) + (width / (cols * 2))
    const originY = Math.floor(i / cols) * (height / rows) + (height / (rows * 2))
    particles.push({
      x: originX,
      y: originY,
      originX,
      originY,
      vx: 0,
      vy: 0,
      radius: (i % 3) + 1.5,
      color,
    })
  }
  return particles
}

export const PARTICLE_PARAMETERS = {
  count: { type: 'number' as const, default: '60', minimum: 10, maximum: 300, cssProperty: '--kui-particle-count' },
  radius: { type: 'number' as const, default: '80', minimum: 20, maximum: 300, cssProperty: '--kui-particle-radius' },
  color: { type: 'color' as const, default: '#e4f222', cssProperty: '--kui-particle-color' },
}

export const PARTICLE_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'particle-dissolve',
  channels: ['position'],
  parameters: PARTICLE_PARAMETERS,
  timelines: ['time'],
  activations: ['hover', 'load'],
  defaultActivation: 'hover',
  perfClass: 'continuous',
  reducedMotion: 'disable',
}

export const PARTICLE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: PARTICLE_DESCRIPTOR.id, primitive: PARTICLE_DESCRIPTOR.id },
]
