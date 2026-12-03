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
