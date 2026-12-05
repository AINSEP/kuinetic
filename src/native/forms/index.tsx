import { useLayoutEffect, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import type { PressableProps, PressableStateCallbackType } from 'react-native'
import { useDerivedValue, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnUI } from 'react-native-worklets'
import { FORMS_PRESET_DESCRIPTORS, STEP_PROGRESS_DESCRIPTOR, SUBMIT_FLOW_DESCRIPTOR } from '../../shared/forms/descriptors.js'
import { computeStrength, rangePercent, snapRangeValue } from '../../shared/forms/logic.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { styleTrackOf } from '../compile/styles.js'
import { useDevice } from '../device.js'
import type { KuiInputs } from '../gesture/release.js'
import { usePlayhead } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import { buildPlan, sampleStep } from '../playhead/sample.js'
import type { PlanStep, StepSample } from '../playhead/sample.js'
import type { KuiParts } from '../renderers.js'
import { FieldCheck, FieldPart, FieldToggle, amountAt } from './fields.js'
import type { FieldMotion, FieldTarget, FieldTransition, FieldTransitions, FieldVisual } from './fields.js'
import { SegmentMeter, StepControls, SubmitFeedback, submitPressProps, useFormSteps, useSubmit } from './progress.js'
import type { FormSteps } from './progress.js'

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
  /** Keyed step order and app-owned selection for step-progress and plain-host carousel. */
  steps?: FormSteps
  /** Pressing starts submission. The promise determines loading time, and rejection allows an immediate retry. */
  onSubmit?: () => void | Promise<unknown>
}

interface Field {
  visual: FieldVisual | 'check' | 'shake' | 'thumb' | 'strength' | 'steps'
  read: (inputs: FormInputs, position: number) => number
}

const focused = (inputs: FormInputs) => Number(inputs.focused === true)
const checked = (inputs: FormInputs) => Number(inputs.checked === true)
const FIELDS: Readonly<Partial<Record<string, Field>>> = {
  'label-float': { visual: 'label', read: (inputs) => Number(Boolean(inputs.value) || inputs.focused === true) },
  'input-underline-grow': { visual: 'underline', read: focused },
  'focus-ring-grow': { visual: 'ring', read: focused },
  'validate-shake': { visual: 'shake', read: (inputs) => Number(inputs.invalid === true) },
  'validate-check': { visual: 'check', read: (inputs) => Number(inputs.invalid === false) },
  'toggle-morph': { visual: 'thumb', read: checked },
  'checkbox-draw': { visual: 'check', read: checked },
  'radio-fill': { visual: 'dot', read: checked },
  'range-fill': { visual: 'fill', read: ({ range }) => {
    if (!range || ![range.value, range.min, range.max].every(Number.isFinite)) return 0
    const { value, min, max } = range
    return rangePercent(snapRangeValue(value, min, max, 0), min, max)
  } },
  'strength-meter': { visual: 'strength', read: ({ value }) => computeStrength(value ?? '') },
  'step-progress': { visual: 'steps', read: (_inputs, position) => position },
  carousel: { visual: 'steps', read: (_inputs, position) => position },
}

const presets = new Map(FORMS_PRESET_DESCRIPTORS.flatMap(({ name }) => FIELDS[name] ? [[name, FIELDS[name]]] : []))

export function prepareField(effect: ResolvedEffect) {
  if (effect.primitive.id === SUBMIT_FLOW_DESCRIPTOR.id) {
    const { spec, params } = effect
    const problems = []
    if (params.start === 'submit') problems.push(`"${spec.name}": start:submit is unavailable on native. The press invokes inputs.form.onSubmit.`)
    if (Object.hasOwn(spec.params, 'load')) problems.push(`"${spec.name}": load: is unavailable on native. The submission promise controls loading time.`)
    return { renderer: 'form' as const, style: { channels: [] }, channels: [...SUBMIT_FLOW_DESCRIPTOR.channels], problems }
  }
  const field = presets.get(effect.spec.name)
  if (!field) return
  const { visual } = field
  const { track, problems } = visual === 'shake' ? styleTrackOf(effect) : { track: { channels: [] }, problems: [] }
  const channels = visual === 'steps' ? [...STEP_PROGRESS_DESCRIPTOR.channels]
    : [visual === 'shake' ? 'translate' : `form:${visual}`]
  return { renderer: 'form' as const, style: track, channels, problems }
}

