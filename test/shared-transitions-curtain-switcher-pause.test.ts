import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import {
  CURTAIN_DESCRIPTOR,
  CURTAIN_PRESET_DESCRIPTORS,
  CURTAIN_SHAPES,
  CURTAIN_TRACKS,
  curtainDestination,
  curtainNextUnderfilled,
  curtainOrigin,
  curtainPixelGrid,
} from '../src/shared/transitions/curtain.js'
import {
  PAUSE_SCOPE_ATTR,
  PAUSE_SCOPE_DESCRIPTOR,
  PAUSE_SCOPE_PRESET_DESCRIPTORS,
  pauseControlState,
} from '../src/shared/transitions/pause.js'
import {
  SWITCHER_CHOICE_SELECTOR,
  SWITCHER_DESCRIPTOR,
  SWITCHER_PRESET_DESCRIPTORS,
  switcherAttributeChanges,
  switcherCaption,
  switcherPressed,
  switcherReplayDeclaration,
} from '../src/shared/transitions/switcher.js'
import { catalogRegistry } from './support/registry.js'

const registry = catalogRegistry()
const cssOf = (primitive: ReturnType<typeof registry.getPrimitive>) =>
  Object.fromEntries(Object.entries(primitive!.parameters).map(([name, spec]) => [name, spec.cssProperty]))

describe('curtain destination', () => {
  const next = { value: 'next', values: ['a', 'b', 'c'] }

  it('steps through values and wraps at the end', () => {
    expect(curtainDestination(next, 'a')).toBe('b')
    expect(curtainDestination(next, 'c')).toBe('a')
  })

  it('starts from the first value when the current one is absent or unknown', () => {
    expect(curtainDestination(next, null)).toBe('a')
    expect(curtainDestination(next, 'zz')).toBe('a')
  })

  it('writes a fixed value, even when it is already current', () => {
    expect(curtainDestination({ value: 'open', values: [] }, 'closed')).toBe('open')
    expect(curtainDestination({ value: 'open', values: [] }, 'open')).toBe('open')
  })

  it('toggles between present and removed with no value', () => {
    expect(curtainDestination({ value: '', values: [] }, null)).toBe('')
    expect(curtainDestination({ value: '', values: [] }, 'x')).toBeNull()
  })

  it('refuses value:next with fewer than two values only', () => {
    expect(curtainNextUnderfilled({ value: 'next', values: ['a'] })).toBe(true)
    expect(curtainNextUnderfilled(next)).toBe(false)
    expect(curtainNextUnderfilled({ value: 'a', values: ['a'] })).toBe(false)
  })
})

describe('curtain origin', () => {
  const rect = { left: 100, top: 50, width: 400, height: 200 }

  it('opens from the centre for a keyboard activation', () => {
    expect(curtainOrigin({ x: -1, y: -1 }, rect)).toEqual({ x: 0.5, y: 0.5, radius: 71.715 })
  })

  it('opens from the click, as a fraction of the rect', () => {
    expect(curtainOrigin({ x: 200, y: 100 }, rect)).toEqual({ x: 0.25, y: 0.25, radius: 107.07250000000002 })
  })

  it('clamps a click outside the rect to its edge', () => {
    expect(curtainOrigin({ x: 0, y: 9999 }, rect)).toEqual({ x: 0, y: 1, radius: 142.43 })
  })

  it('survives an empty rect', () => {
    expect(curtainOrigin({ x: -1, y: -1 }, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0.5, y: 0.5, radius: 1 })
  })
})

describe('curtain pixel grid', () => {
  it.each([
    { width: 400, height: 200, columns: 19, rows: 10, count: 190, last: 0.9334084768313915 },
    { width: 1000, height: 1, columns: 24, rows: 2, count: 48, last: 0.9405552566051484 },
    { width: 1, height: 1000, columns: 2, rows: 24, count: 48, last: 0.9405552566051484 },
    { width: 0, height: 0, columns: 13, rows: 13, count: 169, last: 0.8927374544087798 },
    { width: 100, height: 100, columns: 13, rows: 13, count: 169, last: 0.8927374544087798 },
  ])('sizes $width x $height as $columns columns by $rows rows', ({ width, height, columns, rows, count, last }) => {
    const grid = curtainPixelGrid(width, height)
    expect([grid.columns, grid.rows, grid.delays.length]).toEqual([columns, rows, count])
    expect(grid.delays[count - 1]).toBe(last)
    expect(grid.delays.every((delay) => delay >= 0 && delay < 1)).toBe(true)
  })

  it('hashes each tile independently of the row width', () => {
    expect(curtainPixelGrid(400, 200).delays.slice(0, 3)).toEqual([0.10533135472796858, 0.010668813018128276, 0.18549231262877586])
    expect(curtainPixelGrid(1000, 1).delays.slice(0, 3)).toEqual([0.10533135472796858, 0.010668813018128276, 0.18549231262877586])
  })
})

