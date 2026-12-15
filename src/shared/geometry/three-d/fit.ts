/**
 * Ring fitting and the spatial variants' silhouettes: the numbers that decide how far a depth
 * ring, helix, drum or sphere may reach before it leaves the page, and the sphere's per-card
 * latitude and normal. Viewport, element and card sizes are inputs; measuring them, reading the
 * computed style and writing the result stay in the web.
 */

const RAD = Math.PI / 180

/** Angular sampling of the reachable arc. At the largest radius a phone reaches this is < 1px. */
const SAMPLE_DEG = 0.25

/** Upper end of the search. A ring that fits even here fits at any radius, and gets no cap. */
const SEARCH_CEILING_PX = 100_000

/** Bisection steps: 100000 / 2^34 is well under a hundredth of a pixel. */
const SEARCH_STEPS = 34

/** Everything the projection needs, in pixels and degrees. */
export interface RingFitGeometry {
  /** A card's laid-out size. */
  width: number
  height: number
  /** The host's `perspective`; `Infinity` for `none`. */
  perspective: number
  /** The `rotateX` every slot is placed under — the stylesheet's `--kui-ring-tilt`, not the param. */
  tiltDeg: number
  /** Whether cards sit behind the host's plane (`carousel-3d-inside`). */
  inside: boolean
  /** Whether each card is counter-rotated to face the viewer. */
  facing: 'radial' | 'camera'
  /** The reachable ring angles (see {@link reachableAngles}). */
  fromDeg: number
  toDeg: number
  /** The slot centre's horizontal distance from the perspective origin. */
  originOffset: number
  /** The page's edges, as horizontal distances from the perspective origin (min < 0 < max). */
  minX: number
  maxX: number
}

/**
 * The ring angles a card can occupy, in the stylesheet's own terms.
 *
 * `carousel.css` places a slot at `(offset - drift) * arc / count`. Offsets are circular, from
 * `floor(count/2) - count + 1` to `floor(count/2)` (`circularOffset`), and the drift stays within
 * half a place either way (`snapPosition`), so the union over every card and every moment is that
 * range widened by half a spacing each side. A full ring reaches the whole circle.
 *
 * @complexity O(1) time and space.
 */
export function reachableAngles(arcDeg: number, count: number): { fromDeg: number; toDeg: number } {
  if (Math.abs(arcDeg) >= 360) return { fromDeg: -180, toDeg: 180 }
  const places = Math.max(1, count)
  const spacing = arcDeg / places
  const high = Math.floor(places / 2)
  const low = high - places + 1
  const ends = [(low - 0.5) * spacing, (high + 0.5) * spacing]
  return { fromDeg: Math.min(...ends), toDeg: Math.max(...ends) }
}

type Vec = [number, number, number]

/** Sines and cosines of one placement: the ring angle `a` and the camera tilt `t`. */
interface Rotation {
  sinA: number
  cosA: number
  sinT: number
  cosT: number
}

/** CSS `rotateY(a)` followed by `rotateX(t)` applied to a point: the slot's placement rotations. */
function place(point: Vec, { sinA, cosA, sinT, cosT }: Rotation): Vec {
  const [x, y, z] = point
  const x1 = x * cosA + z * sinA
  const z1 = -x * sinA + z * cosA
  return [x1, y * cosT - z1 * sinT, y * sinT + z1 * cosT]
}

/**
 * Whether one card, placed at one angle, projects inside the page. False as well for a corner at or
 * behind the camera plane: a ring the viewer is inside of never fits.
 *
 * @complexity O(1).
 */
