/** Sibling paint order, with keys breaking equal depths without reordering React nodes. */
export function compareDepth(a: number, b: number, aKey: string, bKey: string) {
  'worklet'
  return a - b || Number(aKey > bKey) - Number(aKey < bKey)
}

type Vector = [number, number, number]
export type PlaneBasis = [Vector, Vector, Vector]

interface Plane {
  x: number
  y: number
  z: number
  pitch: number
  yaw: number
  localPitch?: number
  scale?: number
}

/** The local X, Y and normal columns after rotateX × rotateY × local rotateX. Angles are in radians. */
export function planeBasis(pitch: number, yaw: number, localPitch = 0): PlaneBasis {
  'worklet'
  const sinX = Math.sin(pitch), cosX = Math.cos(pitch)
  const sinY = Math.sin(yaw), cosY = Math.cos(yaw)
  const sinLocal = Math.sin(localPitch), cosLocal = Math.cos(localPitch)
  return [
    [cosY, sinX * sinY, -cosX * sinY],
    [sinY * sinLocal, cosX * cosLocal - sinX * cosY * sinLocal, sinX * cosLocal + cosX * cosY * sinLocal],
    [sinY * cosLocal, -cosX * sinLocal - sinX * cosY * cosLocal, -sinX * sinLocal + cosX * cosY * cosLocal],
  ]
}

/** Project a centred sibling plane. Dimensions and camera distance are in points. */
export function projectBasis(
  [x, y, z]: Vector, [right, down, normal]: PlaneBasis, perspective: number,
  { width, height, scale = 1 }: { width: number; height: number; scale?: number },
) {
  'worklet'
  // A visible centre is insufficient when a corner reaches the camera.
  const nearest = z + (Math.abs(right[2]) * width + Math.abs(down[2]) * height) / 2
  if (nearest >= perspective - 1 || ![nearest, x, y].every(Number.isFinite)) return undefined

  // React Native takes a column-major matrix: scale × perspective × translation × orientation.
  return [
    right[0] * scale, right[1] * scale, right[2], -right[2] / perspective,
    down[0] * scale, down[1] * scale, down[2], -down[2] / perspective,
    normal[0] * scale, normal[1] * scale, normal[2], -normal[2] / perspective,
    x * scale, y * scale, z, 1 - z / perspective,
  ]
}

export function projectPlane({ x, y, z, pitch, yaw, localPitch, scale }: Plane, perspective: number, width: number, height: number) {
  'worklet'
  return projectBasis([x, y, z], planeBasis(pitch, yaw, localPitch), perspective, { width, height, scale })
}
