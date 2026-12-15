import type { EffectName } from '../../src/native/index'
import type { RendererName } from '../../src/native/compile/types'
import type { Attachment } from '../../src/native/renderers'

// Literal poses from the web keyframe stops/defaults (linear progress, LTR). Do not snapshot
// native's plan: a renderer can bind while painting an empty or incorrect style.
interface StyleCase {
  name: EffectName
  channel: string
  expected: number | string
  at: number
  options: string
}

function poses(channel: string, expected: number | string, sample: number | [number, string], names: EffectName[]): StyleCase[] {
  const [at, options] = typeof sample === 'number' ? [sample, ''] : sample
  return names.map((name) => ({ name, channel, expected, at, options }))
}

export const styleCases = [
  ...poses('opacity', 0.5, 0.5, ['fade-in', 'fade-out', 'page-fade', 'skeleton-to-content', 'scroll-fade']),
  ...poses('translateY', 12, 0.5, ['fade-up', 'fade-up-right', 'fade-out-down', 'reveal-once', 'zoom-in-up', 'toast-slide-in', 'toast-slide-out']),
  ...poses('translateY', -12, 0.5, ['fade-down', 'fade-out-up', 'zoom-in-down']),
  ...poses('translateX', -12, 0.5, ['fade-left', 'fade-out-left', 'roll-in']),
  ...poses('translateX', 12, 0.5, ['fade-right', 'fade-out-right', 'roll-out']),
  ...poses('translateY', 50, 0.5, ['slide-up', 'slide-out-down', 'slide-block-start']),
  ...poses('translateY', -50, 0.5, ['slide-down', 'slide-out-up', 'slide-block-end']),
  ...poses('translateX', -50, 0.5, ['slide-left', 'slide-out-left', 'slide-inline-start']),
  ...poses('translateX', 50, 0.5, ['slide-right', 'slide-out-right', 'slide-inline-end']),
  ...poses('translateY', 30, 0.5, ['bounce-in-up']), ...poses('translateY', -30, 0.5, ['bounce-in-down']),
  ...poses('translateY', 60, 0.5, ['back-in-up']), ...poses('translateY', -60, 0.5, ['back-in-down']),
  ...poses('scale', 0.96, 0.5, ['zoom-in', 'zoom-out', 'fade-zoom-rise']), ...poses('scale', 0.8, 0.5, ['pop-in', 'pop-out']),
  ...poses('scale', 0.65, 0.5, ['bounce-in']),
  ...poses('rotate', '-4deg', 0.5, ['rotate-in', 'rotate-out']), ...poses('rotate', '-22.5deg', 0.5, ['rotate-in-left']),
  ...poses('rotate', '22.5deg', 0.5, ['rotate-in-right']), ...poses('rotate', '-7.5deg', 0.5, ['swing-in']),
  ...poses('rotate', '30deg', [0.5, 'angle:30deg'], ['rotate-static']),
  ...poses('translateY', -10, [0.5, 'distance:10px'], ['float', 'bob']),
  ...poses('translateX', 6, 0.33, ['floating-shapes']), ...poses('rotate', '180deg', 0.5, ['orbit']),
  ...poses('scale', 1.15, 0.5, ['glow-pulse']),
  ...poses('scale', 1.2, [0.6, 'scale:1.2'], ['badge-pop']), ...poses('scale', 1.2, [0.5, 'scale:1.2'], ['count-bump']),
  ...poses('translateX', -4, 0.5, ['shake-error']), ...poses('translateX', -6, 0.15, ['wobble']),
  ...poses('translateY', 12, [0.5, 'distance:24px'], ['page-slide']),
  ...poses('scaleX', 0.5, 0.5, ['loading-bar', 'scroll-progress-bar']), ...poses('scaleY', 0.5, 0.5, ['scroll-progress-bar-y']),
  ...poses('translateX', -50, 0.25, ['parallax-x']), ...poses('translateY', -50, 0.25, ['parallax-y']),
  ...poses('translateY', -100, 0.25, ['depth-layer']), ...poses('scale', 1.1, 0.5, ['parallax-scale']),
  ...poses('rotate', '6deg', 0.5, ['parallax-rotate']), ...poses('skewY', '4deg', 0.5, ['scroll-skew']),
  ...poses('translateX', 30, [0.5, 'x:60px'], ['tween', 'tween-from']),
]

