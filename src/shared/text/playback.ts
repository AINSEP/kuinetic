import type { ParameterSchema } from '../types.js'
import { CHANNEL, SUBTREE_CHANNEL } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDeclaration, TrackDescriptor, TrackSet, TrackStop } from '../motion/descriptors.js'

/**
 * Typing, scrambling and word cycling as data and pure state: the three JS-tier primitives'
 * schemas and channels, the six presets that play them, the keyframes the scatter erase and the
 * caret blink use, and the transition each tick makes.
 *
 * Randomness and elapsed time are inputs: a frame takes its random source, and a cycling tick
 * takes the rest it has left to wait and the step it waits in. Writing the text, measuring the
 * rest box and running the timers are DOM work and stay in `effects/catalog/text.ts`.
 */

const delayParam = { type: 'time', default: '0ms', cssProperty: '--kui-delay' } as const

/** Parameters of `typewriter`: pacing, the erase style and an optional `|`-separated word list. */
export const typewriterParams: ParameterSchema = {
  rhythm: { type: 'keyword', default: 'fixed', keywords: ['fixed', 'natural'], cssProperty: '--kui-typewriter-rhythm' },
  erase: { type: 'keyword', default: 'delete', keywords: ['delete', 'scatter'], cssProperty: '--kui-typewriter-erase' },
  words: { type: 'text', default: '', cssProperty: '--kui-words' },
  interval: { type: 'time', default: '1500ms', cssProperty: '--kui-interval' },
  step: { type: 'time', default: '55ms', cssProperty: '--kui-step' },
  loop: { type: 'keyword', default: 'false', cssProperty: '--kui-loop', keywords: ['true', 'false'] },
  delay: delayParam,
}

/**
 * Parameters of `scramble-text`. `duration` is deliberately not declared: whether it was authored
 * decides between a whole-effect time and a per-tick `step:`, which a schema default would erase.
 */
export const scrambleParams: ParameterSchema = {
  step: { type: 'time', default: '40ms', cssProperty: '--kui-step' },
  delay: delayParam,
  revealEvery: { type: 'number', default: '2', cssProperty: '--kui-reveal-every', minimum: 1, integer: true },
  charset: { type: 'keyword', default: 'upper', cssProperty: '--kui-charset', keywords: ['upper', 'binary', 'symbols'] },
}

/** Parameters of `word-cycler`; the `swap:scramble` variant reads `from` and `step` too. */
export const wordCyclerParams: ParameterSchema = {
  swap: { type: 'keyword', default: 'fade', keywords: ['fade', 'scramble'], cssProperty: '--kui-word-swap' },
  from: { type: 'keyword', default: 'start', keywords: ['start', 'end', 'center', 'edges'], cssProperty: '--kui-resolve-order' },
  step: { type: 'time', default: '40ms', cssProperty: '--kui-step' },
  words: { type: 'text', default: '', cssProperty: '--kui-words' },
  interval: { type: 'time', default: '2200ms', cssProperty: '--kui-interval' },
  delay: delayParam,
}

/** `content` because each of these rewrites the element's DOM: two of them on one element must conflict. */
export const TYPEWRITER_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'typewriter',
  channels: [CHANNEL.clip, 'content', SUBTREE_CHANNEL],
  parameters: typewriterParams,
  perfClass: 'continuous',
}
export const SCRAMBLE_TEXT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'scramble-text',
  channels: ['content', 'min-width', 'min-height', SUBTREE_CHANNEL],
  parameters: scrambleParams,
  perfClass: 'continuous',
}
/** `opacity` for the swap fade and `discrete` for the host rule's `display: inline-block`. */
export const WORD_CYCLER_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'word-cycler',
  channels: ['content', CHANNEL.opacity, 'discrete', SUBTREE_CHANNEL],
  parameters: wordCyclerParams,
  perfClass: 'continuous',
}

/** The channels a `typewriter erase:scatter` claims in place of the clip: the letters fly off. */
export const TYPEWRITER_SCATTER_CHANNELS: readonly string[] = [CHANNEL.translate, CHANNEL.rotate, CHANNEL.opacity]

/**
 * The six names in catalog order. All cloak: typing starts blank and scrambling starts as noise,
 * and both differ from the static text.
 */
export const PLAYBACK_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'typewriter', primitive: 'typewriter', params: { loop: 'false' }, cloak: true },
  { name: 'typewriter-loop', primitive: 'typewriter', params: { loop: 'true' }, cloak: true },
  { name: 'scramble', primitive: 'scramble-text', params: { charset: 'upper' }, cloak: true },
  { name: 'decode', primitive: 'scramble-text', params: { charset: 'binary' }, cloak: true },
  { name: 'glitch', primitive: 'scramble-text', params: { charset: 'symbols' }, cloak: true },
  { name: 'word-cycler', primitive: 'word-cycler' },
]

/** The word cycler's opacity swap, transcribed from `text.css`: it paces off `interval:`, so this is a literal. */
export const WORD_CYCLER_TRANSITION = { property: 'opacity', duration: '150ms', easing: 'ease-out' } as const

