import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
import { TIMELINE_AGNOSTIC, TRIGGER_DELAY_PARAM } from '../timing/parameters.js'
import { CHANNEL, SUBTREE_CHANNEL } from '../types.js'
import type { ParameterSchema } from '../types.js'
import { FOCAL_POINT_NAMES } from './background.js'

const slatParams: ParameterSchema = {
  slats: {
    type: 'number',
    default: '8',
    cssProperty: '--kui-slats',
    minimum: 2,
    maximum: 24,
    integer: true,
  },
  axis: {
    type: 'keyword',
    default: 'vertical',
    cssProperty: '--kui-axis',
    keywords: ['vertical', 'horizontal'],
  },
  /*
   * The general form of `axis:`, in degrees: `0deg` is `axis:vertical`, `90deg` is
   * `axis:horizontal`, and anything between cuts the picture into diagonal bands. An authored
   * angle wins; leaving it off reads `axis:`, so every existing attribute keeps its meaning.
   *
   * `text`, not `angle`, for one reason: `readParams` pre-fills every declared parameter with its
   * schema default, so a typed default is indistinguishable from an authored value and there would
   * be no way to tell `angle:0deg` from "no angle, use the axis". An empty default is only possible
   * on a type that is never written to a stylesheet, which is exactly what `text` is for — and this
   * value never reaches CSS anyway. `slatAngleDegrees` does the parsing and the range clamp.
   */
  angle: { type: 'text', default: '', cssProperty: '--kui-slat-angle' },
  from: {
    type: 'keyword',
    default: 'alternate',
    cssProperty: '--kui-from',
    keywords: ['alternate', 'start', 'end', 'edges', 'random-ish'],
  },
  fold: { type: 'keyword', default: 'false', cssProperty: '--kui-fold', keywords: ['true', 'false'] },
  duration: { type: 'time', default: '500ms', cssProperty: '--kui-duration' },
  ...TRIGGER_DELAY_PARAM,
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  stagger: { type: 'time', default: '60ms', cssProperty: '--kui-stagger' },
}

const backgroundMediaParams: ParameterSchema = {
  /*
   * `text`, and same-origin-checked at the point of use rather than by the type — identical
   * shape and identical reasoning to `media-scrub`'s own `src` (`scroll-mechanics/primitives.ts`).
   * A URL has no lexical shape to validate against, and `type: 'text'` is the one type that never
   * reaches a stylesheet, which is what makes accepting arbitrary path characters safe.
   */
  src: { type: 'text', default: '', cssProperty: '--kui-src' },
  /*
   * The still a `<video>` shows before its first frame decodes. Not optional polish: without it a
   * background clip paints as an empty box for as long as the network takes, and that box is the
   * backdrop to the author's text — the one place on the page where a flash of nothing is most
   * visible. Every background video in this repo's own demo pages is authored with one.
   */
  poster: { type: 'text', default: '', cssProperty: '--kui-poster' },
  /*
   * `fill`, `none` and `scale-down` are deliberately absent. `fill` is the only `object-fit` value
   * that distorts — it stretches the picture to the box rather than cropping it — and the standing
   * rule for imagery in this project is to crop, never stretch. The other two leave the media at
   * its intrinsic size inside a box sized to something else, which for a *backdrop* is a gap, not
   * a layout. Adding them would be offering three ways to get a broken background.
   */
  fit: {
    type: 'keyword',
    default: 'cover',
    cssProperty: '--kui-fit',
    keywords: ['cover', 'contain'],
  },
  /*
   * Which part of the picture a `cover` crop keeps. Nine named points rather than a free
   * `object-position` string, because a free string would have to be `type: 'text'` — the one type
   * that is explicitly never written to a stylesheet (see `core/params.ts`) — and this value is
   * written to one. A keyword list is validated against its own `values`, so the author gets real
   * focal control and the CSS surface stays closed.
   */
  focus: {
    type: 'keyword',
    default: 'center',
    cssProperty: '--kui-focus',
    keywords: FOCAL_POINT_NAMES,
  },
  /*
   * The scrim. This is the parameter that makes the whole effect usable, because the point of a
   * backdrop here is animated text on top of it, and text over unmodified footage is illegible
   * about half the time — a light frame arrives and the headline vanishes for those seconds.
   *
   * `type: 'color'` so it goes through the same validator every other colour does. `transparent`
   * as the default rather than an empty string for the same reason: `''` is not a colour, and a
   * default that its own type would reject is a lie the schema cannot catch. It is also the honest
   * spelling of "no scrim", and no scrim node is created for it.
   */
  overlay: { type: 'color', default: 'transparent', cssProperty: '--kui-overlay' },
  /*
   * Separate from the colour rather than folded into it. `overlay:rgb(0 0 0 / 45%)` does parse —
   * the tokenizer is paren-aware — but `overlay:black overlay-opacity:45%` is the spelling someone
   * reaches for while tuning legibility, and tuning is exactly what this value is for.
   */
  'overlay-opacity': { type: 'percentage', default: '100%', cssProperty: '--kui-overlay-opacity' },
  /*
   * The opt-out for the play-while-visible behaviour. `in-view` pairs the clip with the viewport
   * and is right for a long section. `always` is for a short hero clip that must never be caught
   * mid-stall by a visibility heuristic. `never` installs the clip and leaves it on its poster,
   * which is also where any mode lands under a reduced-motion preference.
   */
  autoplay: {
    type: 'keyword',
    default: 'in-view',
    cssProperty: '--kui-autoplay',
    keywords: ['in-view', 'always', 'never'],
  },
  /*
   * Bounded at both ends: `0` is a clip that is loaded, decoding, and permanently frozen — worse
   * than `autoplay:never`, which at least says so — and browsers stop honouring rates past roughly
   * 4 anyway, so a larger number is a silent no-op rather than a faster clip.
   */
  rate: {
    type: 'number',
    default: '1',
    cssProperty: '--kui-rate',
    finite: true,
    minimum: 0.25,
    maximum: 4,
  },
  loop: { type: 'keyword', default: 'true', cssProperty: '--kui-loop', keywords: ['true', 'false'] },
  /*
   * There is deliberately no `controls:`. The layer this primitive builds paints at `z-index: -1`
   * behind the author's own children, so a native control bar there is focusable by keyboard and
   * occluded by whatever the page happens to put over it — a player you can tab into and cannot
   * see. A clip meant to be controlled is a content `<video controls>` the author writes, not a
   * background one.
   */
}

