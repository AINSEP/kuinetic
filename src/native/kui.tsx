import { forwardRef, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef, ForwardRefExoticComponent, ReactElement, ReactNode, RefAttributes, RefObject } from 'react'
import { Pressable, unstable_TextAncestorContext, View } from 'react-native'
import type { FlatList, ScrollView, Text, ViewProps } from 'react-native'
import Animated, { useSharedValue } from 'react-native-reanimated'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
// RNGH uses this context for both its standalone root and the root mounted by Kui.Provider.
import GestureHandlerRootViewContext from 'react-native-gesture-handler/src/GestureHandlerRootViewContext'
import { normalizeFx } from '../shared/fx.js'
import type { Fx } from '../shared/fx.js'
import { KuiDelayContext, markHost, useCascade } from './cascade.js'
import { Carousel } from './carousel/Carousel.js'
import type { CarouselProps } from './carousel/Carousel.js'
import { cadencePeriod, useCadence } from './cadence.js'
import { activationOf, observedActivation, startsOnMount, useDirector } from './activation.js'
import type { Director, Edge } from './activation.js'
import { prepareDeclaration } from './compile/index.js'
import { KuiCompiledContext, KuiContext, KuiDeclarationContext, KuiPlayheadContext } from './context.js'
import type { KuiDeclaration } from './context.js'
import { useDevice } from './device.js'
import { consoleReporter, diagnose } from './diagnostics.js'
import type { Reporter } from './diagnostics.js'
import { HostGestures } from './gesture/index.js'
import { panRange, REST_PAN } from './gesture/pan.js'
import type { PanState } from './gesture/pan.js'
import type { KuiInputs as GestureInputs } from './gesture/release.js'
import type { KuiPlayer } from './media/player.js'
import { usePathTravel } from './path/travel.js'
import { usePlayhead, usePlayheadBinding } from './playhead/index.js'
import type { Attachment, HostKind, KuiParts } from './renderers.js'
import { ScrollRing, useScrollBinding, type ScrollProgress } from './scroll/bindings.js'
import { ViewableFlatList, useRowVisibility } from './scroll/FlatList.js'
import type { ViewableFlatListProps } from './scroll/FlatList.js'
import { PinRail, PinSpace } from './scroll/pin.js'
import type { ScrollNavigationInputs } from './scroll/navigation.js'
import { ScrollScrub } from './scroll/scrub.js'
import { MeasuredScrollView } from './scroll/ScrollView.js'
import type { ScrollRef } from './scroll/ScrollView.js'
import { useHostStyle } from './style.js'
import type { StyleLike } from './style.js'
import type { KuiController } from './playhead/index.js'
import { useMeasureRef, useVisibility, visibilityStyles } from './visibility.js'
import type { Measurable } from './visibility.js'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

type ViewRef = ComponentRef<typeof View>
type TextRef = ComponentRef<typeof Text>

