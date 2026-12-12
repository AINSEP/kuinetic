// Transcribed from main's effect registrations and parameter schemas. Shared constants here
// describe the expected defaults independently of the registry and shared descriptor tables.
type CatalogPin = readonly [name: string, primitive: string, defaults: Record<string, string>]

const css = { duration: '600ms', delay: '0ms', ease: 'ease-out', stagger: '0ms' }
const reveal = { ...css, distance: '24px', opacity: '0' }
const slide = { ...css, distance: '100px', opacity: '1' }
const ambient = { ...css, duration: '10s', ease: 'ease-in-out', from: '', to: '' }
const tint = { ...css, duration: '10s', ease: 'ease-in-out', from: '' }
const background = {
  src: '', poster: '', fit: 'cover', focus: 'center', overlay: 'transparent',
  'overlay-opacity': '100%', autoplay: 'in-view', rate: '1', loop: 'true',
}
const spinner = { ...css, duration: '900ms', ease: 'linear' }
const toast = { ...css, duration: '420ms', ease: 'back-out', distance: '24px' }
const kenBurns = { ...css, distance: '24px', scale: '1.12' }
const wipe = { ...css, 'start-inset': '50%', 'start-size': '60vmin' }
const motionPath = {
  ...css, duration: '1200ms', viewbox: '', path: 'M 0 0 L 120 0', rotate: '0deg',
  anchor: '0 0', from: '0%', to: '100%', distance: '', guide: 'false',
}
const iconToggle = { parts: 'bars', toggle: 'none', duration: '260ms', delay: '0ms', ease: 'ease-out' }
const count = { duration: '1600ms', delay: '0ms', ease: '', from: '0', to: '100', decimals: '', format: 'number', currency: 'USD' }
const deck = {
  distance: '100vh', 'start-offset': '0', speed: 'false', duration: '620ms', delay: '0ms', ease: 'cubic-bezier(0.22, 1, 0.36, 1)',
  grab: 'true', target: '', controls: 'none', next: '', prev: '', jump: '', pause: '', hover: 'pause',
  spin: '0s', autoplay: '0s', timer: 'false', lightbox: 'false', scope: '',
}
// Ring presets over the spatial-ring schema, including the sphere depth-blur default.
const ring = {
  ...deck, travel: '220', copies: '1', shape: 'ring', 'drag-axis': 'x', axis: 'y', rise: '32px', tilt: '12deg',
  arc: '360deg', radius: '', gap: '24px', perspective: '1600px', facing: 'radial', plane: 'depth', 'depth-blur': '0px',
}
// 93d8ec3: src/shared/showcase/slides.ts SLIDESHOW_PRESET_DESCRIPTORS over the slideshow schema.
const slideshow = {
  target: '', scope: '', next: '', prev: '', jump: '', controls: 'auto', autoplay: '0s', hover: 'pause', transition: 'fade',
  swipe: 'true', mute: '', media: 'none', duration: '500ms', 'enter-delay': '0ms', ease: 'ease',
}
const sticky = { distance: '100vh', 'offset-top': 'var(--kui-pin-offset, 0px)', spacer: 'false' }
const pin = { ...sticky, 'sticky-above': '', 'sticky-below': '' }
const progress = { distance: '100vh', smooth: 'false', page: 'false', steps: '0', target: '', scope: '' }
const scrub = { ...sticky, frames: '1', src: '', target: '', scope: '' }
const snap = { axis: 'y', strictness: 'mandatory', align: 'start', target: '', scope: '', autoplay: '0s', pause: '', hover: 'pause' }
const tween = {
  ...css,
  x: '0', y: '0', z: '0', rotate: '0deg', scale: '1', 'scale-x': '1', 'scale-y': '1', opacity: '1',
  blur: '0px', brightness: '1', saturate: '1', grayscale: '0', contrast: '1', 'hue-rotate': '0deg', invert: '0',
  sepia: '0', color: 'currentcolor', 'background-color': 'transparent', 'border-radius': '0px',
  'translate-ease': 'ease-out', 'rotate-ease': 'ease-out', 'scale-ease': 'ease-out', 'opacity-ease': 'ease-out',
  'filter-ease': 'ease-out', 'color-ease': 'ease-out', 'background-ease': 'ease-out', 'border-radius-ease': 'ease-out',
  offsets: '', origin: '', perspective: '', toggle: 'false',
  width: '', height: '', cx: '', cy: '', r: '', rx: '', ry: '', 'svg-x': '', 'svg-y': '',
}

