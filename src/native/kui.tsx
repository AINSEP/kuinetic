import { forwardRef, useContext, useEffect, useMemo, useRef } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef, ForwardRefExoticComponent, ReactElement, RefAttributes } from 'react'
import type { Text, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { normalizeFx } from '../shared/fx.js'
import type { Fx } from '../shared/fx.js'
import type { ParsedValue } from '../shared/types.js'
import { KuiContext, KuiDeclarationContext } from './context.js'
import { consoleReporter, diagnose } from './diagnostics.js'
import type { Reporter } from './diagnostics.js'

type ViewRef = ComponentRef<typeof View>
type TextRef = ComponentRef<typeof Text>

/** The declaration props shared by `Kui` and `Kui.Text`. */
export interface KuiDeclarationProps {
  /** A `data-kui` string, one step object or an array of steps. */
  fx?: Fx
  /** The same three shapes. If both are set, this one wins and a dev warning is reported. */
  'data-kui'?: Fx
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
 * Resolves `data-kui` over `fx` through `normalizeFx`, once per distinct value (not per render),
 * and reports the declaration's diagnostics in dev, each message once per mount.
 */
function useDeclaration(fx: Fx | undefined, dataKui: Fx | undefined): ParsedValue | undefined {
  const { reporter } = useContext(KuiContext)
  const chosen = dataKui ?? fx
  const key = chosen === undefined ? undefined : keyOf(chosen)
  const cache = useRef<{ key: string; parsed: ParsedValue }>(undefined)
  if (key === undefined) cache.current = undefined
  else if (cache.current?.key !== key) cache.current = { key, parsed: normalizeFx(chosen!) }
  const parsed = cache.current?.parsed
  const both = fx !== undefined && dataKui !== undefined

  const reported = useRef(new Set<string>())
  useEffect(() => {
    if (!__DEV__ || !parsed) return
    const messages = diagnose(parsed)
    if (both) messages.unshift('both `fx` and `data-kui` are set: `data-kui` wins')
    for (const message of messages) {
      if (reported.current.has(message)) continue
      reported.current.add(message)
      reporter.warn(message)
    }
  }, [parsed, both, reporter])
  return parsed
}

function host<Ref, Props extends KuiDeclarationProps>(
  name: string,
  render: (props: Omit<Props, keyof KuiDeclarationProps>, ref: ForwardedRef<Ref>) => ReactElement,
) {
  const Component = forwardRef<Ref, Props>(({ fx, 'data-kui': dataKui, ...rest }, ref) => {
    const parsed = useDeclaration(fx, dataKui)
    return (
      <KuiDeclarationContext.Provider value={parsed}>
        {render(rest as Omit<Props, keyof KuiDeclarationProps>, ref)}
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
