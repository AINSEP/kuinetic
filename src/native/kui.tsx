import { forwardRef, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef, ForwardRefExoticComponent, PropsWithoutRef, ReactElement, ReactNode, RefAttributes, RefObject } from 'react'
import { Pressable, unstable_TextAncestorContext, View } from 'react-native'
import type { FlatList, PressableProps, ScrollView, StyleProp, Text, ViewProps, ViewStyle } from 'react-native'
import Animated, { useSharedValue } from 'react-native-reanimated'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
// RNGH uses this context for both its standalone root and the root mounted by Kui.Provider.
import GestureHandlerRootViewContext from 'react-native-gesture-handler/src/GestureHandlerRootViewContext'
import { normalizeFx } from '../shared/fx.js'
import { AudioScope } from './audio.js'
import { KuiDelayContext, markHost } from './cascade.js'
import { ambientContent, hasAmbientMotion } from './ambient.js'
import { Carousel } from './carousel/Carousel.js'
import type { CarouselProps } from './carousel/Carousel.js'
import { cadencePeriod, useCadence } from './cadence.js'
import { observedActivation, startsOnMount, useDirector } from './activation.js'
import type { Director, Edge } from './activation.js'
import { prepareDeclaration } from './compile/index.js'
import type { CompiledDeclaration } from './compile/index.js'
import { KuiCompiledContext, KuiContext, KuiDeclarationContext, KuiPlayheadContext, KuiStageReplay, useWarnings } from './context.js'
import type { KuiDeclaration } from './context.js'
import { useDevice } from './device.js'
import { consoleReporter, diagnose } from './diagnostics.js'
import type { Reporter } from './diagnostics.js'
import { formChildren, useFormRuntime } from './forms/index.js'
import type { Fx } from './fx.js'
import { feedbackProps, feedbackWaits, useFeedback } from './feedback/index.js'
import { HostGestures } from './gesture/index.js'
import { panRange, REST_PAN } from './gesture/pan.js'
import type { PanState } from './gesture/pan.js'
import type { KuiInputs as GestureInputs } from './gesture/release.js'
import { useLayoutCascade } from './layout/index.js'
import { mediaClip, mediaContent, mediaInView, mediaSurface } from './media/index.js'
import type { MediaSurface } from './media/index.js'
import { revealEvents, revealLayers, useReveals } from './interaction/reveals.js'
import type { RevealInputs } from './interaction/reveals.js'
import { touchContent, touchOverlay, useTouch, useTouchPaint } from './interaction/touch.js'
import { interactionContent, pointerEvents, useInputActivation, useInteractionEdges } from './interaction/index.js'
import { svgContent } from './svg/index.js'
import type { MeterInputs } from './svg/meters.js'
import type { LayoutInputs } from './layout/size.js'
import { navigationAccessibility, useScrollNavigation } from './navigation.js'
import type { KuiPlayer } from './media/player.js'
import { useSvgIcon } from './svg/morph.js'
import { usePathTravel } from './path/travel.js'
import { useForwardEndpoint, useCrossScopeMotion, usePlayhead, usePlayheadBinding } from './playhead/index.js'
import type { Attachment, HostKind, KuiParts } from './renderers.js'
import { SceneScope, SceneSurface } from './scene.js'
import { sceneBindings } from './scene-track.js'
import { ScrollRing, useScrollBinding, type ScrollProgress } from './scroll/bindings.js'
import { ViewableFlatList, useRowVisibility } from './scroll/FlatList.js'
import type { ViewableFlatListProps } from './scroll/FlatList.js'
import { PinRail, PinSpace } from './scroll/pin.js'
import type { ScrollNavigationInputs } from './scroll/navigation.js'
import { ScrollScrub } from './scroll/scrub.js'
import { MeasuredScrollView } from './scroll/ScrollView.js'
import type { ScrollRef } from './scroll/ScrollView.js'
import { flipCardBinding, spatialChildren } from './spatial/index.js'
import { simulationContent, useHostSimulation } from './simulation.js'
import { playbackControlContent } from './showcase-widgets/playback-controls.js'
import type { PlaybackControlInputs } from './showcase-widgets/playback-controls.js'
import { defaultShowcaseOpening, showcaseActivation, showcaseContent } from './showcase-widgets/index.js'
import { useHostStyle } from './style.js'
import type { StyleLike } from './style.js'
import type { KuiController } from './playhead/index.js'
import { TextHost } from './text/index.js'
import type { LineLayout } from './text/index.js'
import type { TextCycle } from './text/playback.js'
import { pageContent } from './transitions/pages.js'
import type { PageInputs } from './transitions/pages.js'
import { useMeasureRef, useVisibility, visibilityStyles } from './visibility.js'
import type { Measurable } from './visibility.js'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

type ViewRef = ComponentRef<typeof View>
type TextRef = ComponentRef<typeof Text>

export type KuiInputs = GestureInputs & LayoutInputs & RevealInputs & ScrollNavigationInputs & PageInputs & PlaybackControlInputs & {
  player?: KuiPlayer
  onScrollProgress?: (value: ScrollProgress) => void
  /** Called after a controlled navigation entrance finishes and the host is ready for app focus. */
  onOpened?: () => void
  meter?: MeterInputs
}