export interface KuiInputs extends GestureInputs, ScrollNavigationInputs {
  onScrollProgress?: (value: ScrollProgress) => void
  player?: KuiPlayer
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

/** Report each development diagnostic once per mount. */
function useWarnings(messages: readonly string[] | undefined): void {
  const { reporter } = useContext(KuiContext)
  const reported = useRef(new Set<string>())
  useEffect(() => {
    if (!__DEV__ || !messages) return
    for (const message of messages) {
      if (reported.current.has(message)) continue
      reported.current.add(message)
      reporter.warn(message)
    }
  }, [messages, reporter])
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

function useBoundDeclaration(declaration: KuiDeclaration | undefined, { kind, parts, scrollAxis }: Pick<Attachment, 'kind' | 'parts' | 'scrollAxis'>,
  authored: StyleLike,
) {
  const prepared = useMemo(() => declaration && (declaration.prepared ?? prepareDeclaration(declaration.parsed)), [declaration])
  const bound = useMemo(() => prepared?.bind({
    kind, parts, scrollAxis, styleFunction: typeof authored === 'function',
    style: typeof authored !== 'function' ? authored : undefined,
  }), [prepared, kind, parts, authored, scrollAxis])
  useWarnings(bound?.diagnostics)
  return bound
}

/** Retention for `present`: stays mounted while the exit plays, then `gone`; re-entry resumes forward. */
function usePresence(present: boolean, onExited: (() => void) | undefined, playhead: KuiController, director: Director): boolean {
  const [gone, setGone] = useState(!present)
  const exiting = useRef(false)
  const last = useRef(present)
  const exited = useRef(onExited)
  exited.current = onExited
  const leave = () => {
    exiting.current = false
    setGone(true)
    exited.current?.()
  }
  useEffect(() => playhead.onComplete(() => {
    if (exiting.current) leave()
  }), [playhead])
  useEffect(() => {
    if (present === last.current) return
    last.current = present
    if (present) {
      exiting.current = false
      setGone(false)
      director.forward()
    } else {
      exiting.current = true
      if (!director.backward()) leave() // nothing has played, so there is nothing to reverse
    }
  }, [present])
  return gone
}

const SCROLL_LAYOUT = { flexGrow: 1, flexShrink: 1 }
const CONTENTS = { display: 'contents' } as const

type VisibilityOptions = Parameters<typeof useRowVisibility>[0]
type ScrollTarget = ReturnType<typeof useScrollBinding>['target']
type HostLayout = { style?: StyleLike; onLayout?: ViewProps['onLayout']; kind: HostKind; scroll: ScrollTarget; pinned: boolean }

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

function useHostLayout<Ref>(
  ref: ForwardedRef<Ref>, { style, onLayout, kind, scroll, pinned }: HostLayout, options: VisibilityOptions,
) {
  const inRow = useRowVisibility(options)
  const observation = inRow ? { ...options, spec: undefined, onVisibility: undefined } : options
  const inline = useContext(unstable_TextAncestorContext) && kind === 'text'
  const observed = [observation.spec, observation.onVisibility].some(Boolean)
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

function useHostCadence(declaration: KuiDeclaration | undefined, bound: ReturnType<typeof useBoundDeclaration>) {
  const every = declaration?.parsed.every
  const cadence = useMemo(() => cadencePeriod(every), [every])
  useWarnings(cadence.warnings)
  const canRender = bound && cadence.period > 0 && bound.steps.some((step) => step.support === 'supported')
  const period = canRender ? cadence.period : 0
  const [onscreen, setOnscreen] = useState<boolean>()
  return { period, onscreen: onscreen === true, onVisibility: period > 0 ? setOnscreen : undefined, finite: (bound?.spanMs ?? 0) > 0 }
}

function pressableToggle(kind: HostKind, bound: ReturnType<typeof useBoundDeclaration>): boolean {
  return kind === 'pressable' && Boolean(bound?.steps.some((step) => step.style.tween?.toggle))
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
  gestures: Omit<Parameters<typeof HostGestures>[0], 'children'>,
) {
  const gestureRoot = useContext(GestureHandlerRootViewContext)
  if (inline) return node
  const hasGestures = [gestures.options, gestures.swipe, gestures.hold].some((value) => value !== undefined)
  const paint = (gestureHost && gestureRoot) || hasGestures ? <HostGestures {...gestures}>{node}</HostGestures> : node
  return (
    <View {...box} style={box?.style ?? CONTENTS} collapsable={false} pointerEvents={box && 'box-none'}>
      {paint}
    </View>
  )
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

function withPinSpace(content: ReactElement, kind: HostKind, scroll: ReturnType<typeof useScrollBinding>, zIndex: number | undefined) {
  if (kind !== 'view' || !scroll.managed) return content
  return <PinSpace distance={scroll.pin?.space ?? 0} zIndex={zIndex}>{content}</PinSpace>
}

function host<Ref, Props extends KuiDeclarationProps>(
  name: string,
  kind: HostKind,
  render: (props: Omit<Props, keyof KuiDeclarationProps>, ref: ForwardedRef<Ref>, edge: (edge: Edge) => void,
    runtime: { inputs: Props['inputs']; parts: KuiParts | undefined; active: boolean }) => ReactElement,
) {
  const gestureHost = kind === 'view' || kind === 'pressable'
  const fallback = kind === 'carousel' ? 'carousel' : undefined
  const mountPlayback = kind === 'carousel' ? () => false : startsOnMount
  const Component = forwardRef<Ref, Props>(({ fx, 'data-kui': dataKui, motion, parts, inputs, present = true, onExited, ...rest }, ref) => {
    const declaration = useDeclaration(fx, dataKui, motion, fallback)
    const { style: authoredStyle, onLayout, disabled } = rest as {
      style?: StyleLike; onLayout?: ViewProps['onLayout']; disabled?: boolean | null
    }
    const bound = useBoundDeclaration(declaration, { kind, parts, scrollAxis: scrollHostAxis(name, rest) }, authoredStyle)
    const { period, onscreen, onVisibility, finite } = useHostCadence(declaration, bound)
    const toggle = pressableToggle(kind, bound)
    const { spec, threshold } = useMemo(() => ({
      spec: activationOf(declaration, toggle), threshold: declaration?.parsed.threshold,
    }), [declaration, toggle])
    const mountedPresent = useRef(present).current // absent at mount: nothing plays until it enters
    const { delay, children } = useCascade(declaration, (rest as { children?: ReactNode }).children)
    const [ownDeclaration, ownBound] = motion ? [] : [declaration, bound] as const
    const own = usePlayhead(ownDeclaration, mountedPresent && mountPlayback(spec), delay, ownBound)
    usePlayheadBinding(motion, bound)
    const playhead = motion ?? own
    const director = useDirector(declaration, spec, playhead, toggle)
    const gone = usePresence(present, onExited, playhead, director)
    const active = present && !gone
    const { travel, pan, gestures } = useEffectLayers(bound, onLayout)
    useWarnings(travel.warnings)
    const scroll = useScrollBinding(bound, inputs?.onScrollProgress)
    useWarnings(scroll.warning)
    const layout = useHostLayout(ref, { style: authoredStyle, onLayout: travel.onLayout, kind, scroll: scroll.target, pinned: scroll.pin !== undefined }, {
      active, spec: observedActivation(spec), threshold, edge: director.edge, playhead, onVisibility,
    })
    useCadence({ active, period, onscreen, finite, playhead, director })
    const runtime = { inputs, parts, active }
    const paint = withScrub(scrollPaint(bound, scroll, playhead, children), scroll.scrub, runtime)
    const style = useHostStyle(bound, layout.style, { ...playhead, samples: paint.samples }, { paths: travel.paths, pan, pin: paint.pin })
    const props = { ...rest, ...layout.props, children: paint.children, style } as Omit<Props, keyof KuiDeclarationProps>
    const node = render(props, layout.ref, director.edge, runtime)
    const content = useHostContent(gestureHost, node, layout, {
      ...gestures, active: active && !disabled, inputs, testID: (rest as ViewProps).testID,
    })
    return (
      <KuiDeclarationContext.Provider value={declaration?.parsed}>
        <KuiCompiledContext.Provider value={bound}>
          <KuiPlayheadContext.Provider value={playhead}>
            <KuiDelayContext.Provider value={undefined}>
              {gone ? null : <>{travel.overlay}{withPinSpace(content, kind, scroll, layout.zIndex)}</>}
            </KuiDelayContext.Provider>
          </KuiPlayheadContext.Provider>
        </KuiCompiledContext.Provider>
      </KuiDeclarationContext.Provider>
    )
  })
  Component.displayName = name
  return markHost(Component)
}

const KuiView = host<ViewRef, KuiProps>('Kui', 'view', (props, ref) => (
  <Animated.View {...props} ref={ref} />
))

const KuiText = host<TextRef, KuiTextProps>('Kui.Text', 'text', (props, ref) => (
  <Animated.Text {...props} ref={ref} />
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
  <Carousel {...props} {...{ inputs, active }} edge={edge} hostRef={ref} />
)) as KuiCarouselComponent

/** Calls the host's edge, then the app's own handler. */
function tap<E>(edge: () => void, user?: ((event: E) => void) | null) {
  return (event: E) => {
    edge()
    user?.(event)
  }
}

/** A `Pressable` host where press, release or cancel, focus and blur drive `on:`. */
const KuiPressable = host<ViewRef, KuiPressableProps>('Kui.Pressable', 'pressable', (props, ref, edge) => {
  const { onPressIn, onPressOut, onPress, onFocus, onBlur, ...rest } = props
  // Reanimated wraps style callbacks in an array, so Pressable would never call them.
  const PressableHost = typeof rest.style === 'function' ? Pressable : AnimatedPressable
  return (
    <PressableHost
      {...rest}
      ref={ref}
      onPressIn={tap(() => edge('pressIn'), onPressIn)}
      onPressOut={tap(() => edge('pressOut'), onPressOut)}
      onPress={tap(() => edge('press'), onPress)}
      onFocus={tap(() => edge('focus'), onFocus)}
      onBlur={tap(() => edge('blur'), onBlur)}
    />
  )
})

/** Wraps an app in `GestureHandlerRootView` and provides the native context. */
function KuiProvider({ reporter, focused = true, style, ...rest }: Readonly<KuiProviderProps>) {
  useDevice() // keeps the OS subscription for the app's lifetime, so it is not torn down between screens
  const value = useMemo(() => ({ reporter: reporter ?? consoleReporter, focused, gestureRoot: true as const }), [reporter, focused])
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