function cardFits(g: RingFitGeometry, r: number, rotation: Rotation): boolean {
  const z0 = (g.inside ? -1 : 1) * r
  const centre = place([0, 0, z0], rotation)
  const hw = g.width / 2
  const hh = g.height / 2
  for (const [cx, cy] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]] as const) {
    const [x, , z] = g.facing === 'camera' ? [centre[0] + cx, centre[1] + cy, centre[2]] : place([cx, cy, z0], rotation)
    if (z >= g.perspective - 1) return false
    const scale = Number.isFinite(g.perspective) ? g.perspective / (g.perspective - z) : 1
    const screen = (g.originOffset + x) * scale
    if (screen < g.minX || screen > g.maxX) return false
  }
  return true
}

/**
 * Whether every card corner, at every sampled angle, projects inside the page at radius `r`.
 *
 * The corner maths is the stylesheet's transform read as matrices: `rotateX(t) rotateY(a)
 * translateZ(±r)` on the card's corners for `facing:radial`; for `facing:camera` the child's
 * counter-rotation cancels both rotations, so the card is the placed centre plus its flat corners.
 * A corner at or behind the camera plane is a ring the viewer is inside of, which never fits.
 *
 * @complexity O(s) in samples of the reachable arc.
 */
function fitsAt(g: RingFitGeometry, r: number, angles: readonly number[]): boolean {
  const sinT = Math.sin(g.tiltDeg * RAD)
  const cosT = Math.cos(g.tiltDeg * RAD)
  return angles.every((angle) => cardFits(g, r, { sinA: Math.sin(angle * RAD), cosA: Math.cos(angle * RAD), sinT, cosT }))
}

/**
 * The reachable angles, sampled, with the ends included exactly.
 *
 * An inside ring hides every card at or past a quarter turn, so its arc stops there — the edge-on
 * card at exactly 90 degrees is the supremum of what is shown, and is included as the limit.
 *
 * @complexity O(s) time and space in samples.
 */
function sampleAngles(g: RingFitGeometry): number[] {
  const from = g.inside ? Math.max(g.fromDeg, -90) : g.fromDeg
  const to = g.inside ? Math.min(g.toDeg, 90) : g.toDeg
  const steps = Math.max(1, Math.ceil((to - from) / SAMPLE_DEG))
  return Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps)
}

/**
 * The largest radius at which the ring fits, or `Infinity` when every radius does.
 *
 * Bisection, because the extent grows with the radius: every card moves outward along its own
 * direction, and the perspective only magnifies that on the near side and shrinks it less than
 * linearly on the far side. Floored to a hundredth of a pixel so rounding never lands outside.
 *
 * @complexity O(s * k) — samples of the arc times {@link SEARCH_STEPS}; runs on resize, never per
 *   frame.
 */
export function solveRingFit(g: RingFitGeometry): number {
  const angles = sampleAngles(g)
  if (!fitsAt(g, 0, angles)) return 0
  if (fitsAt(g, SEARCH_CEILING_PX, angles)) return Infinity
  let low = 0
  let high = SEARCH_CEILING_PX
  for (let i = 0; i < SEARCH_STEPS; i++) {
    const mid = (low + high) / 2
    if (fitsAt(g, mid, angles)) low = mid
    else high = mid
  }
  return Math.floor(low * 100) / 100
}

/** Projected extents of a shape, in pixels from the perspective origin. */
export interface ProjectedBounds { minX: number; maxX: number; minY: number; maxY: number }
export interface HelixGeometry {
  width: number
  height: number
  radius: number
  rise: number
  count: number
  arc: number
  tilt: number
  perspective: number
  camera: boolean
  /** Override the circular reach for a deck with bounded navigation. */
  places?: readonly [number, number]
}

/** The fade seam is centered half a place away from zero for an even circular numbering. */
export function helixCentre(count: number): number {
  'worklet'
  return count % 2 === 0 ? .5 : 0
}

interface Placement { sinA: number; cosA: number; sinT: number; cosT: number; y0: number }