// main:src/effects/catalog/{core,ambient,feedback,media}.ts and main:src/effects/shared.ts
const defaultPins: CatalogPin[] = [
  ['fade-up', 'reveal', reveal],
  ['fade-left', 'reveal', reveal],
  ['fade-right', 'reveal', reveal],
  ['reveal-once', 'reveal', reveal],
  ['slide-up', 'reveal', slide],
  ['slide-inline-start', 'reveal', slide],
  ['slide-out-right', 'reveal', slide],
  ['bounce-in-up', 'reveal', { ...reveal, distance: '60px', ease: 'back-out' }],
  ['back-in-up', 'reveal', { ...reveal, distance: '120px', ease: 'expo-out' }],
  ['zoom-in', 'scale', { ...css, scale: '0.92' }],
  ['pop-in', 'scale', { ...css, scale: '0.6', ease: 'back-out' }],
  ['pop-out', 'scale', { ...css, scale: '0.6', ease: 'back-in' }],
  ['bounce-in', 'scale', { ...css, scale: '0.3', ease: 'bounce' }],
  ['rotate-in-left', 'rotate', { ...css, angle: '-45deg', origin: '' }],
  ['rotate-in-right', 'rotate', { ...css, angle: '45deg', origin: '' }],
  ['parallax-y', 'parallax', { ...css, ease: 'linear', distance: '24px' }],
  ['depth-layer', 'parallax', { ...css, ease: 'linear', distance: '200px' }],
  ['gradient-mesh', 'ambient-gradient', ambient],
  ['aurora', 'ambient-gradient', ambient],
  ['gradient-rotate-border', 'ambient-gradient-ring', { ...ambient, duration: '6s', ease: 'linear' }],
  ['gradient-border', 'ambient-gradient-ring', { ...ambient, duration: '6s', ease: 'linear' }],
  ['dot-grid-drift', 'ambient-tint', { ...tint, duration: '16s', ease: 'linear' }],
  ['line-grid-drift', 'ambient-tint', { ...tint, duration: '16s', ease: 'linear' }],
  ['wave-blob', 'ambient-tint', { ...tint, duration: '12s' }],
  ['float', 'ambient-float', { ...css, duration: '4s', ease: 'ease-in-out', distance: '14px' }],
  ['bob', 'ambient-float', { ...css, duration: '2s', ease: 'ease-in-out', distance: '8px' }],
  ['floating-shapes', 'ambient-float', { ...css, duration: '6s', ease: 'ease-in-out', distance: '10px' }],
  ['orbit', 'ambient-orbit', { ...css, duration: '3.5s', ease: 'linear', angle: '360deg' }],
  ['spinner', 'feedback-spin', spinner],
  ['spinner-ring', 'feedback-spin', spinner],
  ['toast-slide-in', 'feedback-toast', toast],
  ['toast-slide-out', 'feedback-toast', { ...toast, ease: 'ease-in' }],
  ['wipe-up', 'media-wipe', wipe],
  ['curtain-reveal', 'media-wipe', wipe],
  ['ken-burns', 'media-ken-burns', kenBurns],
  ['ken-burns-out', 'media-ken-burns', kenBurns],
  ['background', 'background-media', background],
  ['bg', 'background-media', background],
  ['video-backdrop', 'background-media', { ...background, overlay: 'black', 'overlay-opacity': '45%' }],
  ['video-hero', 'background-media', { ...background, overlay: 'black', 'overlay-opacity': '45%', autoplay: 'always' }],
  ['accordion-height', 'auto-height', { duration: '400ms', delay: '0ms', ease: 'ease-out', attribute: 'data-open', axis: 'height' }],
  ['carousel-loop', 'spatial-row', {
    ...deck, copies: 'none', release: 'snap', shape: 'row', rise: '-36px', depth: '70px', yaw: '-25deg',
    perspective: '1600px', attribute: '',
  }],
  ['carousel-stack', 'spatial-stack', {
    ...deck, shape: 'depth', copies: '1', travel: '220', pile: '', shift: '48px', rise: '36px',
    shrink: '0.08', blur: '2px', fade: '0.2', depth: '3', leave: 'depth', 'leave-x': '300px',
    'leave-rotate': '15deg', 'leave-fade': '1', 'rest-rotate': '0deg',
  }],
  ['carousel-3d', 'spatial-ring', {
    ...deck, travel: '220', copies: '1', shape: 'ring', 'drag-axis': 'x', axis: 'y', rise: '32px', tilt: '12deg',
    arc: '360deg', radius: '', gap: '24px', perspective: '1600px', facing: 'radial', plane: 'depth',
    'depth-blur': '0px',
  }],
  ['carousel-3d-high', 'spatial-ring', { ...ring, tilt: '30deg', perspective: '1200px' }],
  ['carousel-3d-low', 'spatial-ring', { ...ring, tilt: '-18deg', perspective: '1800px' }],
  ['carousel-3d-inside', 'spatial-ring', { ...ring, tilt: '0deg', arc: '120deg', facing: 'camera', perspective: '900px' }],
  ['carousel-orbit', 'spatial-ring', { ...ring, tilt: '0deg', facing: 'camera', plane: 'screen' }],
  ['count-compact', 'count', { ...count, to: '128400', format: 'compact' }],
  ['count-currency', 'count', { ...count, to: '4820', format: 'currency' }],
  ['count-down', 'count', { ...count, from: '100', to: '0' }],
  ['count-percent', 'count', { ...count, to: '0.82', format: 'percent' }],
  ['count-up', 'count', count],
  ['number-formatting', 'number-tokens', { attribute: 'data-value', duration: '400ms', delay: '0ms', ease: 'ease-out' }],
  ['odometer-roll', 'count-odometer', { attribute: '', duration: '1600ms', delay: '0ms', from: '0', to: '4820' }],
  ['hamburger-to-x', 'icon-toggle', iconToggle],
  ['play-to-pause', 'icon-toggle', iconToggle],
  ['plus-to-minus', 'icon-toggle', iconToggle],
  ['horizontal-scroll', 'horizontal-track', { distance: '100vh', travel: 'auto', target: '', scope: '', 'offset-top': 'var(--kui-pin-offset, 0px)' }],
  ['image-flight', 'image-flight', { image: 'img', destination: '', lift: '60px', duration: '600ms', ease: 'ease-in-out', delay: '0ms' }],
  ['line-boil', 'line-boil', { amount: '3', fps: '10' }],
  ['pin-section', 'pin', { ...pin, spacer: 'true' }],
  ['pin-spacer', 'pin', { ...pin, spacer: 'true' }],
  ['pin-until', 'pin', pin],
  ['stacking-cards', 'pin', pin],
  ['proximity-field', 'proximity-field', {}],
  ['proximity-glow', 'proximity-glow', { duration: '200ms', ease: 'ease-out', color: '', radius: '220px', width: '1px', outset: '0px' }],
  ['scroll-progress', 'scroll-progress', progress],
  ['scrollytelling-step', 'scroll-progress', { ...progress, steps: '4' }],
  ['scroll-snap-x', 'scroll-snap', { ...snap, axis: 'x' }],
  ['scroll-snap-y', 'scroll-snap', snap],
  ['scroll-spy', 'scroll-spy', { distance: '100vh', target: '', scope: '', sections: '', 'offset-top': '0px' }],
  ['sequence-scrub', 'media-scrub', { ...scrub, spacer: 'true' }],
  ['video-scrub', 'media-scrub', scrub],
  ['slat-assemble', 'slat-assemble', { slats: '8', axis: 'vertical', angle: '', from: 'alternate', fold: 'false', duration: '500ms', delay: '0ms', ease: 'ease-out', stagger: '60ms' }],
  ['smooth-scroll-to', 'smooth-scroll', { behavior: 'smooth' }],
  ['tab-indicator-slide', 'flip-indicator', { duration: '300ms', delay: '0ms', ease: 'ease-out', follow: '', attribute: 'aria-selected' }],
  ['tween', 'tween', tween],
  ['tween-from', 'tween-from', tween],
  ['video', 'video', {}],
  ['press-depth', 'press', { duration: '120ms', delay: '0ms', ease: 'ease-out', scale: '0.96', depth: '2px', color: '' }],
  ['motion-path', 'motion-path', motionPath],
  ['path-arc', 'motion-path', { ...motionPath, path: 'M 0 0 C 40 -70 120 -70 160 0', ease: 'ease-in-out' }],
  ['path-loop', 'motion-path', { ...motionPath, path: 'M 0 0 C 0 -70 110 -70 110 0 C 110 70 0 70 0 0', duration: '2400ms', ease: 'linear' }],
  ['path-swoop', 'motion-path', { ...motionPath, path: 'M -120 70 C -70 70 -25 25 0 0', duration: '900ms', ease: 'expo-out' }],
  ['path-wave', 'motion-path', { ...motionPath, path: 'M 0 0 C 45 -45 105 45 150 0', duration: '1600ms', ease: 'ease-in-out' }],
  ['compare', 'compare', { position: '50%', positions: '', axis: 'x', autoplay: 'never', duration: '3s', reverse: 'false', loop: 'false' }],
  ['cursor-spotlight', 'cursor-spotlight', { gradient: 'radial' }],
  ['device-frame', 'device-frame', { kind: 'browser', color: '#111', radius: '', 'screen-radius': '' }],
  ['hotspots', 'hotspots', { target: '', marker: 'number', scope: '' }],
  ['lightbox', 'lightbox', {
    media: 'image', target: '', scope: '', scale: '0.965', duration: '280ms', ease: 'cubic-bezier(0.22, 1, 0.36, 1)',
    loop: 'true', flight: 'false', open: '', aspect: '', caption: 'figcaption', arrows: 'bottom-right', 'arrow-gap': '',
  }],
  ['scroll-story', 'scroll-story', { target: '', sections: '', 'offset-top': '50vh', side: 'end' }],
  ['carousel-fade', 'slideshow', {
    target: '', scope: '', next: '', prev: '', jump: '', controls: 'auto', autoplay: '0s', hover: 'pause', transition: 'fade',
    swipe: 'true', mute: '', media: 'none', duration: '500ms', 'enter-delay': '0ms', ease: 'ease',
  }],
  ['carousel-slide', 'slideshow', { ...slideshow, transition: 'slide' }],
  ['carousel-warp', 'slideshow', { ...slideshow, transition: 'warp', duration: '1200ms', ease: 'cubic-bezier(0.7, 0, 0.2, 1)' }],
  ['video-hero-slideshow', 'slideshow', { ...slideshow, transition: 'fade', autoplay: '7s', controls: 'dots' }],
  ['video-lightbox', 'lightbox', {
    media: 'video', target: '', scope: '', scale: '0.965', duration: '280ms', ease: 'cubic-bezier(0.22, 1, 0.36, 1)',
    loop: 'true', flight: 'false', open: '', aspect: '', caption: 'none', arrows: 'bottom-right', 'arrow-gap': '',
  }],
  ['slow-mo', 'slow-mo', { rate: '0.25', controls: 'button' }],
  ['youtube', 'youtube', { id: '', title: 'YouTube video' }],
]