/** How long a word cycler holds a word faded out before swapping it, in milliseconds. */
export const WORD_SWAP_MS = 150

/** How long a scattered erase takes, in milliseconds. */
export const SCATTER_MS = 400

const declare = (property: string, value: string): TrackDeclaration => ({ property, values: [{ literal: value }] })
const stop = (at: TrackStop['at'], ...declarations: TrackDeclaration[]): TrackStop => ({ at, declarations })

/** The custom properties each scattered letter carries, written inline by the host. */
export const SCATTER_PROPERTIES = { x: '--kui-scatter-x', y: '--kui-scatter-y', rotate: '--kui-scatter-rotate' } as const

/** Reads the per-letter properties bare: they are set on every letter, so no fallback applies. */
export const TYPEWRITER_SCATTER_TRACK: TrackDescriptor = {
  id: 'kui-typewriter-scatter',
  stops: [
    stop(
      'to',
      declare('translate', `var(${SCATTER_PROPERTIES.x}) var(${SCATTER_PROPERTIES.y})`),
      declare('rotate', `var(${SCATTER_PROPERTIES.rotate})`),
      declare('opacity', '0'),
    ),
  ],
}
export const CARET_BLINK_TRACK: TrackDescriptor = {
  id: 'kui-caret-blink',
  stops: [stop(50, declare('opacity', '0'))],
}

/** The typewriter's keyframes. The stylesheet selects them by class, so none reads a parameter. */
export const PLAYBACK_TRACK_SETS: readonly TrackSet[] = [
  { primitive: TYPEWRITER_DESCRIPTOR, tracks: [TYPEWRITER_SCATTER_TRACK, CARET_BLINK_TRACK] },
]

/** Where one scattered letter flies to: x and y in `em`, rotation in degrees. */
export interface ScatterOffset {
  readonly x: number
  readonly y: number
  readonly rotate: number
}

/**
 * Deterministic scatter for the `index`th letter: three coprime strides, so neighbours fly apart
 * without a random source and a replay looks the same.
 *
 * @complexity O(1) time and space.
 */
export function scatterOffset(index: number): ScatterOffset {
  return {
    x: (((index * 17) % 11) - 5) * 0.35,
    y: (((index * 7) % 9) - 4) * 0.45,
    rotate: (((index * 29) % 13) - 6) * 9,
  }
}

/** Where a typewriter is: how many graphemes show, and whether it is erasing. */
export interface TypeState {
  index: number
  deleting: boolean
}

export interface TypeStep extends TypeState {
  done: boolean
}

/**
 * Advance a typewriter one tick: typing forward, then, when looping, deleting back to zero before
 * typing again. Pure so the state machine is assertable without any timer or DOM.
 *
 * @param state - Current position and direction.
 * @param total - Grapheme count of the full string.
 * @param loop - Whether to reverse at the end instead of stopping.
 * @returns The next state, plus whether the effect has nothing left to do.
 * @complexity O(1) time and space.
 */
export function nextTypeState(state: TypeState, total: number, loop: boolean): TypeStep {
  if (!state.deleting) {
    const index = state.index + 1
    if (index < total) return { index, deleting: false, done: false }
    return loop ? { index: total, deleting: true, done: false } : { index: total, deleting: false, done: true }
  }
  const index = state.index - 1
  if (index > 0) return { index, deleting: true, done: false }
  return { index: 0, deleting: false, done: false }
}

/**
 * Milliseconds until the next keystroke: deterministic variation within .75 to 3 steps, with a
 * longer pause after punctuation.
 *
 * @param graphemes - The text being typed.
 * @param count - How many graphemes are showing.
 * @param step - The base per-keystroke time.
 * @complexity O(1) time and space.
 */
export function naturalTypeDelay(graphemes: readonly string[], count: number, step: number): number {
  const grapheme = graphemes[count - 1] ?? ''
  if (/[.!?…]/u.test(grapheme)) return Math.max(1, step * 3)
  if (/[,;:]/u.test(grapheme)) return Math.max(1, step * 1.8)
  return Math.max(1, step * (0.75 + ((count * 7) % 5) * 0.12))
}

/** The next index of a cycle over `count` items, wrapping; at least one item is assumed. */
export function nextWordIndex(index: number, count: number): number {
  return (index + 1) % Math.max(1, count)
}

/** A word-list typewriter: the keystroke state, which word it is on and how long it still waits. */
export interface TypewriterState extends TypeState {
  wordIndex: number
  /** Milliseconds left to hold the finished word before erasing it. */
  rest: number
}

/** What the host knows when a typewriter ticks, already resolved to plain numbers. */
export interface TypewriterTickInput {
  /** Grapheme count of each word, or of the element's own text when there is no word list. */
  readonly totals: readonly number[]
  /** Whether an authored `words:` list is cycling; the element's own text has none. */
  readonly hasWords: boolean
  readonly loop: boolean
  readonly stepMs: number
  readonly intervalMs: number
}

