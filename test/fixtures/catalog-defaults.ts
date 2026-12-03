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
  ['parallax-y', 'parallax', { ...css, distance: '24px' }],
  ['depth-layer', 'parallax', { ...css, distance: '200px' }],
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
