import type { EffectName } from './fx.js'

export type NativeCatalogEntry = Readonly<{ name: EffectName } & (
  { status: 'full' | 'adapted'; example: string } | { status: 'unsupported'; reason: string }
)>

const shown = (status: 'full' | 'adapted', example: string, ...names: EffectName[]): NativeCatalogEntry[] =>
  names.map((name) => ({ name, status, example }))
const cut = (reason: string, ...names: EffectName[]): NativeCatalogEntry[] =>
  names.map((name) => ({ name, status: 'unsupported', reason }))

/** Software support on the named native example surface, not device certification. */
export const nativeCatalog: readonly NativeCatalogEntry[] = [
  ...shown('full', 'Basics',
    'fade-in', 'fade-out', 'fade-up', 'fade-up-right', 'fade-down', 'fade-left', 'fade-right', 'fade-out-up', 'fade-out-down', 'fade-out-left', 'fade-out-right',
    'slide-up', 'slide-down', 'slide-left', 'slide-right', 'slide-out-up', 'slide-out-down', 'slide-out-left', 'slide-out-right',
    'zoom-in', 'zoom-out', 'fade-zoom-rise', 'zoom-in-up', 'zoom-in-down', 'pop-in', 'pop-out', 'rotate-in', 'rotate-out', 'rotate-in-left', 'rotate-in-right',
    'roll-in', 'roll-out', 'swing-in', 'bounce-in', 'bounce-in-up', 'bounce-in-down', 'back-in-up', 'back-in-down', 'rotate-static'),
  ...shown('adapted', 'Basics', 'slide-inline-start', 'slide-inline-end', 'slide-block-start', 'slide-block-end'),
  ...shown('adapted', 'Visibility', 'reveal-once'),
  ...shown('full', 'Ambient', 'float', 'bob', 'floating-shapes', 'orbit', 'glow-pulse'),
  ...shown('adapted', 'Ambient', 'gradient-mesh', 'aurora', 'gradient-rotate-border', 'gradient-border', 'scanline', 'dot-grid-drift',
    'line-grid-drift', 'starfield', 'spotlight-follow', 'wave-blob', 'glass'),
  ...shown('full', 'Feedback', 'skeleton-to-content', 'toast-slide-in', 'toast-slide-out', 'shake-error', 'badge-pop', 'count-bump'),
  ...shown('adapted', 'Feedback', 'skeleton-shimmer', 'spinner', 'spinner-dots', 'spinner-ring', 'progress-indeterminate',
    'wobble', 'ripple', 'heart-burst', 'confetti-burst', 'copy-confirm', 'pull-to-refresh'),
  ...shown('full', 'Pages', 'page-fade', 'page-slide', 'loading-bar'),
  ...shown('adapted', 'Pages', 'curtain-wipe', 'curtain', 'page-morph', 'view-swap'),
  ...shown('full', 'Numbers', 'count-up', 'count-down', 'count-currency', 'count-percent', 'count-compact'),
  ...shown('adapted', 'Numbers', 'odometer-roll', 'number-formatting'),
  ...shown('full', 'Media', 'ken-burns', 'ken-burns-out'),
  ...shown('adapted', 'Media', 'blur-in', 'blur-out', 'fade-blur-up', 'fade-blur-in', 'blur-up', 'duotone-hover', 'grayscale-hover', 'saturate-hover',
    'scroll-desaturate', 'wipe-up', 'wipe-down', 'wipe-left', 'wipe-right', 'wipe-circle', 'wipe-diagonal', 'mask-reveal', 'curtain-reveal',
    'image-parallax-frame', 'before-after-wipe', 'slat-assemble', 'image-flight', 'line-boil'),
  ...shown('adapted', 'MediaDecks', 'bg', 'background', 'video', 'video-backdrop', 'video-hero', 'video-lightbox', 'carousel-warp', 'video-hero-slideshow'),
  ...shown('adapted', 'Scroll', 'parallax-x', 'parallax-y', 'parallax-scale', 'parallax-rotate', 'depth-layer', 'scroll-fade', 'scroll-skew',
    'scroll-progress', 'scroll-progress-bar', 'scroll-progress-bar-y', 'scroll-progress-ring', 'scrollytelling-step', 'pin-section', 'pin-until',
    'pin-spacer', 'stacking-cards', 'horizontal-scroll', 'sequence-scrub', 'video-scrub', 'scroll-snap-x', 'scroll-snap-y', 'scroll-spy', 'smooth-scroll-to'),
  ...shown('adapted', 'Text', 'split-chars', 'split-words', 'split-lines', 'text-reveal-up', 'text-reveal-down', 'text-reveal-mask', 'text-wave', 'text-jitter',
    'typewriter', 'typewriter-loop', 'scramble', 'decode', 'glitch', 'word-cycler', 'gradient-shimmer', 'gradient-sweep', 'highlight-sweep',
    'text-outline-fill', 'underline-draw', 'redaction-reveal', 'var-weight', 'var-width', 'var-slant', 'var-axis', 'marquee', 'marquee-scroll-linked', 'text-3d-extrude'),
  ...shown('adapted', 'Svg', 'draw-stroke', 'draw-signature', 'draw-underline', 'checkmark-draw', 'cross-draw', 'chart-line-draw', 'gradient-stroke',
    'heart-fill', 'bookmark-fill', 'chart-area-fill', 'chart-bar-grow', 'logo-build', 'hamburger-to-x', 'play-to-pause', 'plus-to-minus', 'icon-morph', 'blob-morph', 'text-path'),
  ...shown('adapted', 'Meters', 'progress-ring', 'progress-bar', 'progress-segments', 'gauge-sweep', 'star-rating-fill', 'sparkline-draw', 'donut-sweep'),
  ...shown('adapted', 'Layout', 'flip-reorder', 'flip-filter', 'flip-sort', 'flip-shuffle', 'grid-to-list', 'masonry-reflow',
    'accordion-height', 'expand-to-modal', 'tab-indicator-slide'),
  ...shown('adapted', 'Interaction', 'lift', 'lift-shadow', 'pop', 'shine-sweep', 'split-flap', 'press-depth', 'underline-slide', 'underline-center',
    'icon-wiggle', 'icon-spin', 'icon-bounce', 'border-draw', 'border-glow', 'beam-border', 'beam-border-auto', 'magnetic', 'magnetic-snap', 'tilt-3d',
    'tilt-parallax', 'group-dim', 'group-expand', 'proximity-field', 'proximity-glow', 'masked-label-swap', 'masked-label-swap-x', 'masked-label-swap-diagonal',
    'hover-intent', 'anchored-preview', 'anchored-preview-bottom', 'anchored-preview-left', 'anchored-preview-right', 'search-expand', 'cursor-follow',
    'cursor-lag', 'cursor-label', 'cursor-spotlight', 'cursor-invert', 'cursor-trail'),
  ...shown('adapted', 'Navigation', 'menu-stagger-open', 'menu-fullscreen', 'header-shrink', 'header-hide-on-scroll', 'dropdown-open', 'drawer-slide',
    'mega-menu-drop', 'back-to-top-fade', 'fade-open', 'pop-open', 'scale-open', 'drop-open', 'slide-open-up', 'slide-open-down'),
  ...shown('adapted', 'Spatial', 'flip-in-x', 'flip-in-y', 'flip-out-x', 'flip-out-y', 'card-flip-x', 'card-flip-y', 'flip-card', 'cube-rotate', 'book-page-turn', 'fold-panel'),
  ...shown('adapted', 'Carousel', 'carousel-3d', 'carousel-3d-high', 'carousel-3d-low', 'carousel-3d-inside', 'carousel-orbit', 'carousel-stack',
    'carousel-loop', 'carousel-fade', 'carousel-slide'),
  ...shown('adapted', 'Forms', 'label-float', 'input-underline-grow', 'focus-ring-grow', 'validate-shake', 'validate-check', 'strength-meter',
    'toggle-morph', 'checkbox-draw', 'radio-fill', 'range-fill', 'submit-to-spinner-to-check', 'step-progress', 'carousel'),
  ...shown('adapted', 'Path', 'motion-path', 'path-arc', 'path-wave', 'path-loop', 'path-swoop'),
  ...shown('adapted', 'Widgets', 'device-frame', 'lightbox', 'lightbox-open', 'compare', 'hotspots'),
  ...shown('adapted', 'ShowcaseControls', 'scroll-story', 'slow-mo', 'pause-scope', 'switcher'),
  ...shown('adapted', 'Gestures', 'drag', 'drag-x', 'drag-y', 'drag-inertia', 'throwable', 'elastic-pull', 'rubber-band', 'snap-back', 'swipe', 'swipe-x', 'swipe-y', 'long-press'),
  ...shown('adapted', 'Tween', 'tween', 'tween-from'),
  ...shown('adapted', 'Scenes', 'scene', 'scene-step', 'camera-scene', 'camera-layer'),
  ...shown('adapted', 'Simulation', 'particle-dissolve', 'fluid-trail', 'cursor-fluid', 'fluid-cursor'),
  ...shown('adapted', 'Audio', 'audio-source', 'audio-reactive', 'audio-mic'),
  ...cut('the reveal direction comes from sampling web scroll direction, which native does not expose', 'reveal-direction-aware'),
  ...cut('inline YouTube embeds require a web player', 'youtube'),
  ...cut('GLTF/GLB models require a separate 3D renderer', 'model-3d'),
  ...cut('shader effects require a GPU shader and texture renderer', 'shaders', 'shader-displace', 'shader-fluid', 'fluid-pointer', 'shader-liquid',
    'liquid-distort', 'shader-particles', 'particle-field', 'shader-morph', 'image-morph', 'shader-gradient', 'gradient-liquid', 'gradient-bands',
    'gradient-holo', 'shader-logo', 'logo-gradient'),
]

export const unsupportedNative = new Map<string, string>(nativeCatalog.flatMap((entry) =>
  entry.status === 'unsupported' ? [[entry.name, entry.reason]] : []))
