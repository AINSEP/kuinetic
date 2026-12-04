import { CHANNEL } from '../../core/types.js'
import type { Preset, Primitive } from '../../core/types.js'
import type { Registry } from '../../core/registry.js'
import {
  AMBIENT_DRIFT_PARAMETERS,
  AMBIENT_PRESET_DESCRIPTORS,
  AMBIENT_PULSE_PARAMETERS,
} from '../../shared/motion/ambient.js'
import { AMBIENT_FLOAT_DESCRIPTOR, AMBIENT_ORBIT_DESCRIPTOR, AMBIENT_TINT_DESCRIPTOR } from '../../shared/motion/loops.js'
import { presetFromDescriptor } from './descriptor-bindings.js'
import { cssPrimitive } from './shared.js'

// `--kui-ambient-c1`..`--kui-ambient-c4` are section J's shared palette, deliberately one namespace
// across both colour primitives below so an outer `aurora from:` still tints a nested `starfield`.
// The `ambient-` prefix is the whole point: the unprefixed `--kui-c1`/`--kui-c2` these used to write
// are read by `shine-sweep` (interaction.css) and `confetti-burst` (feedback.css) too, and custom
// properties inherit — so `<section data-kui="aurora from:red">` silently recoloured every
// descendant carrying either of those. Prefixed, the palette reaches only rules that opt into it.
//
// Each ambient rule still falls back to the bare `--kui-cN` behind the prefixed name, so a page that
// hand-sets `--kui-c1` to tint an ambient effect (demo/motif-blueprint.html does) keeps working. The
// library no longer writes those names itself, which is what closed the leak.
//
// Empty defaults, the same convention as `beam-border`'s `color:` (interaction.ts): unauthored means
// absent from the resolved output, so each rule's own hardcoded fallback stays in force and no
// existing page changes colour. `--kui-ambient-c3`/`--kui-ambient-c4` stay author-set by hand.
/**
 * Continuous ambient motion never shortens to 1ms under reduced motion — a 1ms aurora is
 * meaningless, so every primitive here declares `reducedMotion: 'disable'` and starts on
 * `load` rather than waiting on a scroll-triggered `enter`.
 */
export const AMBIENT_PRIMITIVES: Primitive[] = [
  cssPrimitive('ambient-gradient', [CHANNEL.background], {
    parameters: AMBIENT_DRIFT_PARAMETERS,
    defaultActivation: 'load',
    reducedMotion: 'disable',
    perfClass: 'continuous',
  }),
  /*
   * `gradient-rotate-border` and `gradient-border` are not background fills, and a second
   * primitive is how this catalog says so — the same reason `ambient-tint` exists beside
   * `ambient-gradient` above. Channels are per-primitive, so a different channel set means a
   * different primitive; folding these into `ambient-gradient` would make `gradient-mesh` and
   * `aurora` claim a mask and a box they never touch, and `aurora, pin` would start reporting a
   * conflict that isn't there.
   *
   * What the ring rules actually write (`ambient.css`) beyond the gradient: `mask` +
   * `mask-composite`, which subtract the element's own content box to leave a ring — the same
   * physical property `media-mask` claims under the `'mask'` channel — and `position: relative`
   * plus a `padding` that *is* the ring's thickness — `position` as `pin` and `background-media`
   * claim it, `padding` as `header-shrink` does. Declared only as `background`, a
   * `gradient-border, pin-section` pair composed silently while both decided the host's
   * `position`, and `gradient-border, mask-reveal` while both wrote `mask`.
   */
  cssPrimitive('ambient-gradient-ring', [CHANNEL.background, 'mask', 'position', 'padding'], {
    parameters: AMBIENT_DRIFT_PARAMETERS,
    defaultActivation: 'load',
    reducedMotion: 'disable',
    perfClass: 'continuous',
  }),
  cssPrimitive('ambient-tint', [CHANNEL.background], {
    parameters: AMBIENT_TINT_DESCRIPTOR.parameters,
    defaultActivation: 'load',
    reducedMotion: 'disable',
    perfClass: 'continuous',
  }),
  cssPrimitive('ambient-float', [CHANNEL.translate], {
    parameters: AMBIENT_FLOAT_DESCRIPTOR.parameters,
    defaultActivation: 'load',
    reducedMotion: 'disable',
    perfClass: 'continuous',
  }),
  cssPrimitive('ambient-orbit', [CHANNEL.rotate], {
    parameters: AMBIENT_ORBIT_DESCRIPTOR.parameters,
    defaultActivation: 'load',
    reducedMotion: 'disable',
    perfClass: 'continuous',
  }),
  cssPrimitive('ambient-pulse', [CHANNEL.scale, CHANNEL.opacity], {
    parameters: AMBIENT_PULSE_PARAMETERS,
    defaultActivation: 'load',
    reducedMotion: 'disable',
    perfClass: 'continuous',
  }),
]

/**
 * The fifteen ambient names, built from the shared descriptors. `noise-overlay` was cut
 * 2026-08-26 (human call — the rewritten version wasn't useful) and stays out: to revive it, add
 * a descriptor row, uncomment the matching rule + @keyframes in ambient.css, restore the
 * docs/catalog.md entry, and regenerate presets.generated.css.
 */
export const AMBIENT_PRESETS: Preset[] = AMBIENT_PRESET_DESCRIPTORS.map(presetFromDescriptor)

/**
 * Register catalog section J (ambient backgrounds) into a registry.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in registered primitives and presets; O(1) extra space.
 * @overallScore 100
 */
export function registerAmbient(registry: Registry): Registry {
  return registry.registerPrimitives(AMBIENT_PRIMITIVES).registerPresets(AMBIENT_PRESETS)
}
