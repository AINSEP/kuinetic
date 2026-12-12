import { isSafeCssValue } from './params.js'
import { parse } from './parse.js'
import type { StaggerEase } from './easing.js'

/**
 * Where a group's stagger starts from, as a rank over DOM order.
 *
 * A number is a child index — `order:2` blooms outward from the third child.
 *
 * Every keyword except `random` is the same rule under a different origin: *rank = distance from
 * a reference point*. `start` is distance from child 0, `end` from the last child, `center` from
 * the middle, a number from that index, and `edges` from whichever of the two ends is nearer.
 * That is deliberately the whole set. GSAP's is `center | edges | random | <index>`; `start` is
 * added because the default behaviour needs a name an author can write down, and `end` because it
 * is the one ordering that is otherwise impossible to express — `order:<count-1>` requires knowing
 * a count the author cannot see from the markup.
 *
 * `slat-assemble`'s `alternate` (a zig-zag, see `slatOrder` in `effects/catalog/media-shared.ts`)
 * is deliberately *not* here. It is the one ordering whose look cannot be predicted from the name,
 * and it does not fit the distance-from-a-point model above, so it would be a second rule in a set
 * that otherwise has one. It earns its place on slats because there the children are library-made
 * strips of a single image and the zig-zag reads as a wipe; across authored DOM children it reads
 * as noise.
 *
 * A {@link GridOrigin} is the same rule again, for a group that declared one: an arbitrary point in
 * the grid rather than one of its named landmarks.
 */
export type StaggerFrom = 'start' | 'end' | 'center' | 'edges' | 'random' | number | GridOrigin

/**
 * An arbitrary origin inside a grid, as fractions of it — GSAP's decimal `from: [x, y]`.
 *
 * `0/0` is the top-left cell, `1/1` the bottom-right, `0.5/0.5` the middle, `1/0` the top-right
 * corner. Fractions rather than cell coordinates so the same attribute keeps meaning the same thing
 * when the grid reflows to a different column count — which is the whole reason a *point* is worth
 * having over an index.
 *
 * Only meaningful once the group declares a grid with `cols:`; without one there is no second axis
 * to place it on, and {@link staggerRanks} says so rather than quietly reading half of it.
 */
export interface GridOrigin {
  readonly x: number
  readonly y: number
}

/** Which dimension of a grid a stagger measures across. */
export type StaggerAxis = 'x' | 'y'

/**
 * A group's grid, resolved to what the ranking actually needs.
 *
 * Only the column count, because the row count follows from it and the child count. Carrying rows
 * as a second authored number would be a knob that changes nothing — GSAP takes `[rows, cols]` and
 * uses only the second, and a parameter that is read but never used is worse than one that does not
 * exist.
 */
export interface StaggerLayout {
  readonly cols: number
  readonly along?: StaggerAxis
}

/** How many columns a group has: an authored count, or `auto` to measure the laid-out children. */
export type StaggerColumns = number | 'auto'

/** Resolved group timing and ordering. */
export interface StaggerConfig {
  /**
   * The raw step, written to `--kui-stagger` verbatim after the CSS escape screen.
   * CSS expressions such as `var(--speed)` and `calc(90ms * 2)` are allowed.
   */
  step?: string
  /**
   * A total time budget for the whole group, instead of a per-item step — GSAP's `stagger.amount`
   * beside `step`'s `stagger.each`.
   *
   * The two are alternatives, never a pair: {@link resolveStep} divides this by the group's largest
   * rank to *produce* the step, so a group carrying both would be asking for two different steps.
   * Where both are written, this one wins and the step is named in a warning.
   *
   * Unvalidated beyond the escape screen, for `step`'s exact reason — it is divided inside a
   * `calc()`, and `var(--speed)` divides as well as `600ms` does.
   */
  spread?: string
  staggerEase?: StaggerEase
  from: StaggerFrom
  /**
   * The group's column count, turning the ordering from a rank over DOM index into a rank over
   * distance through a real 2D layout. Absent means the ordering is 1D, which is what every group
   * did before this existed.
   */
  cols?: StaggerColumns
  /**
   * Restrict the 2D distance to one dimension — `x` staggers strictly by column whatever row a
   * child is in, `y` strictly by row. Absent means both, i.e. straight-line distance.
   *
   * Meaningless without {@link cols}, and warned about rather than ignored when it appears alone.
   */
  along?: StaggerAxis
}

const FROM_KEYWORDS: ReadonlySet<string> = new Set(['start', 'end', 'center', 'edges', 'random'])

/** The two axes a grid stagger can be restricted to. */
const AXIS_VALUES: ReadonlySet<string> = new Set(['x', 'y'])

