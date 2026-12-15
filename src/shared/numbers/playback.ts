/**
 * Counter tweens as pure math: the easing curves, the interpolation, the timing a tween takes from
 * validated params, the per-tick step, and how a re-formatted number reuses its previous characters.
 *
 * Timestamps are inputs: a tick takes the elapsed milliseconds it has reached. The fixed-step
 * timers, the stagger lookup and every DOM write stay in `effects/catalog/numbers.ts`.
 */

/** Fixed step the host's interval advances a counter by. */
export const COUNT_STEP_MS = 16

/** Duration a tween collapses to under reduced motion: effectively instant, but still a real final tick. */
export const REDUCED_MOTION_DURATION_MS = 1

/**
 * Ease a linear 0–1 ratio for a count tween. Counters read as mechanical on a linear ramp; cubic
 * ease-out gives the settle a physical "spinning down" character without a spring's overshoot,
 * which would put a currency counter briefly past its final total.
 *
 * @complexity O(1) time and space.
 */
export function easeOutCubic(t: number): number {
  const clamped = Math.min(Math.max(t, 0), 1)
  return 1 - (1 - clamped) ** 3
}

/**
 * Interpolate between `from` and `to` at an already-eased ratio.
 *
 * @param t - Eased progress, 0–1. Not clamped here — `easeOutCubic` already clamps its input.
 * @complexity O(1) time and space.
 */
export function tweenValue(t: number, from: number, to: number): number {
  return from + (to - from) * t
}

/**
 * Build a JS evaluator for a CSS `cubic-bezier(x1, y1, x2, y2)` curve.
 *
 * Newton-Raphson converges in a handful of iterations for any well-formed curve; the bisection
 * fallback only matters near a flat tangent (a `back-*` curve's overshoot, for instance), where
 * Newton's derivative division would otherwise overshoot forever. Mirrors the algorithm browsers
 * themselves use for `animation-timing-function: cubic-bezier(...)` (WebKit's `UnitBezier`).
 *
 * @complexity O(1) time per call (bounded iteration count); O(1) space.
 */
function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const sampleX = (t: number): number => ((ax * t + bx) * t + cx) * t
  const sampleY = (t: number): number => ((ay * t + by) * t + cy) * t
  const slopeX = (t: number): number => (3 * ax * t + 2 * bx) * t + cx

  function solveT(x: number): number {
    let t = x
    for (let i = 0; i < 8; i++) {
      const slope = slopeX(t)
      if (Math.abs(slope) < 1e-6) break
      const next = t - (sampleX(t) - x) / slope
      if (Math.abs(sampleX(next) - x) < 1e-6) return next
      t = next
    }
    let lo = 0
    let hi = 1
    t = x
    while (hi - lo > 1e-6) {
      if (sampleX(t) < x) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return t
  }

  return (t: number) => sampleY(solveT(Math.min(Math.max(t, 0), 1)))
}

/**
 * Control points for keyword easings a counter tween can resolve without a CSS engine. The
 * `ease*` values are the CSS spec's own bezier equivalents; the rest mirror the curves
 * `base.css` writes into `--kui-ease-*`, so a JS-tweened counter given `back-out` settles along
 * the exact same curve a CSS-rendered effect given `back-out` would.
 */
const EASING_KEYWORDS: Record<string, [number, number, number, number]> = {
  ease: [0.25, 0.1, 0.25, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
  'expo-in': [0.7, 0, 0.84, 0],
  'expo-out': [0.16, 1, 0.3, 1],
  'expo-in-out': [0.87, 0, 0.13, 1],
  'back-in': [0.36, 0, 0.66, -0.56],
  'back-out': [0.34, 1.56, 0.64, 1],
  'back-in-out': [0.68, -0.6, 0.32, 1.6],
  'quart-out': [0.25, 1, 0.5, 1],
  'circ-out': [0, 0.55, 0.45, 1],
}

const CUBIC_BEZIER_FN =
  /^cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)$/i