export const VIDEO_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'video',
  channels: ['video-playback'],
  parameters: {},
  timelines: TIMELINE_AGNOSTIC,
  activations: ['load'],
  defaultActivation: 'load',
  perfClass: 'paint',
  reducedMotion: 'shorten',
}

export const SLAT_ASSEMBLE_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'slat-assemble',
  // `position` for the `relative` it gives an unpositioned host, and the subtree because
  // `installSlatStage` appends its slat stage there.
  channels: [CHANNEL.opacity, CHANNEL.translate, CHANNEL.rotate, 'position', SUBTREE_CHANNEL],
  parameters: slatParams,
  timelines: ['time'],
  activations: ['load', 'enter', 'hover', 'focus', 'click', 'manual'],
  defaultActivation: 'enter',
  perfClass: 'dom-transform',
  // Same reasoning as every JS-rendered primitive in `text.ts`: nothing here declares a CSS
  // `animation-duration` the reduced-motion policy layer could shorten, and `disable` is what
  // stops `installSlatStage`'s DOM surgery from ever running at all under reduced motion — the
  // animator never calls `activate()`, so the wrapped `<img>` is simply left exactly as authored.
  reducedMotion: 'disable',
}

export const BACKGROUND_MEDIA_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'background-media',
  /*
   * `media` is the same word `media-scrub` uses for "this effect owns what the element shows",
   * and it is what makes `background-media, video-scrub` on one element a reported conflict
   * rather than two effects silently fighting over the same picture.
   *
   * `position` and `isolation` are the two properties preparation writes on the *host*, a
   * stacking-context claim on someone else's element. Left undeclared, `background-media,
   * pin-section` composed silently while both decided what `position` the host has — the
   * conflict detector cannot report a claim it was never told about.
   *
   * And the subtree, because the layer is appended into the host (`installBackgroundMedia`): it
   * would become a deck's last slide, or `scroll-story`'s `:last-child` in place of its sections.
   */
  channels: ['media', 'position', 'isolation', SUBTREE_CHANNEL],
  parameters: backgroundMediaParams,
  // Not a claim to support four timelines — an abstention. A backdrop is not driven by progress
  // of any kind and this primitive never reads `Timeline`; the list exists only so that
  // `data-kui="background-media src:/hero.mp4, parallax"` plus a `timeline:view` survives
  // `compile.ts`'s `intersect`. See `TIMELINE_AGNOSTIC` (`../timing/parameters.ts`), shared with the
  // scroll-mechanics drivers, which abstain for the same reason.
  timelines: TIMELINE_AGNOSTIC,
  activations: ['load', 'enter', 'manual'],
  /*
   * `'load'`, not the catalog's usual `'enter'`, and this is the difference between working and
   * not. A backdrop is the element's appearance, so gating it on an IntersectionObserver means a
   * section that is already on screen at page load, one in a background tab (no IO callbacks
   * fire at all until the tab is foregrounded), or one whose own box is still zero-area waits an
   * unbounded time to have any background — and unlike a missed reveal, that is a visibly broken
   * page. An author who *wants* a heavy clip deferred can still write `on:enter`.
   */
  defaultActivation: 'load',
  perfClass: 'paint',
  /*
   * `'shorten'`, unlike every other JS-rendered primitive in this file and in `text.ts`, and
   * deliberately so. `'disable'` means the animator never calls `activate()` under a reduced
   * motion preference, which for an animation is exactly right and for this is not: it would
   * leave the element with no backdrop at all rather than a calmer one. There is no CSS duration
   * here for `'shorten'` to shorten, so the policy is inert and the effect installs normally;
   * `ctx.reducedMotion` is then read inside, where it suppresses the one genuinely motion-y part
   * — a clip's autoplay — and leaves the poster frame standing. See `autoplayInView`.
   */
  reducedMotion: 'shorten',
}

