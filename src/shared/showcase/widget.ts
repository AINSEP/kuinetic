import type { JavascriptPrimitiveDescriptor } from '../motion/descriptors.js'

type WidgetSpec = Pick<JavascriptPrimitiveDescriptor, 'channels' | 'parameters' | 'perfClass'>

/** The common lifecycle of showcase widgets. */
export function widgetDescriptor(id: string, spec: WidgetSpec): JavascriptPrimitiveDescriptor {
  return {
    id,
    ...spec,
    timelines: ['time'],
    activations: ['load'],
    defaultActivation: 'load',
    reducedMotion: 'shorten',
  }
}
