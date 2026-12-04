import { describe, expect, it } from 'vitest'
import { Registry } from '../src/core/registry.js'
import { registerAdvanced } from '../src/advanced/index.js'
import {
  AUDIO_BANDS, buildPalette, extractShaderOptions, PALETTE_SIZE, parseAngleRadians, parseAudioBand,
  parseColor, SHADER_MODES, SHADER_PARAMETERS, SHADERS_PRESETS,
} from '../src/shared/shader/options.js'
import type { HostColorParser, Rgba } from '../src/shared/shader/options.js'

const accessor = (values: Record<string, string>) => ({
  text: (name: string, fallback = '') => values[name] ?? fallback,
  num: (name: string, fallback = 0) => (values[name] === undefined ? fallback : Number(values[name])),
})
const rounded = (palette: Float32Array) => Array.from(palette).map(value => Math.round(value * 1e4) / 1e4)

describe('parseColor', () => {
  it('reads hex in 3, 4, 6 and 8 digits and falls back to white on malformed hex', () => {
    expect(['#abc', '#abcd', '#aabbcc', '#aabbcc80', '#abcde', '#zzz', '#', '#12'].map(spelling => parseColor(spelling)))
      .toEqual([
        [0.6666666666666666, 0.7333333333333333, 0.8, 1],
        [0.6666666666666666, 0.7333333333333333, 0.8, 0.8666666666666667],
        [0.6666666666666666, 0.7333333333333333, 0.8, 1],
        [0.6666666666666666, 0.7333333333333333, 0.8, 0.5019607843137255],
        [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1],
      ])
  })

  it('reads rgb()/rgba(), clamping channels and alpha, and rejects the wrong arity', () => {
    expect(['rgb(255, 0, 300)', 'rgba(10,20,30,.5)', 'rgba(10,20,30,2)', 'RGB( 1 , 2 , 3 )', 'rgb(1,2)']
      .map(spelling => parseColor(spelling))).toEqual([
      [1, 0, 1, 1],
      [0.0392156862745098, 0.0784313725490196, 0.11764705882352941, 0.5],
      [0.0392156862745098, 0.0784313725490196, 0.11764705882352941, 1],
      [0.00392156862745098, 0.00784313725490196, 0.011764705882352941, 1],
      [1, 1, 1, 1],
    ])
  })

  it('resolves the short named table case-insensitively and ignores inherited object keys', () => {
    expect(['transparent', 'black', 'white', 'red', 'green', 'blue', 'yellow', 'cyan', 'magenta', 'gray', 'grey',
      'orange', 'purple', 'TRANSPARENT', 'toString'].map(spelling => parseColor(spelling))).toEqual([
      [0, 0, 0, 0], [0, 0, 0, 1], [1, 1, 1, 1], [1, 0, 0, 1], [0, 0.5, 0, 1], [0, 0, 1, 1], [1, 1, 0, 1],
      [0, 1, 1, 1], [1, 0, 1, 1], [0.5, 0.5, 0.5, 1], [0.5, 0.5, 0.5, 1], [1, 0.647, 0, 1], [0.5, 0, 0.5, 1],
      [0, 0, 0, 0], [1, 1, 1, 1],
    ])
  })

  it('hands only what it cannot read to the host, and answers white when the host cannot either', () => {
    const asked: string[] = []
    const host: HostColorParser = (spelling) => {
      asked.push(spelling)
      return spelling === 'teal' ? [0, 0.5, 0.5, 1] : null
    }
    expect([
      parseColor('teal', host), parseColor('hsl(0 0% 0%)', host), parseColor('teal'),
      parseColor('  Red  ', host), parseColor('', host), parseColor(undefined, host),
    ]).toEqual([[0, 0.5, 0.5, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 0, 0, 1], [1, 1, 1, 1], [1, 1, 1, 1]])
    expect(asked).toEqual(['teal', 'hsl(0 0% 0%)'])
  })
})

