import { presetFromDescriptor } from '../../core/descriptor-bindings.js'
import type { Preset } from '../../core/types.js'
import { SCROLL_MECHANICS_PRESET_DESCRIPTORS } from '../../shared/scroll/mechanics.js'

export const SCROLL_PRESETS: Preset[] = SCROLL_MECHANICS_PRESET_DESCRIPTORS.map(presetFromDescriptor)