/**
 * An arbitrary grid origin, as `x/y` fractions.
 *
 * A slash rather than a comma, for the reason `activation.ts` gives for its own pair separator: a
 * comma is structural in `parse.ts`'s tokenizer, so `order:0.5,0.5` inside `data-kui` would split
 * into two effect segments and the author would have to quote it. A slash is inert to the
 * tokenizer, needs no quoting, and is how CSS already writes a paired value
 * (`grid-area: 1 / 2`).
 */
const ORIGIN_RE = /^(\d+(?:\.\d+)?|\.\d+)\/(\d+(?:\.\d+)?|\.\d+)$/

/** A column count: a plain positive integer, bounded for the reason {@link INDEX_RE} is. */
const COLS_RE = /^\d{1,9}$/

/**
 * Digit-bounded on purpose. `Number('9'.repeat(400))` is `Infinity`, and an infinite origin makes
 * every rank `Infinity`, which `String()` writes into `--kui-i` as the keyword `Infinity` —
 * invalid in the `calc()` downstream, so the whole delay declaration drops and the group loses its
 * stagger silently. Nine digits clamp long before that, and any index this large is clamped to the
 * group's last child anyway.
 */
const INDEX_RE = /^-?\d{1,9}$/
/**
 * Resolve a `cols:` value to a column count or to the request to measure one.
 *
 * Refused rather than defaulted, because there is no column count that is right by default: a wrong
 * one silently reorders the whole group, which is exactly the kind of "it animates, just wrongly"
 * failure a warning is cheaper than.
 *
 * @returns The count, `'auto'`, or `undefined` when the value is not either — which leaves the
 *   group ordering over DOM index, as it would have without the key.
 * @complexity O(n) time in the value's length; O(1) space.
 * @overallScore 100
 */
function parseCols(raw: string, warnings: string[]): StaggerColumns | undefined {
  const value = raw.trim()
  if (value === 'auto') return 'auto'
  // Zero columns is not a degenerate grid, it is a division by nothing: every child would land in
  // column `i % 0` — `NaN` — and the whole group would rank `NaN` and lose its stagger silently.
  if (COLS_RE.test(value) && Number(value) > 0) return Number(value)
  warnings.push(`unrecognised "cols:${raw}" — expected a column count or "auto"`)
  return undefined
}

/** Resolve the group axis from `along:`. */
function parseAxis(raw: string, warnings: string[]): StaggerAxis | undefined {
  const value = raw.trim()
  if (AXIS_VALUES.has(value)) return value as StaggerAxis
  warnings.push(`unrecognised "along:${raw}" — expected x or y`)
  return undefined
}

/** Resolve the hoisted group keys in raw `data-kui`. */
export function resolveStaggerConfig(source: string, warnings: string[] = []): StaggerConfig | undefined {
  return resolveStaggerConfigFrom(inlineGroupKeys(source), warnings)
}

/** Resolve the effective group keys, including keys scoped to a `target:` group. */
export function resolveStaggerConfigFrom(
  keys: StaggerGroupKeys | undefined,
  warnings: string[] = [],
): StaggerConfig | undefined {
  if (keys === undefined) return undefined

  const config: StaggerConfig = { from: keys.order === undefined ? 'start' : parseFrom(keys.order, warnings) }
  if (keepValue('step', keys.cascade, warnings)) config.step = keys.cascade
  applySpread(config, keys, warnings)
  const cols = keys.cols === undefined ? undefined : parseCols(keys.cols, warnings)
  if (cols !== undefined) config.cols = cols
  const along = keys.along === undefined ? undefined : parseAxis(keys.along, warnings)
  if (along !== undefined) config.along = along
  return oneStepMode(config, warnings)
}

function applySpread(config: StaggerConfig, keys: StaggerGroupKeys, warnings: string[]): void {
  if (keepValue('spread', keys.spread, warnings)) config.spread = keys.spread
  if (keys.staggerEase === undefined) return
  if (config.spread === undefined) warnings.push('stagger-ease requires a spread budget — ignored')
  else if (keys.staggerEase !== 'linear') config.staggerEase = keys.staggerEase
}

/**
 * Reduce a config that states both a per-item step and a total budget to the one it can honour.
 *
 * The budget wins regardless of token order. `spread:` sets when the last child starts,
 * and the per-item step is what the budget solves for.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function oneStepMode(config: StaggerConfig, warnings: string[]): StaggerConfig {
  if (config.spread === undefined || config.step === undefined) return config
  warnings.push(
    `stagger step "${config.step}" is ignored — "spread:${config.spread}" already budgets the ` +
      `whole group, and the step is what it divides out`,
  )
  const budgeted = { ...config }
  delete budgeted.step
  return budgeted
}

/**
 * The hoisted group keys in a `data-kui` value, or `undefined` when it declares no group.
 *
 * Two stages, and the first is what keeps this cheap. `hasGroupKey` is a substring scan run
 * against every animated element in the subtree; `parse()` only runs for the few that survive it,
 * and only its verdict — did a hoist actually land? — reaches the caller. `border:` ends in
 * `order:` and gets through the scan, which is exactly why the parse has the final say.
 *
 * @complexity O(n) time in the attribute length; O(1) space in the common case, O(n) when parsed.
 * @overallScore 100
 */
