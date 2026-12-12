import { RING_OWN_PARAMETERS } from '../geometry/three-d/ring.js'
import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
import { distanceParam } from '../scroll/parameters.js'
import { SCOPE_PARAM } from '../target.js'
import { AUTOPLAY_PARAM, HOVER_PARAM, TRIGGER_DELAY_PARAM } from '../timing/parameters.js'
import { PAUSE_PARAMETER } from '../transitions/pause.js'
import { attributeChannel, CHANNEL, SUBTREE_CHANNEL } from '../types.js'
import type { ParameterSchema } from '../types.js'
import { DECK_CONTROLS_PARAM, DECK_LIGHTBOX_PARAM, GLIDE_ATTR } from './parameters.js'

export const DRAGGING_ATTR = 'data-kui-ring-dragging'

export const WRAP_ATTR = 'data-kui-ring-wrap'

export const DEFAULT_DECK_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

export const SPATIAL_DECK_CHANNELS: readonly string[] = [
  SUBTREE_CHANNEL,
  attributeChannel('data-kui-step'),
  attributeChannel(DRAGGING_ATTR),
  attributeChannel('tabindex'),
  attributeChannel(GLIDE_ATTR),
]

export const DECK_PARAMETERS: ParameterSchema = {
  ...distanceParam,
  'start-offset': { type: 'number', default: '0', finite: true, cssProperty: '--kui-start-offset' },
  speed: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-speed' },
  duration: { type: 'time', default: '620ms', cssProperty: '--kui-duration' },
  ...TRIGGER_DELAY_PARAM,
  ease: { type: 'easing', default: DEFAULT_DECK_EASE, cssProperty: '--kui-ease' },
  /** Whether a pointer can move the deck by hand. */
  grab: { type: 'keyword', default: 'true', cssProperty: '--kui-grab', keywords: ['true', 'false'] },
  /*
   * How far the pointer travels, in pixels, to move the deck one place.
   *
   * A pixels-per-step mapping rather than pixels-per-degree, because a step is the unit everything
   * else here is in — the index, the offset, the snap — and a degree is not: the same drag would
   * move a six-item ring one place and a sixty-item ring ten, purely because the spacing changed.
   */
  travel: { type: 'number', default: '220', cssProperty: '--kui-travel', finite: true, minimum: 1 },
  /** Which elements are the slides. Unset means this element's own children. */
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
  /** Optional controls, resolved exactly as `step-progress` resolves its own. */
  controls: DECK_CONTROLS_PARAM,
  next: { type: 'text', default: '', cssProperty: '--kui-next' },
  prev: { type: 'text', default: '', cssProperty: '--kui-prev' },
  jump: { type: 'text', default: '', cssProperty: '--kui-jump' },
  /** A control that pauses and resumes `spin:`/`autoplay:`. See `PAUSE_PARAM` (`auto-motion.ts`). */
  pause: PAUSE_PARAMETER,
  /** `hover:none`: a resting pointer no longer pauses `spin:`/`autoplay:`. See `HOVER_PARAM`. */
  hover: HOVER_PARAM,
  /*
   * Continuous rotation: how long one full cycle of the deck takes. `0s` is off.
   *
   * A period rather than a speed because a period is what a designer can picture ("one turn every
   * forty seconds") and it is a `time`, which the attribute grammar already reads, clamps and
   * documents. A full cycle is every slide passing once — one revolution of a full ring — so adding a
   * card does not change how fast the ring turns. **Negative runs the other way**: `spin:-40s`. A
   * signed value rather than a `direction:` keyword so one row can say everything about its motion
   * in one token, which is what three rows at three speeds on one page want.
   */
  spin: { type: 'time', default: '0s', cssProperty: '--kui-spin' },
  /*
   * Stepped motion: how long the deck rests on each slide. When both are set `spin:` wins, because a
   * deck cannot be both gliding and resting. See `AUTOPLAY_PARAM` (`auto-motion.ts`).
   */
  autoplay: AUTOPLAY_PARAM,
  timer: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-timer' },
  /*
   * `lightbox:true`: a click on a card opens every card of this deck in the shared lightbox gallery,
   * at the card clicked. A drag still only moves the deck — its click is swallowed before it can
   * reach a card (`drag.ts`). The gallery itself lives in the showcase module; see
   * `core/deck-viewer.ts` for how a deck reaches it without importing it.
   */
  lightbox: DECK_LIGHTBOX_PARAM,
  scope: SCOPE_PARAM,
}

const RING_PARAMETERS: ParameterSchema = {
  ...DECK_PARAMETERS,
  ...RING_OWN_PARAMETERS,
  'depth-blur': { type: 'length', default: '0px', cssProperty: '--kui-sphere-depth-blur' },
}

export const SPATIAL_RING_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'spatial-ring',
  // The shared deck channels followed by attributes published by the ring layout.
  channels: [
    CHANNEL.skew,
    'discrete',
    ...SPATIAL_DECK_CHANNELS,
    attributeChannel('data-kui-ring-facing'),
    attributeChannel('data-kui-ring-plane'),
    attributeChannel('data-kui-ring-axis'),
    attributeChannel('data-kui-ring-depth-blur'),
  ],
  parameters: RING_PARAMETERS,
  timelines: ['time', 'scroll'],
  // `load`, not `enter`: a carousel that only wires its arrows once scrolled into view is broken,
  // not lazy — the same distinction `Primitive.defaultActivation` documents.
  activations: ['load', 'enter', 'click', 'manual'],
  defaultActivation: 'load',
  perfClass: 'compositor',
  reducedMotion: 'shorten',
}

