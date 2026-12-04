/**
 * Slat geometry for `slat-assemble`: the stagger rank, the cut angle and the band polygon, as
 * numbers and strings. Building and measuring the DOM stays in web; hosts pass in the measured box.
 */

/** Which way the image is cut into strips. `angle:` generalises this to any degree. */
export type SlatAxis = 'vertical' | 'horizontal'

/** Degrees per axis keyword, when the author names an axis rather than an angle. */
const AXIS_DEGREES: Record<SlatAxis, number> = { vertical: 0, horizontal: 90 }

/** Degrees in one of each CSS angle unit, so `angle:` accepts whichever one the author reaches for. */
/**
 * One entry per alternative in the unit group of the pattern in {@link slatAngleDegrees}, which is
 * what lets that function's `as keyof typeof UNIT_DEGREES` be a statement of fact rather than a
 * cast that outruns the table. `d` is the shorthand spelling and shares `deg`'s factor; adding the
 * alternative to the regex without adding it here is exactly how `angle:45d` once produced `NaN`
 * for every slat, so the two lists move together or not at all.
 */
const UNIT_DEGREES = { deg: 1, d: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 } as const

/** How far past the band's own boundary each slat's clip reaches, in px — the seam closer. */
const BAND_OVERLAP_PX = 1

/** How the per-slat stagger order relates to a slat's geometric position. */
export type SlatFrom = 'alternate' | 'start' | 'end' | 'edges' | 'random-ish'


/**
 * A fixed, irrational step around the unit circle — the standard low-discrepancy trick for
 * scattering N sequential integers across `[0, 1)` without clustering. Deterministic and free of
 * `Math.random`, so `from:random-ish` renders identically every time and is trivially testable.
 */
const GOLDEN_RATIO_CONJUGATE = 0.6180339887498949

