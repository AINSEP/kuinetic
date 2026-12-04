/**
 * Fitting an SVG path into a measured box, as pure arithmetic.
 *
 * A host measures (the web reads layout offsets and client sizes; a native host reads its own
 * layout) and hands the numbers in. Nothing here touches a node, so the same fit runs anywhere.
 * `transformPath` rewrites a `d` string token by token rather than through the morph parser, so
 * arcs, smooth curves and quadratics survive with their flags and rotations as authored.
 */

const COUNTS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 }
const NUMBER = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)/
const EXPONENT = /(?:e[+-]?\d+)?/
const TOKEN = new RegExp(`[a-df-z]|${NUMBER.source}${EXPONENT.source}`, 'gi')

function xCoordinate(command: string, slot: number): boolean {
  if (command === 'V') return false
  if (command === 'H') return true
  if (command === 'A') return slot === 5
  return slot % 2 === 0
}

function translated(command: string, index: number, firstMove: boolean): boolean {
  const upper = command.toUpperCase()
  if (upper === 'A' && (index - 1) % 7 < 2) return false
  return command === upper || (command === 'm' && firstMove && index <= 2)
}

function arcFlag(command: string, slot: number): boolean {
  return command === 'A' && slot >= 2 && slot <= 4
}

/** Uniform scaling preserves smooth controls and arc rotations/flags as authored. */
export function transformPath(path: string, scale: number, dx: number, dy: number): string {
  let command = 'M'
  let index = 0
  let firstMove = true
  const transformToken = (token: string): string => {
    if (/^[a-z]$/i.test(token)) {
      command = token
      index = 0
      return token
    }
    const upper = command.toUpperCase()
    const slot = index++ % COUNTS[upper]!
    if (arcFlag(upper, slot)) {
      if (slot > 2 && token.length > 1) return `${token[0]} ${transformToken(token.slice(1))}`
      return token
    }
    const shift = xCoordinate(upper, slot) ? dx : dy
    const value = Number(token) * scale + (translated(command, index, firstMove) ? shift : 0)
    if (upper === 'M' && index === 2) firstMove = false
    return ` ${Number(value.toFixed(5))} `
  }
  return path.replace(TOKEN, transformToken)
}

/** `[x, y, width, height]` of the source drawing. */
export type Bounds = [number, number, number, number]

/** Parse a `viewbox` value: four finite numbers with a positive width and height, else undefined. */
export function parseViewBox(value: string): Bounds | undefined {
  const values = value.trim().split(/[\s,]+/).map(Number)
  if (values.length === 4 && values.every(Number.isFinite) && values[2]! > 0 && values[3]! > 0) return values as Bounds
  return undefined
}

/** The fraction of the traveller's own box that rides the path, per `anchor:` keyword. */
export const ANCHORS: Record<string, [number, number]> = {
  '0 0': [0, 0], 'top left': [0, 0], 'top right': [1, 0],
  'bottom left': [0, 1], 'bottom right': [1, 1],
  top: [0.5, 0], bottom: [0.5, 1], left: [0, 0.5], right: [1, 0.5],
  center: [0.5, 0.5], auto: [0.5, 0.5],
}

/** What a host measured: all in the same unit (px), none read from an animated transform. */
export interface FitSpace {
  /** The containing element's client size. */
  parentWidth: number
  parentHeight: number
  /** The traveller's own layout size. */
  nodeWidth: number
  nodeHeight: number
  /**
   * The traveller's unanimated layout origin relative to the containing element's. Measuring from
   * the transformed position would feed the animation back into its own fit.
   */
  offsetX: number
  offsetY: number
  /** The anchor fractions from {@link ANCHORS}. */
  anchor: readonly [number, number]
}

/**
 * Scale and centre `path` (drawn inside `box`) into the free room around the traveller, so that
 * path offsets stay relative to where layout already put it.
 */
export function fitPath(path: string, box: Bounds, space: FitSpace): string {
  const [vx, vy, vw, vh] = box
  const width = Math.max(0, space.parentWidth - space.nodeWidth)
  const height = Math.max(0, space.parentHeight - space.nodeHeight)
  const scale = Math.min(width / vw, height / vh)
  const dx = (width - vw * scale) / 2 - vx * scale - space.offsetX + space.nodeWidth * space.anchor[0]
  const dy = (height - vh * scale) / 2 - vy * scale - space.offsetY + space.nodeHeight * space.anchor[1]
  return transformPath(path, scale, dx, dy)
}