export function isSubmit(step: CompiledStep): boolean {
  return step.renderer === 'form' && step.primitive === SUBMIT_FLOW_DESCRIPTOR.id
}

export function formParts(effect: string): readonly string[] {
  return effect === 'label-float' ? ['label'] : []
}

interface FieldStep {
  step: CompiledStep
  field: Field
  target: FieldTarget
}

function controlSteps(compiled: CompiledDeclaration, inputs: FormInputs, position: number): FieldStep[] {
  return compiled.steps.flatMap((step, index) => {
    if (step.renderer !== 'form' || isSubmit(step)) return []
    const field = presets.get(step.effect)!
    return [{ step, field, target: { index, to: field.read(inputs, position) } }]
  })
}

function atRest(target: FieldTarget, automatic: boolean) {
  return { ...target, from: automatic ? target.to : 0 }
}

function initialPositions(targets: FieldTarget[], automatic: boolean): FieldTransitions {
  return Object.fromEntries(targets.map((target) => [target.index, atRest(target, automatic)]))
}

function fieldSample(step: PlanStep, offset: number, elapsed: number): StepSample {
  'worklet'
  return sampleStep(step, Math.max(0, elapsed + offset), 1)
}

type FieldSnapshot = { samples: StepSample[]; elapsed: number; steps: PlanStep[]; reduced: boolean }

function resumePosition({ index, to }: FieldTarget, last: FieldTransition | undefined, snapshot: FieldSnapshot): FieldTransition {
  'worklet'
  if (!last) return { index, from: to, to }
  const { elapsed, samples, steps, reduced } = snapshot
  const { offset } = last
  if (last.to === to) return offset === undefined ? last : { ...last, offset: offset + elapsed }
  const sample = offset === undefined ? samples[index] : fieldSample(steps[index]!, offset, elapsed)
  return { index, from: reduced ? last.to : amountAt(last, sample), to, offset: 0 }
}

function resumePositions(targets: FieldTarget[], painted: FieldTransitions, snapshot: FieldSnapshot): FieldTransitions {
  'worklet'
  return Object.fromEntries(targets.map((target) => [target.index, resumePosition(target, painted[target.index], snapshot)]))
}

function fieldPlayback(compiled: CompiledDeclaration): CompiledDeclaration {
  const steps = compiled.steps.map((step) => step.renderer === 'form' && !isSubmit(step) ? step : { ...step, renderer: null, support: 'unsupported' as const })
  const active = steps.filter(({ renderer }) => renderer !== null)
  return { steps, spanMs: active.some(({ endMs }) => endMs === null) ? null : Math.max(0, ...active.map(({ endMs }) => endMs!)),
    reducedMotion: compiled.reducedMotion, diagnostics: [] }
}

interface FormFieldsProps {
  compiled: CompiledDeclaration
  playhead: KuiController
  inputs?: FormInputs
  parts?: KuiParts
  automatic: boolean
  shake: SharedValue<StepSample | undefined>
}

function useFieldTransitions(targets: FieldTarget[], {
  playhead, compiled, automatic, reduced,
}: Pick<FormFieldsProps, 'playhead' | 'compiled' | 'automatic'> & { reduced: boolean }) {
  const bound = useMemo(() => fieldPlayback(compiled), [compiled])
  const { steps } = useMemo(() => buildPlan(bound, () => {}), [bound])
  const local = usePlayhead(undefined, false, 0, { bound })
  const { elapsed } = local
  const key = JSON.stringify(targets)
  const transitions = useSharedValue(initialPositions(targets, automatic))
  const previous = useRef({ key, playhead, automatic })
  const { samples } = playhead
  useLayoutEffect(() => {
    const last = previous.current
    const sameBinding = last.playhead === playhead && last.automatic === automatic
    if (sameBinding && last.key === key) return
    previous.current = { key, playhead, automatic }
    const next = JSON.parse(key) as FieldTarget[]
    const replay = automatic && sameBinding
    const initial = initialPositions(next, automatic)
    scheduleOnUI(() => {
      'worklet'
      transitions.value = replay ? resumePositions(next, transitions.value, { samples: samples.value, elapsed: elapsed.value, steps, reduced }) : initial
    })
    if (replay) local.restart()
    else local.cancel()
  }, [key, automatic, elapsed, local, playhead, reduced, samples, steps, transitions])
  const fieldSamples = useDerivedValue(() => samples.value.map((sample, index) => {
    const offset = transitions.value[index]?.offset
    return offset === undefined ? sample : fieldSample(steps[index]!, offset, elapsed.value)
  }))
  return { transitions, samples: fieldSamples }
}