// Each name below has a native output assertion (paint, delivered value or gesture) in the named
// family suite. The binding gate also checks each declaration directly, never inferring support
// from the presence of a shared primitive or from a different alias's compile result.
interface FamilyCase {
  name: EffectName
  suite: string
  renderer: RendererName
  kind: Attachment['kind']
}
const cases = (suite: string, renderer: RendererName, names: EffectName[], kind: Attachment['kind'] = 'view'): FamilyCase[] =>
  names.map((name) => ({ name, suite, renderer, kind }))

export const familyCases = [
  ...cases('ambient', 'ambient', ['gradient-mesh', 'aurora', 'gradient-rotate-border', 'gradient-border', 'scanline', 'dot-grid-drift',
    'line-grid-drift', 'starfield', 'spotlight-follow', 'wave-blob', 'glass']),
  ...cases('audio', 'audio', ['audio-source', 'audio-reactive', 'audio-mic']),
  ...cases('bursts', 'feedback', ['ripple', 'heart-burst', 'confetti-burst']),
  ...cases('feedback', 'feedback', ['skeleton-shimmer', 'spinner', 'spinner-dots', 'spinner-ring', 'progress-indeterminate']),
  ...cases('feedback', 'feedback', ['copy-confirm'], 'pressable'), ...cases('feedback', 'feedback', ['pull-to-refresh'], 'scroll'),
  ...cases('pages', 'page', ['curtain-wipe', 'curtain', 'page-morph', 'view-swap']),
  ...cases('numbers', 'numbers', ['count-up', 'count-down', 'count-currency', 'count-percent', 'count-compact', 'odometer-roll', 'number-formatting'], 'text'),
  ...cases('media-framing', 'style', ['ken-burns', 'ken-burns-out', 'image-parallax-frame', 'before-after-wipe', 'slat-assemble', 'image-flight', 'line-boil']),
  ...cases('media-masks', 'style', ['blur-in', 'blur-out', 'fade-blur-up', 'fade-blur-in', 'blur-up', 'duotone-hover', 'grayscale-hover', 'saturate-hover',
    'scroll-desaturate', 'wipe-up', 'wipe-down', 'wipe-left', 'wipe-right', 'wipe-circle', 'wipe-diagonal', 'mask-reveal', 'curtain-reveal']),
  ...cases('media-decks', 'style', ['bg', 'background', 'video', 'video-backdrop', 'video-hero']),
  ...cases('media-decks', 'showcase', ['video-lightbox']), ...cases('media-decks', 'carousel', ['carousel-warp', 'video-hero-slideshow'], 'carousel'),
  ...cases('scroll-timeline', 'scroll-progress', ['scroll-progress', 'scrollytelling-step']), ...cases('scroll-timeline', 'scroll-ring', ['scroll-progress-ring']),
  ...cases('scroll-pin', 'scroll-pin', ['pin-section', 'pin-until', 'pin-spacer', 'stacking-cards', 'horizontal-scroll']),
  ...cases('scroll-controls', 'scroll-scrub', ['sequence-scrub', 'video-scrub']),
  ...cases('scroll-controls', 'scroll-navigation', ['scroll-snap-x', 'scroll-snap-y', 'scroll-spy', 'smooth-scroll-to'], 'scroll'),
  ...cases('text-split', 'split', ['split-chars', 'split-words', 'split-lines', 'text-reveal-up', 'text-reveal-down', 'text-reveal-mask', 'text-wave', 'text-jitter'], 'text'),
  ...cases('text-playback', 'text-playback', ['typewriter', 'typewriter-loop', 'scramble', 'decode', 'glitch', 'word-cycler'], 'text'),
  ...cases('text-paint', 'text-paint', ['gradient-shimmer', 'gradient-sweep', 'highlight-sweep', 'text-outline-fill', 'underline-draw', 'redaction-reveal'], 'text'),
  ...cases('text-moving', 'text-moving', ['var-weight', 'var-width', 'var-slant', 'var-axis', 'marquee', 'marquee-scroll-linked', 'text-3d-extrude'], 'text'),
  ...cases('svg-draw', 'svg', ['draw-stroke', 'draw-signature', 'draw-underline', 'checkmark-draw', 'cross-draw', 'chart-line-draw', 'gradient-stroke',
    'heart-fill', 'bookmark-fill', 'chart-area-fill', 'chart-bar-grow', 'logo-build']),
  ...cases('svg-morph', 'svg', ['hamburger-to-x', 'play-to-pause', 'plus-to-minus', 'icon-morph', 'blob-morph', 'text-path'], 'pressable'),
  ...cases('meters', 'svg', ['progress-ring', 'progress-bar', 'progress-segments', 'gauge-sweep', 'star-rating-fill', 'sparkline-draw', 'donut-sweep']),
  ...cases('layout-flip', 'flip', ['flip-reorder', 'flip-filter', 'flip-sort', 'flip-shuffle', 'grid-to-list', 'masonry-reflow']),
  ...cases('layout-size', 'accordion', ['accordion-height']), ...cases('layout-size', 'expand', ['expand-to-modal']), ...cases('layout-size', 'indicator', ['tab-indicator-slide']),
  ...cases('interaction-tracks', 'interaction', ['lift', 'lift-shadow', 'pop', 'shine-sweep', 'split-flap', 'press-depth', 'underline-slide', 'underline-center',
    'icon-wiggle', 'icon-spin', 'icon-bounce', 'border-draw', 'border-glow', 'beam-border', 'beam-border-auto'], 'pressable'),
  ...cases('touch-geometry', 'touch', ['magnetic', 'magnetic-snap', 'tilt-3d', 'tilt-parallax', 'group-dim', 'group-expand', 'proximity-field', 'proximity-glow',
    'cursor-follow', 'cursor-lag', 'cursor-label', 'cursor-spotlight', 'cursor-invert', 'cursor-trail']),
  ...cases('interaction-reveals', 'reveal', ['masked-label-swap', 'masked-label-swap-x', 'masked-label-swap-diagonal', 'hover-intent',
    'anchored-preview', 'anchored-preview-bottom', 'anchored-preview-left', 'anchored-preview-right', 'search-expand']),
  ...cases('navigation', 'style', ['menu-stagger-open', 'menu-fullscreen', 'dropdown-open', 'drawer-slide', 'mega-menu-drop',
    'fade-open', 'pop-open', 'scale-open', 'drop-open', 'slide-open-up', 'slide-open-down']),
  ...cases('navigation', 'navigation-scroll', ['header-shrink', 'header-hide-on-scroll', 'back-to-top-fade']),
  ...cases('flip', 'style', ['flip-in-x', 'flip-in-y', 'flip-out-x', 'flip-out-y', 'card-flip-x', 'card-flip-y', 'book-page-turn', 'fold-panel']),
  ...cases('flip', 'flip-card', ['flip-card']), ...cases('cube', 'style', ['cube-rotate']),
  ...cases('carousel-ring', 'carousel', ['carousel-3d', 'carousel-3d-high', 'carousel-3d-low'], 'carousel'),
  ...cases('carousel-spatial', 'carousel', ['carousel-3d-inside'], 'carousel'),
  ...cases('carousel-depth', 'carousel', ['carousel-orbit', 'carousel-stack'], 'carousel'),
  ...cases('carousel-loop', 'carousel', ['carousel-loop'], 'carousel'), ...cases('carousel', 'carousel', ['carousel-fade', 'carousel-slide'], 'carousel'),
  ...cases('form-fields', 'form', ['label-float', 'input-underline-grow', 'focus-ring-grow', 'validate-shake', 'validate-check', 'toggle-morph',
    'checkbox-draw', 'radio-fill', 'range-fill']),
  ...cases('form-progress', 'form', ['strength-meter', 'step-progress', 'carousel']), ...cases('form-progress', 'form', ['submit-to-spinner-to-check'], 'pressable'),
  ...cases('path', 'style', ['motion-path', 'path-arc', 'path-wave', 'path-loop', 'path-swoop']),
  ...cases('showcase-widgets', 'showcase', ['device-frame', 'compare', 'hotspots']), ...cases('lightbox', 'showcase', ['lightbox', 'lightbox-open']),
  ...cases('showcase-controls', 'playback-control', ['scroll-story', 'slow-mo', 'pause-scope', 'switcher']),
  ...cases('pan', 'pan', ['drag', 'drag-x', 'drag-y']), ...cases('release', 'pan', ['drag-inertia', 'throwable', 'elastic-pull', 'rubber-band', 'snap-back']),
  ...cases('release', 'swipe', ['swipe', 'swipe-x', 'swipe-y']), ...cases('release', 'hold', ['long-press']),
  ...cases('scenes', 'scene', ['scene', 'scene-step', 'camera-scene', 'camera-layer']),
  ...cases('simulation', 'simulation', ['particle-dissolve', 'fluid-trail', 'cursor-fluid', 'fluid-cursor']),
]
