import type { ParameterSchema } from '../../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor, TrackSet } from '../../motion/descriptors.js'

/**
 * Cube and flip scenes: the 3D transform family that needs no renderer of its own. The rows,
 * the keyframe tracks, the six-face layout and the flip card's face state live here as data and
 * decisions. Creating the faces, stamping attributes and `preserve-3d` compositing stay in the
 * web; so do the pointer listeners that drive a hover flip.
 */

const literal = (value: string) => ({ literal: value })
const param = (name: string, fallback?: string) => ({ param: name, ...(fallback ? { fallback } : {}) })

/**
 * `flip-face`: writes the whole `transform` shorthand (the `skew` channel) because
 * `perspective()` only exists as a transform function, and two presets pin a transform origin.
 */
export const FLIP_FACE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'flip-face',
  channels: ['skew', 'transform-origin'],
  parameters: {
    angle: { type: 'angle', default: '180deg', cssProperty: '--kui-from-angle' },
    perspective: { type: 'length', default: '1200px', cssProperty: '--kui-perspective' },
    parts: { type: 'keyword', default: '', keywords: ['cube'], cssProperty: '' },
    tumble: { type: 'keyword', default: '', keywords: ['true', 'false'], cssProperty: '' },
  } as const satisfies ParameterSchema,
}

export const PAGE_REVEAL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'page-reveal',
  channels: ['opacity', 'translate'],
  parameters: {
    distance: { type: 'length', default: '40px', cssProperty: '--kui-distance' },
  } as const satisfies ParameterSchema,
}

export const WIPE_DESCRIPTOR: PrimitiveDescriptor = { id: 'wipe', channels: ['clip'], parameters: {} }

export const BAR_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'bar',
  channels: ['scale', 'transform-origin'],
  parameters: {
    from: { type: 'number', default: '0', cssProperty: '--kui-bar-from' },
  } as const satisfies ParameterSchema,
}

/**
 * `card-toggle`: a state, not an animation. The face change is a CSS transition keyed off the
 * control's `aria-pressed`, so it has no track and is not a `css-keyframes` primitive; its
 * parameters are complete here rather than layered over the shared timing defaults.
 */
export const CARD_TOGGLE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'card-toggle',
  channels: ['rotate', 'discrete', 'subtree'],
  parameters: {
    duration: { type: 'time', default: '700ms', cssProperty: '--kui-duration' },
    delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
    ease: { type: 'easing', default: 'ease-in-out', cssProperty: '--kui-ease' },
    perspective: { type: 'length', default: '1600px', cssProperty: '--kui-perspective' },
    trigger: {
      type: 'keyword',
      default: 'click',
      cssProperty: '--kui-flip-trigger',
      keywords: ['click', 'hover', 'hover-latch', 'hover-toggle'],
    },
  } as const satisfies ParameterSchema,
  timelines: ['time'],
  activations: ['load'],
  perfClass: 'compositor',
  reducedMotion: 'disable',
}

/** A preset row plus the two structural facts the 3D scenes declare about their subtree. */
export interface ThreeDPresetDescriptor extends PresetDescriptor {
  /** Branches on `:has(> :nth-child(2))`, so it must keep its own children. */
  readonly requiresOwnSubtree?: boolean
  /** Establishes a 3D rendering context for its children. */
  readonly establishes3d?: boolean
}

/**
 * The 3D and page-transition rows in catalog order. `card-flip-*` are `to`-only keyframes, so
 * they are not cloaked; `fold-panel` and `loading-bar` start collapsed, so they are.
 */
