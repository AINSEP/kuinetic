/**
 * `kuinetic/native`: the React Native entry.
 *
 * `Kui` hosts a declaration (`fx` / `data-kui`: a string, one step object or an array of steps);
 * `Kui.Text` is its text twin and `Kui.Provider` the app root. Compile and playback land in later
 * commits, so a host resolves and validates its declaration but does not animate yet.
 */
export type { EffectName, Fx, FxStep } from '../shared/fx.js'
export { Kui } from './kui.js'
export type { KuiDeclarationProps, KuiProps, KuiProviderProps, KuiTextProps } from './kui.js'
export type { Reporter } from './diagnostics.js'
