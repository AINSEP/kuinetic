interface Plane {
  x: number
  y: number
  z: number
  pitch: number
  yaw: number
  localPitch?: number
  scale?: number
}

/** Project a centred sibling plane. Angles are in radians and dimensions are in points. */
export function projectPlane({ x, y, z, pitch, yaw, localPitch = 0, scale = 1 }: Plane,
  perspective: number, width: number, height: number) {
  'worklet'
  const sinX = Math.sin(pitch), cosX = Math.cos(pitch)
  const sinY = Math.sin(yaw), cosY = Math.cos(yaw)
  const zx = -cosX * sinY
  const sinLocal = Math.sin(localPitch), cosLocal = Math.cos(localPitch)
  const xx = cosY, yx = sinX * sinY
  const xy = sinY * sinLocal, yy = cosX * cosLocal - sinX * cosY * sinLocal
  const zy = sinX * cosLocal + cosX * cosY * sinLocal
  const xz = sinY * cosLocal, yz = -cosX * sinLocal - sinX * cosY * cosLocal
  const zz = -sinX * sinLocal + cosX * cosY * cosLocal
  // A visible centre is insufficient when a corner reaches the camera.
  const nearest = z + (Math.abs(zx) * width + Math.abs(zy) * height) / 2
  if (nearest >= perspective - 1 || ![nearest, x, y].every(Number.isFinite)) return undefined

  // React Native takes a column-major matrix: scale × perspective × translation × rotateX × rotateY × local rotateX.
  return [
    xx * scale, yx * scale, zx, -zx / perspective,
    xy * scale, yy * scale, zy, -zy / perspective,
    xz * scale, yz * scale, zz, -zz / perspective,
    x * scale, y * scale, z, 1 - z / perspective,
  ]
}