/**
 * Resolve an author's validated `EffectTiming.easing` to a JS evaluator a tween can call per tick.
 *
 * `easeOutCubic` is both the historical no-easing-authored default and the fallback for a value
 * this cannot map: `steps()`/`linear()` functions, `step-start`/`step-end`, `spring` (a keyframed
 * `linear()` easing, not a bezier), or any keyword outside the table above. Falling back silently
 * would leave an author's explicit easing quietly ignored a second time — the exact bug this
 * function exists to close — so every unmapped-but-authored value warns once instead.
 *
 * @param warn - Diagnostic sink, called once for an easing this cannot map.
 * @complexity O(1) time and space beyond the returned evaluator's own bounded solve.
 */
export function resolveEasing(
  easing: string | undefined,
  warn?: (message: string) => void,
): (t: number) => number {
  if (easing === undefined) return easeOutCubic
  if (easing === 'linear') return (t) => Math.min(Math.max(t, 0), 1)
  const keyword = EASING_KEYWORDS[easing]
  if (keyword) return cubicBezier(...keyword)
  const fn = CUBIC_BEZIER_FN.exec(easing)
  if (fn) return cubicBezier(Number(fn[1]), Number(fn[2]), Number(fn[3]), Number(fn[4]))
  warn?.(`easing "${easing}" has no JS equivalent for a JS-driven tween — using the default ease-out`)
  return easeOutCubic
}

/** Timing a tween runs on, before the host adds the staged cascade offset. */
export interface TweenTiming {
  durationMs: number
  delayMs: number
}

/**
 * Resolve a tween's duration and delay from the author's values. Reduced motion collapses the
 * duration to `REDUCED_MOTION_DURATION_MS`; otherwise a negative duration or delay clamps to 0.
 *
 * @complexity O(1) time and space.
 */
export function tweenTiming(authoredDurationMs: number, authoredDelayMs: number, reducedMotion: boolean): TweenTiming {
  return {
    durationMs: reducedMotion ? REDUCED_MOTION_DURATION_MS : Math.max(0, authoredDurationMs),
    delayMs: Math.max(0, authoredDelayMs),
  }
}

/** One tick of a tween: the elapsed time it reached, the eased value to display, and whether it is the last. */
export interface TweenStep {
  elapsedMs: number
  value: number
  done: boolean
}

/** What a step needs of a tween: its endpoints, length and easing. */
export interface TweenCurve {
  from: number
  to: number
  durationMs: number
  easing: (t: number) => number
}

/**
 * Advance a tween by one `COUNT_STEP_MS` from `elapsedMs`. A zero-length tween is complete at once.
 *
 * @complexity O(1) time and space.
 */
export function tweenStep(elapsedMs: number, curve: TweenCurve): TweenStep {
  const next = elapsedMs + COUNT_STEP_MS
  const ratio = curve.durationMs <= 0 ? 1 : Math.min(next / curve.durationMs, 1)
  return { elapsedMs: next, value: tweenValue(curve.easing(ratio), curve.from, curve.to), done: ratio >= 1 }
}

/** One character of a re-formatted number: the previous token it can reuse, if any. */
export interface TokenMatch<T> {
  char: string
  survivor: T | undefined
}

/**
 * Match the characters of `value` to previous tokens, from the right, so repeated digits and
 * separators keep their identity. Each previous token is reused at most once; unmatched
 * characters come back with no survivor and the host creates their nodes.
 *
 * @param value - The next formatted text.
 * @param previous - Tokens currently on screen, in order.
 * @param charOf - The character a previous token shows.
 * @complexity O(n + m) time and space in new and previous lengths.
 */
export function reconcileTokens<T>(value: string, previous: readonly T[], charOf: (token: T) => string): TokenMatch<T>[] {
  const pool = new Map<string, T[]>()
  for (const token of previous) {
    const char = charOf(token)
    const list = pool.get(char)
    if (list) list.push(token)
    else pool.set(char, [token])
  }
  return Array.from(value).reverse().map((char) => ({ char, survivor: pool.get(char)?.pop() })).reverse()
}
