import { useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import type { PressableStateCallbackType } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import { scheduleOnUI } from 'react-native-worklets'
import { FORMS_PRESET_DESCRIPTORS } from '../../shared/forms/descriptors.js'
import { rangePercent, snapRangeValue } from '../../shared/forms/logic.js'
import { timingParameters } from '../../shared/motion/hover.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { styleTrackOf } from '../compile/styles.js'
import { useDevice } from '../device.js'
import type { KuiInputs } from '../gesture/release.js'
import type { KuiController } from '../playhead/index.js'
import type { StepSample } from '../playhead/sample.js'
import type { KuiParts } from '../renderers.js'
import { FieldCheck, FieldPart, FieldToggle, fieldAmount } from './fields.js'
import type { FieldTarget, FieldTransitions, FieldVisual } from './fields.js'

/**
 * State from the app's control. The control owns its events and accessibility props.
 * Use `parts.label` for label-float. Parts named underline, ring, thumb, dot and fill
 * can supply decorative content for their respective effects.
 */
export interface FormInputs {
  /** The TextInput value. A nonempty value keeps the label floating after blur. */
  value?: string
  focused?: boolean
  checked?: boolean
  /** Undefined means validation has yet to run. */
  invalid?: boolean
  range?: { value: number; min: number; max: number }
}

interface Field {
  visual: FieldVisual | 'check' | 'shake' | 'thumb'
  duration?: string
  read: (inputs: FormInputs) => number
}

const focused = (inputs: FormInputs) => Number(inputs.focused === true)
const checked = (inputs: FormInputs) => Number(inputs.checked === true)
const FIELDS: Readonly<Partial<Record<string, Field>>> = {
  'label-float': { visual: 'label', duration: '180ms', read: (inputs) => Number(Boolean(inputs.value) || inputs.focused === true) },
  'input-underline-grow': { visual: 'underline', duration: '220ms', read: focused },
  'focus-ring-grow': { visual: 'ring', read: focused },
  'validate-shake': { visual: 'shake', read: (inputs) => Number(inputs.invalid === true) },
  'validate-check': { visual: 'check', read: (inputs) => Number(inputs.invalid === false) },
  'toggle-morph': { visual: 'thumb', duration: '200ms', read: checked },
  'checkbox-draw': { visual: 'check', duration: '220ms', read: checked },
  'radio-fill': { visual: 'dot', duration: '180ms', read: checked },
  'range-fill': { visual: 'fill', read: ({ range }) => {
    if (!range || ![range.value, range.min, range.max].every(Number.isFinite)) return 0
    const { value, min, max } = range
    return rangePercent(snapRangeValue(value, min, max, 0), min, max)
  } },
}

const presets = new Map(FORMS_PRESET_DESCRIPTORS.flatMap(({ name }) => FIELDS[name] ? [[name, FIELDS[name]]] : []))

export function fieldTiming(name: string) {
  const duration = presets.get(name)?.duration
  if (duration) return timingParameters(duration)
}

export function prepareField(effect: ResolvedEffect) {
  const field = presets.get(effect.spec.name)
  if (!field) return
  const { visual } = field
  const { track, problems } = visual === 'shake' ? styleTrackOf(effect) : { track: { channels: [] }, problems: [] }
  return { renderer: 'form' as const, style: track,
    channels: visual === 'shake' ? ['translate'] : [`form:${visual}`], problems }
}

export function formParts(effect: string): readonly string[] {
  return effect === 'label-float' ? ['label'] : []
}

interface FieldStep {
  step: CompiledStep
  field: Field
  target: FieldTarget
}

function controlSteps(compiled: CompiledDeclaration, inputs: FormInputs): FieldStep[] {
  return compiled.steps.flatMap((step, index) => {
    if (step.renderer !== 'form') return []
    const field = presets.get(step.effect)!
    return [{ step, field, target: { index, to: field.read(inputs) } }]
  })
}

function atRest(target: FieldTarget, automatic: boolean) {
  return { ...target, from: automatic ? target.to : 0 }
}

function initialPositions(targets: FieldTarget[], automatic: boolean): FieldTransitions {
  return Object.fromEntries(targets.map((target) => [target.index, atRest(target, automatic)]))
}

function resumePositions(targets: FieldTarget[], painted: FieldTransitions, samples: StepSample[], reduced: boolean) {
  'worklet'
  const positions: FieldTransitions = {}
  for (const { index, to } of targets) {
    const last = painted[index]
    const from = reduced ? last?.to : last && fieldAmount(last, samples)
    positions[index] = { index, from: from ?? to, to }
  }
  return positions
}

interface FormFieldsProps {
  compiled: CompiledDeclaration
  playhead: KuiController
  inputs?: FormInputs
  parts?: KuiParts
  automatic: boolean
}

function useFieldTransitions(targets: FieldTarget[], playhead: KuiController, automatic: boolean, reduced: boolean) {
  const key = JSON.stringify(targets)
  const transitions = useSharedValue(initialPositions(targets, automatic))
  const previous = useRef({ key, playhead, automatic })
  const { samples } = playhead
  useLayoutEffect(() => {
    const last = previous.current
    if (last.key === key && last.playhead === playhead && last.automatic === automatic) return
    previous.current = { key, playhead, automatic }
    const next = JSON.parse(key) as FieldTarget[]
    const replay = automatic && last.playhead === playhead && last.automatic
    const initial = initialPositions(next, automatic)
    scheduleOnUI(() => {
      'worklet'
      // Snapshot the painted position before rewinding, including rapid changes during a transition.
      transitions.value = replay ? resumePositions(next, transitions.value, samples.value, reduced) : initial
    })
    if (replay) playhead.restart()
  }, [key, automatic, playhead, reduced, samples, transitions])
  return transitions
}

function FormFields({ compiled, playhead, inputs = {}, parts, automatic }: Readonly<FormFieldsProps>) {
  const steps = controlSteps(compiled, inputs)
  const { reducedMotion } = useDevice()
  const reduced = reducedMotion && compiled.reducedMotion !== 'shorten'
  const transitions = useFieldTransitions(steps.map(({ target }) => target), playhead, automatic, reduced)
  return steps.map(({ step, field, target }) => {
    const { visual } = field
    if (visual === 'shake') return null
    const motion = { initial: atRest(target, automatic), samples: playhead.samples, transitions, reduced }
    if (visual === 'check') return <FieldCheck key={step.index} motion={motion} />
    const paint = { motion, scale: Math.max(0, Number(step.params.scale ?? 1)), part: parts?.[visual] }
    if (visual === 'thumb') return <FieldToggle key={step.index} {...paint} />
    return <FieldPart key={step.index} kind={visual} {...paint} />
  })
}

interface FormRuntime {
  inputs: KuiInputs | undefined
  parts: KuiParts | undefined
  motion: KuiController | undefined
  autoplay: boolean
}

export function formRuntime(compiled: CompiledDeclaration | undefined, playhead: KuiController, { inputs, parts, motion, autoplay }: FormRuntime) {
  const state = inputs?.form
  const fields = compiled?.steps.some((step) => step.renderer === 'form')
    ? <FormFields compiled={compiled} playhead={playhead} inputs={state} parts={parts} automatic={!motion && autoplay} />
    : null
  return { fields, invalid: state?.invalid }
}

type FieldChildren = ReactNode | ((state: PressableStateCallbackType) => ReactNode)

/** Keep the original control in the same slot as parts attach and detach. */
export function formChildren(children: FieldChildren, fields: ReactNode, eligible: boolean): { children: FieldChildren } {
  if (!eligible) return { children }
  if (typeof children === 'function') return { children: (state) => <>{children(state)}{fields}</> }
  return { children: <>{children}{fields}</> }
}