describe('buildPalette', () => {
  it('keeps up to five stops, fills the tail with the last real one and reports the count', () => {
    expect(PALETTE_SIZE).toBe(5)
    const three = buildPalette(['#f00', '#0f0', '#00f'])
    expect(three.colorCount).toBe(3)
    expect(rounded(three.palette)).toEqual([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1])
    const seven = buildPalette(['#f00', '#0f0', '#00f', '#fff', '#000', '#ff0', '#0ff'])
    expect(seven.colorCount).toBe(5)
    expect(rounded(seven.palette)).toEqual([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1])
  })

  it('falls back to the default pair below two authored stops, skipping blanks', () => {
    const fallback = [0.09, 0.11, 0.25, 1, 0.45, 0.29, 0.78, 1, 0.45, 0.29, 0.78, 1, 0.45, 0.29, 0.78, 1, 0.45, 0.29, 0.78, 1]
    for (const authored of [[], ['#f00'], ['teal', '']]) {
      const result = buildPalette(authored, () => [0.1, 0.2, 0.3, 0.4])
      expect(result.colorCount).toBe(2)
      expect(rounded(result.palette)).toEqual(fallback)
    }
    const blanks = buildPalette(['', '  ', '#f00', '', '#00f'])
    expect(blanks.colorCount).toBe(2)
    expect(rounded(blanks.palette)).toEqual([1, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1])
  })

  it('asks the injected parser only for spellings shared cannot read, and whites out failures', () => {
    const asked: string[] = []
    const result = buildPalette(['teal', 'nope', '#f00'], (spelling) => {
      asked.push(spelling)
      return spelling === 'teal' ? [0, 0.5, 0.5, 1] : null
    })
    expect(asked).toEqual(['teal', 'nope'])
    expect(result.colorCount).toBe(3)
    expect(rounded(result.palette)).toEqual([0, 0.5, 0.5, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1])
  })
})

describe('parseAngleRadians', () => {
  it('converts deg, grad, rad and turn, treats a bare number as degrees and zeroes the unparseable', () => {
    const inputs = ['30deg', '30', '0.5turn', '100grad', '1rad', '-90deg', '+45DEG', '.5turn', ' 10deg ', 'abc', '10px',
      '', undefined, '1e3deg', '5.deg']
    expect(inputs.map(raw => parseAngleRadians(raw))).toEqual([
      0.5235987755982988, 0.5235987755982988, 3.141592653589793, 1.5707963267948968, 1, -1.5707963267948966,
      0.7853981633974483, 3.141592653589793, 0.17453292519943295, 0, 0, 0, 0, 0, 0,
    ])
  })
})

describe('parseAudioBand', () => {
  it('names the four bands and answers null for off, blanks, case misses and inherited keys', () => {
    expect(AUDIO_BANDS).toEqual(['bass', 'mid', 'treble', 'level'])
    const inputs = ['bass', ' mid ', 'treble', 'level', 'off', '', null, undefined, '__proto__', 'constructor', 'Bass']
    expect(inputs.map(raw => parseAudioBand(raw))).toEqual(
      ['bass', 'mid', 'treble', 'level', null, null, null, null, null, null, null],
    )
  })
})

describe('extractShaderOptions', () => {
  it('answers the documented defaults for an empty accessor', () => {
    const options = extractShaderOptions(accessor({}))
    expect({ ...options, palette: rounded(options.palette) }).toEqual({
      mode: 'displace', seed: 0, scale: 1, warp: 0, noise: 0, grain: 0, hue: 0, detail: 3, bands: 0,
      palette: [0.09, 0.11, 0.25, 1, 0.45, 0.29, 0.78, 1, 0.45, 0.29, 0.78, 1, 0.45, 0.29, 0.78, 1, 0.45, 0.29, 0.78, 1],
      colorCount: 2, maskMode: 0, hover: 0, angle: 0, motion: 0, backdropRgba: [0, 0, 0, 0], strength: 0.5,
      speed: 1, frequency: 10, chromatic: 0, iridescence: 0, tintRgba: [1, 1, 1, 1], isDuotone: false,
      c1Rgba: [0, 0, 0, 1], c2Rgba: [1, 1, 1, 1], blendMode: 0, to: '', progress: -1, scrubsFromScroll: false,
      audioBand: null,
    })
  })

  it('applies every override it understands', () => {
    const options = extractShaderOptions(accessor({
      mode: 'gradient', seed: '7', scale: '2', hue: '0.25turn', angle: '90deg', hover: 'both', motion: 'swirl',
      blend: 'screen', scrub: 'scroll', audio: 'treble', backdrop: ' #00f ', tint: 'rgba(255,0,0,0.5)',
      color1: '#f00', color2: '#00ff00', progress: '0.4', to: 'x', mask: 'luma',
    }))
    expect({ ...options, palette: Array.from(options.palette) }).toEqual({
      mode: 'gradient', seed: 7, scale: 2, warp: 0, noise: 0, grain: 0, hue: 1.5707963267948966, detail: 3, bands: 0,
      palette: [1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1],
      colorCount: 2, maskMode: 0, hover: 3, angle: 1.5707963267948966, motion: 2, backdropRgba: [0, 0, 1, 1],
      strength: 0.5, speed: 1, frequency: 10, chromatic: 0, iridescence: 0, tintRgba: [1, 0, 0, 0.5],
      isDuotone: true, c1Rgba: [1, 0, 0, 1], c2Rgba: [0, 1, 0, 1], blendMode: 1, to: 'x', progress: 0.4,
      scrubsFromScroll: true, audioBand: 'treble',
    })
  })

  it('only honours mask: under logo, defaulting an unknown stencil to alpha', () => {
    const maskOf = (values: Record<string, string>) => extractShaderOptions(accessor(values)).maskMode
    expect([
      maskOf({ mode: 'logo', mask: 'luma-invert' }), maskOf({ mode: 'logo', mask: 'nope' }),
      maskOf({ mode: 'logo' }), maskOf({ mode: 'gradient', mask: 'luma' }),
    ]).toEqual([3, 1, 1, 0])
  })

  it('falls back on unknown keywords and unparseable angles without throwing', () => {
    const options = extractShaderOptions(accessor({
      mode: 'nope', hover: 'x', motion: 'x', blend: 'x', audio: 'x', scrub: 'scrol', hue: 'wat', angle: '',
      color1: '#f00',
    }))
    expect({
      mode: options.mode, hover: options.hover, motion: options.motion, blendMode: options.blendMode,
      audioBand: options.audioBand, scrubsFromScroll: options.scrubsFromScroll, hue: options.hue,
      angle: options.angle, isDuotone: options.isDuotone, c1Rgba: options.c1Rgba, c2Rgba: options.c2Rgba,
      backdropRgba: options.backdropRgba,
    }).toEqual({
      mode: 'nope', hover: 0, motion: 0, blendMode: 0, audioBand: null, scrubsFromScroll: false, hue: 0,
      angle: 0, isDuotone: false, c1Rgba: [1, 0, 0, 1], c2Rgba: [1, 1, 1, 1], backdropRgba: [0, 0, 0, 0],
    })
  })

  it('reads mode through the validating keyword accessor when one exists', () => {
    const validating = { ...accessor({ mode: 'fluid' }), keyword: () => 'morph' }
    expect(extractShaderOptions(validating as never).mode).toBe('morph')
  })

  it('routes colours it cannot read through the host callback', () => {
    const asked: string[] = []
    const host = (spelling: string): Rgba | null => {
      asked.push(spelling)
      return [0, 0.5, 0.5, 1]
    }
    const options = extractShaderOptions(accessor({ tint: 'teal', backdrop: 'teal' }), host)
    expect([options.tintRgba, options.backdropRgba, asked]).toEqual([[0, 0.5, 0.5, 1], [0, 0.5, 0.5, 1], ['teal', 'teal']])
  })
})

