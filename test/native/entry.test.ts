import * as entry from '../../src/native/index'
import type { EffectName, Fx, FxStep } from '../../src/native/index'

describe('kuinetic/native source entry', () => {
  it('imports under jest-expo without a DOM and exports Kui with its statics and hooks', () => {
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined')
    expect(Object.keys(entry).filter((key) => key !== 'default')).toEqual(['Kui', 'nativeCatalog', 'useKui', 'useKuiAudioBands'])
    expect(entry.Kui.displayName).toBe('Kui')
    expect(entry.Kui.Text.displayName).toBe('Kui.Text')
    expect(entry.Kui.Pressable.displayName).toBe('Kui.Pressable')
    expect(typeof entry.Kui.Provider).toBe('function')
    expect(typeof entry.useKui).toBe('function')
    expect(typeof entry.useKuiAudioBands).toBe('function')
  })
})

it('types native tier names, mixtures and flat parameters without widening known objects', () => {
  const name: EffectName = 'shader-displace'
  const declarations = [
    { effect: 'particle-dissolve', count: 20 },
    { effect: 'camera-scene', 'mouse-tilt': 'off' },
    { effect: 'model-3d', src: 'fixture:model' },
    { effect: 'fade-up', distance: '20px' },
  ] as const satisfies Fx
  const scene: FxStep<'scene'> = { effect: 'scene', duration: 400, progress: 'time' }
  // @ts-expect-error The known advanced name does not accept a misspelled parameter.
  const typo = { effect: 'particle-dissolve', coutn: 20 } satisfies Fx
  // @ts-expect-error The default tier also keeps its exact flat keys.
  const defaultTypo = { effect: 'fade-up', distnace: '20px' } satisfies Fx
  // @ts-expect-error Common timing keys retain their declared types.
  const invalidDuration = { effect: 'scene', duration: true } satisfies Fx
  expect(declarations.map(({ effect }) => effect)).toEqual(['particle-dissolve', 'camera-scene', 'model-3d', 'fade-up'])
  expect([name, scene.duration, typo.effect, defaultTypo.effect, invalidDuration.effect]).toEqual([
    'shader-displace', 400, 'particle-dissolve', 'fade-up', 'scene',
  ])
})
