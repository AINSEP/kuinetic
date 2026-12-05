type Vector = [number, number, number]
export type PlaneBasis = [Vector, Vector, Vector]

interface Plane {
  x: number
  y: number
  z: number
  pitch: number
  yaw: number
}

/** The local X, Y and normal columns after rotateX × rotateY. Angles are in radians. */
export function planeBasis(pitch: number, yaw: number): PlaneBasis {
  'worklet'
  const sinX = Math.sin(pitch), cosX = Math.cos(pitch)
  const sinY = Math.sin(yaw), cosY = Math.cos(yaw)
  return [[cosY, sinX * sinY, -cosX * sinY], [0, cosX, sinX], [sinY, -sinX * cosY, cosX * cosY]]
}

/** Project a centred sibling plane. Dimensions and camera distance are in points. */
export function projectBasis([x, y, z]: Vector, [right, down, normal]: PlaneBasis, perspective: number, { width, height }: { width: number; height: number }) {
  'worklet'
  // A visible centre is insufficient when a corner reaches the camera.
  const nearest = z + (Math.abs(right[2]) * width + Math.abs(down[2]) * height) / 2
  if (nearest >= perspective - 1) return undefined

  // React Native takes a column-major matrix: perspective × translation × orientation.
  return [
    ...right, -right[2] / perspective,
    ...down, -down[2] / perspective,
    ...normal, -normal[2] / perspective,
    x, y, z, 1 - z / perspective,
  ]
}

export function projectPlane({ x, y, z, pitch, yaw }: Plane, perspective: number, width: number, height: number) {
  'worklet'
  return projectBasis([x, y, z], planeBasis(pitch, yaw), perspective, { width, height })
}