/** The declaration and runtime props shared by the native hosts. */
export interface KuiDeclarationProps {
  /** A `data-kui` string, one step object or an array of steps. */
  fx?: Fx
  /** The same three shapes. If both are set, this one wins and a dev warning is reported. */
  'data-kui'?: Fx
  /** A `useKui` controller. It owns the declaration and the playback; `fx` / `data-kui` beside it are ignored with a dev warning. */
  motion?: KuiController
  /** Named React content, including scroll sections and sequence frames in declaration order. */
  parts?: KuiParts
  /** Runtime values, sources and callbacks. Options belong in the declaration. */
  inputs?: KuiInputs
  /**
   * Runtime state, not description. While `false` the host stays mounted and plays its exit (the
   * entrance in reverse), then renders nothing and calls `onExited`. Turning it back `true`, even
   * mid-exit, plays forward again from where it is.
   */
  present?: boolean
  /** Called once an exit has finished and the host's content is gone. */
  onExited?: () => void
}

export type KuiProps = ComponentProps<typeof Animated.View> & KuiDeclarationProps
export type KuiPressableProps = ComponentProps<typeof Pressable> & KuiDeclarationProps
export type KuiTextProps = ComponentProps<typeof Animated.Text> & KuiDeclarationProps
export type KuiScrollViewProps = ComponentProps<typeof ScrollView> & KuiDeclarationProps
export type KuiFlatListProps<Item> = ViewableFlatListProps<Item> & KuiDeclarationProps
export type KuiCarouselProps<Item> = CarouselProps<Item> & KuiDeclarationProps
export interface KuiProviderProps extends ComponentProps<typeof GestureHandlerRootView> {
  /** Receives every diagnostic. Defaults to `console.warn` with a `kuinetic:` prefix. */
  reporter?: Reporter
  /** Locale for number formatting. Defaults to the platform locale. */
  locale?: string
  /**
   * Whether the screen is focused (react-navigation's `useIsFocused()`); React Native has no
   * built-in for it. Unfocused, motion pauses and autoplay waits. Defaults to `true`.
   */
  focused?: boolean
}

/** A value-based key: strings as they are, objects by structure, so an inline literal is stable. */
function keyOf(fx: Fx): string {
  return typeof fx === 'string' ? `s:${fx}` : `o:${JSON.stringify(fx)}`
}

/**
 * What a host owes the developer: a `motion` controller reported its own declaration, so only the
 * shadowing of `fx` / `data-kui` is left; otherwise the declaration's and compiler's messages.
 */
function messagesFor(
  declaration: KuiDeclaration | undefined, controlled: boolean, both: boolean, shadowed: boolean,
): string[] {
  if (controlled) return shadowed ? ['`motion` is set: its declaration wins and `fx` / `data-kui` are ignored'] : []
  if (!declaration) return []
  const messages = diagnose(declaration.parsed)
  return both ? ['both `fx` and `data-kui` are set: `data-kui` wins', ...messages] : messages
}

/** Normalizes and compiles `fx` once per distinct value (not per render); `undefined` without one. */
function useCompiled(chosen: Fx | undefined): KuiDeclaration | undefined {
  const key = chosen === undefined ? undefined : keyOf(chosen)
  const cache = useRef<{ key: string } & KuiDeclaration>(undefined)
  if (key === undefined) cache.current = undefined
  else if (cache.current?.key !== key) {
    const parsed = normalizeFx(chosen!)
    const prepared = prepareDeclaration(parsed)
    cache.current = { key, parsed, prepared, compiled: prepared.bind() }
  }
  return cache.current
}

/** Resolve declaration precedence and report host-independent diagnostics. */
function useDeclaration(
  fx: Fx | undefined, dataKui: Fx | undefined, motion?: KuiController, fallback?: Fx,
): KuiDeclaration | undefined {
  const own = useCompiled(motion ? undefined : dataKui ?? fx ?? fallback)
  const declaration = motion ? motion.declaration : own
  const both = fx !== undefined && dataKui !== undefined
  const shadowed = motion !== undefined && (fx !== undefined || dataKui !== undefined)
  const messages = useMemo(() => messagesFor(declaration, motion !== undefined, both, shadowed), [declaration, motion, both, shadowed])
  useWarnings(messages)
  return declaration
}

function attachmentInputs(inputs: KuiInputs | undefined) {
  return { svg: inputs?.svg, media: inputs?.media, video: inputs?.video, showcase: inputs?.showcase }
}

function useBoundDeclaration(declaration: KuiDeclaration | undefined, host: Pick<Attachment, 'kind' | 'parts' | 'svg' | 'media' | 'video' | 'showcase' | 'inline' | 'scrollAxis'>,
  authored: StyleLike, { text, textLines }: Pick<Attachment, 'text' | 'textLines'>) {
  const { kind, parts, svg, media, video, showcase, inline, scrollAxis } = host
  const prepared = useMemo(() => declaration && (declaration.prepared ?? prepareDeclaration(declaration.parsed)), [declaration])
  const bound = useMemo(() => prepared?.bind({
    kind, parts, svg, media, video, showcase, inline, scrollAxis, styleFunction: typeof authored === 'function',
    style: typeof authored !== 'function' ? authored : undefined, text, textLines,
  }), [prepared, kind, parts, svg, media, video, showcase, inline, scrollAxis, authored, text, textLines])
  useWarnings(bound?.diagnostics)
  return bound
}