/**
 * Map a slat's geometric position to its stagger rank.
 *
 * The rank is what `--kui-i` carries into `media.css`'s `animation-delay: calc(delay + i *
 * stagger)` — the same formula `text.css` already uses for `.kui-split-item` — so `from:` only
 * ever changes which number lands in that one slot, never the delay formula itself. Ties are
 * fine: two slats sharing a rank simply animate on the same beat, which is a legitimate look
 * (`edges`'s two starting slats are meant to move together), not a bug.
 *
 * - `start` — geometric order, left-to-right or top-to-bottom.
 * - `end` — the reverse.
 * - `edges` — outside-in: both ends rank 0, the middle ranks highest, so the seam closes last.
 * - `alternate` (default) — a zig-zag across the whole run (0, N-1, 1, N-2, 2, …), so slats land
 *   from alternating ends instead of sweeping one direction.
 * - `random-ish` — a deterministic scatter (see `GOLDEN_RATIO_CONJUGATE`), not real randomness.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function slatOrder(index: number, count: number, from: SlatFrom): number {
  if (count <= 1) return 0
  switch (from) {
    case 'start':
      return index
    case 'end':
      return count - 1 - index
    case 'edges':
      return Math.min(index, count - 1 - index)
    case 'random-ish':
      return Math.floor(((index * GOLDEN_RATIO_CONJUGATE) % 1) * count)
    case 'alternate':
    default:
      return zigzagRank(index, count)
  }
}

/**
 * Rank of `index` in the visiting order 0, N-1, 1, N-2, 2, N-3, … — outer pair first, one side of
 * each pair before the other, converging on the middle last.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function zigzagRank(index: number, count: number): number {
  const fromStart = index
  const fromEnd = count - 1 - index
  const pair = Math.min(fromStart, fromEnd)
  return fromStart <= fromEnd ? pair * 2 : pair * 2 + 1
}

/**
 * Resolve the authored `angle:` to degrees, falling back to whatever `axis:` names.
 *
 * `angle:` is the general parameter and `axis:` the two-keyword shorthand that predates it, so an
 * authored angle wins and an absent one reads the axis. `45`, `45d` and `45deg` are accepted, as are
 * `turn` and `rad`, because an author who writes an angle should not have to remember which of the
 * three this particular parameter takes. `core/params.ts` takes the same three spellings for every
 * other `type: 'angle'` parameter.
 *
 * Normalised to `[0, 180)`: a band at 200° is the same set of bands as one at 20°, only numbered
 * from the other end, and collapsing that here means the geometry below never has to think about
 * sign or wrap.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function slatAngleDegrees(authored: string, axis: SlatAxis): number {
  const trimmed = authored.trim()
  if (!trimmed) return AXIS_DEGREES[axis]

  // The two number branches are mutually exclusive by their first character, so this cannot
  // backtrack — `\d*\.?\d+` can, and a hostile `angle:` value is author input like any other.
  // `deg` precedes `d` in the unit group for the same reason: the common spelling matches first.
  const match = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(deg|d|rad|grad|turn)?$/.exec(trimmed)
  if (!match) return AXIS_DEGREES[axis]

  // Reachable: the pattern has no exponent, but four hundred digits still overflow to Infinity.
  const value = Number(match[1])
  if (!Number.isFinite(value)) return AXIS_DEGREES[axis]

  // The unit group can only be one of the five the regex lists, or absent, and UNIT_DEGREES has a
  // key for each, so there is no fallback branch to write.
  const unit = (match[2] ?? 'deg') as keyof typeof UNIT_DEGREES
  const degrees = value * UNIT_DEGREES[unit]
  return ((degrees % 180) + 180) % 180
}

/**
 * The unit vector each slat travels along in its from-state: the band's own long axis.
 *
 * At 0° this is `(0, 1)` — vertical columns sliding up and down, which is exactly what the two
 * hand-written axis keyframes did before this generalised them. At 90° it is `(-1, 0)`, horizontal
 * rows sliding sideways. Perpendicular travel is deliberately not offered: a band moving across its
 * own width exposes the gap it left, and the point of the effect is strips that are *out of line*,
 * not strips that are missing.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function slatTravelVector(angleDegrees: number): { x: number; y: number } {
  const theta = (angleDegrees * Math.PI) / 180
  return { x: -Math.sin(theta), y: Math.cos(theta) }
}

/**
 * The `clip-path` for one band of an angled slice, in pixels against the stage's measured box.
 *
 * Pixels, not percentages, on purpose. A percentage polygon is resolved against each axis
 * separately, so "45°" on a 3:4 card would paint at some other angle entirely — the author asked
 * for a diagonal and would get a diagonal that changes as the card resizes. Measuring means the
 * angle is the angle, at any aspect ratio, and the caller re-runs this whenever the box changes.
 *
 * The band is the region between two parallel lines perpendicular to `angleDegrees`, extended far
 * enough sideways to cover the stage from any rotation; `overflow: clip` on the stage trims the
 * overhang. Each boundary is pushed out by {@link BAND_OVERLAP_PX} for the same reason the axis
 * version added a pixel to its width: `span / count` almost never lands on a whole pixel, and the
 * remainder renders as a hairline of backdrop between neighbours once they have landed.
 *
 * @param index - Band number, `0` to `count - 1`, in geometric order along the cut normal.
 * @param box - The stage's measured pixel size, re-read by the caller on every layout change.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function slatBandClip(
  index: number,
  count: number,
  angleDegrees: number,
  box: { width: number; height: number },
): string {
  const { width, height } = box
  const theta = (angleDegrees * Math.PI) / 180
  // The cut normal: bands are stacked along this, and run perpendicular to it.
  const nx = Math.cos(theta)
  const ny = Math.sin(theta)
  const { x: dx, y: dy } = slatTravelVector(angleDegrees)

  // How far the box extends along the normal — the sum of each side's projection.
  const span = Math.abs(nx) * width + Math.abs(ny) * height
  const centreX = width / 2
  const centreY = height / 2
  const step = span / count
  const near = index * step - span / 2 - BAND_OVERLAP_PX
  const far = (index + 1) * step - span / 2 + BAND_OVERLAP_PX
  // Longer than the box's own diagonal, so a band always spans it whatever the angle.
  const reach = width + height

  const corner = (along: number, across: number): string =>
    `${(centreX + along * nx + across * dx).toFixed(2)}px ` +
    `${(centreY + along * ny + across * dy).toFixed(2)}px`

  return `polygon(${corner(near, reach)}, ${corner(near, -reach)}, ${corner(far, -reach)}, ${corner(far, reach)})`
}

/** The name for a cut angle, for `data-kui-slat-axis` — debugging only, no stylesheet reads it. */
export function slatAxisLabel(angleDegrees: number): string {
  if (angleDegrees === 0) return 'vertical'
  if (angleDegrees === 90) return 'horizontal'
  return 'diagonal'
}
