import { Children, Fragment, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import type { ViewProps, ViewStyle } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated'
import type { DerivedValue } from 'react-native-reanimated'
import {
  CUBE_FACES, CUBE_FACE_ROTATIONS, cubeHasSixFaces, THREE_D_TRACK_SETS,
} from '../../shared/geometry/three-d/scenes.js'
import type { TrackValue } from '../../shared/motion/descriptors.js'
import type { ReducedMotionPolicy } from '../../shared/types.js'
import type { CompiledDeclaration } from '../compile/types.js'
import { useDevice } from '../device.js'
import type { KuiController } from '../playhead/index.js'
import { planeBasis, projectBasis } from '../projection.js'
import type { PlaneBasis } from '../projection.js'
import type { KuiParts } from '../renderers.js'

const RAD = Math.PI / 180
const SIZE = 120 // shared 3D stylesheet's default cube edge, in native points

const faceBases = CUBE_FACES.map((key) => {
  const { axis, degrees } = CUBE_FACE_ROTATIONS[key]
  return planeBasis(axis === 'X' ? degrees * RAD : 0, axis === 'Y' ? degrees * RAD : 0)
})

type Angles = [number, number, number]

const tumbleTrack = THREE_D_TRACK_SETS[0]!.tracks.find(({ id }) => id === 'kui-cube-tumble')!
const [tumbleFrom, tumbleTo] = tumbleTrack.stops.map(({ declarations }) =>
  declarations[0]!.values.slice(1).map((value) =>
    Number.parseFloat(((value as Extract<TrackValue, { fn: string }>).arg as Extract<TrackValue, { literal: string }>).literal),
  ) as Angles)

export interface CubeTrack {
  perspective: number
  from: Angles
  to: Angles
  flat?: true
}

export function prepareCube(perspective: number, angle: number, tumble: boolean): CubeTrack {
  return { perspective, from: tumble ? tumbleFrom! : [0, 0, 0], to: tumble ? tumbleTo! : [0, angle, 0] }
}

export function bindCube(track: CubeTrack, parts: KuiParts | undefined, diagnostics: string[]): CubeTrack {
  if (cubeHasSixFaces(CUBE_FACES.filter((face) => Children.toArray(parts?.[face]).length > 0).length)) return track
  diagnostics.push('cube-rotate parts:cube needs exactly six authored faces')
  return { ...track, flat: true }
}

/** Rotate a face's local basis by the parent CSS rotation order: X × Y × Z. */
function orientFace(face: PlaneBasis, cube: PlaneBasis, sinZ: number, cosZ: number): PlaneBasis {
  'worklet'
  const [right, down, normal] = cube
  return face.map(([x, y, z]) => {
    const u = cosZ * x - sinZ * y
    const v = sinZ * x + cosZ * y
    return right.map((r, at) => r * u + down[at]! * v + normal[at]! * z)
  }) as PlaneBasis
}

export function cubePoses({ from, to, perspective }: CubeTrack, size: number, progress: number, flat: boolean) {
  'worklet'
  const [x, y, z] = from.map((start, at) => ((start + (to[at]! - start) * progress) % 360) * RAD) as Angles
  const cube = planeBasis(x, y)
  const sinZ = Math.sin(z), cosZ = Math.cos(z)
  const half = size / 2
  const poses = faceBases.map((face) => {
    const basis = orientFace(face, cube, sinZ, cosZ)
    const [nx, ny, nz] = basis[2]
    const depth = flat ? nz : half * nz
    // The camera is at (0, 0, perspective). A face is visible only from outside its plane.
    const matrix = !flat && size > 0 && nz * perspective - half > 1e-6
      ? projectBasis([nx * half, ny * half, depth], basis, perspective, { width: size, height: size }) : undefined
    return { matrix, depth, zIndex: 0 }
  })
  // Assign integer paint/hit ranks without reordering the keyed React subtrees.
  poses.map(({ depth }, at) => ({ at, depth: Math.round(depth * 1e6) }))
    .sort((a, b) => a.depth - b.depth || a.at - b.at)
    .forEach(({ at }, rank) => { poses[at]!.zIndex = rank + 1 })
  return poses.map((pose) => ({ ...pose, visible: flat ? pose.zIndex === poses.length : pose.matrix !== undefined }))
}

function CubeFace({ at, poses, parts, active }: Readonly<{
  at: number
  poses: DerivedValue<ReturnType<typeof cubePoses>>
  parts: KuiParts
  active: boolean
}>) {
  const paint = useAnimatedStyle((): ViewStyle => {
    const { matrix, zIndex, visible } = poses.value[at]!
    return { zIndex, opacity: Number(visible), transform: matrix ? [{ matrix }] : [] }
  })
  const access = useAnimatedProps<ViewProps>(() => {
    const eligible = active && poses.value[at]!.visible
    return { pointerEvents: eligible ? 'auto' : 'none', accessibilityElementsHidden: !eligible,
      importantForAccessibility: eligible ? 'auto' : 'no-hide-descendants' }
  })
  return (
    <Animated.View collapsable={false} style={[StyleSheet.absoluteFill, paint]} animatedProps={access}>
      {parts[CUBE_FACES[at]!]}
    </Animated.View>
  )
}

function Cube({ samples, position, track, parts, active, policy }: Readonly<{
  samples: KuiController['samples']
  position: number
  track: CubeTrack
  parts: KuiParts
  active: boolean
  policy: ReducedMotionPolicy
}>) {
  const [size, setSize] = useState(0)
  const { reducedMotion } = useDevice()
  const still = reducedMotion && (policy === 'disable' || policy === 'crossfade')
  // Android decomposes projective matrices and cannot keep sibling edges joined. Swap flat faces instead.
  const flat = Platform.OS === 'android'
  const poses = useDerivedValue(() => cubePoses(track, size, still ? 0 : (samples.value[position]?.progress ?? 0), flat))
  return (
    <View onLayout={({ nativeEvent: { layout } }) => setSize(Math.min(layout.width, layout.height))} style={styles.stage}>
      {CUBE_FACES.map((key, at) => <CubeFace key={key} at={at} poses={poses} parts={parts} active={active} />)}
    </View>
  )
}

export function cubeContent(compiled: CompiledDeclaration | undefined, parts: KuiParts | undefined, playhead: KuiController, active: boolean) {
  const position = compiled?.steps.findIndex(({ style }) => style.cube !== undefined) ?? -1
  const track = compiled?.steps[position]?.style.cube
  if (!track) return null
  if (track.flat) return <>{CUBE_FACES.map((key) => <Fragment key={key}>{parts?.[key]}</Fragment>)}</>
  return <Cube samples={playhead.samples} position={position} track={track} parts={parts!} active={active} policy={compiled!.reducedMotion} />
}

const styles = StyleSheet.create({
  stage: { width: SIZE, maxWidth: '100%', aspectRatio: 1, alignSelf: 'center' },
})