function useTextBinding(kind: HostKind, children: ReactNode) {
  const [lines, onLines] = useState<LineLayout>()
  const text = kind === 'text' && typeof children === 'string' ? children : undefined
  return { text, textLines: lines?.text === text ? lines?.count : undefined, onLines }
}

/** Retention for `present`: stays mounted while the exit plays, then `gone`; re-entry resumes forward. */
function usePresence(
  present: boolean, { onExited, navigation }: { onExited?: () => void; navigation: boolean },
  playhead: KuiController, director: Director,
): boolean {
  const [presence, setPresence] = useState<'retained' | 'closed' | 'exited'>(present ? 'retained' : 'closed')
  const gone = presence === 'closed' || presence === 'exited'
  const exiting = useRef(false)
  const last = useRef(present)
  const exit = useRef(onExited)
  exit.current = onExited
  const leave = () => {
    exiting.current = false
    setPresence('exited')
  }
  useLayoutEffect(() => playhead.onComplete(() => {
    if (exiting.current) leave()
  }), [playhead])
  useLayoutEffect(() => {
    if (presence === 'exited' && !present) exit.current?.()
  }, [presence, present])
  useEffect(() => {
    if (present === last.current) return
    last.current = present
    if (present) {
      exiting.current = false
      setPresence('retained')
      if (navigation && gone) director.restart()
      else director.forward()
    } else {
      exiting.current = true
      if (!director.backward()) leave() // nothing has played, so there is nothing to reverse
    }
  }, [present])
  return gone
}

function useHostNavigation(
  bound: ReturnType<typeof useBoundDeclaration>, kind: HostKind,
  { present, onExited, inputs }: Pick<KuiDeclarationProps, 'onExited' | 'inputs'> & { present: boolean },
  { playhead, director }: { playhead: KuiController; director: Director },
) {
  const panel = bound?.steps.find((step) => step.style.navigationOpen)
  const open = panel !== undefined
  const gone = usePresence(present, { onExited, navigation: open }, playhead, director)
  useForwardEndpoint(playhead, panel?.endMs, present && !gone, inputs?.onOpened)
  const navigation = useScrollNavigation(bound, kind === 'text')
  useWarnings(navigation.warning)
  return { gone, paint: navigation.paint, access: navigationAccessibility(navigation.hidden || (open && !present)) }
}

const SCROLL_LAYOUT = { flexGrow: 1, flexShrink: 1 }
const CONTENTS = { display: 'contents' } as const

type VisibilityOptions = Parameters<typeof useRowVisibility>[0]
type ScrollTarget = ReturnType<typeof useScrollBinding>['target']
type HostLayout = { style?: StyleLike; onLayout?: ViewProps['onLayout']; kind: HostKind; scroll: ScrollTarget; inline: boolean; pinned: boolean }

function useLayoutRefs<Ref>(ref: ForwardedRef<Ref>, subject: NonNullable<ScrollTarget>['subject'] | undefined, boxed: boolean) {
  const box = useMeasureRef(boxed ? subject ?? null : null)
  const paint = useMeasureRef(ref)
  const inline = boxed ? undefined : subject
  const attach = useMemo(() => inline ? (value: Ref | null) => {
    inline(value as ViewRef | null)
    return paint.attach(value)
  } : paint.attach, [inline, paint.attach])
  return { box, attach, node: (boxed ? box.node : paint.node) as RefObject<Measurable | null> }
}

function hostLayers(style: StyleLike, inline: boolean | null, pinned: boolean) {
  if (inline || typeof style === 'function') return undefined
  const layers = visibilityStyles(style)
  return pinned ? { ...layers, outer: { zIndex: 1, ...layers.outer } } : layers
}

function scrollLayout(scroll: ScrollTarget, onLayout: ViewProps['onLayout']): ViewProps['onLayout'] {
  if (!scroll) return onLayout
  return (event) => {
    scroll.layout(event)
    onLayout?.(event)
  }
}

function useInlineText(kind: HostKind) {
  return useContext(unstable_TextAncestorContext) && kind === 'text'
}

function useHostLayout<Ref>(
  ref: ForwardedRef<Ref>, { style, onLayout, kind, scroll, inline, pinned }: HostLayout, options: VisibilityOptions,
) {
  const inRow = useRowVisibility(options)
  const observation = inRow ? { ...options, spec: undefined, onVisibility: undefined } : options
  const observed = [observation.spec, observation.onVisibility, observation.onBounds].some(Boolean)
  // Keep the outer box laid out even before observation, so Fabric never reparents the paint view.
  const layers = hostLayers(style, inline, pinned)
  const { box, attach, node } = useLayoutRefs(ref, scroll?.subject, Boolean(layers))
  const dirty = useVisibility(node, observation)
  const notify = scrollLayout(scroll, onLayout)
  const notifyLayout = observed ? tap(dirty, notify) : notify
  const needsNativeBox = [observed, scroll].some(Boolean)
  if (!layers) return { inline, ref: attach, style, props: { onLayout: notifyLayout, ...(needsNativeBox && { collapsable: false }) } }
  return {
    zIndex: layers.outer.zIndex,
    box: { ref: box.attach, style: kind === 'scroll' ? [SCROLL_LAYOUT, layers.outer] : layers.outer, onLayout: notifyLayout },
    inline, ref: attach, style: layers.inner, props: { onLayout: undefined },
  }
}