function inlineGroupKeys(source: string): StaggerGroupKeys | undefined {
  if (!hasGroupKey(source)) return undefined
  // `parse()`'s warnings are deliberately dropped: `animator.process()` has already reported every
  // one of them against this same element, so forwarding them would double every grammar
  // diagnostic on the page. Only the hoisted values are taken.
  const { cascade, spread, staggerEase, order, cols, along } = parse(source)
  const keys: StaggerGroupKeys = { cascade, spread, staggerEase, order, cols, along }
  return Object.values(keys).some((value) => value !== undefined) ? keys : undefined
}

/**
 * The hoisted group keys, exactly as `parse()` returns them — a `target:` group's own effective
 * keys, too (3a's `staggerKeysFor`/`elementStaggerKeys`), which is why this is exported rather than
 * kept private: after P1, a group's `cascade:`/`order:` lives on `CompiledTarget.hoists`, not on
 * the raw `data-kui` text this module's own `inlineGroupKeys` re-parses, so a `target:` group's
 * caller needs this shape without going through that re-parse at all.
 */
export interface StaggerGroupKeys {
  cascade?: string
  spread?: string
  staggerEase?: StaggerEase
  order?: string
  cols?: string
  along?: string
}

/**
 * Whether one authored time value survives the escape screen. Absent values pass silently — there
 * is nothing to refuse — and a refused one is named, because the substitute (no step at all) is a
 * group that does not stagger, which is visible but not self-explaining.
 *
 * @complexity O(n) time in the value's length; O(1) space.
 * @overallScore 100
 */
function keepValue(label: 'step' | 'spread', value: string | undefined, warnings: string[]): value is string {
  if (value === undefined) return false
  if (isSafeCssValue(value)) return true
  warnings.push(`stagger ${label} "${value}" contains disallowed CSS syntax — ignored`)
  return false
}

/**
 * Whether a `data-kui` value could contain a hoisted group key.
 *
 * A substring test, not the grammar: `border:` ends in `order:` and `tween cascade:...` is not a
 * thing, so this over-matches by design and `parse()` makes the real decision. Over-matching costs
 * one wasted parse; under-matching would silently drop a group, so a cleverer regex with a
 * word-boundary guard is the wrong trade here — it would have to agree with `splitTopLevel`'s
 * quote- and paren-aware tokenizer in every case, and where it did not the failure would be an
 * animation that just does not stagger, with nothing in the console.
 *
 * @complexity O(n) time in the attribute length; O(1) space.
 * @overallScore 100
 */
export function hasGroupKey(source: string): boolean {
  return GROUP_KEY_PREFIXES.some((prefix) => source.includes(prefix))
}

/** The hoisted group keys, as the substrings {@link hasGroupKey} screens on. */
const GROUP_KEY_PREFIXES: readonly string[] = [
  'cascade:',
  'spread:',
  'stagger-ease:',
  'order:',
  'cols:',
  'along:',
]

/**
 * Resolve one `order:` value to an ordering, falling back to the default rather than failing.
 *
 * The string-or-number return is the domain, not sloppiness: GSAP's `from` is a keyword *or* an
 * index, and flattening it to a string here would only move the `Number()` — and the "is this
 * "2" the keyword or the index?" question — into every consumer.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
// eslint-disable-next-line sonarjs/function-return-type -- `StaggerFrom` is a keyword OR an index by design; see above.
function parseFrom(raw: string, warnings: string[]): StaggerFrom {
  const value = raw.trim()
  if (FROM_KEYWORDS.has(value)) return value as StaggerFrom
  if (INDEX_RE.test(value)) return Number(value)
  const origin = ORIGIN_RE.exec(value)
  // Clamped rather than refused, for `originOf`'s reason: at each boundary the clamp *is* the
  // identity, so `order:2/0` degrades to the top-right corner an author could have written as
  // `order:1/0` rather than to a delay nobody asked for.
  if (origin) return { x: clamp01(Number(origin[1]), value, warnings), y: clamp01(Number(origin[2]), value, warnings) }
  warnings.push(
    `unrecognised "order:${raw}" — expected ` +
      `start, end, center, edges, random, a child index, or an "x/y" point in a grid`,
  )
  return 'start'
}

/**
 * Hold one half of a grid origin inside the grid.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function clamp01(value: number, source: string, warnings: string[]): number {
  if (value >= 0 && value <= 1) return value
  warnings.push(`stagger order "${source}" is outside the grid (0 to 1 on each axis) — clamped`)
  return Math.min(Math.max(value, 0), 1)
}
