import { CARD_TOGGLE_DESCRIPTOR, selectCube } from '../../shared/geometry/three-d/scenes.js'
import { FLIP_DESCRIPTOR } from '../../shared/motion/rotation.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { paramText, quantity } from '../compile/styles.js'
import type { Quantity } from '../compile/styles.js'
import { prepareCube } from './cube.js'

export interface FlipCardTrack {
  perspective: number
  trigger: string
}

export interface TurnTrack {
  perspective: number
  axis: 'rotateX' | 'rotateY'
  from: number
  to: number
  origin?: string
}

const PIVOTS: Readonly<Record<string, string>> = {
  'book-page-turn': 'left center',
  'fold-panel': 'center top',
}
const SINGLE_CARDS = new Set(['card-flip-x', 'card-flip-y'])
const SPATIAL = new Set(['flip-card', 'cube-rotate', ...SINGLE_CARDS, ...Object.keys(PIVOTS)])

function refuse(name: string, message: string) {
  return { renderer: null, style: { channels: [] }, channels: [], problems: [`"${name}": ${message}`] }
}

/** Native transforms use single-precision numbers on Android. */
function nativePerspective(text: string) {
  const perspective = quantity(text, 'length')
  if ('why' in perspective || perspective.value.unit !== 'px') return
  const { value } = perspective.value
  const native = Math.fround(value)
  if (native > 0 && Number.isFinite(native)) return value
}

/** Read the catalog's one-stop perspective/rotation tracks. The other end is at rest. */
function prepareTurn(effect: ResolvedEffect, perspective: number, { singleCard, origin, tumble }: {
  singleCard: boolean; origin: string | undefined; tumble: boolean | undefined
}) {
  const stop = effect.tracks[0]!.stops[0]!
  const rotation = stop.declarations[0]!.values[1] as {
    fn: TurnTrack['axis']; arg: { param: string; fallback?: string }
  }
  // The web's one-surface card aliases default to a full turn.
  const text = singleCard ? effect.spec.params.angle ?? '360deg' : paramText(rotation.arg, effect)!
  // Shared has already validated the parameter and native converts all of its angle units.
  const degrees = tumble ? 0 : (quantity(text, 'angle') as { value: Quantity }).value.value
  if (!Number.isFinite(Math.fround(degrees))) return refuse(effect.spec.name, 'parameter "angle" must be a finite native angle')
  if (tumble !== undefined) return {
    renderer: 'cube' as const, style: { channels: [], cube: prepareCube(perspective, degrees, tumble) },
    channels: [...effect.primitive.channels, 'subtree'], problems: [],
  }
  const entrance = stop.at === 'from'
  const turn: TurnTrack = { perspective, axis: rotation.fn, from: entrance ? degrees : 0, to: entrance ? 0 : degrees, origin }
  return {
    renderer: 'style' as const, style: { channels: [], turn },
    channels: origin ? ['skew', 'transform-origin'] : ['skew'], problems: [],
  }
}

export function prepareSpatial(effect: ResolvedEffect) {
  const { name } = effect.spec
  const card = name === 'flip-card'
  const singleCard = SINGLE_CARDS.has(name)
  const origin = PIVOTS[name]
  if (!SPATIAL.has(name) && !(effect.primitive.id === FLIP_DESCRIPTOR.id && effect.keyframed)) return
  const selection = selectCube(name, effect.params.parts ?? '', effect.params.tumble ?? '')
  const perspective = nativePerspective(effect.params.perspective!)
  if (perspective === undefined) {
    const result = refuse(name, 'parameter "perspective" must be a finite native length greater than 0px')
    return { ...result, problems: [...selection.warnings, ...result.problems] }
  }
  if (!card) {
    const result = prepareTurn(effect, perspective, { singleCard, origin, tumble: selection.cube ? selection.tumble : undefined })
    return { ...result, problems: [...selection.warnings, ...result.problems] }
  }
  return {
    renderer: 'flip-card' as const, style: { channels: [], flipCard: { perspective, trigger: effect.params.trigger! } },
    channels: [...CARD_TOGGLE_DESCRIPTOR.channels], problems: [],
  }
}

export function turnTransform(perspective: number, axis: TurnTrack['axis'], degrees: number) {
  'worklet'
  const angle = `${degrees}deg` as const
  return [{ perspective }, axis === 'rotateX' ? { rotateX: angle } : { rotateY: angle }]
}

/** Edge-on faces cannot receive input, including on a seek directly to the crossover. */
export function isBack(angle: number): boolean | null {
  'worklet'
  const turn = Math.abs(angle % 360)
  if (turn === 90 || turn === 270) return null
  return turn > 90 && turn < 270
}