export const THREE_D_PRESET_DESCRIPTORS: readonly ThreeDPresetDescriptor[] = [
  { name: 'card-flip-y', primitive: 'flip-face', track: 'kui-card-flip-y', requiresOwnSubtree: true, establishes3d: true },
  { name: 'card-flip-x', primitive: 'flip-face', track: 'kui-card-flip-x', requiresOwnSubtree: true, establishes3d: true },
  { name: 'cube-rotate', primitive: 'flip-face', track: 'kui-cube-rotate', params: { angle: '90deg' }, establishes3d: true },
  {
    name: 'book-page-turn',
    primitive: 'flip-face',
    track: 'kui-book-page-turn',
    params: { angle: '-160deg', duration: '900ms' },
    establishes3d: true,
  },
  {
    name: 'fold-panel',
    phase: 'entrance',
    primitive: 'flip-face',
    track: 'kui-fold-panel',
    params: { angle: '-90deg' },
    cloak: true,
    establishes3d: true,
  },
  { name: 'page-fade', primitive: 'page-reveal', track: 'kui-page-fade', cloak: true },
  { name: 'page-slide', primitive: 'page-reveal', track: 'kui-page-slide', cloak: true },
  { name: 'curtain-wipe', primitive: 'wipe', track: 'kui-curtain-wipe', params: { duration: '800ms' }, cloak: true },
  { name: 'loading-bar', phase: 'entrance', primitive: 'bar', track: 'kui-loading-bar', cloak: true },
  { name: 'flip-card', phase: 'state', primitive: 'card-toggle', requiresOwnSubtree: true, establishes3d: true },
]

/** `transform: perspective(...) <rotation>(angle)`; `fallback` is the track's own resting angle. */
const turn = (id: string, stop: 'from' | 'to', axis: 'rotateX' | 'rotateY', fallback: string): TrackDescriptor => ({
  id,
  stops: [
    {
      at: stop,
      declarations: [
        {
          property: 'transform',
          values: [
            { fn: 'perspective', arg: param('perspective') },
            { fn: axis, arg: param('angle', fallback) },
          ],
        },
      ],
    },
  ],
})

/** The cube's tumble: a full turn on all three axes, starting tipped back 20 degrees. */
const tumble: TrackDescriptor = {
  id: 'kui-cube-tumble',
  stops: ['from', 'to'].map((at) => {
    const [x, y, z] = at === 'from' ? ['-20deg', '0deg', '0deg'] : ['340deg', '360deg', '360deg']
    return {
      at: at as 'from' | 'to',
      declarations: [
        {
          property: 'transform',
          values: [
            { fn: 'perspective', arg: param('perspective') },
            { fn: 'rotateX', arg: literal(x!) },
            { fn: 'rotateY', arg: literal(y!) },
            { fn: 'rotateZ', arg: literal(z!) },
          ],
        },
      ],
    }
  }),
}

export const THREE_D_TRACK_SETS: readonly TrackSet[] = [
  {
    primitive: FLIP_FACE_DESCRIPTOR,
    tracks: [
      turn('kui-card-flip-y', 'to', 'rotateY', '180deg'),
      turn('kui-card-flip-x', 'to', 'rotateX', '180deg'),
      turn('kui-cube-rotate', 'to', 'rotateY', '90deg'),
      tumble,
      turn('kui-book-page-turn', 'to', 'rotateY', '-160deg'),
      turn('kui-fold-panel', 'from', 'rotateX', '-90deg'),
    ],
  },
  {
    primitive: PAGE_REVEAL_DESCRIPTOR,
    tracks: [
      { id: 'kui-page-fade', stops: [{ at: 'from', declarations: [{ property: 'opacity', values: [literal('0')] }] }] },
      {
        id: 'kui-page-slide',
        stops: [
          {
            at: 'from',
            declarations: [
              { property: 'opacity', values: [literal('0')] },
              { property: 'translate', values: [literal('0'), param('distance')] },
            ],
          },
        ],
      },
    ],
  },
  {
    primitive: WIPE_DESCRIPTOR,
    tracks: [
      {
        id: 'kui-curtain-wipe',
        stops: [
          { at: 'from', declarations: [{ property: 'clip-path', values: [literal('inset(0 0 100% 0)')] }] },
          { at: 'to', declarations: [{ property: 'clip-path', values: [literal('inset(0 0 0 0)')] }] },
        ],
      },
    ],
  },
  {
    primitive: BAR_DESCRIPTOR,
    tracks: [
      { id: 'kui-loading-bar', stops: [{ at: 'from', declarations: [{ property: 'scale', values: [param('from'), literal('1')] }] }] },
    ],
  },
]

/** The six faces of an authored cube, in child order. */
export const CUBE_FACES = ['front', 'back', 'right', 'left', 'top', 'bottom'] as const
export type CubeFace = (typeof CUBE_FACES)[number]