export const MEDIA_JS_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'video', primitive: 'video', phase: 'state' },
  { name: 'image-flight', primitive: 'image-flight' },
  { name: 'line-boil', primitive: 'line-boil' },
  { name: SLAT_ASSEMBLE_DESCRIPTOR.id, primitive: SLAT_ASSEMBLE_DESCRIPTOR.id, cloak: true },
  /*
   * Two names, one primitive — the alias shape the catalog already uses everywhere (`pin-until`,
   * `pin-spacer` and `stacking-cards` are three names over the one `pin` primitive; six `wipe-*`
   * names share `media-wipe`). A preset row is the alias mechanism, so a second spelling costs a
   * table entry and nothing else: no duplicated implementation to keep in sync, and both names
   * resolve to the same `prepare`.
   *
   * No `cloak` on either: the pre-JS cloak rule hides an element until the runtime installs the
   * effect's from-state, and this element is the author's own content. Cloaking it would blank
   * their text for as long as the bundle takes to arrive, to hide a backdrop that has no
   * from-state at all.
   */
  { name: 'bg', primitive: BACKGROUND_MEDIA_DESCRIPTOR.id },
  { name: 'background', primitive: BACKGROUND_MEDIA_DESCRIPTOR.id },
  /*
   * The two scrimmed names, for the case the bare aliases above leave to the author: a clip behind
   * the page's own text.
   *
   * `bg src:/hero.mp4` alone is unscrimmed footage, and unmodified footage is illegible under text
   * about half the time — a light frame arrives and the headline vanishes for those seconds. The
   * fix has always existed (`overlay:` + `overlay-opacity:`, painted by `createOverlay`), and the
   * `45%` black below is the exact pair `backgroundMediaParams` already names as the spelling
   * someone reaches for while tuning legibility. What was missing was a *name* that arrives with it
   * already on, so the legible case is the one you get by default and the bare clip is the opt-out.
   *
   * The pair splits on `autoplay:`, which is the primitive's own two-case division rather than a
   * new one. `video-backdrop` keeps the default `in-view`, pairing a long section's clip with the
   * viewport so it stops costing decode budget once scrolled past. `video-hero` overrides it to
   * `always`, because the first screen is exactly where a visibility heuristic catching the clip
   * mid-stall is most visible, and a short hero clip is cheap enough to simply leave running — this
   * is the override the demo's own hand-rolled hero writes on all three of its slides.
   *
   * Nothing else is restated. `fit:cover`, `loop:true` and the forced `muted`/`playsinline` pair
   * are already what the primitive does — `params` is for what differentiates a name from its
   * primitive's defaults, and restating a default is how the two drift apart later. In particular
   * there is no height claim: a hero's box is the page's layout, and a backdrop that forced
   * `100svh` on its host would break every card-sized use of the same name. `fit:cover` is what
   * makes this fill a 390px phone without letterboxing or stretching, and `focus:` is what decides
   * which part of the frame a narrow viewport keeps.
   *
   * Reduced motion needs no declaration here either, and that is the primitive's `'shorten'` policy
   * doing the right thing rather than an omission: the clip is still installed, its autoplay is
   * suppressed inside `startPlayback`, and the poster still stands. A static frame, not a blank box.
   *
   * Unphased, for the same reason `bg`/`background` are (see the note in `MEDIA_CSS_PRESETS`): a
   * backdrop is a permanent material held unconditionally from `load`, which fits none of the four
   * phases and should keep conflicting with anything else that claims the same channels forever.
   */
  {
    name: 'video-backdrop',
    primitive: BACKGROUND_MEDIA_DESCRIPTOR.id,
    params: { overlay: 'black', 'overlay-opacity': '45%' },
  },
  {
    name: 'video-hero',
    primitive: BACKGROUND_MEDIA_DESCRIPTOR.id,
    params: { overlay: 'black', 'overlay-opacity': '45%', autoplay: 'always' },
  },
]
