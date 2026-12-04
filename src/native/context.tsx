import { createContext } from 'react'
import type { KuiController } from './playhead/index.js'
import type { ParsedValue } from '../shared/types.js'
import type { CompiledDeclaration } from './compile/index.js'
import { consoleReporter } from './diagnostics.js'
import type { Reporter } from './diagnostics.js'

/** App-wide native context. Later commits add viewport here; OS reduced motion and app state live in `device.ts`. */
export interface KuiContextValue {
  readonly reporter: Reporter
  /** Whether the screen the app is showing is focused; `false` pauses motion like a background app. */
  readonly focused: boolean
}

/** What `Kui` sees outside a `Kui.Provider`. */
export const KuiContext = createContext<KuiContextValue>({ reporter: consoleReporter, focused: true })

/**
 * The declaration a `Kui` resolved, for the layers below it (compile and playback land in later
 * commits). `undefined` when the node has no `fx`.
 */
export const KuiDeclarationContext = createContext<ParsedValue | undefined>(undefined)

/** The compiled form of that declaration (steps, absolute timing, support), for the playhead in commit 5. */
export const KuiCompiledContext = createContext<CompiledDeclaration | undefined>(undefined)

/** A resolved declaration: what the author wrote and what the compiler made of it. */
export interface KuiDeclaration {
  parsed: ParsedValue
  compiled: CompiledDeclaration
}

/** The playhead driving this host (its own, or the `motion` controller it was given), for the style layers. */
export const KuiPlayheadContext = createContext<KuiController | undefined>(undefined)
