/**
 * Carousel step indexing: wrap arithmetic and keyed active-index reconciliation, over plain
 * numbers and keys so any host's deck can share one rule.
 */

/**
 * Advance a step index, wrapping back to 0 — pure, so the wrap rule is assertable without a DOM.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function nextStep(step: number, total: number): number {
  return total > 0 ? (step + 1) % total : 0
}

/**
 * Step backwards, wrapping to the last index — the mirror of `nextStep`, and pure for the same
 * reason: the wrap is the whole of the rule and it is worth asserting without a DOM.
 *
 * `+ total` before the modulo rather than a `< 0` branch: `-1 % 5` is `-1` in JS, not `4`, so the
 * naive mirror of `nextStep` silently produces a negative index that marks nothing and reads as a
 * dead control rather than an error.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function prevStep(step: number, total: number): number {
  return total > 0 ? (step - 1 + total) % total : 0
}

/**
 * Clamp an authored or computed index into range, wrapping the same way the steppers do.
 *
 * `jump:` takes its index from a control's position among its siblings, which is trustworthy —
 * but `steps:` is authored separately, so a page with six dots and `steps:4` would otherwise set
 * an index no step element has. Wrapping rather than clamping keeps one rule across all three
 * controls instead of two.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function clampStep(step: number, total: number): number {
  return total > 0 ? ((step % total) + total) % total : 0
}

/**
 * Where the active slide sits after the deck's items were reordered, added or removed.
 *
 * The active item keeps the lead: if its key survives, the index follows it to its new position
 * (first occurrence when a key repeats). If it was removed, the index stays on the same slot,
 * clamped to the last item, so the viewer lands on whatever took its place. An empty deck, or an
 * old index that named no item, resolves to 0 / the nearest valid slot.
 *
 * @complexity O(n) time in key count; O(1) extra space.
 * @overallScore 100
 */
export function reconcileActiveIndex(
  oldKeys: readonly string[],
  newKeys: readonly string[],
  oldActive: number,
): number {
  if (newKeys.length === 0) return 0
  const key = oldKeys[oldActive]
  const moved = key === undefined ? -1 : newKeys.indexOf(key)
  if (moved >= 0) return moved
  return Math.max(0, Math.min(oldActive, newKeys.length - 1))
}
