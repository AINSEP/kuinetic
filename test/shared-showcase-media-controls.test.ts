import { describe, expect, it } from 'vitest'
import { DEVICE_FRAME_PRESETS } from '../src/showcase/device-frame.js'
import { HOTSPOTS_PRESETS } from '../src/showcase/hotspots.js'
import { LIGHTBOX_PRESETS } from '../src/showcase/lightbox.js'
import { resolveMediaSource } from '../src/showcase/media-source.js'
import { SCROLL_STORY_PRESETS } from '../src/showcase/scroll-story.js'
import { SLOW_MO_PRESETS } from '../src/showcase/slow-mo.js'
import { YOUTUBE_PRESETS } from '../src/showcase/youtube.js'
import {
  DEVICE_FRAME_KINDS,
  DEVICE_FRAME_PRESET_DESCRIPTORS,
  HOTSPOT_GAP,
  HOTSPOT_MARKERS,
  HOTSPOTS_PRESET_DESCRIPTORS,
  hotspotLabel,
  hotspotNoteSpot,
  restoredRate,
  SCROLL_STORY_PRESET_DESCRIPTORS,
  SLOW_MO_DEFAULT_RATE,
  SLOW_MO_PRESET_DESCRIPTORS,
  SLOW_MO_RATE_RANGE,
  slowedRate,
  slowMoLabel,
  storyStep,
  storyVideoAction,
  YOUTUBE_DEFAULT_TITLE,
  YOUTUBE_PRESET_DESCRIPTORS,
  youtubePlayerUrl,
  youtubePosterUrl,
} from '../src/shared/showcase/controls.js'
import {
  galleryArrows,
  galleryCounter,
  galleryKeyMove,
  galleryOpening,
  galleryStep,
  LIGHTBOX_PRESET_DESCRIPTORS,
} from '../src/shared/showcase/lightbox.js'
import {
  boxVisible,
  coverFrames,
  fillFrames,
  percentPosition,
  viewportClip,
} from '../src/shared/showcase/lightbox-flight.js'
import { isYouTubeId, mediaSourceOf } from '../src/shared/showcase/media-source.js'

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height })
const viewport = { width: 1000, height: 800 }

describe('lightbox gallery', () => {
  it('opens at the clicked item among the ones that still make items', () => {
    expect(galleryOpening([true, false, true, true], 2)).toEqual({ kept: [0, 2, 3], initial: 1 })
    expect(galleryOpening([true, false, true], 1)).toEqual({ kept: [0, 2], initial: -1 })
    expect(galleryOpening([], 0)).toEqual({ kept: [], initial: -1 })
    expect(galleryOpening([true, true], -1)).toEqual({ kept: [0, 1], initial: -1 })
  })

  it('steps with wrap, stops at the ends without it, and stays on a single item', () => {
    expect([galleryStep(0, 1, 3, true), galleryStep(2, 1, 3, true), galleryStep(0, -1, 3, true)]).toEqual([1, 0, 2])
    expect([galleryStep(2, 1, 3, false), galleryStep(0, -1, 3, false)]).toEqual([null, null])
    expect([galleryStep(1, 1, 3, false), galleryStep(1, -1, 3, false)]).toEqual([2, 0])
    expect([galleryStep(0, 1, 1, true), galleryStep(0, -1, 1, true)]).toEqual([0, 0])
  })

  it('maps keys, rendering only when something is shown', () => {
    expect(galleryKeyMove('Home', 2, 4, false)).toEqual({ index: 0, render: true })
    expect(galleryKeyMove('End', 0, 4, false)).toEqual({ index: 3, render: true })
    expect(galleryKeyMove('Home', 0, 4, false)).toEqual({ index: 0, render: true })
    expect(galleryKeyMove('ArrowRight', 3, 4, false)).toEqual({ index: 3, render: false })
    expect(galleryKeyMove('ArrowRight', 3, 4, true)).toEqual({ index: 0, render: true })
    expect(galleryKeyMove('ArrowLeft', 0, 4, true)).toEqual({ index: 3, render: true })
    expect(galleryKeyMove('ArrowLeft', 2, 4, false)).toEqual({ index: 1, render: true })
    expect(galleryKeyMove('a', 0, 4, true)).toBeNull()
    expect(galleryKeyMove('ArrowRight', 0, 1, true)).toBeNull()
    expect(galleryKeyMove('Home', 0, 0, true)).toBeNull()
  })

  it('disables the arrows only at the ends of a non-looping gallery', () => {
    expect(galleryArrows(0, 3, false)).toEqual({ previous: true, next: false })
    expect(galleryArrows(2, 3, false)).toEqual({ previous: false, next: true })
    expect(galleryArrows(1, 3, false)).toEqual({ previous: false, next: false })
    expect(galleryArrows(0, 3, true)).toEqual({ previous: false, next: false })
    expect(galleryArrows(0, 1, false)).toEqual({ previous: true, next: true })
    expect(galleryCounter(1, 5)).toBe('2 of 5')
  })
})

