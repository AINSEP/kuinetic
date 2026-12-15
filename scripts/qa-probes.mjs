const imagePath = (i) => `../../demo/assets/anim-ghibli/ghibli-0${i}.jpg`
const image = (i) => `<img src="${imagePath(i)}" alt="Landscape ${i}" width="144" height="108">`
const video = '../../demo/assets/webdesign/kling-animate-anything.mp4'
const cards = '<div class="qa-sample">First</div><div class="qa-sample">Second</div><div class="qa-sample">Third</div>'
const slides = [1, 2, 3, 4].map(image).join('')
const stage = (content) => `<div class="qa-stage">${content}</div>`
const svg = (content) => `<svg viewBox="0 0 100 60" width="180" role="img" aria-label="Sample drawing">${content}</svg>`
const tile = (attr, content = 'Motion sample') => `<div class="qa-sample" ${attr}>${content}</div>`
const button = (attr, label = 'Activate') => `<button type="button" class="qa-sample" ${attr}>${label}</button>`
const deck = (attr) => `<div class="qa-slides" ${attr}>${slides}</div>`
const media = `<video controls playsinline src="${video}" width="224"></video>`
const signal = '<div class="qa-audio-level" role="img" aria-label="Audio level"></div>'

const sampleParams = {
  tween: 'x:80 opacity:0.3', 'tween-from': 'y:40 opacity:0.2',
  'var-axis': 'axis:wght from:100 to:900',
  'gradient-stroke': 'repeat:infinite',
  'word-cycler': "words:'First|Second|Third'",
  'motion-path': "path:'M0 0 Q70 -60 140 0'",
  'hamburger-to-x': 'toggle:click', 'play-to-pause': 'toggle:click', 'plus-to-minus': 'toggle:click',
  'video-lightbox': `src:${video}`,
  'scene': 'progress:time duration:1200', 'scene-step': "x:'0 80' opacity:'0.3 1'",
  'camera-layer': 'z:180',
  'text-path': "curve:'M5 55 Q90 -35 175 55' duration:3s loop:true",
}

// These entries supply parts shared by a primitive's presets. The registry supplies the rows.
const fixtures = {
  'path-draw': (attr) => svg(`<path ${attr} d="M8 29 L32 51 L91 8" pathLength="100" fill="none" stroke="currentColor" stroke-width="4"/>`),
  'shape-fill': (attr) => svg(`<path ${attr} d="M50 54 Q4 28 18 13 Q32 -1 50 18 Q68 -1 82 13 Q96 28 50 54Z" fill="currentColor"/>`),
  'stroke-sweep': (attr) => svg(`<circle ${attr} cx="50" cy="30" r="23" pathLength="100" fill="none" stroke="currentColor" stroke-width="5"/>`),
  'validate-check': (attr) => svg(`<path ${attr} tabindex="0" d="M8 29 L32 51 L91 8" pathLength="100" fill="none" stroke="currentColor" stroke-width="4"/>`),
  'path-morph': (attr) => svg(`<defs><path id="qa-morph-end" d="M50 4 Q96 4 96 30 Q96 56 50 56 Q4 56 4 30 Q4 4 50 4Z"/></defs><path ${attr} d="M50 3 Q62 15 96 30 Q62 43 50 57 Q38 43 4 30 Q38 15 50 3Z" fill="currentColor"/>`),
  'logo-assemble': (attr) => `<div ${attr}>${cards}</div>`,
  'focus-ring': (attr) => `<input ${attr} aria-label="Focus this field" placeholder="Focus this field">`,
  'native-state': (attr, name) => nativeField(attr, name),
  'radio-fill': (attr) => `<label><input type="radio" ${attr}><span class="kui-dot"></span>Select me</label>`,
  'toggle-morph': (attr) => `<label><input type="checkbox" ${attr}><span class="kui-track"><span class="kui-thumb"></span></span>Toggle</label>`,
  'strength-meter': (attr) => `<div><input type="password" ${attr} aria-label="Sample password" placeholder="Type here"><div class="kui-meter"><span></span><span></span><span></span><span></span></div></div>`,
  'range-fill': (attr) => `<input type="range" ${attr} aria-label="Sample value">`,
  'search-expand': (attr) => `<label ${attr}>Search <input type="search" aria-label="Search"></label>`,
  'spatial-ring': deck, 'spatial-row': deck, 'spatial-stack': deck, 'step-progress': deck,
  'slideshow': deck, compare: (attr) => `<div class="qa-slides" ${attr}>${image(1)}${image(2)}</div>`, lightbox: deck,
  'card-toggle': (attr) => `<div class="qa-sample" ${attr}><div>Front</div><div>Back</div></div>`,
  'icon-toggle': (attr) => button(attr, 'Toggle icon'),
  'auto-height': (attr) => `<button type="button" data-qa-toggle>Toggle panel</button><div ${attr}>${cards}</div>`,
  'flip-container': (attr) => `<button type="button" data-qa-reorder>Move first card</button><div ${attr}>${cards}</div>`,
  'group-dim': (attr) => `<div ${attr}>${cards}</div>`,
  'group-expand': (attr) => `<div ${attr}>${cards}</div>`,
  'proximity-field': (attr) => `<div ${attr}>${tile('data-kui="proximity-glow width:3px"')}</div>`,
  'proximity-glow': (attr) => `<div data-kui="proximity-field">${tile(attr)}</div>`,
  'anchored-preview': (attr) => `<button type="button" ${attr}>Hover me <span data-kui-preview>${image(1)}</span></button>`,
  'cursor-trail': (attr) => `<div class="qa-sample" ${attr}>Move the pointer <span class="qa-trail" hidden>${image(1)}</span><span class="qa-trail" hidden>${image(2)}</span></div>`,
  'label-swap': (attr) => `<button type="button" ${attr}><span>First label</span><span>Second label</span></button>`,
  'background-media': (attr) => tile(attr),
  'media-ken-burns': (attr) => tile(attr, image(1)),
  'media-mask': (attr) => tile(attr, image(1)),
  'media-wipe': (attr) => tile(attr, image(1)),
  'slat-assemble': (attr) => `<img ${attr} src="${imagePath(1)}" alt="Landscape" width="180" height="135">`,
  'scroll-snap': deck,
  'pause-scope': (attr) => `${button('id="qa-pause"', 'Pause or resume')}${tile(attr, tile('data-kui="orbit duration:2s"'))}`,
  'switcher': (attr) => `${button(attr, 'Replay sample')}${tile('id="qa-target" data-kui="fade-up"')}`,
  'view-swap': swap,
  curtain: swap,
  'media-scrub': (attr, name) => `<div ${attr}>${name === 'video-scrub' ? media : slides}</div>`,
  'submit-flow': (attr) => `<form><button type="submit" ${attr}><span class="kui-stage-idle">Submit</span><span class="kui-stage-loading">Loading</span><span class="kui-stage-done">Done</span></button></form>`,
  'audio-source': (attr, name) => tile(attr, `${name === 'audio-mic' ? 'Allow microphone access, then speak.' : media}${signal}`),
  'camera-scene': (attr) => tile(attr, tile('data-kui="camera-layer z:180"', image(1))),
  'camera-layer': (attr) => tile('data-kui="camera-scene"', tile(attr, image(1))),
  scene: (attr) => tile(attr, tile('data-kui="scene-step x:80"')),
  'scene-step': (attr) => tile('data-kui="scene progress:time duration:1200"', tile(attr)),
  'number-tokens': (attr) => tile(attr, '12345.6'),
  'count-odometer': (attr) => tile(attr, '1234'),
  count: (attr) => tile(attr, '1000'),
}