function projectCorner(g: HelixGeometry, p: Placement, x: number, y: number): [number, number] | undefined {
  const { sinA, cosA, sinT, cosT, y0 } = p
  const z1 = -x * sinA + g.radius * cosA
  const z = g.camera ? y0 * sinT + g.radius * cosA * cosT : (y0 + y) * sinT + z1 * cosT
  if (z >= g.perspective - 1) return undefined
  const factor = g.perspective / (g.perspective - z)
  const px = g.camera ? g.radius * sinA + x : x * cosA + g.radius * sinA
  const py = g.camera ? y0 * cosT - g.radius * cosA * sinT + y : (y0 + y) * cosT - z1 * sinT
  return [px * factor, py * factor]
}

/** The horizontal pole moves the centre through X/Z tilt while the card only yaws. */
function projectVerticalCorner(g: HelixGeometry, p: Placement, x: number, y: number): [number, number] | undefined {
  const { sinA, cosA, sinT, cosT, y0: axial } = p
  const z = g.radius * cosA * cosT - axial * sinT - (g.camera ? 0 : x * sinA)
  if (z >= g.perspective - 1) return undefined
  const factor = g.perspective / (g.perspective - z)
  return [
    (axial * cosT + g.radius * cosA * sinT + x * (g.camera ? 1 : cosA)) * factor,
    (y - g.radius * sinA) * factor,
  ]
}

/** Project the CSS helix's card corners across its reachable places, once per geometry change. */
export function projectHelix(g: HelixGeometry, axis: 'x' | 'y' = 'y'): ProjectedBounds {
  const corner = axis === 'x' ? projectVerticalCorner : projectCorner
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
  const count = Math.max(1, g.count)
  const circularLow = Math.floor(count / 2) - count + .5
  const [low, high] = g.places ?? [circularLow, circularLow + count]
  const samples = Math.min(4096, Math.max(count * 8, Math.ceil(Math.abs(g.arc) * 4), 1))
  const sinT = Math.sin(g.tilt * RAD)
  const cosT = Math.cos(g.tilt * RAD)
  for (let i = 0; i <= samples; i++) {
    const place = low + (high - low) * i / samples
    const angle = place * g.arc / count * RAD
    const placement = { sinA: Math.sin(angle), cosA: Math.cos(angle), sinT, cosT,
      y0: (place - helixCentre(count)) * g.rise }
    for (const [cx, cy] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const point = corner(g, placement, cx! * g.width / 2, cy! * g.height / 2)
      if (!point) return { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity }
      bounds.minX = Math.min(bounds.minX, point[0])
      bounds.maxX = Math.max(bounds.maxX, point[0])
      bounds.minY = Math.min(bounds.minY, point[1])
      bounds.maxY = Math.max(bounds.maxY, point[1])
    }
  }
  return bounds
}

/** A shared two-dimensional scale bound; old rings retain their radius-only solver. */
export function fitProjectedBounds(bounds: ProjectedBounds, room: { left: number; right: number; height: number }): number {
  const scale = Math.min(1, room.left / Math.max(1, -bounds.minX), room.right / Math.max(1, bounds.maxX),
    room.height / (2 * Math.max(1, -bounds.minY, bounds.maxY)))
  return Math.max(0, scale)
}

/**
 * A drum's silhouette: `translateZ(-r) rotateY(t) rotateX(a) translateZ(r)` applied to each corner.
 *
 * Only the front half is sampled, because `backface-visibility: hidden` hides the rest, so the
 * reach is the cards that can actually be seen. The host's own `rotateY(t)` is the ring tilt.
 */
