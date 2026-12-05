import type { RangeEdge } from './ranges.js'

/** Offset of a named view range edge from where the subject first enters the scrollport. */
export function viewRangeOffset(edge: RangeEdge, viewport: number, subject: number): number {
  'worklet'
  const near = Math.min(viewport, subject)
  const far = Math.max(viewport, subject)
  const cover = viewport + subject
  const ranges = {
    cover: [0, cover], contain: [near, far], entry: [0, near], exit: [far, cover],
    'entry-crossing': [0, subject], 'exit-crossing': [viewport, cover],
  } as const
  const [start, end] = ranges[edge.name ?? 'cover']
  return start + (end - start) * edge.percent / 100
}
