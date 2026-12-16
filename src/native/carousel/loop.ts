import { loopCovers, recycleShift, rowGeometry, rowPositionAt, rowTarget } from '../../shared/carousel/loop.js'
import { snapTo, wrapPlace } from '../../shared/carousel/place.js'

export const LOOP_GAP = 10

export function measureLoop(widths: readonly number[], viewport: number, direction: 1 | -1) {
  if (!viewport || !widths.length || widths.some((width) => !width)) return
  let offset = 0
  const lefts = widths.map((width) => {
    const left = offset
    offset += width + LOOP_GAP
    return left
  })
  const row = rowGeometry(lefts, widths, 1, () => LOOP_GAP)
  const looping = loopCovers(row.cycleLength, row.widest, row.stride, viewport)
  return { row, widths, viewport, direction, looping }
}

export type LoopLayout = NonNullable<ReturnType<typeof measureLoop>>

export interface LoopPassage {
  layout: LoopLayout
  start: number
  end: number
}

interface LoopMove {
  from: number
  to: number
  adjacent: boolean
  previous: LoopPassage | undefined
  pickup: number | undefined
  progress: number
}

export function loopPassage(layout: LoopLayout, { from, to, adjacent, previous, pickup, progress }: LoopMove): LoopPassage {
  const { row, looping } = layout
  const old = previous?.layout === layout ? previous : undefined
  const start = pickup ?? (old ? sampleLoop(old, progress) : row.centres[from]!)
  // Button and flick advances keep their direction even when interrupted mid-flight.
  const reference = adjacent ? rowTarget(from, row, old?.end ?? start, false) : start
  return { layout, start, end: looping ? rowTarget(to, row, reference, false) : row.centres[to]! }
}

export function loopPixel({ row, looping }: LoopLayout, pixel: number): number {
  'worklet'
  return looping ? pixel : Math.min(row.centres[row.centres.length - 1]!, Math.max(row.centres[0]!, pixel))
}

export function sampleLoop(passage: LoopPassage, progress: number): number {
  'worklet'
  return loopPixel(passage.layout, passage.start + (passage.end - passage.start) * progress)
}

export function loopTranslation({ row, widths, viewport, direction, looping }: LoopLayout, at: number, shown: number): number {
  'worklet'
  // Each key has one view. Coverage keeps its half-cycle recycle point offscreen.
  const shift = recycleShift({ centre: row.centres[at]!, cycle: row.cycleLength, nextPixel: shown, shown,
    reach: (viewport + widths[at]!) / 2, looping, instant: false, previous: undefined })!
  return direction * (viewport / 2 - shown + shift)
}

export function loopDragIndex(layout: LoopLayout, index: number, shown: number): number {
  const { row, looping } = layout
  const centre = looping ? rowTarget(index, row, shown, false) : row.centres[index]!
  return wrapPlace(snapTo(rowPositionAt(index, centre - shown, 1, row)), row.centres.length)
}
