import { compileDeclaration } from '../../src/native/compile/index'
import { buildPlan, curveOf, sampleDeclaration } from '../../src/native/playhead/sample'
import type { Plan } from '../../src/native/playhead/sample'
import { normalizeFx } from '../../src/shared/fx'

function planOf(fx: string, warn: (message: string) => void = () => {}): Plan {
  return buildPlan(compileDeclaration(normalizeFx(fx)), warn)
}
/** `[progress, state]` of every step at `ms`, progress rounded to 3 places. */
const at = (plan: Plan, ms: number) =>
  sampleDeclaration(plan, ms).map((s) => [Math.round(s.progress * 1000) / 1000, s.state])

describe('sampler timing', () => {
  it('starts a signed -100ms overlap 100ms before the previous step ends', () => {
    const plan = planOf('fade-up 400ms ease:linear, zoom-in 250ms at:-100ms ease:linear')
    expect(plan.spanMs).toBe(550)
    expect(at(plan, 200)).toEqual([[0.5, 'active'], [0, 'before']])
    expect(at(plan, 425)).toEqual([[1, 'after'], [0.5, 'active']])
    expect(at(plan, 550)).toEqual([[1, 'after'], [1, 'after']])
  })

  it('holds a +200ms gap before the next step', () => {
    const plan = planOf('fade-up 400ms ease:linear, zoom-in 250ms at:+200ms ease:linear')
    expect(plan.spanMs).toBe(850)
    expect(at(plan, 500)).toEqual([[1, 'after'], [0, 'before']])
    expect(at(plan, 725)).toEqual([[1, 'after'], [0.5, 'active']])
  })

  it('repeats 3 times with 100ms gaps: span 1400, gaps hold the end value', () => {
    const plan = planOf('fade-up 400ms repeat:3 repeat-delay:100ms ease:linear')
    expect(plan.spanMs).toBe(1400)
    expect(at(plan, 200)).toEqual([[0.5, 'active']])
    expect(at(plan, 450)).toEqual([[1, 'active']])
    expect(at(plan, 600)).toEqual([[0.25, 'active']])
    expect(at(plan, 1400)).toEqual([[1, 'after']])
  })

  it('runs odd yoyo iterations backwards, then rests at 0', () => {
    const plan = planOf('fade-up 400ms repeat:2 yoyo:true ease:linear')
    expect(at(plan, 100)).toEqual([[0.25, 'active']])
    expect(at(plan, 500)).toEqual([[0.75, 'active']])
    expect(at(plan, 800)).toEqual([[0, 'after']])
  })

  it('never ends for repeat:infinite: no span, always active', () => {
    const plan = planOf('fade-up 400ms repeat:infinite ease:linear')
    expect(plan.spanMs).toBeNull()
    expect(at(plan, 100)).toEqual([[0.25, 'active']])
    expect(at(plan, 1_000_100)).toEqual([[0.25, 'active']])
  })

  it('keeps a step that cannot run at 0 and an empty plan at span 0', () => {
    const plan = planOf('fade-up 400ms ease:linear, focus-ring 300ms at:with')
    expect(at(plan, 200)).toEqual([[0.5, 'active'], [0, 'before']])
    expect(buildPlan(undefined, () => {})).toEqual({ steps: [], spanMs: 0, restMs: 0 })
  })
})

describe('sampler easing', () => {
  it('applies the authored bezier to the directed progress', () => {
    const [ease] = at(planOf('fade-up 400ms ease:ease-in'), 200)
    expect(ease![0]).toBeCloseTo(0.315, 2)
    expect(at(planOf('fade-up 400ms'), 400)).toEqual([[1, 'after']])
  })

  it('samples spring stops, overshooting 1 on the way', () => {
    const plan = planOf('fade-up 400ms ease:spring(bounce:0.6)')
    const peak = Math.max(...Array.from({ length: 40 }, (_, i) => sampleDeclaration(plan, i * 10)[0]!.progress))
    expect(peak).toBeGreaterThan(1)
    expect(at(plan, 0)).toEqual([[0, 'active']])
    expect(planOf('fade-up 400ms ease:spring').steps[0]!.curve.table.length).toBeGreaterThan(2)
  })

  it('steps: end jumps by default, start jumps first, step-end and step-start are one step', () => {
    const steps = (ease: string, ms: number) => at(planOf(`fade-up 400ms ease:${ease}`), ms)[0]![0]
    expect([steps('steps(4)', 99), steps('steps(4)', 100), steps('steps(4,end)', 399)]).toEqual([0, 0.25, 0.75])
    expect([steps('steps(4,jump-start)', 1), steps('steps(2, start)', 300), steps('step-start', 1)]).toEqual([0.25, 1, 1])
    expect([steps('step-end', 399), steps('step-end', 400)]).toEqual([0, 1])
  })

  it('falls back with a warning for an easing shared cannot evaluate', () => {
    const messages: string[] = []
    expect(curveOf('steps(0)', (m) => messages.push(m)).steps).toBe(0)
    expect(curveOf('bounce', (m) => messages.push(m)).table).toHaveLength(65)
    expect(messages).toHaveLength(2)
    expect(curveOf('linear', () => {}).table[32]).toBeCloseTo(0.5)
  })
})