function swap(attr) {
  const control = button(attr + ' aria-controls="qa-target"', 'Swap')
  return `${control}<div id="qa-target" class="qa-swap">${tile('', 'First view')}${tile('', 'Second view')}</div>`
}

function nativeField(attr, name) {
  if (name === 'checkbox-draw') {
    return `<label><input type="checkbox" ${attr}>${svg('<path d="M8 29 L32 51 L91 8" pathLength="100" fill="none" stroke="currentColor"/>')}Check me</label>`
  }
  return `<label><input ${attr} placeholder=" "><span class="kui-label">Your name</span><span class="kui-underline"></span></label>`
}

const familyParams = {
  'path-morph': 'to:#qa-morph-end loop:true',
  'background-media': `src:${video}`,
  'cursor-trail': "images:'.qa-trail img'",
  'logo-assemble': 'target:div cascade:100ms',
  'spatial-ring': 'autoplay:2s hover:none', 'spatial-row': 'autoplay:2s hover:none',
  'spatial-stack': 'autoplay:500ms hover:none',
  'step-progress': 'controls:auto hover:none autoplay:2s', 'slideshow': 'autoplay:2s hover:none',
  'pause-scope': 'pause:#qa-pause', switcher: 'stage:#qa-target', curtain: 'color:#5159ba scope:true',
  'media-scrub': 'distance:120px',
}

const defaultHint = {
  hover: 'Move the pointer onto the sample.',
  'focus/blur': 'Focus the field, then move focus away.',
  click: 'Click the sample to trigger it.',
}

function declarationFor(name, primitive) {
  const manual = primitive.defaultActivation === 'manual' ? ' data-qa-manual' : ''
  const duration = primitive.renderer === 'css-keyframes' ? 'duration:650ms' : ''
  const timeline = primitive.supportedTimelines.includes('time') ? '' : `timeline:${primitive.supportedTimelines[0]}`
  const declaration = [name, sampleParams[name], familyParams[primitive.id], duration, timeline].filter(Boolean).join(' ')
  return `data-kui="${declaration}"${manual}`
}

export function fixtureFor(name, { primitive }) {
  const attr = declarationFor(name, primitive)
  const activation = primitive.defaultActivation
  const factory = fixtures[primitive.id] ?? (activation === 'click' ? button : tile)
  const content = stage(factory(attr, name))
  const scroll = !primitive.supportedTimelines.includes('time') || primitive.id === 'media-scrub'
  return {
    markup: scroll ? `<div class="qa-scroll"><div class="qa-space"></div>${content}<div class="qa-space"></div></div>` : content,
    hint: scroll ? 'Scroll inside the preview.' : defaultHint[activation] ?? 'Use Replay to reset the sample.',
  }
}