function useBounds(touch: VisibilityOptions['onBounds'], reveal: VisibilityOptions['onBounds']) {
  const both = useCallback<NonNullable<VisibilityOptions['onBounds']>>((box) => {
    touch!(box)
    reveal!(box)
  }, [touch, reveal])
  return touch && reveal ? both : touch ?? reveal
}

function useWordCadence(bound: ReturnType<typeof useBoundDeclaration>, period: number) {
  const cycle = useRef<(() => void) | undefined>(undefined)
  const advance = useCallback(() => cycle.current?.(), [])
  const wordCadence = period > 0 && bound?.steps.some((step) => step.style.textPlayback?.program?.kind === 'words')
  return wordCadence ? { cycle, onCycle: advance } : { cycle: undefined, onCycle: undefined }
}

function useHostVisibility(declaration: KuiDeclaration | undefined, bound: ReturnType<typeof useBoundDeclaration>, present: boolean) {
  const every = declaration?.parsed.every
  const cadence = useMemo(() => cadencePeriod(every), [every])
  useWarnings(cadence.warnings)
  const steps = bound?.steps ?? []
  const canRender = steps.some((step) => step.support === 'supported')
  const period = canRender ? cadence.period : 0
  const [onscreen, setOnscreen] = useState<boolean>()
  const textCycle = useWordCadence(bound, period)
  const textLoop = steps.some((step) => step.renderer === 'text-playback' && step.endMs === null)
  const ambient = [hasAmbientMotion(bound), textLoop].some(Boolean)
  const observe = [period, ambient, mediaInView(bound)].some(Boolean)
  // A retained exit still needs to reverse after visibility observation is disabled.
  return { visible: !ambient || onscreen === true || !present, period, onscreen: onscreen === true, onVisibility: observe ? setOnscreen : undefined,
    finite: (bound?.spanMs ?? 0) > 0, ...textCycle }
}

function useHostAudio(bound: ReturnType<typeof useBoundDeclaration>, inputs: KuiInputs | undefined) {
  const step = bound?.steps.find((step) => step.renderer === 'audio')
  const source = inputs?.audio
  useWarnings(step && !source ? [`"${step.effect}": missing inputs.audio; using silence`] : undefined)
  return { step, source }
}

function pressableToggle(kind: HostKind, bound: ReturnType<typeof useBoundDeclaration>, iconClick: boolean): boolean {
  return kind === 'pressable' && (iconClick || Boolean(bound?.steps.some((step) => step.style.tween?.toggle)))
}

function useEffectLayers(bound: ReturnType<typeof useBoundDeclaration>, onLayout: ViewProps['onLayout']) {
  const options = bound?.steps.find((step) => step.renderer === 'pan')?.style.pan
  const swipe = bound?.steps.find((step) => step.renderer === 'swipe')?.style.swipe
  const hold = bound?.steps.find((step) => step.renderer === 'hold')?.durationMs
  const state = useSharedValue<PanState>(REST_PAN)
  const travel = usePathTravel(bound, onLayout, options?.bounded === true)
  const { node, parent } = travel
  const range = useMemo(() => options?.bounded && node && parent ? panRange(node, parent, options.axis) : undefined,
    [options, node, parent])
  const pan = useMemo(() => options && { options, range, state }, [options, range, state])
  const gestures = { options, swipe, hold, range, state }
  return { travel, pan, gestures }
}

function useHostContent(
  gestureHost: boolean, node: ReactElement, { box, inline }: Pick<ReturnType<typeof useHostLayout>, 'box' | 'inline'>,
  { gestures, media, overlay, layer }: {
    gestures: Omit<Parameters<typeof HostGestures>[0], 'children'>; media: MediaSurface; overlay: ReactNode
    layer: ReturnType<typeof sceneBindings>['layer']
  },
) {
  const gestureRoot = useContext(GestureHandlerRootViewContext)
  if (inline) return node
  const hasGestures = [gestures.options, gestures.swipe, gestures.hold, gestures.simulationTouch, gestures.touch].some((value) => value !== undefined)
  const paint = (gestureHost && gestureRoot) || hasGestures ? <HostGestures {...gestures}>{node}</HostGestures> : node
  const clipped = mediaClip(paint, media).children
  const surface = { ...box, style: box?.style ?? CONTENTS, collapsable: false, pointerEvents: box && 'box-none' as const,
    children: overlay ? <>{clipped}{overlay}</> : clipped }
  return layer ? <SceneSurface layer={layer} surface={surface} /> : <View {...surface} />
}

function scrollPaint(bound: ReturnType<typeof useBoundDeclaration>, scroll: ReturnType<typeof useScrollBinding>, playhead: KuiController, children: ReactNode) {
  const samples = scroll.samples ?? playhead.samples
  if (scroll.pin?.travel !== undefined) {
    const { frame, travel, rtl } = scroll.pin
    children = <PinRail frame={frame} travel={travel} rtl={rtl}>{children}</PinRail>
  }
  const ring = bound?.steps.findIndex((step) => step.renderer === 'scroll-ring') ?? -1
  return { samples, pin: scroll.pin?.frame, children: ring < 0 ? children : <>{children}<ScrollRing samples={samples} step={ring}
    length={bound!.steps[ring]!.style.scrollRing!} reduced={scroll.reducedMotion} /></> }
}