export const SPATIAL_ROW_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'spatial-row',
  channels: [
    CHANNEL.skew,
    'discrete',
    ...SPATIAL_DECK_CHANNELS,
    attributeChannel('data-kui-row-static'),
    attributeChannel(WRAP_ATTR),
  ],
  parameters: {
    ...Object.fromEntries(Object.entries(DECK_PARAMETERS).filter(([name]) => name !== 'travel')),
    copies: { type: 'keyword', default: 'none', keywords: ['none', 'auto'], cssProperty: '--kui-copies' },
    release: { type: 'keyword', default: 'snap', keywords: ['snap', 'free'], cssProperty: '--kui-release' },
    shape: { type: 'keyword', default: 'row', keywords: ['row', 'line', 'panels'], cssProperty: '--kui-row-shape' },
    rise: { type: 'length', default: '-36px', cssProperty: '--kui-line-rise' },
    depth: { type: 'length', default: '70px', cssProperty: '--kui-line-depth' },
    yaw: { type: 'angle', default: '-25deg', cssProperty: '--kui-line-yaw' },
    perspective: { type: 'length', default: '1600px', cssProperty: '--kui-perspective' },
    attribute: { type: 'text', default: '', cssProperty: '--kui-row-attribute' },
  },
  timelines: ['time', 'scroll'],
  activations: ['load', 'enter', 'click', 'manual'],
  defaultActivation: 'load',
  perfClass: 'compositor',
  reducedMotion: 'shorten',
}

export const ROW_PRESET_DESCRIPTORS = [
  {
    name: 'carousel-loop',
    primitive: 'spatial-row',
    requiresOwnSubtree: true,
    phase: 'idle',
    cloak: true,
  },
] as const satisfies readonly PresetDescriptor[]

const STACK_PARAMETERS: ParameterSchema = {
  ...DECK_PARAMETERS,
  shape: { type: 'keyword', default: 'depth', keywords: ['depth', 'fan'], cssProperty: '--kui-stack-shape' },
  copies: { type: 'number', default: '1', cssProperty: '--kui-copies', integer: true, finite: true, minimum: 1 },
  travel: { ...DECK_PARAMETERS.travel!, type: 'number|keyword', keywords: ['auto'] },
  pile: { type: 'keyword', default: '', keywords: ['flat'], cssProperty: '--kui-stack-pile' },
  /*
   * How far each card behind the front one steps sideways. Positive is to the right, negative to
   * the left. A length rather than a percentage because the host reserves `depth × shift` of room
   * on that side (cards moved by a transform take no layout space) and a padding percentage would
   * resolve against a different box than a translate percentage does.
   */
  shift: { type: 'length', default: '48px', cssProperty: '--kui-stack-shift' },
  /** How far each card behind steps upward. Negative recedes downward instead. */
  rise: { type: 'length', default: '36px', cssProperty: '--kui-stack-rise' },
  /** Scale lost per place behind the front: `0.08` makes the third card back 76% size. */
  shrink: { type: 'number', default: '0.08', cssProperty: '--kui-stack-shrink', finite: true, minimum: 0, maximum: 0.3 },
  /** Blur added per place behind the front. The front card is always sharp. */
  blur: { type: 'length', default: '2px', cssProperty: '--kui-stack-blur' },
  /** Opacity lost per place behind the front. */
  fade: { type: 'number', default: '0.2', cssProperty: '--kui-stack-fade', finite: true, minimum: 0, maximum: 1 },
  /*
   * How many cards show behind the front one. The rest wait, hidden, at the back — `visibility`,
   * not only `opacity`, so a card nobody can see is also not a tab stop or a click target.
   */
  depth: { type: 'number', default: '3', cssProperty: '--kui-stack-depth', integer: true, minimum: 1, maximum: 8 },
  leave: { type: 'keyword', default: 'depth', keywords: ['depth', 'swipe'], cssProperty: '--kui-stack-leave' },
  'leave-x': { type: 'length', default: '300px', cssProperty: '--kui-stack-leave-x' },
  'leave-rotate': { type: 'angle', default: '15deg', cssProperty: '--kui-stack-leave-rotate' },
  /*
   * Opacity lost over the one place a card leaves by. It defaults to fully gone, because `visibility`
   * only hides a card when the step's whole duration is over. At `0` the card waits at the end of its
   * throw until then, still opaque, and blinks out.
   */
  'leave-fade': { type: 'number', default: '1', cssProperty: '--kui-stack-leave-fade', finite: true, minimum: 0, maximum: 2 },
  'rest-rotate': { type: 'angle', default: '0deg', cssProperty: '--kui-stack-rest-rotate' },
}

export const SPATIAL_STACK_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'spatial-stack',
  // What `deck.ts` writes on the host: the cards (the subtree), the step index, the drag.
  channels: [CHANNEL.skew, 'discrete', CHANNEL.opacity, CHANNEL.filter, ...SPATIAL_DECK_CHANNELS],
  parameters: STACK_PARAMETERS,
  timelines: ['time', 'scroll'],
  activations: ['load', 'enter', 'click', 'manual'],
  defaultActivation: 'load',
  perfClass: 'compositor',
  reducedMotion: 'shorten',
}

export const STACK_PRESET_DESCRIPTORS = [
  {
    name: 'carousel-stack',
    primitive: 'spatial-stack',
    requiresOwnSubtree: true,
    phase: 'idle',
    cloak: true,
  },
] as const satisfies readonly PresetDescriptor[]