describe('curtain, switcher and pause-scope registry rows', () => {
  it('registers the curtain with view-swap targeting parameters and its own timing', () => {
    const primitive = registry.getPrimitive(CURTAIN_DESCRIPTOR.id)!
    expect(primitive.channels).toEqual(['view-transition-run'])
    expect(cssOf(primitive)).toEqual({
      controls: '--kui-view-swap-controls',
      attribute: '--kui-view-swap-attribute',
      value: '--kui-view-swap-value',
      values: '--kui-view-swap-values',
      scenes: '--kui-curtain-scenes',
      cover: '--kui-curtain-cover',
      reveal: '--kui-curtain-reveal',
      color: '--kui-curtain-color',
      colors: '--kui-curtain-colors',
      origin: '--kui-curtain-origin',
      scope: '--kui-curtain-scope',
      duration: '--kui-curtain-duration',
    })
    expect([primitive.renderer, primitive.defaultActivation, primitive.perfClass, primitive.reducedMotion]).toEqual(['javascript', 'load', 'paint', 'shorten'])
    expect([primitive.supportedTimelines, primitive.supportedActivations]).toEqual([['time'], ['load', 'manual']])
    expect(CURTAIN_SHAPES).toEqual(['wipe', 'clip-wipe', 'fade', 'iris', 'doors', 'blinds', 'stagger-wipe', 'shutter', 'pixels'])
    expect(registry.resolve('curtain')!.preset).toEqual({ name: 'curtain', primitive: 'curtain', phase: 'state' })
    expect(CURTAIN_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(['curtain'])
  })

  it('registers the switcher', () => {
    const primitive = registry.getPrimitive(SWITCHER_DESCRIPTOR.id)!
    expect(primitive.channels).toEqual(['switch-choice'])
    expect(cssOf(primitive)).toEqual({
      stage: '--kui-switcher-stage',
      print: '--kui-switcher-print',
      attribute: '--kui-switcher-attribute',
      reopen: '--kui-switcher-reopen',
    })
    expect([primitive.renderer, primitive.defaultActivation, primitive.perfClass, primitive.reducedMotion]).toEqual(['javascript', 'load', 'compositor', 'shorten'])
    expect(registry.resolve('switcher')!.preset).toEqual({ name: 'switcher', primitive: 'switcher', phase: 'state' })
    expect(SWITCHER_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(['switcher'])
    expect(SWITCHER_CHOICE_SELECTOR).toBe('button[value]')
  })

  it('registers the pause scope on its attribute channel', () => {
    const primitive = registry.getPrimitive(PAUSE_SCOPE_DESCRIPTOR.id)!
    expect(PAUSE_SCOPE_ATTR).toBe('data-kui-paused')
    expect(primitive.channels).toEqual(['attr:data-kui-paused'])
    expect(cssOf(primitive)).toEqual({ pause: '--kui-pause', paused: '--kui-paused' })
    expect([primitive.renderer, primitive.defaultActivation, primitive.perfClass, primitive.reducedMotion]).toEqual(['javascript', 'load', 'compositor', 'shorten'])
    expect(registry.resolve('pause-scope')!.preset).toEqual({ name: 'pause-scope', primitive: 'pause-scope', phase: 'state' })
    expect(PAUSE_SCOPE_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(['pause-scope'])
  })
})

describe('switcher decisions', () => {
  it('presses the first choice holding the value', () => {
    expect(switcherPressed(['a', 'b', 'a'], 'a')).toEqual([true, false, false])
    expect(switcherPressed(['a', 'b'], null)).toEqual([false, false])
  })

  it('presses only the active choice when one is given', () => {
    expect(switcherPressed(['a', 'b', 'a'], 'a', 2)).toEqual([false, false, true])
    expect(switcherPressed(['a', 'b'], 'z', 1)).toEqual([false, true])
    expect(switcherPressed(['a', 'b'], 'b', 0)).toEqual([true, false])
  })

  it('writes an attribute only when its value changes', () => {
    expect(switcherAttributeChanges('a', 'a')).toBe(false)
    expect(switcherAttributeChanges(null, 'a')).toBe(true)
    expect(switcherAttributeChanges('b', 'a')).toBe(true)
  })

  it('prints a caption unless there is no value', () => {
    expect(switcherCaption('data-x', 'v')).toBe('data-x="v"')
    expect(switcherCaption('data-x', '')).toBe('data-x=""')
    expect(switcherCaption('data-x', null)).toBeNull()
  })

  it('replays a stage declaration, never a blank one nor the button itself', () => {
    expect(switcherReplayDeclaration('fade-in', false)).toBe('fade-in')
    expect(switcherReplayDeclaration('  ', false)).toBeNull()
    expect(switcherReplayDeclaration('', false)).toBeNull()
    expect(switcherReplayDeclaration(null, false)).toBeNull()
    expect(switcherReplayDeclaration('fade-in', true)).toBeNull()
  })
})

describe('pause control state', () => {
  it('offers Play while paused and Pause while running', () => {
    expect(pauseControlState(true)).toEqual({ pressed: 'true', label: 'Pause motion', text: 'Play' })
    expect(pauseControlState(false)).toEqual({ pressed: 'false', label: 'Pause motion', text: 'Pause' })
  })
})

describe('curtain keyframes in curtains.css', () => {
  const css: Record<string, string> = {
    'kui-panel-wipe-in': '  @keyframes kui-panel-wipe-in { from { clip-path: polygon(0 0, -20% 0, 0 100%, 0 100%); } to { clip-path: polygon(0 0, 100% 0, 120% 100%, 0 100%); } }',
    'kui-panel-wipe-out': '  @keyframes kui-panel-wipe-out { from { clip-path: polygon(-20% 0, 100% 0, 100% 100%, 0 100%); } to { clip-path: polygon(100% 0, 100% 0, 100% 100%, 120% 100%); } }',
    'kui-panel-curve-in': '  @keyframes kui-panel-curve-in { from { clip-path: ellipse(0% 100% at 0% 50%); } to { clip-path: ellipse(150% 150% at 0% 50%); } }',
    'kui-panel-curve-out': '  @keyframes kui-panel-curve-out { from { clip-path: ellipse(150% 150% at 100% 50%); } to { clip-path: ellipse(0% 100% at 100% 50%); } }',
    'kui-panel-fade-out': '  @keyframes kui-panel-fade-out { from { opacity: 1; } to { opacity: 0; } }',
    'kui-panel-iris-in': '  @keyframes kui-panel-iris-in { from { clip-path: circle(0 at var(--kui-curtain-x) var(--kui-curtain-y)); } to { clip-path: circle(var(--kui-curtain-radius) at var(--kui-curtain-x) var(--kui-curtain-y)); } }',
    'kui-panel-iris-out': '  @keyframes kui-panel-iris-out { from { clip-path: circle(var(--kui-curtain-radius) at var(--kui-curtain-x) var(--kui-curtain-y)); } to { clip-path: circle(0 at var(--kui-curtain-x) var(--kui-curtain-y)); } }',
    'kui-panel-door-in': '  @keyframes kui-panel-door-in { from { translate: var(--kui-door); } to { translate: 0 0; } }',
    'kui-panel-door-out': '  @keyframes kui-panel-door-out { from { translate: 0 0; } to { translate: var(--kui-door); } }',
    'kui-panel-blind-in': '  @keyframes kui-panel-blind-in { from { scale: 1 0; } to { scale: 1 1; } }',
    'kui-panel-blind-out': '  @keyframes kui-panel-blind-out { from { scale: 1 1; } to { scale: 1 0; } }',
    'kui-panel-step-in': '  @keyframes kui-panel-step-in { from { translate: 0 -102%; } to { translate: 0 0; } }',
    'kui-panel-step-out': '  @keyframes kui-panel-step-out { from { translate: 0 0; } to { translate: 0 102%; } }',
  }
  const targets = generatedKeyframeTargets()
  const blocks = targets.find((target) => target.file === 'src/css/curtains.css')!.blocks
  const curtainCss = readFileSync(join(process.cwd(), 'src/css/curtains.css'), 'utf8')

  it('finds curtains.css by file and holds the thirteen tracks in order', () => {
    expect(targets.find((target) => target.file === 'src/css/curtains.css')!.file).toBe('src/css/curtains.css')
    expect(Object.keys(blocks)).toEqual(Object.keys(css))
    expect(CURTAIN_TRACKS.map((track) => track.id)).toEqual(Object.keys(css))
  })

  it.each(Object.entries(css))('%s is written byte for byte, once', (id, block) => {
    expect(blocks[id]).toBe(block)
    expect(curtainCss.split(`@keyframes ${id} {`).length).toBe(2)
    expect(curtainCss).toContain(block)
  })
})