function withScrub(paint: ReturnType<typeof scrollPaint>, scrub: ReturnType<typeof useScrollBinding>['scrub'], {
  parts, inputs, active,
}: { parts: KuiParts | undefined; inputs: KuiInputs | undefined; active: boolean }) {
  if (!scrub) return paint
  return { ...paint, children: <>{paint.children}<ScrollScrub {...scrub} parts={parts} player={inputs?.player}
    enabled={active && scrub.enabled} /></> }
}

function scrollHostAxis(name: string, props: object) {
  const axis = (props as KuiScrollViewProps).horizontal ? 'x' : 'y'
  return name === 'Kui.ScrollView' ? axis : undefined
}

function hostStartsOnMount(kind: HostKind, bound: ReturnType<typeof useBoundDeclaration>, spec: Parameters<typeof startsOnMount>[0]) {
  return (kind !== 'carousel' || Boolean(bound?.steps.some(({ renderer }) => renderer === 'audio'))) && startsOnMount(spec)
}

function useHostPlayback(
  declaration: KuiDeclaration | undefined, bound: ReturnType<typeof useBoundDeclaration>,
  { kind, present, motion, iconClick, visible }: { kind: HostKind; present: boolean; motion: KuiController | undefined; iconClick: boolean; visible: boolean }, delay?: number | null,
) {
  const flip = flipCardBinding(bound)
  const toggle = pressableToggle(kind, bound, iconClick)
  const fallback = flip ? 'manual' : feedbackWaits(bound, kind === 'pressable') ?? showcaseActivation(bound)
  const { spec, mask, mixed } = useInputActivation(declaration, bound, toggle, fallback)
  const threshold = declaration?.parsed.threshold
  const mountedPresent = useRef(present).current // absent at mount: nothing plays until it enters
  const immediate = hostStartsOnMount(kind, bound, spec)
  const local = motion ? {} : { declaration, bound }
  const own = usePlayhead(local.declaration, mountedPresent && immediate && delay !== null, delay ?? 0, { bound: local.bound, visible })
  const playhead = motion ?? own
  const director = useDirector(declaration, spec, playhead, { toggle, hoverPair: mask !== 0 })
  const replay = useContext(KuiStageReplay)
  const lastReplay = useRef(replay)
  useLayoutEffect(() => {
    const requested = replay !== lastReplay.current
    lastReplay.current = replay
    if (requested && !motion && present && immediate && delay !== null) director.restart()
  }, [replay, motion, present, immediate, delay, director])
  const startOpening = defaultShowcaseOpening(local.declaration, director.restart, playhead.cancel)
  return { flip, spec, threshold, mask, mixed, immediate, playhead, director, startOpening }
}

function withPinSpace(content: ReactElement, kind: HostKind, scroll: ReturnType<typeof useScrollBinding>, { zIndex, projected }: {
  zIndex: number | undefined; projected: boolean
}) {
  if (kind !== 'view' || !scroll.managed || (projected && !scroll.pin)) return content
  return <PinSpace distance={scroll.pin?.space ?? 0} zIndex={zIndex}>{content}</PinSpace>
}

function useHostPaint(
  bound: ReturnType<typeof useBoundDeclaration>, playhead: KuiController, children: ReactNode,
  { scroll, parts, inputs, active, enabled, iconOn, style, restart, onscreen, spec }: {
    scroll: ReturnType<typeof useScrollBinding>; parts?: KuiParts; inputs?: KuiInputs
    active: boolean; enabled: boolean; onscreen: boolean; iconOn: boolean; style: StyleLike; restart: Director['restart']; spec: ReturnType<typeof observedActivation>
  },
) {
  const paint = withScrub(scrollPaint(bound, scroll, playhead, children), scroll.scrub, { inputs, parts, active })
  const { children: artwork } = svgContent(paint.children, bound, { parts, playhead, iconOn, meter: inputs?.meter })
  const page = pageContent(artwork, bound, playhead, { parts, onSwap: inputs?.onSwap })
  const media = mediaSurface(bound, inputs, paint.samples, playhead.elapsed)
  const { children: mediaArtwork } = mediaContent(page, media, parts, { clip: inputs?.video, active, onscreen, playhead, waits: !startsOnMount(spec) })
  const ambient = ambientContent(mediaArtwork, bound, playhead, { parts, inputs, style: style as StyleProp<ViewStyle> })
  const simulation = useHostSimulation(bound, playhead, enabled)
  const feedback = useFeedback({ bound, playhead, inputs: inputs?.feedback, parts, active: enabled, restart, spec })
  return { paint, media, simulation, feedback, ...simulationContent(ambient.children, simulation) }
}

function HostScope({ declaration, bound, playhead, audio, active, children }: Readonly<{
  declaration: KuiDeclaration | undefined; bound: ReturnType<typeof useBoundDeclaration>; playhead: KuiController
  audio: ReturnType<typeof useHostAudio>; active: boolean; children: ReactNode
}>) {
  return (
    <KuiDeclarationContext.Provider value={declaration?.parsed}>
      <KuiCompiledContext.Provider value={bound}>
        <KuiPlayheadContext.Provider value={playhead}>
          <KuiDelayContext.Provider value={undefined}>
            <KuiStageReplay.Provider value={0}>
              <AudioScope {...audio} playhead={playhead} active={active}>{children}</AudioScope>
            </KuiStageReplay.Provider>
          </KuiDelayContext.Provider>
        </KuiPlayheadContext.Provider>
      </KuiCompiledContext.Provider>
    </KuiDeclarationContext.Provider>
  )
}

