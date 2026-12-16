import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import { COMPARE_PRESETS } from '../src/showcase/compare.js'
import { SLIDESHOW_PRESETS } from '../src/showcase/slideshow.js'
import {
  boundsOf,
  COMPARE_PRESET_DESCRIPTORS,
  nearestDivider,
  resolvePositions,
  startPhase,
  sweepPercent,
} from '../src/shared/showcase/compare.js'
import {
  autoplayPlan,
  MIN_AUTOPLAY_MS,
  SLIDESHOW_PRESET_DESCRIPTORS,
  WARP_TRACKS,
} from '../src/shared/showcase/slides.js'

const CLAMPED = 'slideshow autoplay: minimum is 2s; clamped to 2s'
const NEEDS_PAUSE = 'slideshow autoplay needs a pause control; autoplay is disabled with authored or hidden controls'

describe('autoplay plan', () => {
  it('floors the minimum at two seconds', () => {
    expect(MIN_AUTOPLAY_MS).toBe(2000)
  })

  it('is off for zero and negative values, silently', () => {
    expect(autoplayPlan(0, 'auto')).toEqual({ intervalMs: 0, warnings: [] })
    expect(autoplayPlan(-5, 'auto')).toEqual({ intervalMs: 0, warnings: [] })
    expect(autoplayPlan(0, 'none')).toEqual({ intervalMs: 0, warnings: [] })
  })

  it('clamps anything under the minimum and says so', () => {
    expect(autoplayPlan(1000, 'auto')).toEqual({ intervalMs: 2000, warnings: [CLAMPED] })
    expect(autoplayPlan(1999, 'dots')).toEqual({ intervalMs: 2000, warnings: [CLAMPED] })
  })

  it('keeps the minimum and longer values as authored', () => {
    expect(autoplayPlan(2000, 'auto')).toEqual({ intervalMs: 2000, warnings: [] })
    expect(autoplayPlan(7000, 'dots')).toEqual({ intervalMs: 7000, warnings: [] })
  })

  it('disables autoplay without a pause control', () => {
    expect(autoplayPlan(7000, 'none')).toEqual({ intervalMs: 0, warnings: [NEEDS_PAUSE] })
    expect(autoplayPlan(500, 'none')).toEqual({ intervalMs: 0, warnings: [CLAMPED, NEEDS_PAUSE] })
  })
})

describe('slideshow presets and warp', () => {
  it('lists the four presets in registry order', () => {
    expect(SLIDESHOW_PRESET_DESCRIPTORS).toEqual([
      { name: 'carousel-fade', primitive: 'slideshow', params: { transition: 'fade' }, cloak: true },
      { name: 'carousel-slide', primitive: 'slideshow', params: { transition: 'slide' }, cloak: true },
      {
        name: 'carousel-warp',
        primitive: 'slideshow',
        params: { transition: 'warp', duration: '1200ms', ease: 'cubic-bezier(0.7, 0, 0.2, 1)' },
        cloak: true,
      },
      {
        name: 'video-hero-slideshow',
        primitive: 'slideshow',
        params: { transition: 'fade', autoplay: '7s', controls: 'dots' },
        cloak: true,
      },
    ])
  })

  it('builds the web rows from them, key order intact', () => {
    expect(SLIDESHOW_PRESETS.map((preset) => Object.keys(preset))).toEqual(
      SLIDESHOW_PRESETS.map(() => ['name', 'primitive', 'params', 'requiresOwnSubtree', 'cloak']),
    )
    expect(SLIDESHOW_PRESETS.map((preset) => preset.name)).toEqual(SLIDESHOW_PRESET_DESCRIPTORS.map((preset) => preset.name))
    expect(SLIDESHOW_PRESETS.every((preset) => preset.requiresOwnSubtree === true && preset.cloak === true)).toBe(true)
    expect(SLIDESHOW_PRESETS[3]!.params).toEqual({ transition: 'fade', autoplay: '7s', controls: 'dots' })
  })

  it('builds the compare row from its descriptor', () => {
    expect(COMPARE_PRESET_DESCRIPTORS).toEqual([{ name: 'compare', primitive: 'compare', cloak: true }])
    expect(COMPARE_PRESETS).toEqual([{ name: 'compare', primitive: 'compare', requiresOwnSubtree: true, cloak: true }])
    expect(Object.keys(COMPARE_PRESETS[0]!)).toEqual(['name', 'primitive', 'requiresOwnSubtree', 'cloak'])
  })
})

describe('warp keyframes in showcase.css', () => {
  const css: Record<string, string> = {
    'kui-warp-depart': '  @keyframes kui-warp-depart {\n    0% { opacity: 1; scale: 1; }\n    45%, 100% { opacity: 0; scale: 2.2; }\n  }',
    'kui-warp-arrive': '  @keyframes kui-warp-arrive {\n    0%, 30% { opacity: 0; scale: 0.08; }\n    100% { opacity: 1; scale: 1; }\n  }',
    'kui-warp-streaks': '  @keyframes kui-warp-streaks {\n    0% { opacity: 0; scale: 0.35; }\n    25% { opacity: 1; }\n    60% { opacity: 0.85; scale: 1.6; }\n    100% { opacity: 0; scale: 2.6; }\n  }',
    'kui-warp-settle': '  @keyframes kui-warp-settle {\n    from { opacity: 0; }\n  }',
  }
  const targets = generatedKeyframeTargets()
  const blocks = targets.find((target) => target.file === 'src/showcase/showcase.css')!.blocks
  const sheet = readFileSync(join(process.cwd(), 'src/showcase/showcase.css'), 'utf8')

  it('is a generated target and holds the four tracks in order', () => {
    expect(targets.filter((target) => target.file === 'src/showcase/showcase.css')).toHaveLength(1)
    expect(Object.keys(blocks)).toEqual(Object.keys(css))
    expect(WARP_TRACKS.map((track) => track.id)).toEqual(Object.keys(css))
  })

  it.each(Object.entries(css))('%s is written byte for byte, once', (id, block) => {
    expect(blocks[id]).toBe(block)
    expect(sheet.split(`@keyframes ${id} {`).length).toBe(2)
    expect(sheet).toContain(block)
  })
})