function FormFields({ compiled, playhead, inputs = {}, parts, automatic, shake }: Readonly<FormFieldsProps>) {
  const progress = compiled.steps.find((step) => step.renderer === 'form' && step.primitive === STEP_PROGRESS_DESCRIPTOR.id)
  const selection = useFormSteps(inputs.steps, Number(progress?.params.steps || 0))
  const steps = controlSteps(compiled, inputs, selection.position)
  const { reducedMotion } = useDevice()
  const reduced = reducedMotion && compiled.reducedMotion !== 'shorten'
  const timing = useFieldTransitions(steps.map(({ target }) => target), { playhead, compiled, automatic, reduced })
  const shakeIndex = steps.find(({ field }) => field.visual === 'shake')?.target.index
  const { samples } = timing
  useDerivedValue(() => {
    if (shakeIndex !== undefined) shake.value = samples.value[shakeIndex]
  })
  return steps.map(({ step, field, target }) => {
    const { visual } = field
    if (visual === 'shake') return null
    const motion = { initial: atRest(target, automatic), ...timing, reduced }
    if (visual === 'check') return <FieldCheck key={step.index} motion={motion} />
    if (visual === 'strength') return <SegmentMeter key={step.index} label="Password strength" motion={motion} />
    if (visual === 'steps') return (
      <ViewProgress key={step.index} selection={selection} motion={motion} onChange={inputs.steps?.onActiveKeyChange} />
    )
    const paint = { motion, scale: Math.max(0, Number(step.params.scale ?? 1)), part: parts?.[visual] }
    if (visual === 'thumb') return <FieldToggle key={step.index} {...paint} />
    return <FieldPart key={step.index} kind={visual} {...paint} />
  })
}

function ViewProgress({ selection, motion, onChange }: Readonly<{
  selection: ReturnType<typeof useFormSteps>; motion: FieldMotion; onChange: FormSteps['onActiveKeyChange']
}>) {
  return <>
    <SegmentMeter label="Step progress" motion={motion} keys={selection.keys} />
    <StepControls {...selection} onChange={onChange} />
  </>
}

interface FormRuntime {
  inputs: KuiInputs | undefined
  parts: KuiParts | undefined
  motion: KuiController | undefined
  autoplay: boolean
  active: boolean
  press: Pick<PressableProps, 'onPress' | 'accessibilityState' | 'disabled'>
}

function validationPaint(compiled: CompiledDeclaration | undefined, invalid: boolean | undefined, shake: SharedValue<StepSample | undefined>) {
  if (!compiled || !invalid) return undefined
  const index = compiled.steps.findIndex(({ effect, renderer }) => effect === 'validate-shake' && renderer === 'form')
  return index < 0 ? undefined : { index, shake }
}

export function useFormRuntime(compiled: CompiledDeclaration | undefined, playhead: KuiController, runtime: FormRuntime) {
  const { inputs, parts, motion, autoplay, active, press } = runtime
  const state = inputs?.form
  const invalid = state?.invalid
  const shake = useSharedValue<StepSample | undefined>(undefined)
  const validation = validationPaint(compiled, invalid, shake)
  const submitStep = compiled?.steps.find(isSubmit)
  const { stage, activate } = useSubmit(submitStep, state?.onSubmit, active && !press.disabled)
  const fields = compiled?.steps.some((step) => step.renderer === 'form' && !isSubmit(step))
    ? <FormFields compiled={compiled} playhead={playhead} inputs={state} parts={parts} automatic={!motion && autoplay} shake={shake} />
    : null
  if (!submitStep) return { fields, invalid, validation }
  return {
    fields: <>{fields}<SubmitFeedback stage={stage} step={submitStep} /></>,
    invalid,
    validation,
    pressProps: submitPressProps(press, stage, activate),
  }
}

type FieldChildren = ReactNode | ((state: PressableStateCallbackType) => ReactNode)

/** Keep the original control in the same slot as parts attach and detach. */
export function formChildren(children: FieldChildren, fields: ReactNode, eligible: boolean): { children: FieldChildren } {
  if (!eligible) return { children }
  if (typeof children === 'function') return { children: (state) => <>{children(state)}{fields}</> }
  return { children: <>{children}{fields}</> }
}