function useHostInput(bound: ReturnType<typeof useBoundDeclaration>, args: {
  declaration: KuiDeclaration | undefined; director: Director; playhead: KuiController; mask: number; enabled: boolean; inputs?: KuiInputs
}) {
  const { declaration, director, playhead, mask, enabled, inputs } = args
  const { edge: interactionEdge, input } = useInteractionEdges(director.edge, mask, enabled)
  const reveal = useReveals(bound, { active: enabled, automatic: declaration?.parsed.activation === undefined, director, playhead, inputs })
  const revealEdge = reveal.edge
  const edge = useCallback((event: Edge) => {
    interactionEdge(event)
    revealEdge(event)
  }, [interactionEdge, revealEdge])
  return { edge: reveal.enabled ? edge : interactionEdge, input, reveal, revealHover: Boolean(reveal.enabled && declaration?.parsed.activation === undefined) }
}

function hostInputProps(props: PressableProps, kind: HostKind, edge: (event: Edge) => void, runtime: Parameters<typeof pointerEvents>[2] & {
  reveal: ReturnType<typeof useReveals>
}) {
  const pressable = kind === 'pressable'
  if (!pressable && kind !== 'view') return {}
  return { ...revealEvents(runtime.reveal, props, pressable), ...pointerEvents(props, edge, runtime) }
}

function revealOverlay(layers: ReactNode[], touch: ReturnType<typeof useTouch>) {
  return layers.length > 0 ? <>{touchOverlay(touch)}{layers}</> : touchOverlay(touch)
}

type HostRender<Ref, Props extends KuiDeclarationProps> = (
  props: Omit<Props, keyof KuiDeclarationProps>, ref: ForwardedRef<Ref>, edge: (edge: Edge) => void,
  runtime: {
    inputs: Props['inputs']; parts: KuiParts | undefined; active: boolean
    onLines: (layout: LineLayout | undefined) => void; cycle?: TextCycle; visible: boolean; autoTokens: boolean; samples: ReturnType<typeof scrollPaint>['samples']; feedback: ReturnType<typeof useFeedback>
  },
) => ReactElement

function withSceneContent(children: ReturnType<typeof interactionContent>['children'], binding: ReturnType<typeof sceneBindings>, {
  parts, playhead, scroll, touch, bound,
}: {
  parts?: KuiParts; playhead: KuiController; scroll: ReturnType<typeof useScrollBinding>
  touch: ReturnType<typeof useTouch>; bound: ReturnType<typeof useBoundDeclaration>
}) {
  if (!binding.stage) return { children }
  return { children: <SceneScope stage={binding.stage} step={binding.step} samples={playhead.samples} scroll={scroll.progress} scrollDriven={Boolean(bound?.scroll)}
    tracking={touch.tracking} touching={touch.shown} live={touch.live} reduced={scroll.reducedMotion && bound?.reducedMotion === 'disable'} parts={parts}>
    {children as ReactNode}
  </SceneScope> }
}

function useHostAttachment(
  { fx, dataKui, requestedMotion, fallback }: { fx?: Fx; dataKui?: Fx; requestedMotion?: KuiController; fallback?: Fx },
  props: ViewProps, style: StyleLike, { kind, name, parts, inputs }: { kind: HostKind; name: string; parts?: KuiParts; inputs?: KuiInputs },
) {
  const requested = useDeclaration(fx, dataKui, requestedMotion, fallback)
  const rejected = useCrossScopeMotion(requestedMotion)
  const declaration = rejected ? undefined : requested
  const motion = rejected ? undefined : requestedMotion
  const contentText = props.children
  const text = useTextBinding(kind, contentText)
  const inline = useInlineText(kind)
  const attachment = useBoundDeclaration(requested, { kind, parts, ...attachmentInputs(inputs), inline, scrollAxis: scrollHostAxis(name, props) }, style, text)
  const bound = rejected ? undefined : attachment
  const icon = useSvgIcon(bound, declaration, props)
  const audio = useHostAudio(bound, inputs)
  return { declaration, rejected, motion, contentText, text, inline, attachment, bound, icon, audio }
}

function feedbackCapture(kind: HostKind, feedback: ReturnType<typeof useFeedback>) {
  return kind === 'pressable' ? feedback.capture : undefined
}

function autoplayTokens(motion: KuiController | undefined, enabled: boolean, immediate: boolean) {
  return !motion && enabled && immediate
}

function hostPlaybackChildren(
  children: PressableProps['children'], bound: CompiledDeclaration | undefined,
  interaction: Omit<Parameters<typeof interactionContent>[2], 'playhead'>,
  { scene, scroll, touch, parts, playhead, inputs, active }: Omit<Parameters<typeof withSceneContent>[2], 'bound'> & {
    scene: ReturnType<typeof sceneBindings>; inputs?: KuiInputs; active: boolean
  },
) {
  // Keep the wrapper order and leave any remaining Pressable render prop callable.
  const interactive = interactionContent(children, bound, { playhead, ...interaction })
  const { children: content } = withSceneContent(interactive.children, scene, { parts, playhead, scroll, touch, bound })
  return typeof content === 'function' ? { children: content } : playbackControlContent(content, bound, { parts, inputs, active })
}

