import { describe, expect, it } from 'vitest'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { normalizeFx } from '../src/shared/fx.js'
import { catalogRegistry } from './support/registry.js'

const registry = catalogRegistry()
const plan = (source: string) => compile(parse(source), registry, 'time')
const tracks = "x:'0,100,40' opacity:'0.2,1,0.6'"

describe('tween offsets', () => {
  it('shares an offset signature across channels and both directions', () => {
    const compiled = plan(`tween ${tracks} offsets:'0%,20.5%,100%' 1s`)
    const names = compiled.keyframeNames
    expect(compiled.warnings).toEqual([])
    expect(compiled.channels).toEqual(['translate', 'opacity'])
    expect(names).toHaveLength(2)
    expect(names).not.toEqual(plan(`tween ${tracks}`).keyframeNames)
    expect(compiled.jsEffects).toHaveLength(1)
    expect(compiled.vars).toMatchObject({ '--kui-tween-x-2': '100px', '--kui-tween-opacity-2': '1' })
    expect(plan("tween-from x:'20,0,60' opacity:'1,0.5,1' offsets:'0%, 20.50%, 100%'").keyframeNames).toEqual(names)
    expect(plan(`tween ${tracks} offsets:'0%,30%,100%'`).keyframeNames).not.toEqual(names)
    expect(plan(`tween ${tracks} offsets:'0%,20.5%,100%', fade-up`).warnings.join()).toContain('translate')
  })

  it('keeps shipped tracks for even offsets', () => {
    const compiled = plan(`tween ${tracks} width:'20,40,60' offsets:'0%,50%,100%'`)
    expect(compiled.keyframeNames).toEqual(['kui-tween-keys3-translate', 'kui-tween-keys3-opacity', 'kui-tween-keys3-width'])
    expect(compiled.jsEffects).toEqual([])
    expect(compiled.warnings).toEqual([])
  })

  it('builds uneven geometry tracks with their own timing signature and original value slots', () => {
    const compiled = plan("tween width:'20,40,60' offsets:'0%,25%,100%'")
    const name = 'kui-tween-offsets-0-25-100-kui-tween-keys3-width'
    expect(compiled.warnings).toEqual([])
    expect(compiled.channels).toEqual(['width'])
    expect(compiled.keyframeNames).toEqual([name])
    expect(compiled.vars).toMatchObject({
      '--kui-tween-keys3-width-0': '20px',
      '--kui-tween-keys3-width-1': '40px',
      '--kui-tween-keys3-width-2': '60px',
    })
  })

  it('accepts offsets through typed fx and preserves the relative scalar track', () => {
    const compiled = compile(normalizeFx({
      effect: 'tween-from', x: '0,100,40', offsets: '0%,20%,100%', rotate: '+=90',
    }), registry, 'time')
    expect(compiled.warnings).toEqual([])
    expect(compiled.keyframeNames).toEqual([
      plan("tween x:'0,100,40' offsets:'0%,20%,100%'").keyframeNames[0],
      'kui-tween-from-rotate',
    ])
    expect(compiled.vars['--kui-tween-from-rotate-ready']).toBe('none')
  })

  it.each(['0%,20,100%', '0%,,100%', 'start,20%,100%', '1%,20%,100%', '0%,20%,99%', '0%,0%,100%',
    '0%,100%,100%', '0%,120%,100%', '0%,-10%,100%', '0%,100%', '0%,20%,30%,100%'])(
    'warns and uses the evenly spaced tracks for %s', (offsets) => {
      const compiled = plan(`tween ${tracks} offsets:'${offsets}'`)
      expect(compiled.warnings).toEqual([expect.stringContaining('parameter "offsets"')])
      expect(compiled.keyframeNames).toEqual(plan(`tween ${tracks}`).keyframeNames)
      expect(compiled.jsEffects).toEqual([])
    },
  )

  it.each(["y:'0,10'", "width:'10,20'", "--level:'0,1'"])(
    'checks the declared count of %s before extending lists', (other) => {
      const source = `tween ${tracks} ${other}`
      const compiled = plan(`${source} offsets:'0%,20%,100%'`)
      expect(compiled.warnings.join()).toContain('one for each value in every waypoint list')
      expect(compiled.keyframeNames).toEqual(plan(source).keyframeNames)
    },
  )

  it('rejects offsets that only match after a list was truncated', () => {
    const compiled = plan("tween x:'0,1,2,3,4,5,6,7,8' offsets:'0%,10%,20%,30%,40%,50%,60%,100%'")
    expect(compiled.warnings.join()).toContain('one for each value in every waypoint list')
    expect(compiled.keyframeNames).toEqual(['kui-tween-keys8-translate'])
  })

  it('requires a waypoint list', () => {
    const compiled = plan("tween x:100 offsets:'0%,100%'")
    expect(compiled.warnings.join()).toContain('parameter "offsets"')
    expect(compiled.keyframeNames).toEqual(['kui-tween-to-translate'])
  })
})