export interface TypewriterTick {
  readonly state: TypewriterState
  /** Whether the host should rewrite the text; a tick spent holding the word does not. */
  readonly render: boolean
  readonly done: boolean
}

/**
 * One tick of a typewriter, including the hold between words. While `rest` is above zero the tick
 * only spends one step of it. Otherwise: when a word list is erasing its last letter the next
 * word takes over, the keystroke advances, and a word list that has just finished typing starts
 * its hold.
 *
 * @complexity O(1) time and space.
 */
export function typewriterTick(state: TypewriterState, input: TypewriterTickInput): TypewriterTick {
  if (state.rest > 0) return { state: { ...state, rest: state.rest - input.stepMs }, render: false, done: false }
  const wordIndex =
    state.deleting && state.index === 1 && input.hasWords ? nextWordIndex(state.wordIndex, input.totals.length) : state.wordIndex
  const total = input.totals[wordIndex] ?? 0
  const step = nextTypeState(state, total, input.loop)
  const rest = input.hasWords && step.deleting && step.index === total ? input.intervalMs : 0
  return {
    state: { index: step.index, deleting: step.deleting, wordIndex, rest },
    render: true,
    done: step.done,
  }
}

/** Charsets the scramble family cycles through while a character is still unresolved. */
export const SCRAMBLE_CHARSETS: Record<string, string> = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  binary: '01',
  symbols: '!<>-_\\/[]{}=+*^?#~',
}

/**
 * One frame of a scramble/decode/glitch resolve: graphemes before `resolved` show their real
 * value, the rest a random charset character. Whitespace is never scrambled, so word boundaries
 * stay legible mid-resolve.
 *
 * @param graphemes - The target text, already grapheme-segmented.
 * @param resolved - Count of graphemes (from the start) considered final.
 * @param charset - Characters to draw unresolved positions from.
 * @param random - Source of randomness; `Math.random` unless the host injects one.
 * @param ranks - Optional per-grapheme resolve ranks; omitted keeps left-to-right resolution.
 * @complexity O(n) time and space in grapheme count.
 */
// The optional fifth argument preserves the existing callers without a union API.
// eslint-disable-next-line max-params
export function scrambledFrame(
  graphemes: readonly string[],
  resolved: number,
  charset: string,
  random: () => number = Math.random,
  ranks?: readonly number[],
): string {
  return graphemes
    .map((grapheme, index) => {
      if ((ranks?.[index] ?? index) < resolved || grapheme.trim() === '') return grapheme
      return charset[Math.floor(random() * charset.length)] ?? charset[0] ?? grapheme
    })
    .join('')
}

/** A plain scramble's progress: ticks elapsed and graphemes resolved. */
export interface ScrambleState {
  readonly ticks: number
  readonly resolved: number
}

/**
 * One tick of a scramble: one more grapheme resolves every `revealEvery` ticks.
 *
 * @returns The next state, and whether everything is resolved.
 * @complexity O(1) time and space.
 */
export function scrambleTick(state: ScrambleState, revealEvery: number, total: number): ScrambleState & { readonly done: boolean } {
  const ticks = state.ticks + 1
  const resolved = ticks % revealEvery === 0 ? state.resolved + 1 : state.resolved
  return { ticks, resolved, done: resolved >= total }
}

/** A scrambling word cycler: which word, how far its resolve has come, and which way it is running. */
export interface ScrambleCycleState {
  index: number
  resolved: number
  outgoing: boolean
  /** Milliseconds left to hold the resolved word. */
  rest: number
}

export interface ScrambleCycleTick {
  readonly state: ScrambleCycleState
  /** Whether the host should repaint; a tick spent holding the word does not. */
  readonly render: boolean
  /** Whether this tick moved on to the next word, so the host must re-segment it. */
  readonly wordChanged: boolean
}

/**
 * One tick of a scramble cycle. A held word spends one step of its rest. Otherwise the resolve
 * moves one rank (up while incoming, down while outgoing); an outgoing resolve that runs below
 * zero hands over to the next word, which resolves from zero; and an incoming one that reaches
 * `counts[index]` starts its hold.
 *
 * @param counts - Distinct resolve ranks of each word.
 * @complexity O(1) time and space.
 */
export function scrambleCycleTick(
  state: ScrambleCycleState,
  counts: readonly number[],
  stepMs: number,
  intervalMs: number,
): ScrambleCycleTick {
  if (state.rest > 0) return { state: { ...state, rest: state.rest - stepMs }, render: false, wordChanged: false }
  let { index, resolved, outgoing } = state
  resolved += outgoing ? -1 : 1
  const wordChanged = outgoing && resolved < 0
  if (wordChanged) {
    index = nextWordIndex(index, counts.length)
    resolved = 0
    outgoing = false
  }
  let rest = 0
  if (!outgoing && resolved >= (counts[index] ?? 0)) {
    outgoing = true
    rest = intervalMs
  }
  return { state: { index, resolved, outgoing, rest }, render: true, wordChanged }
}