/** Each face is turned about one axis, then pushed out half the cube's size along its own normal. */
export const CUBE_FACE_ROTATIONS: Readonly<Record<CubeFace, { readonly axis: 'X' | 'Y' | null; readonly degrees: number }>> = {
  front: { axis: null, degrees: 0 },
  back: { axis: 'Y', degrees: 180 },
  right: { axis: 'Y', degrees: 90 },
  left: { axis: 'Y', degrees: -90 },
  top: { axis: 'X', degrees: 90 },
  bottom: { axis: 'X', degrees: -90 },
}

/** The face's `transform` value, as `three-d.css` writes it. */
export function cubeFaceTransform(face: CubeFace, sizeVar = 'var(--kui-cube-size, 120px)'): string {
  const { axis, degrees } = CUBE_FACE_ROTATIONS[face]
  const push = `translateZ(calc(${sizeVar} / 2))`
  return axis ? `rotate${axis}(${degrees}deg) ${push}` : push
}

/** The face an authored child at this index becomes, or `undefined` past the sixth. */
export const cubeFaceAt = (index: number): CubeFace | undefined => CUBE_FACES[index]

/** What `flip-face` does for one authored `parts`/`tumble` pair. */
export interface CubeSelection {
  /** Take the six-face cube path (stamp the faces, drop the second perspective). */
  readonly cube: boolean
  /** Swap the rotate keyframe for the three-axis tumble. */
  readonly tumble: boolean
  readonly warnings: readonly string[]
}

/**
 * Whether a preset takes the cube path. Only `cube-rotate` reads `parts`/`tumble`; tumbling
 * without `parts:cube` is warned about and ignored.
 */
export function selectCube(name: string, parts: string, tumbleParam: string): CubeSelection {
  if (name !== 'cube-rotate') {
    return { cube: false, tumble: false, warnings: parts || tumbleParam ? ['parts and tumble apply only to cube-rotate'] : [] }
  }
  const cube = parts === 'cube'
  const tumbling = tumbleParam === 'true'
  return {
    cube,
    tumble: cube && tumbling,
    warnings: tumbling && !cube ? ['cube-rotate tumble needs parts:cube'] : [],
  }
}

/** A cube needs exactly six authored faces. */
export const cubeHasSixFaces = (childCount: number): boolean => childCount === CUBE_FACES.length

export type FlipEvent = 'enter' | 'leave'

/** Which pointer events a trigger listens for; `click` is wired by the control itself. */
export function flipTriggerEvents(trigger: string): { readonly enter: boolean; readonly leave: boolean } {
  return { enter: trigger !== 'click', leave: trigger === 'hover' }
}

/**
 * The face state after a pointer event, or `undefined` when the trigger does not react to it.
 * `hover-toggle` alternates on each entry; `hover` and `hover-latch` turn on, and only `hover`
 * turns back off when the pointer leaves.
 */
export function nextFlipState(trigger: string, flipped: boolean, event: FlipEvent): boolean | undefined {
  const { enter, leave } = flipTriggerEvents(trigger)
  if (event === 'leave') return leave ? false : undefined
  if (!enter) return undefined
  return trigger === 'hover-toggle' ? !flipped : true
}

/** Whether a trigger starts the injected control quiet (hidden until focused on fine hover). */
export const flipControlQuiet = (trigger: string): boolean => trigger !== 'click'

/** The `data-kui-part` tokens of an injected control. */
export const flipControlPart = (quiet: boolean): string => (quiet ? 'control injected quiet' : 'control injected')

/** Which of the two faces shows, and which is hidden, for a flip state. */
export function flipFaceIndexes(flipped: boolean): { readonly visible: 0 | 1; readonly hidden: 0 | 1 } {
  return flipped ? { visible: 1, hidden: 0 } : { visible: 0, hidden: 1 }
}

/** The text the injected control's side label shows for the visible face's `aria-label`. */
export const flipSideLabel = (faceLabel: string | null | undefined): string => ` ${faceLabel ?? ''}`.trimEnd()

/** The control is the single source of truth: pressed means flipped. */
export const isFlipPressed = (ariaPressed: string | null): boolean => ariaPressed === 'true'