describe('descriptor and registry parity on the advanced registry', () => {
  it('keeps the mode, band, stencil, hover and motion keyword lists in descriptor order', () => {
    expect(SHADER_MODES).toEqual(['displace', 'fluid', 'liquid', 'particles', 'morph', 'gradient', 'logo'])
    expect(SHADER_PARAMETERS.mode.keywords).toEqual([...SHADER_MODES])
    expect(SHADER_PARAMETERS.audio.keywords).toEqual(['off', 'bass', 'mid', 'treble', 'level'])
    expect(SHADER_PARAMETERS.mask.keywords).toEqual(['alpha', 'luma', 'luma-invert'])
    expect(SHADER_PARAMETERS.hover.keywords).toEqual(['none', 'stir', 'light', 'both'])
    expect(SHADER_PARAMETERS.motion.keywords).toEqual(['evolve', 'drift', 'swirl'])
  })

  it('keeps the parameter and preset row order the registry compiles', () => {
    expect(Object.keys(SHADER_PARAMETERS)).toEqual([
      'mode', 'strength', 'speed', 'frequency', 'chromatic', 'iridescence', 'tint', 'color1', 'color2', 'color3',
      'color4', 'color5', 'seed', 'scale', 'detail', 'warp', 'noise', 'bands', 'grain', 'hue', 'mask', 'hover',
      'backdrop', 'angle', 'motion', 'blend', 'to', 'progress', 'scrub', 'audio',
    ])
    expect(SHADERS_PRESETS.map(row => row.name)).toEqual([
      'shaders', 'shader-displace', 'shader-fluid', 'fluid-pointer', 'shader-liquid', 'liquid-distort',
      'shader-particles', 'particle-field', 'shader-morph', 'image-morph', 'shader-gradient', 'gradient-liquid',
      'gradient-bands', 'gradient-holo', 'shader-logo', 'logo-gradient',
    ])
  })

  it('registers the shared descriptors unchanged, with no timing namespacing to apply', () => {
    const registry = new Registry()
    registerAdvanced(registry)
    const primitive = registry.getPrimitive('shaders')!
    expect(primitive.parameters).toEqual(SHADER_PARAMETERS)
    expect(Object.keys(primitive.parameters)).toHaveLength(30)
    for (const row of SHADERS_PRESETS) {
      const resolved = registry.resolve(row.name)!
      expect(resolved.primitive.id).toBe('shaders')
      expect(resolved.preset.params).toEqual(row.params)
    }
    expect(registry.resolve('gradient-holo')!.preset.params).toEqual({
      mode: 'gradient', iridescence: '3', chromatic: '0.5', warp: '0.4', speed: '0.5',
    })
  })
})