type HostAuthoredProps = { style?: StyleLike; onLayout?: ViewProps['onLayout']; disabled?: boolean | null }
type HostOptions<Ref, Props extends KuiDeclarationProps> = {
  name: string; kind: HostKind; render: HostRender<Ref, Props>; gestureHost: boolean; fallback?: Fx
}

function useHostRender<Ref, Props extends KuiDeclarationProps>(options: HostOptions<Ref, Props>, host: PropsWithoutRef<Props>, ref: ForwardedRef<Ref>) {
  const { name, kind, render, gestureHost, fallback } = options
  const { fx, 'data-kui': dataKui, motion: requestedMotion, parts, inputs, present = true, onExited, ...rest } = host
  const { style: authoredStyle, onLayout, disabled } = rest as HostAuthoredProps
  const { declaration, rejected, motion, contentText, text, inline, attachment, bound, icon, audio } =
    useHostAttachment({ fx, dataKui, requestedMotion, fallback }, rest as ViewProps, authoredStyle, { kind, name, parts, inputs })
  const { period, onscreen, onVisibility, visible, finite, cycle, onCycle } = useHostVisibility(declaration, bound, present)
  usePlayheadBinding(requestedMotion, attachment, visible)
  const cascade = useLayoutCascade(declaration, contentText, { parts, inputs })
  const { flip, spec, threshold, mask, mixed, immediate, playhead, director, startOpening } =
    useHostPlayback(declaration, bound, { kind, present, motion, iconClick: icon.click, visible }, cascade.delay)
  const { gone, paint: navigation, access } = useHostNavigation(bound, kind, { present, onExited, inputs }, { playhead, director })
  const active = present && !gone
  const enabled = active && !disabled
  const { edge, input, reveal, revealHover } = useHostInput(bound, { declaration, director, playhead, mask, enabled, inputs })
  const interaction = useMemo(() => ({ input, mixed }), [input, mixed])
  const scene = sceneBindings(bound)
  const touch = useTouch(bound, enabled, parts, scene.tilt)
  const { travel, pan, gestures } = useEffectLayers(bound, onLayout)
  useWarnings(travel.warnings)
  const scroll = useScrollBinding(bound, inputs?.onScrollProgress)
  useWarnings(scroll.warning)
  const layout = useHostLayout(ref, { style: authoredStyle, onLayout: travel.onLayout, kind, scroll: scroll.target, inline, pinned: scroll.pin !== undefined }, {
    active, spec: observedActivation(spec), threshold, edge: director.edge, playhead, onVisibility, onBounds: useBounds(touch.onBounds, reveal.onBounds),
  })
  useCadence({ active, period, onscreen, finite, playhead, director, cycle: onCycle })
  const { children } = cascade.render(bound, playhead, motion !== undefined, immediate)
  const spatial = spatialChildren(bound, flip, { parts, playhead, director, active, children: text.text ?? children })
  const { paint, media, simulation, feedback, children: effects } = useHostPaint(bound, playhead, spatial.children, {
    scroll, parts, inputs, active, enabled, onscreen, iconOn: icon.on, style: layout.style, restart: director.restart, spec,
  })
  const form = useFormRuntime(bound, playhead, { inputs, parts, motion, autoplay: immediate, active, press: rest as PressableProps })
  const style = useHostStyle(bound, layout.style, { ...playhead, samples: paint.samples }, { paths: travel.paths, pan, invalid: form.invalid, validation: form.validation, pin: paint.pin, navigation, interaction, rest: rejected, touch: useTouchPaint(touch, input) })
  const widgets = showcaseContent(effects, bound, { parts, playhead, active, testID: (rest as ViewProps).testID, inputs: inputs?.showcase, startOpening })
  const { children: fields } = formChildren(touchContent(widgets.children, touch).children, form.fields, gestureHost)
  const layers = revealLayers(bound, { parts, playhead, anchor: reveal.anchor })
  const { children: playback } = hostPlaybackChildren(fields, bound, { mask, input, reveal: layers.content }, { scene, scroll, touch, parts, playhead, inputs, active })
  const hostProps = { ...rest, ...layout.props, ...form.pressProps, ...access, ...icon.props, style }
  const props = { ...hostProps, ...hostInputProps(rest as PressableProps, kind, edge, { spec, touch: touch.listener, reveal, revealHover }),
    ...feedbackProps(feedback, playback, (hostProps as ViewProps).accessibilityState) } as Omit<Props, keyof KuiDeclarationProps>
  const node = render(props, layout.ref, icon.wrapEdge(edge, { active, disabled, spec }), { inputs, parts, active, onLines: text.onLines, cycle, visible, autoTokens: autoplayTokens(motion, enabled, immediate), samples: paint.samples, feedback })
  const content = useHostContent(gestureHost, node, layout, {
    gestures: { ...gestures, active: simulation.active, inputs, simulationTouch: simulation.input, touch: touch.listener, burst: feedbackCapture(kind, feedback), testID: (rest as ViewProps).testID }, media, overlay: revealOverlay(layers.overlay, touch), layer: scene.layer,
  })
  return (
    <HostScope declaration={declaration} bound={bound} playhead={playhead} audio={audio} active={active}>
      {gone ? null : <>{travel.overlay}{withPinSpace(content, kind, scroll, { zIndex: layout.zIndex, projected: scene.layer?.kind === 'camera-layer' })}</>}
    </HostScope>
  )
}

