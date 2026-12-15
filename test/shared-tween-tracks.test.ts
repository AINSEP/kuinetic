// The tween's keyframe blocks as shared data, rendered back to the bytes `tween.css` holds.
// Reads the stylesheet off disk with `process.cwd()`: under jsdom `import.meta.url` is an http: URL.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { generatedTweenBlocks, tweenKeyframesCss } from '../src/effects/tween/css.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import { TWEEN_GROUP_ORDER, TWEEN_VOCABULARY } from '../src/shared/tween/properties.js'
import {
  TWEEN_GROUP_WRITES,
  geometryTweenBlocks,
  tweenBlock,
  tweenBlockId,
  tweenBlocks,
  tweenKeyframesFor,
} from '../src/shared/tween/tracks.js'
import { MAX_WAYPOINTS } from '../src/shared/tween/waypoints.js'
import { catalogRegistry } from './support/registry.js'

const css = readFileSync(join(process.cwd(), 'src/css/tween.css'), 'utf8')

describe('shared tween tracks — generated CSS matches tween.css', () => {
  it('describes all 72 blocks: 8 groups x (to, from, 2..8 waypoints)', () => {
    const blocks = tweenBlocks()
    expect(blocks).toHaveLength(72)
    expect(new Set(blocks.map((block) => block.id)).size).toBe(72)
    expect(MAX_WAYPOINTS).toBe(8)
  })

  it('renders every block to the exact text the stylesheet holds', () => {
    for (const block of tweenBlocks()) {
      expect(css, block.id).toContain(`${tweenKeyframesCss(block)}\n`)
    }
  })

  it('generates exactly the blocks the stylesheet declares, and no other', () => {
    const declared = [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)].map((match) => match[1])
    expect(new Set(Object.keys(generatedTweenBlocks()))).toEqual(new Set(declared))
    expect(declared).toHaveLength(tweenBlocks().length + geometryTweenBlocks().length)
  })

  it('is spliced into tween.css by the generator', () => {
    const target = generatedKeyframeTargets().find((entry) => entry.file === 'src/css/tween.css')
    expect(target && Object.keys(target.blocks)).toHaveLength(tweenBlocks().length + geometryTweenBlocks().length)
  })

  it('wraps only the two-point scale and filter blocks', () => {
    expect(tweenKeyframesCss(tweenBlock('scale', 'to'))).toContain(
      'scale: var(--kui-tween-scale-x, var(--kui-tween-scale, 1))\n        var(--kui-tween-scale-y, var(--kui-tween-scale, 1));',
    )
    expect(tweenKeyframesCss(tweenBlock('scale', 3)).split('\n').every((line) => !line.startsWith('        '))).toBe(true)
    const filter = tweenKeyframesCss(tweenBlock('filter', 'from')).split('\n')
    expect(filter.filter((line) => line.startsWith('        '))).toHaveLength(2)
  })

  it('keeps the tween-from scalar slots apart from the waypoint slots', () => {
    expect(tweenKeyframesCss(tweenBlock('opacity', 'from'))).toContain('--kui-tween-from-opacity-ease')
    expect(tweenKeyframesCss(tweenBlock('opacity', 2))).not.toContain('--kui-tween-from-')
    expect(tweenKeyframesCss(tweenBlock('opacity', 2))).toContain('var(--kui-tween-opacity-2, var(--kui-tween-opacity, 1))')
  })
})

describe('shared tween tracks — block shape', () => {
  it('leaves the to block start implicit and the from block end implicit', () => {
    expect(tweenBlock('opacity', 'to').stops).toEqual([
      { at: 'from', easing: true, values: null },
      { at: 'to', easing: false, values: 'plain' },
    ])
    expect(tweenBlock('opacity', 'from').stops).toEqual([{ at: 'from', easing: true, values: 'plain' }])
  })

  it('spaces waypoint steps evenly and gives every segment but the last an easing', () => {
    expect(tweenBlock('opacity', 2).stops.map((stop) => stop.at)).toEqual([0, 100])
    expect(tweenBlock('opacity', 4).stops.map((stop) => stop.at)).toEqual([0, 33.333, 66.667, 100])
    expect(tweenBlock('opacity', 8).stops.map((stop) => stop.at)).toEqual([
      0, 14.286, 28.571, 42.857, 57.143, 71.429, 85.714, 100,
    ])
    const stops = tweenBlock('rotate', 5).stops
    expect(stops.map((stop) => stop.easing)).toEqual([true, true, true, true, false])
    expect(stops.map((stop) => stop.values)).toEqual([1, 2, 3, 4, 5])
  })

  it('reads only vocabulary keys, at their own identity, in the group they belong to', () => {
    for (const group of TWEEN_GROUP_ORDER) {
      for (const read of TWEEN_GROUP_WRITES[group].reads) {
        expect(TWEEN_VOCABULARY[read.key]?.group, read.key).toBe(group)
        expect(read.identity).toBe(TWEEN_VOCABULARY[read.key]!.identity)
      }
    }
    const scale = TWEEN_GROUP_WRITES.scale.reads
    expect(scale.map((read) => [read.key, read.fallback])).toEqual([['scale-x', 'scale'], ['scale-y', 'scale']])
    expect(TWEEN_GROUP_WRITES.filter.reads.every((read) => read.fn === read.key)).toBe(true)
  })
})

describe('shared tween tracks — keyframesFor selection', () => {
  it('picks the half-keyframe block for the direction when no waypoints were written', () => {
    expect(tweenKeyframesFor('translate', 'to', undefined)).toBe('kui-tween-to-translate')
    expect(tweenKeyframesFor('border-radius', 'from', undefined)).toBe('kui-tween-from-border-radius')
  })

  it('picks the shared explicit block for a waypoint count, whichever the direction', () => {
    expect(tweenKeyframesFor('opacity', 'to', 3)).toBe('kui-tween-keys3-opacity')
    expect(tweenKeyframesFor('opacity', 'from', 3)).toBe('kui-tween-keys3-opacity')
    expect(tweenBlockId('scale', 8)).toBe('kui-tween-keys8-scale')
  })

  it('names a block the stylesheet declares for every group, direction and count', () => {
    const blocks = generatedTweenBlocks()
    for (const group of TWEEN_GROUP_ORDER) {
      for (const direction of ['to', 'from'] as const) {
        expect(blocks).toHaveProperty([tweenKeyframesFor(group, direction, undefined)])
      }
      for (let count = 2; count <= MAX_WAYPOINTS; count++) {
        expect(blocks).toHaveProperty([tweenKeyframesFor(group, 'to', count)])
      }
    }
  })

  it('agrees with what the compiler selects for authored specs', () => {
    const registry = catalogRegistry()
    const blocks = generatedTweenBlocks()
    const names = (source: string) => compile(parse(source), registry, 'time').declarations['animation-name']!.split(', ')
    expect(names('tween x:100 opacity:0')).toEqual([
      tweenKeyframesFor('translate', 'to', undefined),
      tweenKeyframesFor('opacity', 'to', undefined),
    ])
    expect(names("tween-from x:'0,100,40' opacity:0")).toEqual([
      tweenKeyframesFor('translate', 'from', 3),
      tweenKeyframesFor('opacity', 'from', undefined),
    ])
    for (const name of [...names('tween x:100 blur:2px'), ...names("tween scale:'1,2,3,4'")]) {
      expect(blocks).toHaveProperty([name])
    }
  })
})
