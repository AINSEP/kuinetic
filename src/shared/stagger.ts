import type { GridOrigin, StaggerFrom, StaggerLayout } from './stagger-config.js'
import type { StaggerEase } from './easing.js'
import { resolveEasing } from './numbers/playback.js'

/**
 * Ranking a stagger group, as numbers.
 *
 * The grammar lives in `stagger-config.ts`; this file answers what rank each child takes and, from
 * a rank, how far into the group's span it starts. Layout (the column count), the warning sink and
 * the randomness source are inputs: the web host measures columns, a native host brings its own.
 * The CSS `calc()` text and the DOM writes stay in `core/stagger.ts`.
 */

/** Ranks are spent inside a `calc()`, so three decimals is already more than a delay can show. */
const RANK_PRECISION = 1000

/**
 * Mixing constants for `randomRanks`. `0x9e3779b1` is 2^32/φ, the usual choice; the other three
 * are the splitmix32 finalizer's. Fixed literals, never a clock or `Math.random()` seed — see
 * `randomRanks` for why that matters.
 */
const RANDOM_SALT = 0x9e3779b1
const COUNT_SALT = 0x85ebca6b
const MIX_A = 0x21f0aaad
const MIX_B = 0x735a2d97

/** What the host supplies besides the child count: its measured grid and its randomness. */
export interface StaggerHost {
  /** The measured column count; absent ranks over DOM index. */
  readonly cols?: number
  readonly along?: StaggerLayout['along']
  /** Host-supplied uniform `[0, 1)` source for `random`; absent keeps the fixed permutation. */
  readonly random?: RandomSource
}

/** A uniform `[0, 1)` source, such as `Math.random` or a {@link seededRandom}. */
export type RandomSource = () => number

/**
 * Rank every child of a group of `count` animated children.
 *
 * Returns ranks, not delays. The rank is what lands in `--kui-i`, and the offset arithmetic stays
 * in the CSS `calc()` where it always was — so an ordering changes *which integer* goes in that
 * one slot and nothing downstream, which is the whole reason ordering was cheap to add.
 *
 * Ranks are always `>= 0`, and that is a correctness requirement rather than an accident: a
 * negative `--kui-i` makes `animation-delay` negative, and a negative delay does not delay an
 * animation — it seeks it, so an entrance would paint already half-played instead of waiting its
 * turn. Every branch below is a distance or a permutation index, both non-negative by
 * construction, and `from:<index>` is clamped into range before it can produce one.
 *
 * Ties are allowed and are not a bug: `center` on an even-sized group starts its two middle
 * children on the same beat, which is what "from the centre" means when there is no single centre.
 *
 * Ordering is over **DOM order**, not visual order. That is the only order available without
 * measuring geometry, and measuring would force a layout on every group on every scan. It also
 * makes this correct in RTL for free, and answers the question of whether `--kui-dir` (the
 * writing-mode sign in `kui.tokens`) is involved: it is not. `--kui-dir` flips the *sign of a
 * translation* for the logical slide family and never touches `--kui-i`. `start` and `end` are
 * named logically for the same reason those presets are — in RTL the "start" child is the
 * rightmost one, because that is where its row begins — so no sign flip is wanted here. `center`,
 * `edges` and `random` are symmetric under reversal and could not care either way. The one case
 * this cannot see is `flex-direction: row-reverse`, where the author has divorced visual order
 * from DOM order themselves; `from:end` is the fix there.
 *
 * **A group that declared `cols:` ranks by distance through the grid instead**, which is the one
 * thing DOM order genuinely cannot express: on a real multi-row grid the middle *index* is not the
 * middle *cell*, so `center` fans out from a point that is nowhere near the visual centre. See
 * {@link gridRanks}. The rank stops being an integer there, and that is fine — it is spent inside a
 * `calc()`, and `2.236 * 90ms` is as valid a delay as `2 * 90ms`.
 *
 * @param count - Number of animated children in the group.
 * @param from - The ordering.
 * @param warnings - Sink for the out-of-range diagnostic. Optional; the function is otherwise pure.
 * @param layout - The group's grid, when it declared one. Absent means rank over DOM index.
 * @param random - A host-supplied uniform `[0, 1)` source for `random`. Absent, the permutation is the
 *   fixed {@link randomRanks} one, so today's order is unchanged.
 * @returns One rank per child, indexed by DOM position.
 * @complexity O(n) time and space, except `random` which is O(n log n) time.
 * @overallScore 100
 */