// main:src/3d/model-3d.ts
const threeDPins: CatalogPin[] = [
  ['model-3d', 'model-3d', { src: '', spin: '0deg', axis: 'y', tilt: '0deg', light: 'studio', target: '', poster: '' }],
]

// main:src/advanced/{shaders,scenes,camera-3d,particles,fluid-cursor,audio}.ts
const shader = {
  mode: 'displace', strength: '0.5', speed: '1.0', frequency: '10.0', chromatic: '0.0', iridescence: '0.0',
  tint: '#ffffff', color1: '', color2: '', color3: '', color4: '', color5: '',
  seed: '0', scale: '1', detail: '3', warp: '0', noise: '0', bands: '0', grain: '0',
  hue: '0deg', mask: 'alpha', hover: 'none', backdrop: '', angle: '0deg', motion: 'evolve',
  blend: 'normal', to: '', progress: '-1', scrub: 'off', audio: 'off',
}
const fluidTrail = { size: '28', viscosity: '0.88', color: '#e4f222' }
const audio = { source: 'media', target: '', smoothing: '0.8', fft: '256' }

const advancedPins: CatalogPin[] = [
  ['shaders', 'shaders', shader],
  ['shader-displace', 'shaders', { ...shader, mode: 'displace' }],
  ['shader-fluid', 'shaders', { ...shader, mode: 'fluid' }],
  ['fluid-pointer', 'shaders', { ...shader, mode: 'fluid' }],
  ['shader-liquid', 'shaders', { ...shader, mode: 'liquid' }],
  ['liquid-distort', 'shaders', { ...shader, mode: 'liquid' }],
  ['shader-particles', 'shaders', { ...shader, mode: 'particles' }],
  ['particle-field', 'shaders', { ...shader, mode: 'particles' }],
  ['shader-morph', 'shaders', { ...shader, mode: 'morph' }],
  ['image-morph', 'shaders', { ...shader, mode: 'morph' }],
  ['shader-gradient', 'shaders', { ...shader, mode: 'gradient' }],
  ['gradient-liquid', 'shaders', { ...shader, mode: 'gradient', warp: '1.1', detail: '4', speed: '0.4' }],
  ['gradient-bands', 'shaders', { ...shader, mode: 'gradient', bands: '8', warp: '0.6', speed: '0.3' }],
  ['gradient-holo', 'shaders', { ...shader, mode: 'gradient', iridescence: '3', chromatic: '0.5', warp: '0.4', speed: '0.5' }],
  ['shader-logo', 'shaders', { ...shader, mode: 'logo' }],
  ['logo-gradient', 'shaders', { ...shader, mode: 'logo', warp: '0.8', detail: '4', scale: '1.6', speed: '0.4' }],
  ['scene', 'scene', { progress: 'scroll', duration: '1000' }],
  ['scene-step', 'scene-step', { from: '0', to: '1', opacity: '', x: '', y: '', scale: '' }],
  ['camera-scene', 'camera-scene', { depth: '1000', 'mouse-tilt': 'on', audio: 'off' }],
  ['camera-layer', 'camera-layer', { z: '0' }],
  ['particle-dissolve', 'particle-dissolve', { count: '60', radius: '80', color: '#e4f222' }],
  ['fluid-trail', 'fluid-trail', fluidTrail],
  ['cursor-fluid', 'fluid-trail', fluidTrail],
  ['fluid-cursor', 'fluid-trail', fluidTrail],
  ['audio-source', 'audio-source', audio],
  ['audio-reactive', 'audio-source', audio],
  ['audio-mic', 'audio-source', { ...audio, source: 'mic' }],
]

export const catalogDefaults = { default: defaultPins, threeD: threeDPins, advanced: advancedPins }
