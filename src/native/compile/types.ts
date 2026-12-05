import type { EffectPhase, ReducedMotionPolicy } from '../../shared/types.js'
import type { AmbientTrack } from '../ambient.js'
import type { CarouselTrack } from '../carousel/poses.js'
import type { FeedbackTrack } from '../feedback/index.js'
import type { PanOptions } from '../gesture/pan.js'
import type { SwipeOptions } from '../gesture/release.js'
import type { FramingTrack } from '../media/framing.js'
import type { FilterTrack } from '../media/filters.js'
import type { MaskTrack } from '../media/masks.js'
import type { TouchTrack } from '../interaction/touch-paint.js'
import type { InteractionTrack } from '../interaction/tracks.js'
import type { PathTrack } from '../path/travel.js'
import type { CubeTrack } from '../spatial/cube.js'
import type { FlipCardTrack, TurnTrack } from '../spatial/flip.js'
import type { TextPlaybackTrack } from '../text/playback.js'
import type { NumberTrack } from '../text/numbers.js'
import type { SplitTrack } from '../text/split.js'
import type { PinTrack } from '../scroll/pin.js'
import type { NavigationTrack } from '../scroll/navigation.js'
import type { ScrubTrack } from '../scroll/scrub.js'
import type { ProgressTrack, ScrollTimeline } from '../scroll/timeline.js'
import type { SceneTrack } from '../scene-track.js'
import type { SimulationTrack } from '../simulation.js'
import type { PlaybackControlTrack } from '../showcase-widgets/playback-controls.js'
import type { VideoTrack } from '../media/video.js'
import type { ShowcaseTrack } from '../showcase-widgets/widgets.js'
import type { SvgTrack } from '../svg/draw.js'
import type { MeterTrack } from '../svg/meters.js'
import type { PaintTrack } from '../text/paint.js'
import type { MovingTrack } from '../text/moving.js'

/**
 * The compiler's output: plain numbers, strings, arrays and objects only, so a worklet playhead
 * can be handed it as it is (commit 5). `null` stands in for "no end" (`repeat:infinite`).
 */

/** Which ends of a track the descriptor declares. An `omitted` end resolves against the element's own value. */
export interface CompiledTrack {
  id: string
  /** The CSS properties the track writes, in declaration order. */
  properties: string[]
  from: 'declared' | 'omitted'
  to: 'declared' | 'omitted'
}

/** The native style channels a step writes. */
export type StyleChannel = 'opacity' | 'translateX' | 'translateY' | 'translateZ' | 'scale' | 'scaleX' | 'scaleY'
  | 'rotate' | 'rotateX' | 'skewY' | 'perspective' | 'flapScale' | 'color' | 'backgroundColor' | 'borderRadius'

/** One point of a channel: `at` is 0 to 1 along the step. A stop the track omits is absent, so the host's own value fills it. */
export interface StyleStop {
  at: number
  value: number
  /** The value follows the inline direction: the renderer multiplies it by -1 under right-to-left. */
  inline?: true
}

export interface StyleChannelTrack {
  channel: StyleChannel
  unit: 'px' | '%' | 'deg' | '' | 'color'
  /** Sorted by `at`; each end is present only when the descriptor declares it. */
  stops: StyleStop[]
  /** Index of the tween group's easing and interval count. */
  group?: number
}

/** What a step paints on its host: ordered channels and an optional pivot. */
export interface StyleTrack {
  channels: StyleChannelTrack[]
  /** A `transformOrigin` the effect pins (`right-angle` rotation turns about the top-left corner). */
  origin?: string
  path?: PathTrack
  pan?: PanOptions
  swipe?: SwipeOptions
  carousel?: CarouselTrack
  turn?: TurnTrack
  flipCard?: FlipCardTrack
  cube?: CubeTrack
  split?: SplitTrack
  scrollRing?: number
  scrollProgress?: ProgressTrack
  svg?: SvgTrack
  meter?: MeterTrack
  textPlayback?: TextPlaybackTrack
  paint?: PaintTrack
  moving?: MovingTrack
  numbers?: NumberTrack
  pin?: PinTrack
  navigationOpen?: true
  framing?: FramingTrack
  video?: VideoTrack
  playbackControl?: PlaybackControlTrack
  navigation?: NavigationTrack
  scrub?: ScrubTrack
  showcase?: ShowcaseTrack
  mask?: MaskTrack
  filter?: FilterTrack
  ambient?: AmbientTrack
  interaction?: InteractionTrack
  feedback?: FeedbackTrack
  simulation?: SimulationTrack
  scene?: SceneTrack
  touch?: TouchTrack
  tween?: {
    groups: { ease: string; intervals: number }[]
    toggle: boolean
    perspective: number
  }
}

/** Where a step's motion lands. Keyed parts join `host` in a later commit. */
export type CompiledTarget = { kind: 'host' }

export type RendererName = 'style' | 'pan' | 'swipe' | 'hold' | 'carousel' | 'flip-card' | 'cube' | 'split' | 'scroll-ring' | 'scroll-progress' | 'flip' | 'form' | 'svg' | 'audio' | 'text-playback' | 'text-paint' | 'text-moving' | 'numbers' | 'scroll-pin' | 'accordion' | 'expand' | 'indicator' | 'navigation-scroll' | 'scroll-navigation' | 'scroll-scrub' | 'ambient' | 'interaction' | 'feedback' | 'simulation' | 'page' | 'showcase' | 'touch' | 'reveal' | 'scene' | 'playback-control'

export function usesPlayhead(renderer: RendererName | null): boolean {
  return renderer !== 'hold' && renderer !== 'scroll-progress' && renderer !== 'scroll-pin' && renderer !== 'navigation-scroll'
    && renderer !== 'scroll-navigation' && renderer !== 'scroll-scrub' && renderer !== 'playback-control'
}

export type StepSupport = 'supported' | 'unsupported' | 'dropped'

export interface CompiledStep {
  /** Index of the spec in the authored declaration (unknown effects keep their index, absent here). */
  index: number
  effect: string
  primitive: string
  tracks: CompiledTrack[]
  channels: string[]
  phase?: EffectPhase
  /** Schema defaults, then the preset's own overrides, then the authored values. */
  params: Record<string, string>
  startMs: number
  durationMs: number
  /** `null` when the step never ends. */
  endMs: number | null
  ease: string
  /** Play count; `'infinite'` loops forever. */
  repeat: number | 'infinite'
  repeatDelayMs: number
  yoyo: boolean
  /** Set when shared's additive resolution rescued a channel clash. */
  composite?: 'add'
  support: StepSupport
  /** A refused attachment may not reserve time, but retains its sample slot. */
  omitFromSequence?: true
  renderer: RendererName | null
  /** Native renderer refusals, reported by the attached host. */
  bindingProblems: string[]
  /** What the step paints; empty channels for a step that cannot run. */
  style: StyleTrack
  /** Only set on the attached host's copy of the step. */
  target: CompiledTarget | null
}

export interface CompiledDeclaration {
  steps: CompiledStep[]
  scroll?: ScrollTimeline
  /** The first line count has not been delivered by the bound native paragraph. */
  awaitingTextLayout?: true
  /** Whole declaration, in ms; `null` when any supported step loops forever. */
  spanMs: number | null
  /** The element-wide reduced-motion policy: the strictest of the live steps' (a loop counts as `disable`), then `rm:`. */
  reducedMotion: ReducedMotionPolicy
  /** Developer messages for everything the compiler refused, dropped or cannot run natively. */
  diagnostics: string[]
}
