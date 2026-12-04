import { forwardRef, useContext, useEffect, useMemo, useRef } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef, ForwardRefExoticComponent, ReactElement, RefAttributes } from 'react'
import type { Text, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { normalizeFx } from '../shared/fx.js'
import type { Fx } from '../shared/fx.js'
import { compileDeclaration } from './compile/index.js'
import { KuiCompiledContext, KuiContext, KuiDeclarationContext, KuiPlayheadContext } from './context.js'
import type { KuiDeclaration } from './context.js'
import { consoleReporter, diagnose } from './diagnostics.js'
import type { Reporter } from './diagnostics.js'
import { usePlayhead } from './playhead/index.js'
import type { KuiController } from './playhead/index.js'

type ViewRef = ComponentRef<typeof View>
type TextRef = ComponentRef<typeof Text>

/** The declaration props shared by `Kui` and `Kui.Text`. */
export interface KuiDeclarationProps {
  /** A `data-kui` string, one step object or an array of steps. */
  fx?: Fx
  /** The same three shapes. If both are set, this one wins and a dev warning is reported. */
  'data-kui'?: Fx
  /** A `useKui` controller. It owns the declaration and the playback; `fx` / `data-kui` beside it are ignored with a dev warning. */
  motion?: KuiController
}

export type KuiProps = ComponentProps<typeof Animated.View> & KuiDeclarationProps
export type KuiTextProps = ComponentProps<typeof Animated.Text> & KuiDeclarationProps
export interface KuiProviderProps extends ComponentProps<typeof GestureHandlerRootView> {
  /** Receives every diagnostic. Defaults to `console.warn` with a `kuinetic:` prefix. */
  reporter?: Reporter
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

/**
 * Resolves `data-kui` over `fx` through `useCompiled` and reports the declaration's and the
 * compiler's diagnostics in dev, each message once per mount. With a `motion` controller the controller's declaration is used as it is (it
 * reported its own diagnostics) and `fx` / `data-kui` are ignored with one warning.
 */
function useDeclaration(
  fx: Fx | undefined, dataKui: Fx | undefined, motion?: KuiController,
): KuiDeclaration | undefined {
  const { reporter } = useContext(KuiContext)
  const own = useCompiled(motion ? undefined : dataKui ?? fx)
  const declaration = motion ? motion.declaration : own
  const both = fx !== undefined && dataKui !== undefined
  const shadowed = motion !== undefined && (fx !== undefined || dataKui !== undefined)

  const reported = useRef(new Set<string>())
  useEffect(() => {
    if (!__DEV__) return
    for (const message of messagesFor(declaration, motion !== undefined, both, shadowed)) {
      if (reported.current.has(message)) continue
      reported.current.add(message)
      reporter.warn(message)
    }
  }, [declaration, motion, both, shadowed, reporter])
  return declaration
}

function host<Ref, Props extends KuiDeclarationProps>(
  name: string,
  render: (props: Omit<Props, keyof KuiDeclarationProps>, ref: ForwardedRef<Ref>) => ReactElement,
) {
  const Component = forwardRef<Ref, Props>(({ fx, 'data-kui': dataKui, motion, ...rest }, ref) => {
    const declaration = useDeclaration(fx, dataKui, motion)
    const own = usePlayhead(motion ? undefined : declaration, !motion)
    return (
      <KuiDeclarationContext.Provider value={declaration?.parsed}>
        <KuiCompiledContext.Provider value={declaration?.compiled}>
          <KuiPlayheadContext.Provider value={motion ?? own}>
            {render(rest as Omit<Props, keyof KuiDeclarationProps>, ref)}
          </KuiPlayheadContext.Provider>
        </KuiCompiledContext.Provider>
      </KuiDeclarationContext.Provider>
    )
  })
  Component.displayName = name
  return Component
}

const KuiView = host<ViewRef, KuiProps>('Kui', (props, ref) => (
  <Animated.View {...props} ref={ref} />
))

const KuiText = host<TextRef, KuiTextProps>('Kui.Text', (props, ref) => (
  <Animated.Text {...props} ref={ref} />
))

/** Wraps an app in `GestureHandlerRootView` and provides the native context. */
function KuiProvider({ reporter, style, ...rest }: Readonly<KuiProviderProps>) {
  const value = useMemo(() => ({ reporter: reporter ?? consoleReporter }), [reporter])
  return (
    <KuiContext.Provider value={value}>
      <GestureHandlerRootView style={style ?? { flex: 1 }} {...rest} />
    </KuiContext.Provider>
  )
}

/** A `Animated.View` that animates from `fx` (or `data-kui`). */
export const Kui: ForwardRefExoticComponent<KuiProps & RefAttributes<ViewRef>> & {
  Text: ForwardRefExoticComponent<KuiTextProps & RefAttributes<TextRef>>
  Provider: typeof KuiProvider
} = Object.assign(KuiView, { Text: KuiText, Provider: KuiProvider })

/**
 * Compiles `fx` (a string, one step object or an array of steps) and returns the controller to
 * attach with `<Kui motion={controller}>`. It starts idle at 0: call `play()` to run. `fx` here is
 * the declaration; the attached host does not read its own. Re-compiles when `fx` changes by value.
 */
export function useKui(fx: Fx): KuiController {
  return usePlayhead(useDeclaration(fx, undefined), false)
}