describe('lightbox flight endpoints', () => {
  const view = { box: box(200, 100, 600, 400), viewport, radius: '8px' }

  it('tells a visible box from an empty or off-screen one', () => {
    expect(boxVisible(box(10, 10, 100, 50), viewport)).toBe(true)
    expect(boxVisible(box(-20, -20, 40, 40), viewport)).toBe(true)
    for (const hidden of [box(10, 10, 0, 50), box(10, 10, 100, 0), box(-200, 10, 100, 50), box(10, -100, 100, 50), box(1000, 10, 100, 50), box(10, 800, 100, 50)]) {
      expect(boxVisible(hidden, viewport)).toBe(false)
    }
  })

  it('clips only the part of a box outside the viewport', () => {
    expect(viewportClip(box(100, 100, 200, 100), viewport, '12px')).toBe('inset(0px 0px 0px 0px round 12px)')
    expect(viewportClip(box(-30, -40, 1100, 900), viewport, '0px')).toBe('inset(40px 70px 60px 30px round 0px)')
  })

  it('reads percentage object positions only', () => {
    expect(percentPosition('50% 50%')).toEqual([50, 50])
    expect(percentPosition('12.5% 100%')).toEqual([12.5, 100])
    expect(percentPosition('left top')).toBeNull()
    expect(percentPosition('50% top')).toBeNull()
    expect(percentPosition('50%')![1]).toBeNaN()
  })

  it('scales and translates a fill thumbnail onto the viewer, clipping a tall one', () => {
    expect(fillFrames(box(20, 30, 100, 50), view, false)).toEqual([
      { translate: '-180px -70px', scale: '0.16666666666666666 0.125' },
      { translate: '0px 0px', scale: '1 1' },
    ])
    expect(fillFrames(box(20, 30, 100, 50), view, true)).toEqual([
      { translate: '-180px -70px', scale: '0.16666666666666666 0.125', clipPath: 'inset(0px)' },
      { translate: '0px 0px', scale: '1 1', clipPath: 'inset(0px 0px 0px 0px round 8px)' },
    ])
  })

  it('covers the thumbnail by the object position', () => {
    expect(coverFrames(box(20, 30, 100, 100), view, [50, 50], 6)).toEqual([
      { translate: '-205px -70px', scale: '0.25', clipPath: 'inset(0px 100px 0px 100px round 24px)' },
      { translate: '0px 0px', scale: '1', clipPath: 'inset(0px 0px 0px 0px round 8px)' },
    ])
    expect(coverFrames(box(20, 30, 100, 100), view, [0, 100], 0)[0]).toEqual(
      { translate: '-180px -70px', scale: '0.25', clipPath: 'inset(0px 200px 0px 0px round 0px)' },
    )
  })

  it('divides by a zero-size viewer exactly as the web path always did', () => {
    const empty = { ...view, box: box(0, 0, 0, 0) }
    expect(fillFrames(box(20, 30, 100, 50), empty, false)[0]).toEqual({ translate: '20px 30px', scale: 'Infinity Infinity' })
    expect(coverFrames(box(20, 30, 100, 100), empty, [50, 50], 6)[0]!.scale).toBe('Infinity')
  })
})

