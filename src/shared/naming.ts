// Name arithmetic with no host in it: the custom property a primitive's timing parameter writes to,
// and the "did you mean" suggestion for an unknown effect name.

/** Custom property a primitive's timing parameter writes to. */
export function timingProperty(primitiveId: string, name: string): string {
  return `--kui-${primitiveId}-${name}`
}

/** Levenshtein-lite suggestion for unknown effect names. Dev-mode ergonomics only. */
export function suggest(name: string, candidates: string[]): string | undefined {
  let best: string | undefined
  let bestScore = Infinity
  for (const candidate of candidates) {
    const score = distance(name, candidate)
    if (score < bestScore) {
      bestScore = score
      best = candidate
    }
  }
  return bestScore <= Math.max(2, Math.floor(name.length / 3)) ? best : undefined
}

function distance(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  let prev = Array.from({ length: cols }, (_, i) => i)
  for (let i = 1; i < rows; i++) {
    const curr = [i, ...Array<number>(cols - 1).fill(0)]
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost)
    }
    prev = curr
  }
  return prev[cols - 1]!
}
