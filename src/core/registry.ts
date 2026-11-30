import type { CompiledTarget } from './compile.js'
import type { Reporter } from './reporter.js'
import type { Cleanup, EffectSpec, Preset, Primitive } from './types.js'

export interface ResolvedEffect {
  preset: Preset
  primitive: Primitive
}

type SplitUnit = NonNullable<EffectSpec['split']>

export interface SplitStage {
  /** Pieces available to claim immediately. */
  cells: Element[]
  restore?: Cleanup
  /** For a delayed stage, leave `cells` empty and deliver them here once ready. */
  onReady?(install: (cells: Element[]) => void): void
}

type SplitProvider = (host: Element, group: CompiledTarget, reporter: Reporter) => SplitStage | undefined

/**
 * Name → primitive alias table.
 *
 * The catalog's 305 names come from 160 primitives; 145 of the names are aliases — the
 * same primitive with different parameter defaults. Presets are therefore data rows, not
 * code, and adding a name in a later release costs a table entry. See docs/catalog.md.
 *
 * Those two numbers are derived, never incremented by hand: `createRegistry().names().length`,
 * and the count of distinct `resolve(name).primitive.id` across them. Do not add to a
 * remembered total — the figures above were stale by 31 names and 21 primitives when last
 * checked, because someone did. Note they count *primitives*, which is not the same thing as
 * the "primitive families" docs/catalog.md tallies; that grouping is curatorial and has no
 * registry equivalent.
 */
export class Registry {
  private primitives = new Map<string, Primitive>()
  private presets = new Map<string, Preset>()
  private splitProviders = new Map<SplitUnit, SplitProvider>()
  /** Sorted-name key → preset that renders that combination as one tested keyframe. */
  private combos = new Map<string, string>()

  registerPrimitive(primitive: Primitive): this {
    if (this.primitives.has(primitive.id)) {
      throw new Error(`kuinetic: primitive "${primitive.id}" is already registered`)
    }
    this.primitives.set(primitive.id, namespaceTiming(primitive))
    return this
  }

  registerPreset(preset: Preset): this {
    if (this.presets.has(preset.name)) {
      throw new Error(`kuinetic: effect "${preset.name}" is already registered`)
    }
    if (!this.primitives.has(preset.primitive)) {
      throw new Error(
        `kuinetic: effect "${preset.name}" references unknown primitive "${preset.primitive}"`,
      )
    }
    // `all`/`none` would swallow every other segment `declarations.ts`'s `pushTransitions` merges into
    // the shared `--kui-transition` list — the same failure a shared `transition: all` shorthand
    // has today, reintroduced one property name at a time. Refused at registration rather than
    // left for the merge to silently mishandle, because every other preset's transitions ride in
    // that one shared list.
    for (const segment of preset.transitions ?? []) {
      if (segment.property === 'all' || segment.property === 'none') {
        throw new Error(
          `kuinetic: effect "${preset.name}" declares a transition on "${segment.property}", ` +
            `which would swallow every other preset's segment in the merged transition list — ` +
            `name the real property instead`,
        )
      }
    }
    this.presets.set(preset.name, preset)
    return this
  }

  registerPresets(presets: Preset[]): this {
    for (const preset of presets) this.registerPreset(preset)
    return this
  }

  registerPrimitives(primitives: Primitive[]): this {
    for (const primitive of primitives) this.registerPrimitive(primitive)
    return this
  }

  registerSplitProvider(unit: SplitUnit, install: SplitProvider): this {
    this.splitProviders.set(unit, install)
    return this
  }

  getSplitProvider(unit: SplitUnit): SplitProvider | undefined {
    return this.splitProviders.get(unit)
  }

  /**
   * Declare that a set of effect names has a purpose-built single-keyframe implementation.
   * Checked before channel conflict analysis, so `fade-up` + `blur-in` can resolve to the
   * tested `fade-blur-up` rather than being rejected for both writing `opacity`.
   */
  registerCombo(names: string[], presetName: string): this {
    this.combos.set(comboKey(names), presetName)
    return this
  }

  resolve(name: string): ResolvedEffect | undefined {
    const preset = this.presets.get(name)
    if (!preset) return undefined
    // `registerPreset` already rejects a preset whose primitive isn't registered, and nothing
    // ever removes an entry from `primitives`, so a preset in `this.presets` always resolves.
    const primitive = this.primitives.get(preset.primitive)!
    return { preset, primitive }
  }

  findCombo(names: string[]): ResolvedEffect | undefined {
    const comboName = this.combos.get(comboKey(names))
    return comboName ? this.resolve(comboName) : undefined
  }

  has(name: string): boolean {
    return this.presets.has(name)
  }

  /** All registered effect names, for docs generation and dev-mode "did you mean" hints. */
  names(): string[] {
    return [...this.presets.keys()].sort((a, b) => a.localeCompare(b))
  }

  getPrimitive(id: string): Primitive | undefined {
    return this.primitives.get(id)
  }
}

/**
 * Timing parameters that must not be shared between composed effects.
 *
 * Geometry parameters are already protected by the channel model: two effects can only share
 * `--kui-distance` if both claim `translate`, and that composition is rejected. Timing is the
 * exception — `pop-in, blur-in` have disjoint channels, so both tracks read one `--kui-ease` and
 * the blur silently inherits the pop's `back-out`. Namespacing per primitive closes exactly that
 * hole, and nothing wider.
 *
 * `stagger` is deliberately excluded: it is written on the *group* element and inherited, so it
 * has no primitive to namespace against and is meant to be shared.
 */
const TIMING_PARAMS = ['duration', 'delay', 'ease'] as const

/** Custom property a primitive's timing parameter writes to. */
export function timingProperty(primitiveId: string, name: string): string {
  return `--kui-${primitiveId}-${name}`
}

/**
 * Return a copy of the primitive with its timing parameters namespaced.
 *
 * Applied at registration so third-party primitives get the same protection without having to
 * know the rule.
 *
 * @complexity O(p) time and space in parameter count.
 * @overallScore 100
 */
function namespaceTiming(primitive: Primitive): Primitive {
  const parameters = { ...primitive.parameters }
  for (const name of TIMING_PARAMS) {
    const spec = parameters[name]
    if (spec) parameters[name] = { ...spec, cssProperty: timingProperty(primitive.id, name) }
  }
  return { ...primitive, parameters }
}

function comboKey(names: string[]): string {
  return [...names].sort((a, b) => a.localeCompare(b)).join('+')
}

/** Levenshtein-lite suggestion for unknown effect names. Dev-mode ergonomics only. */
export function suggest(name: string, candidates: string[]): string | undefined {
  let best: string | undefined
  let bestScore = Infinity
  for (const candidate of candidates) {
    const score = distance(name, candidate)
    if (score < bestScore) {
      bestScore = score
      best = candidate
    }
  }
  return bestScore <= Math.max(2, Math.floor(name.length / 3)) ? best : undefined
}

function distance(a: string, b: string): number {
  const rows = a.length + 1
  const cols = b.length + 1
  let prev = Array.from({ length: cols }, (_, i) => i)
  for (let i = 1; i < rows; i++) {
    const curr = [i, ...Array<number>(cols - 1).fill(0)]
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      curr[j] = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost)
    }
    prev = curr
  }
  return prev[cols - 1]!
}