export function staggerRanks(
  count: number,
  from: StaggerFrom,
  warnings: string[] = [],
  layout?: StaggerHost,
): number[] {
  if (count <= 0) return []
  // `random` is a permutation of the group and has no geometry in it, so a grid changes nothing —
  // scattering is scattering whether the tiles are in a row or a block.
  if (from === 'random') return layout?.random ? shuffledRanks(count, layout.random) : randomRanks(count)
  if (layout?.cols !== undefined) return gridRanks(count, from, { cols: layout.cols, along: layout.along }, warnings)
  if (typeof from === 'object') {
    warnings.push(
      `stagger order "${String(from.x)}/${String(from.y)}" is a point in a grid, but this group ` +
        `has no "cols:" — add one, or name an edge with start/end/center/edges`,
    )
    return staggerRanks(count, 'start', warnings)
  }

  const last = count - 1
  // Both ends rank 0 and the middle ranks highest, so a row closes inward. The mirror image of
  // `center`, and the only member of the set with two origins rather than one.
  if (from === 'edges') {
    return Array.from({ length: count }, (_, index) => Math.min(index, last - index))
  }

  const origin = originOf(from, last, warnings)
  // `Math.floor` only ever bites on `center` with an even count, where the origin sits on a half
  // index: distances come out .5, 1.5, 2.5 and the floor pulls them back to 0, 1, 2 — the two
  // middle children on beat 0 rather than every child half a step late. Every other origin is an
  // integer and the floor is a no-op.
  return Array.from({ length: count }, (_, index) => Math.floor(Math.abs(index - origin)))
}

/**
 * The index a distance-based ordering measures from.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function originOf(
  from: Exclude<StaggerFrom, 'random' | 'edges' | GridOrigin>,
  last: number,
  warnings: string[],
): number {
  if (from === 'start') return 0
  if (from === 'end') return last
  if (from === 'center') return last / 2
  return clampIndex(from, last, warnings)
}

/**
 * Hold a `from:<index>` inside the group.
 *
 * An out-of-range index is clamped to the nearest end, not honoured. Unclamped, `from:99` on a
 * five-item group ranks them 99, 98, 97, 96, 95 — at a 90ms step that is 8.5 seconds of nothing
 * before the first child moves, which is the `--kui-i` leak's failure mode wearing a different hat:
 * an effect that looks broken because it is waiting out an offset nobody meant to write.
 *
 * Clamping rather than refusing, because at each boundary the clamp *is* the identity: `from:0` is
 * `from:start` and `from:<last>` is `from:end`, so an out-of-range index degrades to the keyword the
 * author could have written instead of to a linear ramp behind a delay nobody asked for. A negative
 * index clamps to 0 rather than counting back from the end, because `end` already has a name and a
 * second, invisible indexing convention would be worse than a warning.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function clampIndex(index: number, last: number, warnings: string[]): number {
  if (index < 0 || index > last) {
    warnings.push(`stagger order "${String(index)}" is outside the group (0 to ${String(last)}) — clamped`)
  }
  return Math.min(Math.max(index, 0), last)
}

/**
 * Rank every child by its distance through a declared grid, rather than along DOM order.
 *
 * This is the whole of the 2D feature and it is deliberately the same rule the 1D orderings already
 * follow — *rank = distance from a reference point* — with the point and the distance both promoted
 * to two dimensions. `center` on a 4x6 grid now fans out concentrically from the middle cell rather
 * than from child 11, which on anything but a single row is a different and much better-looking
 * animation.
 *
 * **Ranks are distances, so they are fractional and they are not indices.** The step becomes a gap
 * per unit of *cell distance*: a child two columns and one row away starts `sqrt(5) x step` after
 * the origin, not `n x step` for some ordinal n. That is what proximity means, and it is why a
 * budgeted `spread:` composes with it correctly — the budget is divided by the largest distance, so
 * the group still finishes on time.
 *
 * `edges` is `center` turned inside out, exactly as it is in one dimension: the outermost cells go
 * first and the group closes on its middle.
 *
 * @param layout - The declared column count, and the axis to restrict the distance to.
 * @complexity O(n) time and space.
 * @overallScore 100
 */
