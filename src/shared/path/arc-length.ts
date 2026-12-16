/** At most 1,024 samples, including both endpoints of each drawable segment. */
const MAX_SAMPLES = 1024
const SAMPLE_SPACING = 4

interface PathPose {
  readonly x: number
  readonly y: number
  /** Forward tangent in degrees, in the range [-180, 180]. */
  readonly angle: number
}

interface ArcSegment {
  readonly length: number
  readonly sample: (distance: number) => PathPose
}

interface ArcSample extends PathPose {
  readonly distance: number
}

export interface ArcLengthTable {
  readonly length: number
  readonly samples: readonly ArcSample[]
}

/**
 * Sample each segment independently so corners and move-to gaps retain both endpoints.
 * Aim for four units between samples, coarsening in proportion to length within the cap.
 * Paths without finite geometry, or with more than 512 drawable segments, have no table.
 */
export function buildArcLengthTable(segments: readonly ArcSegment[]): ArcLengthTable | undefined {
  const drawable = segments.filter((segment) => segment.length !== 0)
  const extraSamples = MAX_SAMPLES - 2 * drawable.length
  const length = drawable.reduce((total, segment) => total + segment.length, 0)
  if (extraSamples < 0 || !Number.isFinite(length) || length <= 0 || drawable.some((segment) => segment.length < 0)) {
    return undefined
  }

  const samples: ArcSample[] = []
  let offset = 0
  for (const segment of drawable) {
    const budget = Math.floor((segment.length / length) * extraSamples)
    const intervals = Math.min(Math.max(1, Math.ceil(segment.length / SAMPLE_SPACING)), budget + 1)
    for (let index = 0; index <= intervals; index++) {
      const distance = offset + (index / intervals) * segment.length
      // Match the stored distance after cumulative rounding, while preserving the endpoint.
      const localDistance = index === intervals ? segment.length : Math.min(segment.length, distance - offset)
      const { x, y, angle } = segment.sample(localDistance)
      if (![x, y, angle].every(Number.isFinite)) return undefined
      samples.push({ distance, x, y, angle })
    }
    offset += segment.length
  }
  return { length, samples }
}

/** At a shared distance, use the next segment's start. Only interpolate within a segment. */
export function sampleArcLength({ length, samples }: ArcLengthTable, progress: number): PathPose {
  'worklet'
  const distance = (progress > 0 ? Math.min(1, progress) : 0) * length
  const last = samples.length - 1
  let low = 0
  let high = last
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (samples[middle]!.distance <= distance) low = middle
    else high = middle - 1
  }

  const from = samples[low]!
  const to = samples[Math.min(low + 1, last)]!
  const fraction = low === last ? 0 : (distance - from.distance) / (to.distance - from.distance)
  const turn = (to.angle - from.angle + 540) % 360 - 180
  return {
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
    angle: (from.angle + turn * fraction + 540) % 360 - 180,
  }
}

export interface PathTravel {
  from: number
  to: number
  anchor: readonly [number, number]
  rotate: number | 'auto' | 'reverse'
}

interface TravelBox {
  width: number
  height: number
  pivotX: number
  pivotY: number
}

/** Auto faces the direction of travel (including a descending range or backwards playback).
 * Reverse faces the opposite way. A fixed angle is independent of playback direction.
 * Translate in the host's existing pivot space so rotation leaves the anchor on the path.
 */
export function samplePathTravel(
  table: ArcLengthTable, { from, to, anchor, rotate }: PathTravel, box: TravelBox,
  { progress, direction }: { progress: number; direction: number },
): PathPose {
  'worklet'
  const span = to - from
  const pose = sampleArcLength(table, from + span * progress)
  const backwards = (rotate === 'reverse') !== (span * direction < 0)
  const angle = typeof rotate === 'number' ? rotate : pose.angle + 180 * Number(backwards)
  const radians = angle * Math.PI / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const dx = box.pivotX - box.width * anchor[0]
  const dy = box.pivotY - box.height * anchor[1]
  return {
    x: pose.x - box.pivotX + cos * dx - sin * dy,
    y: pose.y - box.pivotY + sin * dx + cos * dy,
    angle,
  }
}