describe('compare sweep', () => {
  it('runs 0 to 100 and back over a 200 phase cycle', () => {
    expect(sweepPercent(0)).toBe(0)
    expect(sweepPercent(50)).toBe(50)
    expect(sweepPercent(100)).toBe(100)
    expect(sweepPercent(150)).toBe(50.00000000000001)
    expect(sweepPercent(200)).toBe(0)
  })

  it('eases into the edges', () => {
    expect(sweepPercent(25)).toBe(14.644660940672622)
  })

  it('starts the phase where the sweep passes a percent', () => {
    expect(startPhase(0, false)).toBe(0)
    expect(startPhase(50, false)).toBe(50)
    expect(startPhase(100, false)).toBe(100)
    expect(startPhase(25, false)).toBe(33.333333333333336)
  })

  it('mirrors the phase on the way back when reversed', () => {
    expect(startPhase(0, true)).toBe(200)
    expect(startPhase(50, true)).toBe(150)
    expect(startPhase(100, true)).toBe(100)
    expect(startPhase(75, true)).toBe(133.33333333333331)
  })
})

describe('compare positions', () => {
  const warning = (count: number, example: string) =>
    `compare positions: expected ${count} ascending percentages between 0% and 100% for ${count + 1} media (e.g. positions:'${example}'); using an even split`

  it('splits evenly when nothing is authored', () => {
    expect(resolvePositions('', 1)).toEqual({ positions: [50], warning: null })
    expect(resolvePositions('', 2)).toEqual({ positions: [33, 67], warning: null })
    expect(resolvePositions('', 3)).toEqual({ positions: [25, 50, 75], warning: null })
    expect(resolvePositions('  ', 2)).toEqual({ positions: [33, 67], warning: null })
  })

  it('reads a usable list, rounding to whole percents', () => {
    expect(resolvePositions('20% 45% 80%', 3)).toEqual({ positions: [20, 45, 80], warning: null })
    expect(resolvePositions('20.4% 45.5%', 2)).toEqual({ positions: [20, 46], warning: null })
  })

  it('lets dividers meet and sit on the edges', () => {
    expect(resolvePositions('30% 30%', 2)).toEqual({ positions: [30, 30], warning: null })
    expect(resolvePositions('0% 100%', 2)).toEqual({ positions: [0, 100], warning: null })
  })

  it('falls back to an even split with a warning when the list is unusable', () => {
    expect(resolvePositions('45% 20%', 2)).toEqual({ positions: [33, 67], warning: warning(2, '33% 67%') })
    expect(resolvePositions('10% 20%', 3)).toEqual({ positions: [25, 50, 75], warning: warning(3, '25% 50% 75%') })
    expect(resolvePositions('10% 120%', 2)).toEqual({ positions: [33, 67], warning: warning(2, '33% 67%') })
    expect(resolvePositions('10 20', 2)).toEqual({ positions: [33, 67], warning: warning(2, '33% 67%') })
  })
})

describe('compare divider bounds and grab', () => {
  it('bounds each divider by its neighbours, the first and last by the frame', () => {
    expect(boundsOf([20, 45, 80], 0)).toEqual([0, 45])
    expect(boundsOf([20, 45, 80], 1)).toEqual([20, 80])
    expect(boundsOf([20, 45, 80], 2)).toEqual([45, 100])
  })

  it('bounds a lone divider by the frame', () => {
    expect(boundsOf([50], 0)).toEqual([0, 100])
    expect(boundsOf([], 0)).toEqual([0, 100])
  })

  it('grabs the closest divider', () => {
    expect(nearestDivider([20, 45, 80], 0)).toBe(0)
    expect(nearestDivider([20, 45, 80], 30)).toBe(0)
    expect(nearestDivider([20, 45, 80], 33)).toBe(1)
    expect(nearestDivider([20, 45, 80], 33.5)).toBe(1)
    expect(nearestDivider([20, 45, 80], 100)).toBe(2)
    expect(nearestDivider([50], 99)).toBe(0)
  })

  it('breaks an equidistant press toward its own side', () => {
    expect(nearestDivider([10, 30], 20)).toBe(0)
    expect(nearestDivider([10, 30], 19.9)).toBe(0)
    expect(nearestDivider([10, 30], 20.1)).toBe(1)
  })

  it('pins the tie direction and legal motion at a completely closed three-way split', () => {
    expect(nearestDivider([50, 50], 50)).toBe(1)
    expect(boundsOf([50, 50], 1)).toEqual([50, 100])
    expect(nearestDivider([50, 50], 49.999)).toBe(0)
    expect(boundsOf([50, 50], 0)).toEqual([0, 50])
  })

  it('lets a press on merged dividers pull either apart', () => {
    expect(nearestDivider([40, 40], 39)).toBe(0)
    expect(nearestDivider([40, 40], 40)).toBe(1)
    expect(nearestDivider([40, 40], 41)).toBe(1)
    expect(nearestDivider([40, 40, 40], 40)).toBe(2)
    expect(nearestDivider([40, 40, 40], 10)).toBe(0)
    expect(nearestDivider([40, 40, 40], 90)).toBe(2)
  })
})
