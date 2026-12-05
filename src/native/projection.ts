/** Sibling paint order, with keys breaking equal depths without reordering React nodes. */
export function compareDepth(a: number, b: number, aKey: string, bKey: string) {
  'worklet'
  return a - b || Number(aKey > bKey) - Number(aKey < bKey)
}

interface Plane {
  x: number
  y: number
  z: number
  pitch: number
  yaw: number
}

/** Project a centred sibling plane. Angles are in radians and dimensions are in points. */
export function projectPlane({ x, y, z, pitch, yaw }: Plane, perspective: number, width: number, height: number) {
  'worklet'
  const sinX = Math.sin(pitch), cosX = Math.cos(pitch)
  const sinY = Math.sin(yaw), cosY = Math.cos(yaw)
  const zx = -cosX * sinY
  const zy = sinX
  const zz = cosX * cosY
  // A visible centre is insufficient when a corner reaches the camera.
  const nearest = z + (Math.abs(zx) * width + Math.abs(zy) * height) / 2
  if (nearest >= perspective - 1) return undefined

  // React Native takes a column-major matrix: perspective × translation × rotateX × rotateY.
  return [
    cosY, sinX * sinY, zx, -zx / perspective,
    0, cosX, zy, -zy / perspective,
    sinY, -sinX * cosY, zz, -zz / perspective,
    x, y, z, 1 - z / perspective,
  ]
}