describe('media source providers', () => {
  const ID = 'dQw4w9WgXcQ'
  const youtube = { kind: 'youtube', embedUrl: `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1`, aspect: 'wide' }

  it('detects every YouTube host form', () => {
    for (const href of [`https://youtu.be/${ID}`, `https://www.youtu.be/${ID}?t=3`, `https://www.youtube.com/watch?v=${ID}`,
      `https://m.youtube.com/watch?a=1&v=${ID}&b=2`, `https://www.youtube.com/embed/${ID}`, `https://YOUTUBE.com/watch?v=${ID}`,
      `https://youtube.com/watch?x%zz=1&v=${ID}`, `https://youtube.com/watch?%76=${ID}`, 'https://youtube.com/watch?v=dQw%34w9WgXcQ']) {
      expect(resolveMediaSource(href)).toEqual(youtube)
    }
    expect(resolveMediaSource(`https://www.youtube.com/shorts/${ID}`)).toEqual({ ...youtube, aspect: 'tall' })
  })

  it('rejects YouTube links without a valid id', () => {
    for (const href of ['https://youtu.be/', 'https://youtu.be/short', 'https://youtube.com/watch', 'https://youtube.com/watch?v',
      'https://youtube.com/watch?v=bad', 'https://www.youtube.com/playlist?list=x', 'https://youtube.com/watch?v=dQw%zzw9']) {
      expect(resolveMediaSource(href)).toBeNull()
    }
  })

  it('detects Vimeo, video files and unknowns', () => {
    const vimeo = { kind: 'vimeo', embedUrl: 'https://player.vimeo.com/video/123456?autoplay=1', aspect: 'wide' }
    expect(resolveMediaSource('https://vimeo.com/123456')).toEqual(vimeo)
    expect(resolveMediaSource('https://www.vimeo.com/123456')).toEqual(vimeo)
    expect(resolveMediaSource('https://vimeo.com/abc')).toBeNull()
    expect(resolveMediaSource('https://vimeo.com/')).toBeNull()
    expect(resolveMediaSource('http://example.com/clip.MP4')).toEqual({ kind: 'file', embedUrl: 'http://example.com/clip.MP4', aspect: 'wide' })
    expect(resolveMediaSource('https://example.com/a/clip.webm?x=1')).toEqual({ kind: 'file', embedUrl: 'https://example.com/a/clip.webm?x=1', aspect: 'wide' })
    expect(resolveMediaSource('/local/clip.mp4')).toEqual({ kind: 'file', embedUrl: '/local/clip.mp4', aspect: 'wide' })
    for (const href of ['https://example.com/page', 'ftp://example.com/clip.mp4', 'mailto:a@b.c']) {
      expect(resolveMediaSource(href)).toBeNull()
    }
  })

  it('works over plain parts, with no URL global', () => {
    const lookup = (search: string) => (key: string) => new URLSearchParams(search).get(key)
    const parts = { protocol: 'https:', hostname: 'youtu.be', pathname: `/${ID}`, query: lookup('') }
    expect(mediaSourceOf(parts, 'ignored')).toEqual(youtube)
    expect(mediaSourceOf({ ...parts, hostname: 'youtube.com', pathname: '/watch', query: lookup(`?v=${ID}`) }, 'ignored')).toEqual(youtube)
    expect(mediaSourceOf({ ...parts, hostname: 'youtube.com', pathname: '/watch', query: lookup('') }, 'ignored')).toBeNull()
    expect(mediaSourceOf({ ...parts, protocol: 'file:' }, 'ignored')).toBeNull()
  })

  it('validates ids', () => {
    expect([null, undefined, '', 'abc12', 'abc123', 'a-b_c1'].map(isYouTubeId)).toEqual([false, false, false, false, true, true])
  })
})

