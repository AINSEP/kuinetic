import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button, StyleSheet, View } from 'react-native'
import type { PressableProps } from 'react-native'
import Animated, { interpolateColor, useAnimatedStyle } from 'react-native-reanimated'
import { nextStep, prevStep, reconcileActiveIndex } from '../../shared/carousel/indexing.js'
import { SUBMIT_SPIN_TRACK } from '../../shared/forms/descriptors.js'
import { nextSubmitStage } from '../../shared/forms/logic.js'
import type { SubmitStage } from '../../shared/forms/logic.js'
import { timeMs } from '../../shared/timing/sequence.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import { usePlayhead } from '../playhead/index.js'
import { ACCENT, DECORATION, FieldCheck, REST, amountOf } from './fields.js'
import type { FieldMotion } from './fields.js'

export interface FormSteps {
  /** Unique keys in display order. */
  keys: readonly string[]
  activeKey: string
  /** Next and Previous request a new key. The app commits it through activeKey. */
  onActiveKeyChange?: (key: string) => void
}

export function useFormSteps(steps: FormSteps | undefined, count: number) {
  const keys = steps?.keys ?? Array.from({ length: count }, (_, index) => String(index))
  const previous = useRef({ keys, index: 0 })
  const current = keys.indexOf(steps?.activeKey ?? '')
  const index = current >= 0 ? current : reconcileActiveIndex(previous.current.keys, keys, previous.current.index)
  useLayoutEffect(() => { previous.current = { keys, index } }, [keys, index])
  return { keys, index, position: keys.length === 0 ? 0 : index + 1 }
}

export function StepControls({ keys, index, onChange }: Readonly<{
  keys: readonly string[]; index: number; onChange: FormSteps['onActiveKeyChange']
}>) {
  if (!onChange || keys.length < 2) return null
  return <View style={styles.row}>
    <Button title="Previous step" onPress={() => onChange(keys[prevStep(index, keys.length)]!)} />
    <Button title="Next step" onPress={() => onChange(keys[nextStep(index, keys.length)]!)} />
  </View>
}

const STRENGTH_KEYS = ['1', '2', '3', '4']

function Segment({ index, motion }: Readonly<{ index: number; motion: FieldMotion }>) {
  const animated = useAnimatedStyle(() => {
    const lit = Math.max(0, Math.min(1, amountOf(motion) - index))
    return { opacity: 0.35 + 0.65 * lit, backgroundColor: interpolateColor(lit, [0, 1], [REST, ACCENT]) }
  })
  return <Animated.View {...DECORATION} style={[styles.segment, animated]} />
}

export function SegmentMeter({ label, motion, keys = STRENGTH_KEYS }: Readonly<{
  label: string; motion: FieldMotion; keys?: readonly string[]
}>) {
  if (keys.length === 0) return null
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
    accessibilityValue={{ min: 0, max: keys.length, now: motion.initial.to }} style={styles.row}>
    {keys.map((key, index) => <Segment key={key} index={index} motion={motion} />)}
  </View>
}

interface Submission {
  attached: boolean
  stage: SubmitStage
  generation: number
  reset?: ReturnType<typeof globalThis.setTimeout>
}

export function useSubmit(step: CompiledStep | undefined, onSubmit: (() => void | Promise<unknown>) | undefined, enabled: boolean) {
  const [stage, setStage] = useState<SubmitStage>('idle')
  const current = useRef<Submission>({ attached: false, stage: 'idle', generation: 0 })
  const attached = step !== undefined
  useLayoutEffect(() => {
    const submission = current.current
    submission.attached = attached
    setStage('idle')
    return () => {
      submission.attached = false
      submission.generation++
      submission.stage = 'idle'
      globalThis.clearTimeout(submission.reset)
    }
  }, [attached])

  const activate = async () => {
    const submission = current.current
    if (!step || !submission.attached || !onSubmit || !enabled || submission.stage !== 'idle') return
    const generation = ++submission.generation
    const show = (next: SubmitStage) => {
      submission.stage = next
      setStage(next)
    }
    show(nextSubmitStage(submission.stage))
    try {
      await onSubmit()
    } catch {
      if (generation === submission.generation) show('idle')
      return
    }
    if (generation !== submission.generation) return
    show(nextSubmitStage(submission.stage))
    submission.reset = globalThis.setTimeout(() => show(nextSubmitStage(submission.stage)), timeMs(step.params.hold!)!)
  }
  return { stage, activate }
}

type SubmitPress = Pick<PressableProps, 'onPress' | 'accessibilityState'>

export function submitPressProps({ accessibilityState, onPress }: SubmitPress, stage: SubmitStage, activate: () => Promise<void>): SubmitPress {
  return {
    onPress: (event) => { onPress?.(event); void activate() },
    accessibilityState: { ...accessibilityState, busy: stage === 'loading' || accessibilityState?.busy === true },
  }
}

const rotation = SUBMIT_SPIN_TRACK.stops[0]!.declarations[0]!.values[0] as { literal: string }
const SPIN_DEGREES = Number.parseFloat(rotation.literal)

function Spinner({ step }: Readonly<{ step: CompiledStep }>) {
  // The spinner uses the native playhead and only runs while feedback is loading.
  const compiled = useMemo<CompiledDeclaration>(() => ({
    steps: [{ ...step, startMs: 0, endMs: null, durationMs: 700, repeat: 'infinite', repeatDelayMs: 0, yoyo: false, ease: 'linear' }],
    spanMs: null, reducedMotion: 'disable', diagnostics: [],
  }), [step])
  const { samples, restart } = usePlayhead(undefined, false, 0, { bound: compiled })
  useLayoutEffect(restart, [restart])
  const animated = useAnimatedStyle(() => ({
    transform: [{ rotate: `${SPIN_DEGREES * samples.value[0]!.progress}deg` }],
  }))
  return <Animated.View {...DECORATION} style={[styles.spinner, animated]} />
}

export function SubmitFeedback({ stage, step }: Readonly<{ stage: SubmitStage; step: CompiledStep }>) {
  if (stage === 'loading') return <Spinner step={step} />
  if (stage === 'done') return <FieldCheck />
  return null
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 4, borderRadius: 2 },
  spinner: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: ACCENT, borderTopColor: 'transparent' },
})