function host<Ref, Props extends KuiDeclarationProps>(name: string, kind: HostKind, render: HostRender<Ref, Props>) {
  const gestureHost = kind === 'view' || kind === 'pressable'
  const fallback = kind === 'carousel' ? 'carousel' : undefined
  const hostOptions = { name, kind, render, gestureHost, fallback }
  const Component = forwardRef<Ref, Props>((props, ref) => useHostRender(hostOptions, props, ref))
  Component.displayName = name
  return markHost(Component)
}

const KuiView = host<ViewRef, KuiProps>('Kui', 'view', (props, ref, edge) => {
  const { onFocus, onBlur } = props as ViewProps
  return <Animated.View {...props} ref={ref} onFocus={tap(() => edge('focus'), onFocus)} onBlur={tap(() => edge('blur'), onBlur)} />
})

const KuiText = host<TextRef, KuiTextProps>('Kui.Text', 'text', (props, ref, _edge, { onLines, cycle, visible, autoTokens, samples }) => (
  <TextHost {...props} ref={ref} onLines={onLines} cycle={cycle} visible={visible} autoTokens={autoTokens} samples={samples} />
))

const KuiScrollView = host<ScrollRef, KuiScrollViewProps>('Kui.ScrollView', 'scroll', (props, ref, _edge, { inputs, parts }) => (
  <MeasuredScrollView {...props} ref={ref} {...{ inputs, parts }} />
))

type KuiFlatListComponent = <Item>(props: KuiFlatListProps<Item> & RefAttributes<FlatList<Item>>) => ReactNode
const KuiFlatList = host<FlatList<unknown>, KuiFlatListProps<unknown>>('Kui.FlatList', 'scroll', (props, ref) => (
  <ViewableFlatList {...props} ref={ref} />
)) as KuiFlatListComponent

type KuiCarouselComponent = <Item>(props: KuiCarouselProps<Item> & RefAttributes<ViewRef>) => ReactNode
const KuiCarousel = host<ViewRef, KuiCarouselProps<unknown>>('Kui.Carousel', 'carousel', (props, ref, edge, { inputs, active }) => (
  <Carousel {...props} inputs={inputs} active={active} edge={edge} hostRef={ref} />
)) as KuiCarouselComponent

/** Calls the host's edge, then the app's own handler. */
function tap<E>(edge: () => void, user?: ((event: E) => void) | null) {
  return (event: E) => {
    edge()
    user?.(event)
  }
}

/** A `Pressable` host where press, release or cancel, focus and blur drive `on:`. */
const KuiPressable = host<ViewRef, KuiPressableProps>('Kui.Pressable', 'pressable', (props, ref, edge, { feedback }) => {
  const { onPressIn, onPressOut, onPress, onFocus, onBlur, ...rest } = props
  // Reanimated wraps style callbacks in an array, so Pressable would never call them.
  const PressableHost = typeof rest.style === 'function' ? Pressable : AnimatedPressable
  return (
    <PressableHost
      {...rest}
      ref={ref}
      onPressIn={(event) => {
        feedback.press(event, 'pressIn', () => edge('pressIn'))
        onPressIn?.(event)
      }}
      onPressOut={(event) => {
        feedback.press(event, 'pressOut', () => edge('pressOut'))
        onPressOut?.(event)
      }}
      onPress={(event) => {
        feedback.press(event, 'press', () => edge('press'))
        onPress?.(event)
      }}
      onFocus={tap(() => edge('focus'), onFocus)}
      onBlur={tap(() => edge('blur'), onBlur)}
    />
  )
})

/** Wraps an app in `GestureHandlerRootView` and provides the native context. */
function KuiProvider({ reporter, focused = true, locale, style, ...rest }: Readonly<KuiProviderProps>) {
  useDevice() // keeps the OS subscription for the app's lifetime, so it is not torn down between screens
  const value = useMemo(() => ({ reporter: reporter ?? consoleReporter, focused, locale, gestureRoot: true as const }), [reporter, focused, locale])
  return (
    <KuiContext.Provider value={value}>
      <GestureHandlerRootView style={style ?? { flex: 1 }} {...rest} />
    </KuiContext.Provider>
  )
}

/** A `Animated.View` that animates from `fx` (or `data-kui`). */
export const Kui: ForwardRefExoticComponent<KuiProps & RefAttributes<ViewRef>> & {
  Text: ForwardRefExoticComponent<KuiTextProps & RefAttributes<TextRef>>
  Pressable: ForwardRefExoticComponent<KuiPressableProps & RefAttributes<ViewRef>>
  ScrollView: ForwardRefExoticComponent<KuiScrollViewProps & RefAttributes<ScrollRef>>
  FlatList: KuiFlatListComponent
  Carousel: KuiCarouselComponent
  Provider: typeof KuiProvider
} = Object.assign(KuiView, { Text: KuiText, Pressable: KuiPressable, ScrollView: KuiScrollView, FlatList: KuiFlatList, Carousel: KuiCarousel, Provider: KuiProvider })

/**
 * Compiles `fx` (a string, one step object or an array of steps) and returns the controller to
 * attach with `<Kui motion={controller}>`. It starts idle at 0: call `play()` to run. `fx` here is
 * the declaration; the attached host does not read its own. Re-compiles when `fx` changes by value.
 */
export function useKui(fx: Fx): KuiController {
  return usePlayhead(useDeclaration(fx, undefined), false)
}