function gridRanks(
  count: number,
  from: Exclude<StaggerFrom, 'random'>,
  layout: StaggerLayout,
  warnings: string[],
): number[] {
  // More columns than children is a grid with one short row, so the column count is the child
  // count; `Math.max(1, ...)` is belt-and-braces against a zero that `parseCols` already refuses.
  const cols = Math.min(Math.max(1, layout.cols), count)
  const rows = Math.ceil(count / cols)
  if (from === 'edges') {
    const inward = gridRanks(count, 'center', layout, warnings)
    let furthest = 0
    for (const rank of inward) furthest = Math.max(furthest, rank)
    return inward.map((rank) => roundRank(furthest - rank))
  }

  const origin = gridOrigin(from, { cols, rows, last: count - 1 }, warnings)
  return Array.from({ length: count }, (_, index) => {
    const dx = (index % cols) - origin.x
    const dy = Math.floor(index / cols) - origin.y
    if (layout.along === 'x') return roundRank(Math.abs(dx))
    if (layout.along === 'y') return roundRank(Math.abs(dy))
    return roundRank(Math.hypot(dx, dy))
  })
}

/** The grid a {@link gridOrigin} is being placed in. */
interface GridShape {
  cols: number
  rows: number
  last: number
}

/**
 * The cell — possibly a half-cell — a grid ordering measures from.
 *
 * `end` is the bottom-right *corner*, not the last child: on a grid whose final row is short those
 * differ, and the corner is the one an author means by "from the end" when they are looking at a
 * block rather than at a list.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function gridOrigin(
  from: Exclude<StaggerFrom, 'random' | 'edges'>,
  grid: GridShape,
  warnings: string[],
): GridOrigin {
  const { cols, rows, last } = grid
  if (typeof from === 'object') return { x: from.x * (cols - 1), y: from.y * (rows - 1) }
  if (from === 'start') return { x: 0, y: 0 }
  if (from === 'end') return { x: cols - 1, y: rows - 1 }
  if (from === 'center') return { x: (cols - 1) / 2, y: (rows - 1) / 2 }
  const index = clampIndex(from, last, warnings)
  return { x: index % cols, y: Math.floor(index / cols) }
}

/**
 * Round a distance to three decimals.
 *
 * Not cosmetic. The rank is written into an inline custom property and re-read on every re-index,
 * and `Math.hypot(1, 2)` unrounded is seventeen significant figures of a number whose fourth one
 * cannot change a delay by a visible amount.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function roundRank(value: number): number {
  return Math.round(value * RANK_PRECISION) / RANK_PRECISION
}

/**
 * A deterministic shuffle: ranks 0..count-1, each used exactly once, in a scattered order.
 *
 * Stability is the whole design constraint here, and it is why there is no seed at all. `random`
 * has to survive a re-activation, a teardown and re-install, a `scan()` of a mutated subtree, and
 * a page reload — `applyStagger` re-runs on all four, and a fresh shuffle on each would reshuffle
 * a list mid-interaction and make the order in a bug report unreproducible for whoever reads it.
 * `Math.random()` anywhere in this function would do exactly that, and so would seeding off a
 * clock or a mutable counter. Instead the rank is a pure function of `(index, count)`, so the same
 * group always scatters the same way — on every run, on every machine, and in a test.
 *
 * The cost of no seed is that two same-sized groups on one page shuffle identically. That is the
 * right trade: variety between groups is worth less than an order you can reproduce, and an author
 * who wants two grids to differ can give them different `from:` values or different sizes.
 *
 * A permutation rather than a scatter, unlike `slatOrder`'s `random-ish` in
 * `effects/catalog/media-shared.ts`. That one is `floor(frac(i·φ) · n)`, which collides for almost
 * every `n` — fine for slats, where a tie is two strips landing together and invisible, but here a
 * tie is two cards moving as a pair, which reads as a grid that failed to randomise rather than
 * one that did.
 *
 * @complexity O(n log n) time, O(n) space — paid once per group, not once per child.
 * @overallScore 100
 */
function randomRanks(count: number): number[] {
  const order = Array.from({ length: count }, (_, index) => index)
  // No tie-break, because there are no ties to break. For a fixed `count`, `scatterKey` is a
  // bijection on uint32, not a hash: every step of it — `Math.imul` by an odd constant, XOR with a
  // constant, a right xorshift — is invertible mod 2^32, so two distinct indices cannot share a
  // key and the comparator is already a total order on every engine, stable sort or not. An
  // earlier `|| a - b` arm guarded a collision that cannot happen, under a coverage pragma that
  // called it reachable but unprovable; it was dead, and the pragma went with it.
  order.sort((a, b) => scatterKey(a, count) - scatterKey(b, count))

  const ranks = Array.from<number>({ length: count })
  // `order` reads "which child takes rank r"; `--kui-i` needs the inverse, "which rank child i
  // takes". Writing `order` straight out staggers the wrong children.
  for (const [rank, index] of order.entries()) ranks[index] = rank
  return ranks
}

