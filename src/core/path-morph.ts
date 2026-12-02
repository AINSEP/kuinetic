/**
 * SVG path interpolation. The implementation lives in `src/shared/path/morph.ts`, a host-free
 * leaf a native renderer can reuse; this module keeps the original import path and exports.
 */
export { createMorph, normaliseCount, parsePath, splitCubic, toPathData } from '../shared/path/morph.js'
export type { Cubic } from '../shared/path/morph.js'