export function projectDrum(g: HelixGeometry): ProjectedBounds {
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
  const arc = reachableAngles(g.arc, g.count)
  const limits = g.places ? g.places.map(place => place * g.arc / Math.max(1, g.count)) : [arc.fromDeg, arc.toDeg]
  const fromDeg = Math.min(...limits), toDeg = Math.max(...limits)
  const from = Math.max(-90, fromDeg), to = Math.min(90, toDeg)
  const steps = Math.max(1, Math.ceil((to - from) / .5))
  for (let i = 0; i <= steps; i++) {
    const angle = (from + (to - from) * i / steps) * RAD
    for (const [sx, sy] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const point = drumCorner(g, angle, sx! * g.width / 2, sy! * g.height / 2)
      if (!point) return { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity }
      bounds.minX = Math.min(bounds.minX, point[0])
      bounds.maxX = Math.max(bounds.maxX, point[0])
      bounds.minY = Math.min(bounds.minY, point[1])
      bounds.maxY = Math.max(bounds.maxY, point[1])
    }
  }
  return bounds
}

/** A point on the card plane through rotateX(a), rotateY(t) and the pull back by the radius. */
function drumPoint(g: HelixGeometry, [x, y]: readonly [number, number], angle: number): [number, number, number] {
  const sinA = Math.sin(angle), cosA = Math.cos(angle)
  const sinT = Math.sin(g.tilt * RAD), cosT = Math.cos(g.tilt * RAD)
  const y1 = y * cosA - g.radius * sinA, z1 = y * sinA + g.radius * cosA
  return [x * cosT + z1 * sinT, y1, -x * sinT + z1 * cosT - g.radius]
}

/** One corner's projected position, or `undefined` when it reaches the camera plane. */
function drumCorner(g: HelixGeometry, angle: number, x: number, y: number): [number, number] | undefined {
  // A camera-facing card keeps only its centre on the drum; its corners are laid flat.
  const [cx, cy, cz] = drumPoint(g, [g.camera ? 0 : x, g.camera ? 0 : y], angle)
  const [px, py, pz] = g.camera ? [cx + x, cy + y, cz] : [cx, cy, cz]
  if (pz >= g.perspective - 1) return undefined
  const factor = g.perspective / (g.perspective - pz)
  return [px! * factor, py! * factor]
}

/** A sphere's silhouette is a circle at any rotation, so it needs no sampling and stays right under a second axis. */
export function projectSphere(g: HelixGeometry): ProjectedBounds {
  // A camera-facing card keeps its flat half-extents in the view plane instead of turning with
  // the sphere, so its farthest corner is the radius plus the card's half-diagonal, not the
  // diagonal of (radius, half width, half height). The radial card is bounded by the latter.
  const flat = Math.hypot(g.width / 2, g.height / 2)
  const reach = g.camera ? g.radius + flat : Math.hypot(g.radius, g.width / 2, g.height / 2)
  if (reach >= g.perspective - 1) return { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity }
  const edge = reach * g.perspective / Math.sqrt(g.perspective ** 2 - reach ** 2)
  return { minX: -edge, maxX: edge, minY: -edge, maxY: edge }
}

function vanDerCorput(index: number): number {
  let value = 0
  let weight = .5
  for (let rest = index; rest > 0; rest = Math.floor(rest / 2)) {
    value += weight * (rest % 2)
    weight /= 2
  }
  return value
}

/**
 * One added latitude per card, in degrees, spread for equal area. Longitude stays `place * spacing`,
 * so the live card, the wrap and every control keep the ring's own meaning. The first card sits on
 * the equator so a deck opens facing a card, not a pole.
 */
export function sphereLatitude(index: number, count: number): number {
  const spread = (vanDerCorput(index) + .5) % 1
  return Math.asin(2 * (spread * (1 - 1 / count) + .5 / count) - 1) / RAD
}

/** Where a card's face points after the CSS placement, with every angle in radians. */
export function sphereNormal(angle: number, latitude: number, tilt: number): [number, number, number] {
  'worklet'
  const flat = Math.cos(latitude) * Math.cos(angle)
  const up = -Math.sin(latitude)
  return [
    Math.cos(latitude) * Math.sin(angle),
    up * Math.cos(tilt) - flat * Math.sin(tilt),
    up * Math.sin(tilt) + flat * Math.cos(tilt),
  ]
}