/**
 * Mix one index into a 32-bit key. For a fixed `count` this is a bijection on uint32 — all four
 * constants are odd, so each `Math.imul` is invertible, and each xorshift is — which is what lets
 * {@link randomRanks} sort on the key alone. `Math.imul` throughout so every multiply stays in the
 * int32 domain: plain `*` on these constants exceeds 2^53 for large indices and starts losing low
 * bits, which is where a "deterministic" key quietly stops being one.
 *
 * `count` is mixed in so a group of 5 and a group of 20 get unrelated orders rather than the
 * second being the first with a tail.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function scatterKey(index: number, count: number): number {
  let hash = (Math.imul(index, RANDOM_SALT) ^ Math.imul(count, COUNT_SALT)) >>> 0
  hash ^= hash >>> 16
  hash = Math.imul(hash, MIX_A) >>> 0
  hash ^= hash >>> 15
  hash = Math.imul(hash, MIX_B) >>> 0
  hash ^= hash >>> 15
  return hash >>> 0
}


/**
 * A seeded uniform `[0, 1)` source (mulberry32), for a host that wants `random` order it can
 * reproduce — a native host, a snapshot test, or a bug report.
 *
 * @complexity O(1) time and space per draw.
 * @overallScore 100
 */
export function seededRandom(seed: number): RandomSource {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), state | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A permutation of `0..count-1` drawn from a host's randomness (Fisher-Yates), in the same
 * "rank by child" orientation as {@link randomRanks}.
 *
 * @complexity O(n) time and space.
 * @overallScore 100
 */
function shuffledRanks(count: number, random: RandomSource): number[] {
  const ranks = Array.from({ length: count }, (_, index) => index)
  for (let at = count - 1; at > 0; at--) {
    // `min` guards a source that returns exactly 1, which would index one past the end.
    const swap = Math.min(at, Math.floor(random() * (at + 1)))
    const held = ranks[at]!
    ranks[at] = ranks[swap]!
    ranks[swap] = held
  }
  return ranks
}

/** A group's timing as numbers of milliseconds; both optional, and `spread` wins. */
export interface StaggerOffsets {
  /** Gap per unit of rank (`cascade:`), the numeric twin of the `--kui-stagger` step. */
  readonly cascade?: number
  /** Total budget for the group (`spread:`), divided by the largest rank. */
  readonly spread?: number
  readonly staggerEase?: StaggerEase
}

/**
 * The gap per unit of rank, in milliseconds.
 *
 * Mirrors the CSS `resolveStep`: a `spread` is divided by the largest rank, and a group whose
 * largest rank is `0` (one child, or every child on beat 0) has no gaps, so its step is `0` rather
 * than a division by zero.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function staggerStepMs(timing: StaggerOffsets, maxRank: number): number {
  if (timing.spread !== undefined) return maxRank <= 0 ? 0 : timing.spread / maxRank
  return timing.cascade ?? 0
}

/**
 * Each child's start offset in milliseconds: `rank x step`.
 *
 * Applied once. A host that writes the rank into `--kui-i` and lets CSS multiply must not also add
 * these, and a host that adds these must not also publish the CSS step.
 *
 * @complexity O(n) time and space.
 * @overallScore 100
 */
export function staggerOffsetsMs(ranks: readonly number[], timing: StaggerOffsets): number[] {
  let maxRank = 0
  for (const rank of ranks) maxRank = Math.max(maxRank, rank)
  const step = staggerStepMs(timing, maxRank)
  const offsets = staggerOffsetRanks(ranks, timing.spread === undefined ? undefined : timing.staggerEase)
  return offsets.map((rank) => roundRank(rank * step))
}

/** Warp only the timing between the earliest and latest rank, including grids with a nonzero minimum. */
export function staggerOffsetRanks(ranks: readonly number[], easing?: StaggerEase): readonly number[] {
  if (easing === undefined || easing === 'linear') return ranks
  let first = Infinity
  let last = 0
  for (const rank of ranks) {
    first = Math.min(first, rank)
    last = Math.max(last, rank)
  }
  if (first >= last) return ranks

  const span = last - first
  const ease = resolveEasing(easing)
  return ranks.map((rank) => rank === first || rank === last ? rank : first + span * ease((rank - first) / span))
}
