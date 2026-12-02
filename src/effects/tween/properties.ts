import { TWEEN_GROUP_ORDER, TWEEN_VOCABULARY, tweenSpec } from '../../shared/tween/properties.js'
import type { TweenGroup } from '../../shared/tween/properties.js'
import type { ParamSpec, ParameterSchema } from '../../core/types.js'

/**
 * The web half of the generic tween's vocabulary. The allowlist itself — property names, groups,
 * identities, value grammar, unit coercion and slot validation — lives in
 * `src/shared/tween/properties.ts`; this file adds the custom-property name each key feeds.
 * See `src/css/tween.css`, where each group's block is written out, including what the identity
 * fallbacks mean for an axis the author did not name.
 */
export {
  TWEEN_GROUP_CHANNELS,
  TWEEN_GROUP_ORDER,
  withImpliedUnit,
} from '../../shared/tween/properties.js'
export type { TweenGroup } from '../../shared/tween/properties.js'

interface TweenProperty {
  group: TweenGroup
  spec: ParamSpec
}

/**
 * Each row's custom property is always `--kui-tween-<key>` and is deliberately *not* namespaced per
 * primitive: `tween` and `tween-from` read the same `--kui-tween-x`, because they are the two
 * directions of one effect, and they cannot collide on an element — both claim the same channel
 * for the same key, so `core/channels.ts` rejects the pair before either is compiled. `default` is
 * always the property's identity, so a rejected `x:banana` leaves `--kui-tween-x` unset and
 * `tween.css`'s own `var()` fallback takes over.
 */
export const TWEEN_PROPERTIES: Readonly<Record<string, TweenProperty>> = Object.fromEntries(
  Object.entries(TWEEN_VOCABULARY).map(([key, { group }]) => [key, { group, spec: tweenSpec(key, `--kui-tween-${key}`) }]),
)

/**
 * The tween's parameter schema, declared statically even though which keys *matter* varies per
 * attribute.
 *
 * Every key is always declared, so an author who mistypes one gets `resolveParams`' ordinary
 * `unknown parameter "opactiy" (known: ...)` warning listing the whole vocabulary, exactly as they
 * would on any other effect. Declaring only the keys a given attribute used would have produced a
 * "known:" list containing nothing but the author's own typo-free keys, which is the least useful
 * form that message could take.
 */
export const TWEEN_SCHEMA: ParameterSchema = Object.fromEntries(
  [
    ...Object.entries(TWEEN_PROPERTIES).map(([key, entry]) => [key, entry.spec]),
    ...TWEEN_GROUP_ORDER.map((group) => [`${group}-ease`, {
      type: 'easing', default: 'ease-out', cssProperty: `--kui-tween-${group}-ease`,
    }]),
  ],
)
