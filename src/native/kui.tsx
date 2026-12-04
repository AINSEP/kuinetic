import { forwardRef, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef, ForwardRefExoticComponent, ReactElement, ReactNode, RefAttributes } from 'react'
import { Pressable } from 'react-native'
import type { Text, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { normalizeFx } from '../shared/fx.js'
import type { Fx } from '../shared/fx.js'
import { KuiDelayContext, markHost, useCascade } from './cascade.js'
import { resolveNativeActivation, startsOnMount, useDirector } from './activation.js'
import type { Director, Edge } from './activation.js'
import { compileDeclaration } from './compile/index.js'
import { KuiCompiledContext, KuiContext, KuiDeclarationContext, KuiPlayheadContext } from './context.js'
import type { KuiDeclaration } from './context.js'
import { useDevice } from './device.js'
import { consoleReporter, diagnose } from './diagnostics.js'
import type { Reporter } from './diagnostics.js'
import { usePlayhead } from './playhead/index.js'
import { bindRenderers } from './renderers.js'
import type { HostKind, KuiParts } from './renderers.js'
import { useHostStyle } from './style.js'
import type { StyleLike } from './style.js'
import type { KuiController } from './playhead/index.js'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

type ViewRef = ComponentRef<typeof View>
type TextRef = ComponentRef<typeof Text>

/** The declaration and runtime props shared by the native hosts. */
export interface KuiDeclarationProps {
  /** A `data-kui` string, one step object or an array of steps. */
  fx?: Fx
  /** The same three shapes. If both are set, this one wins and a dev warning is reported. */
  'data-kui'?: Fx
  /** A `useKui` controller. It owns the declaration and the playback; `fx` / `data-kui` beside it are ignored with a dev warning. */
  motion?: KuiController
  /** Named React content for effects that render into parts. */
  parts?: KuiParts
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
  const messages = [...diagnose(declaration.parsed), ...declaration.compiled.diagnostics]
  return both ? ['both `fx` and `data-kui` are set: `data-kui` wins', ...messages] : messages
}

/** Normalizes and compiles `fx` once per distinct value (not per render); `undefined` without one. */
function useCompiled(chosen: Fx | undefined): KuiDeclaration | undefined {
  const key = chosen === undefined ? undefined : keyOf(chosen)
  const cache = useRef<{ key: string } & KuiDeclaration>(undefined)
  if (key === undefined) cache.current = undefined
  else if (cache.current?.key !== key) {
    const parsed = normalizeFx(chosen!)
    cache.current = { key, parsed, compiled: compileDeclaration(parsed) }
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
  fx: Fx | undefined, dataKui: Fx | undefined, motion?: KuiController,
): KuiDeclaration | undefined {
  const own = useCompiled(motion ? undefined : dataKui ?? fx)
  const declaration = motion ? motion.declaration : own
  const both = fx !== undefined && dataKui !== undefined
  const shadowed = motion !== undefined && (fx !== undefined || dataKui !== undefined)
  const messages = useMemo(() => messagesFor(declaration, motion !== undefined, both, shadowed), [declaration, motion, both, shadowed])
  useWarnings(messages)
  return declaration
}

function useBoundDeclaration(declaration: KuiDeclaration | undefined, kind: HostKind, parts: KuiParts | undefined, styleFunction: boolean) {
  const bound = useMemo(() => declaration && bindRenderers(declaration.compiled, { kind, parts, styleFunction }), [declaration, kind, parts, styleFunction])
  useWarnings(bound?.diagnostics)
  return bound?.compiled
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

function host<Ref, Props extends KuiDeclarationProps>(
  name: string,
  kind: HostKind,
  render: (props: Omit<Props, keyof KuiDeclarationProps>, ref: ForwardedRef<Ref>, edge: (edge: Edge) => void) => ReactElement,
) {
  const Component = forwardRef<Ref, Props>(({ fx, 'data-kui': dataKui, motion, parts, present = true, onExited, ...rest }, ref) => {
    const declaration = useDeclaration(fx, dataKui, motion)
    const authoredStyle = (rest as { style?: StyleLike }).style
    const bound = useBoundDeclaration(declaration, kind, parts, typeof authoredStyle === 'function')
    const spec = useMemo(() => resolveNativeActivation(declaration?.parsed.activation), [declaration])
    const mountedPresent = useRef(present).current // absent at mount: nothing plays until it enters
    const { delay, children } = useCascade(declaration, (rest as { children?: ReactNode }).children)
    const own = usePlayhead(motion ? undefined : declaration, !motion && mountedPresent && startsOnMount(spec), delay)
    const playhead = motion ?? own
    const director = useDirector(declaration, spec, playhead)
    const gone = usePresence(present, onExited, playhead, director)
    const style = useHostStyle(bound, authoredStyle, playhead)
    return (
      <KuiDeclarationContext.Provider value={declaration?.parsed}>
        <KuiCompiledContext.Provider value={bound}>
          <KuiPlayheadContext.Provider value={playhead}>
            <KuiDelayContext.Provider value={undefined}>
              {gone ? null : render({ ...rest, children, style } as Omit<Props, keyof KuiDeclarationProps>, ref, director.edge)}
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

/** Calls the host's edge, then the app's own handler. */
function tap<E>(edge: () => void, user?: ((event: E) => void) | null) {
  return (event: E) => {
    edge()
    user?.(event)
  }
}

/** An `Animated` `Pressable` host: press, release or cancel, focus and blur drive `on:`. */
const KuiPressable = host<ViewRef, KuiPressableProps>('Kui.Pressable', 'pressable', (props, ref, edge) => {
  const { onPressIn, onPressOut, onPress, onFocus, onBlur, ...rest } = props
  return (
    <AnimatedPressable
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
  const value = useMemo(() => ({ reporter: reporter ?? consoleReporter, focused }), [reporter, focused])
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
  Provider: typeof KuiProvider
} = Object.assign(KuiView, { Text: KuiText, Pressable: KuiPressable, Provider: KuiProvider })

/**
 * Compiles `fx` (a string, one step object or an array of steps) and returns the controller to
 * attach with `<Kui motion={controller}>`. It starts idle at 0: call `play()` to run. `fx` here is
 * the declaration; the attached host does not read its own. Re-compiles when `fx` changes by value.
 */
export function useKui(fx: Fx): KuiController {
  return usePlayhead(useDeclaration(fx, undefined), false)
}
