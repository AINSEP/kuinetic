import { createContext, useContext, useEffect, useRef } from 'react'
import type { KuiController } from './playhead/index.js'
import type { ParsedValue } from '../shared/types.js'
import type { CompiledDeclaration, prepareDeclaration } from './compile/index.js'
import { consoleReporter } from './diagnostics.js'
import type { Reporter } from './diagnostics.js'
import type { ScrollViewport } from './visibility.js'

/** App-wide native context. OS reduced motion and app state live in `device.ts`. */
export interface KuiContextValue {
  readonly reporter: Reporter
  readonly gestureRoot?: true
  readonly locale?: string
  /** Whether the screen the app is showing is focused; `false` pauses motion like a background app. */
  readonly focused: boolean
}

/** What `Kui` sees outside a `Kui.Provider`. */
export const KuiContext = createContext<KuiContextValue>({ reporter: consoleReporter, focused: true })

/** Inherited holds and speed override for native timed motion. */
export const KuiPlaybackScope = createContext<{ paused: boolean; rate?: number; id?: symbol }>({ paused: false })

/** A switcher replay request consumed by the stage host, not by its children. */
export const KuiStageReplay = createContext(0)

/** The nearest library scroll viewport, if any. */
export const KuiScrollContext = createContext<ScrollViewport | null>(null)

/**
 * The declaration a `Kui` resolved, for the layers below it (compile and playback land in later
 * commits). `undefined` when the node has no `fx`.
 */
export const KuiDeclarationContext = createContext<ParsedValue | undefined>(undefined)

/** The host's compiled steps and their bound targets, for its renderer layers. */
export const KuiCompiledContext = createContext<CompiledDeclaration | undefined>(undefined)

/** The parsed declaration and host-independent playback plan used by a controller. */
export interface KuiDeclaration {
  parsed: ParsedValue
  compiled: CompiledDeclaration
  prepared?: ReturnType<typeof prepareDeclaration>
}

/** The playhead driving this host (its own, or the `motion` controller it was given), for the style layers. */
export const KuiPlayheadContext = createContext<KuiController | undefined>(undefined)

/** Report each development diagnostic once per mount. */
export function useWarnings(messages: readonly string[] | undefined): void {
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
