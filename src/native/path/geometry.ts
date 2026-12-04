import { buildArcLengthTable } from '../../shared/path/arc-length.js'
import type { ArcLengthTable } from '../../shared/path/arc-length.js'
import type { Reporter } from '../diagnostics.js'
import { svgPathProperties } from './vendor/svg-path-properties.js'

// The vendor skips unknown characters and expects a closepath to take zero arguments.
const PATH_DATA = /^\s*m[\de.+,\s-]*(?:[achlmqstv][\de.+,\s-]*|z\s*)*$/i
type Part = ReturnType<InstanceType<typeof svgPathProperties>['getParts']>[number]

// The vendor's arc sampler uses an angle fraction even though it takes a length.
const ARC_INTERVALS = 256

function arcSampler(part: Part) {
  const cumulative = [0]
  let previous = part.getPointAtLength(0)
  for (let i = 1; i <= ARC_INTERVALS; i++) {
    const point = part.getPointAtLength((i / ARC_INTERVALS) * part.length)
    cumulative.push(cumulative[i - 1]! + Math.hypot(point.x - previous.x, point.y - previous.y))
    previous = point
  }
  return (distance: number) => {
    const target = (distance / part.length) * cumulative[ARC_INTERVALS]!
    let low = 0
    let high = ARC_INTERVALS
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2)
      if (cumulative[middle]! < target) low = middle
      else high = middle
    }
    const fraction = (target - cumulative[low]!) / Math.max(Number.MIN_VALUE, cumulative[high]! - cumulative[low]!)
    const parameter = ((low + fraction) / ARC_INTERVALS) * part.length
    // The vendor's arc tangent points backwards. Measure a local forward difference in angle.
    const delta = part.length * 1e-4
    const before = part.getPointAtLength(Math.max(0, parameter - delta))
    const after = part.getPointAtLength(Math.min(part.length, parameter + delta))
    return {
      ...part.getPointAtLength(parameter),
      angle: Math.atan2(after.y - before.y, after.x - before.x) * (180 / Math.PI),
    }
  }
}

function pathSegment(part: Part) {
  let sampleArc: ReturnType<typeof arcSampler> | undefined
  return { length: part.length, sample(distance: number) {
    if (part.details[0] === 'A') {
      sampleArc ??= arcSampler(part)
      return sampleArc(distance)
    }
    const { x, y, tangentX, tangentY } = part.getPropertiesAtLength(distance)
    return { x, y, angle: Math.atan2(tangentY, tangentX) * (180 / Math.PI) }
  } }
}

function readPath(path: string): ArcLengthTable | undefined {
  if (!PATH_DATA.test(path)) return undefined
  return buildArcLengthTable(new svgPathProperties(path).getParts().map(pathSegment))
}

/** Run on the JS thread. A missing table leaves the traveller at its static pose. */
export function preparePathGeometry(path: string, reporter: Reporter): ArcLengthTable | undefined {
  let table: ArcLengthTable | undefined
  try {
    table = readPath(path)
  } catch {
    // The vendor throws on malformed commands.
  }
  if (!table) reporter.warn('motion-path: SVG path is invalid, has zero length, or exceeds 512 drawable segments')
  return table
}