describe('showcase control models', () => {
  it('labels a hotspot so a numbered marker keeps its number in the name', () => {
    expect([hotspotLabel(undefined, 0, 'number'), hotspotLabel('', 1, 'dot'), hotspotLabel('  ', 2, 'number')]).toEqual(['Note 1', 'Note 2', 'Note 3'])
    expect(hotspotLabel(' Live filters ', 0, 'number')).toBe('1: Live filters')
    expect(hotspotLabel(' Live filters ', 0, 'dot')).toBe('Live filters')
    expect([HOTSPOT_MARKERS, DEVICE_FRAME_KINDS, HOTSPOT_GAP]).toEqual([['number', 'dot'], ['browser', 'phone', 'tablet', 'laptop'], 8])
  })

  const hb = (left: number, top: number, w: number, h: number) => ({ left, top, width: w, height: h, bottom: top + h })

  it('places a fallback note above, below or clamped', () => {
    const note = hb(0, 0, 200, 80)
    expect(hotspotNoteSpot(hb(400, 300, 20, 20), note, viewport)).toEqual({ top: 212, left: 310 })
    expect(hotspotNoteSpot(hb(400, 40, 20, 20), note, viewport)).toEqual({ top: 68, left: 310 })
    expect(hotspotNoteSpot(hb(0, 300, 20, 20), note, viewport)).toEqual({ top: 212, left: 8 })
    expect(hotspotNoteSpot(hb(990, 780, 20, 20), note, viewport)).toEqual({ top: 692, left: 792 })
    expect(hotspotNoteSpot(hb(10, 10, 20, 20), hb(0, 0, 2000, 900), viewport)).toEqual({ top: 8, left: 8 })
  })

  it('maps scroll-story steps and holds videos', () => {
    expect([storyStep(-1), storyStep(0), storyStep(3)]).toEqual([0, 0, 3])
    expect([storyVideoAction(1, 1, false), storyVideoAction(0, 1, false), storyVideoAction(1, 1, true)]).toEqual(['play-if-autoplay', 'pause', 'pause'])
  })

  it('slows and restores playback rates, keeping direction and foreign rates', () => {
    expect([slowMoLabel(0.25), slowMoLabel(1)]).toEqual(['Slow motion 0.25×', 'Slow motion 1×'])
    expect([SLOW_MO_DEFAULT_RATE, SLOW_MO_RATE_RANGE]).toEqual([0.25, { minimum: 0.05, maximum: 1 }])
    expect([slowedRate(1, 0.25), slowedRate(-1, 0.25), slowedRate(0, 0.25), slowedRate(2, 0.5)]).toEqual([0.25, -0.25, 0.25, 0.5])
    expect([restoredRate(0.25, 1, 0.25), restoredRate(-0.25, 1, 0.25), restoredRate(0.5, 1, 0.25), restoredRate(0.25, -2, 0.25), restoredRate(0, 1, 0.25)])
      .toEqual([1, -1, null, 2, null])
    expect(Object.is(restoredRate(-0.25, 0, 0.25), -0)).toBe(true)
  })

  it('builds the YouTube poster and player URLs', () => {
    expect([youtubePosterUrl('abc123'), youtubePlayerUrl('abc123'), YOUTUBE_DEFAULT_TITLE]).toEqual([
      'https://img.youtube.com/vi/abc123/maxresdefault.jpg',
      'https://www.youtube.com/embed/abc123?autoplay=1',
      'YouTube video',
    ])
  })
})

describe('registry parity', () => {
  it('keeps every descriptor table and the web rows built from it in step, key order intact', () => {
    expect(LIGHTBOX_PRESET_DESCRIPTORS).toEqual([
      { name: 'lightbox', primitive: 'lightbox', params: { media: 'image' } },
      { name: 'video-lightbox', primitive: 'lightbox', params: { media: 'video', caption: 'none' } },
    ])
    expect(LIGHTBOX_PRESETS).toEqual(LIGHTBOX_PRESET_DESCRIPTORS)
    expect(LIGHTBOX_PRESETS.map((row) => Object.keys(row))).toEqual([['name', 'primitive', 'params'], ['name', 'primitive', 'params']])
    expect(DEVICE_FRAME_PRESET_DESCRIPTORS).toEqual([{ name: 'device-frame', primitive: 'device-frame' }])
    expect(HOTSPOTS_PRESET_DESCRIPTORS).toEqual([{ name: 'hotspots', primitive: 'hotspots' }])
    expect(SCROLL_STORY_PRESET_DESCRIPTORS).toEqual([{ name: 'scroll-story', primitive: 'scroll-story', phase: 'idle' }])
    expect(SLOW_MO_PRESET_DESCRIPTORS).toEqual([{ name: 'slow-mo', primitive: 'slow-mo' }])
    expect(YOUTUBE_PRESET_DESCRIPTORS).toEqual([{ name: 'youtube', primitive: 'youtube' }])
    expect(DEVICE_FRAME_PRESETS.map((row) => Object.keys(row))).toEqual([['name', 'primitive', 'requiresOwnSubtree']])
    expect(HOTSPOTS_PRESETS.map((row) => Object.keys(row))).toEqual([['name', 'primitive', 'requiresOwnSubtree']])
    expect(SCROLL_STORY_PRESETS.map((row) => Object.keys(row))).toEqual([['name', 'primitive', 'phase', 'requiresOwnSubtree']])
    expect(SLOW_MO_PRESETS.map((row) => Object.keys(row))).toEqual([['name', 'primitive']])
    expect(YOUTUBE_PRESETS.map((row) => Object.keys(row))).toEqual([['name', 'primitive', 'requiresOwnSubtree']])
    expect(SCROLL_STORY_PRESETS[0]).toEqual({ name: 'scroll-story', primitive: 'scroll-story', phase: 'idle', requiresOwnSubtree: true })
  })
})
