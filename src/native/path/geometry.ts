import { buildArcLengthTable } from '../../shared/path/arc-length.js'
import type { ArcLengthTable } from '../../shared/path/arc-length.js'
import type { Reporter } from '../diagnostics.js'
import { svgPathProperties } from './vendor/svg-path-properties.js'

// The vendor skips unknown characters and expects a closepath to take zero arguments.
const PATH_DATA = /^\s*m[\de.+,\s-]*(?:[achlmqstv][\de.+,\s-]*|z\s*)*$/i
type Part = ReturnType<InstanceType<typeof svgPathProperties>['getParts']>[number]

function samplePart(part: Part, distance: number) {
  if (part.details[0] !== 'A') {
    const { x, y, tangentX, tangentY } = part.getPropertiesAtLength(distance)
    return { x, y, angle: Math.atan2(tangentY, tangentX) * (180 / Math.PI) }
  }

  // The pinned arc tangent points backwards. Use a local forward difference, relative to
  // the segment length so it also works on arcs shorter than the vendor's fixed step.
  const delta = part.length * 1e-4
  const before = part.getPointAtLength(Math.max(0, distance - delta))
  const after = part.getPointAtLength(Math.min(part.length, distance + delta))
  return {
    ...part.getPointAtLength(distance),
    angle: Math.atan2(after.y - before.y, after.x - before.x) * (180 / Math.PI),
  }
}

function readPath(path: string): ArcLengthTable | undefined {
  if (!PATH_DATA.test(path)) return undefined
  const parts = new svgPathProperties(path).getParts()
  return buildArcLengthTable(parts.map((part) => ({
    length: part.length,
    sample: (distance) => samplePart(part, distance),
  })))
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
