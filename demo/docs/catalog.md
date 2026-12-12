# Effect Catalog

This catalog lists every named effect the library ships, grouped into twenty sections (A–T).
See the [architecture document](?doc=design) for the attribute grammar, composition model, and
design rationale behind this list.

A composition of several of these names can itself be given a name, with no build step, using
`data-kui-define` — see [Architecture §3.3](?doc=design#33-named-bundles-data-kui-define). Those
names are yours and are not listed here.

**Counts:** **320** named effects, **51 primitive families** — the table below enumerates all 51,
so this is a count rather than a floor. Note that 49 names come from a
single family (the entrance/exit matrix), so name count is not work count. The families below are
the architectural grouping, not registry ids — the registry holds more entries than that, because a
family like `reveal` registers a few sibling primitives so that channel-conflict detection can tell
`fade-up` apart from `zoom-in-up`.

**Out of scope:** WebGL/particle rendering — canvas-based effects are supported only through an
adapter that drives a user-supplied canvas, never as a built-in renderer.

Gestures and physics (drag, swipe, long-press, magnetic pull) are a separate fourteen-name group,
outside the lettered A–T sections below — see [Gestures & physics](#gestures-physics) at the end
of this document. The two [generic tween](#generic-tween) names sit outside them too. Use them
to name the properties you want to animate instead of choosing a preset motion.

## Reading an effect's parameters at runtime

Every parameter in this catalog can be listed from the library itself, so this page and the
running code cannot disagree:

```js
kuinetic.describe('carousel-3d', { notes: kuineticNotes.PARAM_NOTES })
// { name, primitive: 'spatial-ring', params: [{ name: 'tilt', type: 'angle', default: '12deg',
//   presetDefault: true, spellings: ['12', '12d', '12deg'], note: '…' }, …], positionalOrder }
```

`kuinetic.notes.js` is optional and only needed for the plain-words note and when-omitted text.
Pass `registry: window.__kuinetic.registry` to include effects registered by a tier.

`kuinetic.describeElement('fade-up on:click, lift at:-200ms')` also lists the reserved keys —
`rm:` and `every:` apply to the whole declaration. `on:`, `timeline:`, `range:`, and `cascade:`
can also be scoped to a group.
`at:`, `repeat:`, `repeat-delay:`, and `above:` apply to their own step. CSS steps sharing
`split:` or `target:` can each set their own `cascade:` gap. The report lists what the markup set
as `written` per step, with bare values under their name.
A bare timing slot an effect cannot use is marked `honoured: false`, with the reason.

## Scroll and hover triggers

Use `latch:true` to hold the final frame once a scroll-driven effect reaches the end of its range. Before the end, progress follows scroll in both directions. This works with native `timeline:scroll` and `timeline:view`, the progress published by pins for `timeline:pin`, and effects that scrub using the library's progress tracker. Reinstalling the effect clears the latch. Pins still follow their normal sticky range.

Named `on:hover` accepts a touch tap alongside mouse hover and keyboard focus. With `on:hover/unhover`, tap once to play in and tap the same source again to play out. Touch activation waits for a completed tap. When a named hover binding can start the same element's effects from that tap, it takes priority over the hover presets' contact feedback. Use raw pointer event names to respond to individual pointer events.

Use `on:enter-hover` to play once on viewport entry and replay from the beginning when the visitor hovers, focuses, or taps after the animation finishes. For example, `fade-up on:enter-hover` waits for viewport entry, then replays forward on the next hover after completion.

For ordinary child groups with `cascade:` or `spread:`, one-shot viewport entrances stagger only siblings reported together. Each partial group starts from its first arriving member, follows the authored order, and divides a `spread:` budget among the members in that arrival. A lone arrival uses its own delay.

### Eased stagger starts

Pair `spread:` with `stagger-ease:` to shape the gaps between starts. The accepted values are `linear` (the default), `ease`, `ease-in`, `ease-out`, and `ease-in-out`. The first and last start offsets stay fixed, and equal ranks still start together. This works for child groups, `target:` groups, and compacted viewport arrivals. Each effect keeps its own playback easing. Without `spread:`, the library ignores `stagger-ease:` and reports a warning.

```html
<ul data-kui="spread:600ms stagger-ease:ease-out">
  <li data-kui="fade-in 400ms ease-in">Mercury</li>
  <li data-kui="fade-in 400ms ease-in">Venus</li>
  <li data-kui="fade-in 400ms ease-in">Earth</li>
</ul>
```

For viewport triggers such as `on:enter` and `on:enter/leave`, `root-margin:` adjusts the observer's viewport. Use one to four `px` or `%` values in top/right/bottom/left order. Quote a multi-value margin. For example, `fade-up root-margin:'0px 0px -15% 0px'` waits until the element crosses the inset bottom edge.

## Legend

- **Renderer** — `css` (keyframes only) · `waapi` · `js` (per-frame) · `prep` (JS DOM surgery, then CSS)
- **Channels** — properties the effect owns, for composition-conflict detection:
  `o` opacity · `t` translate · `s` scale · `r` rotate · `f` filter · `c` clip/mask · `x` other
  (`x` also covers every channel named after the one property or attribute it guards — `position`,
  `overflow`, `padding`, `attr:data-kui-step` — and `subtree`, held by an effect that builds inside
  its host or takes its children as items: the showcase widgets, the step decks, `bg`)
- A comma list runs in parallel by default. Disjoint channels compose, and clock-driven CSS
  steps can hand off a shared channel with `at:after` when their inputs can coexist. Unresolved
  overlaps or shared keyframe inputs warn.

---

## The 51 primitive families

| # | Primitive | Renderer | Channels | Powers |
|---|---|---|---|---|
| 1 | `reveal` | css | o,t | entrance/exit matrix, direction-aware scroll reveals |
| 2 | `scale-in` | css | s | zoom, pop |
| 3 | `rotate-in` | css | r | rotate, roll, swing |
| 4 | `blur` | css | f | blur-in/out, duotone, grayscale |
| 5 | `clip-wipe` | css | c | wipes, curtains, before/after |
| 6 | `mask-reveal` | css | c | mask-image reveals |
| 7 | `ken-burns` | css | s,t | slow image drift |
| 8 | `float` | css | t | bob, floating shapes |
| 9 | `pulse` | css | s,o | glow pulse, badge, spinner |
| 10 | `shake` | css | t | error shake, wobble |
| 11 | `gradient-shift` | css | x | mesh, aurora, rotating border |
| 12 | `noise` | css | x | grain, scanline |
| 13 | `shimmer` | css | x | text/skeleton sweep |
| 14 | `flip-3d` | css | r | card flip, cube, fold |
| 15 | `stroke-draw` | css | x | SVG draw, checkmark, charts |
| 16 | `path-morph`, `text-path` | js | x | SVG geometry interpolation and curved lettering offsets |
| 17 | `split-text` | prep | — | chars/words/lines segmentation |
| 18 | `type` | js | x | typewriter |
| 19 | `scramble` | js | x | scramble, decode |
| 20 | `count` | js | x | numbers, odometer |
| 21 | `pointer-follow` | js | t | magnetic, cursor, spotlight |
| 22 | `tilt` | js | r | pointer-driven tilt and layered parallax |
| 23 | `marquee` | css | t | seamless infinite scroll, optional `speed:80` in pixels per second |
| 24 | `var-font` | css | x | variable font axis animation |
| 25 | `parallax` | css | t | scroll-linked movement |
| 26 | `progress` | css | s | scroll progress bar/ring |
| 27 | `pin` | js | x | sticky orchestrator |
| 28 | `flip-layout` | js | t,s | FLIP measure/invert/play |
| 29 | `sequence-scrub` | js | x | image/video frame scrub |
| 30 | `slat-assemble` | prep | — | image slats fly in and land assembled |
| 31 | `background-media` | prep | — | full-bleed image/video backdrop behind an element's own children (`bg`, `background`, `video-backdrop`, `video-hero`) |
| 32 | `tween` | css | per attribute | generic property tween — `tween`, `tween-from` |
| 33 | `motion-path` | css | x | travel along an arbitrary curve (`offset-path`) |
| 34 | `rotate-static` | js | r | fixed, persistent tilt on any element (`rotate-static`) |
| 35 | `view-morph` | js | x | View Transitions shared-element handoff (`page-morph`) |
| 36 | `view-swap` | js | x | starts a same-document view transition around one state change (`view-swap`) |
| 37 | `glass` | js | x | translucent blurred surface material |
| 38 | `spatial-ring` | js | x | N children placed on a ring, in 3D or flat on the screen — the spatial carousel |
| 39 | `device-frame` | js | x | CSS device chrome stamped by frame kind |
| 40 | `lightbox` | js | x | image and video modal viewers |
| 41 | `compare` | js | c,x | interactive before/after media slider |
| 42 | `hotspots` | js | x | image markers with popover notes |
| 43 | `slideshow` | js | x | fade, slide, and video hero carousels |
| 44 | `scroll-story` | js | x | scrolling text steps paired with media |
| 45 | `slow-mo`, `pause-scope` | js | x | subtree playback controls |
| 46 | `spatial-stack` | js | o,f,x | cards receding diagonally into depth — the depth-stack carousel |
| 47 | `curtain` | js | x | solid colour cover, one state commit, independent reveal shape |
| 48 | `spatial-row` | js | x | measured mixed-width flex slides with seamless horizontal looping |
| 49 | `youtube` | js | x | inline YouTube poster and click-to-play player |
| 50 | `video` | js | x | visibility- and activity-aware playback for muted video |
| 51 | `switcher` | js | x | authored buttons that switch a stage's effect or attribute |

---

## A. Entrance & exit matrix — 49 names

Primitives 1–4. All `css`. The largest name group, the smallest amount of code.

| | |
|---|---|
| **fade** | `fade-in` `fade-out` `fade-up` `fade-down` `fade-left` `fade-right` `fade-out-up` `fade-out-down` `fade-out-left` `fade-out-right` |
| **slide** | `slide-up` `slide-down` `slide-left` `slide-right` `slide-out-up` `slide-out-down` `slide-out-left` `slide-out-right` |
| **logical** | `slide-inline-start` `slide-inline-end` `slide-block-start` `slide-block-end` (RTL-aware; physical names stay physical) |
| **zoom** | `zoom-in` `zoom-out` `zoom-in-up` `zoom-in-down` `pop-in` `pop-out` |
| **flip** | `flip-in-x` `flip-in-y` `flip-out-x` `flip-out-y` |
| **rotate** | `rotate-in` `rotate-out` `rotate-in-left` `rotate-in-right` `roll-in` `roll-out` `swing-in` |
| **blur** | `blur-in` `blur-out` |
| **combo presets** | `fade-blur-up` `fade-blur-in` `fade-zoom-rise` `fade-up-right` |
| **easing character** | `bounce-in` `bounce-in-up` `bounce-in-down` `back-in-up` `back-in-down` |

**`fade-zoom-rise`** fades, rises, and scales in with one keyframe and one timing. Use it when
a pair such as `fade-up, zoom-in-up` would both claim the same vertical translation. The preset
takes `opacity:` (default `0`), `distance:` (default `24px`), and `scale:` (default `0.92`).
For example, `data-kui="fade-zoom-rise distance:48px scale:0.82 800ms"`.

**`fade-up-right`** fades in from below and to the right. It gives `fade-up, slide-right` or
`fade-up, fade-right` one translation track and one timing. `distance:` sets the starting offset
on each axis (default `24px`) and `opacity:` sets the starting opacity (default `0`). For example,
`data-kui="fade-up-right distance:40px opacity:20% duration:600ms ease:ease-out"`.

`rotate-out`, `zoom-out`, and `pop-out` fade to zero opacity as they rotate or scale.

On an SVG shape, `data-kui="swing-in origin:right-angle angle:-45deg 500ms"` pivots around
the top-left of the shape's fill box, not the SVG viewBox or the outside of its stroke.
Only presets backed by `rotate` accept `origin:right-angle`. Omit it to keep the existing pivot.

> **`bounce-in` does not bounce.** It shares `pop-in`'s primitive, keyframes, and `back-out`
> easing, differing only in starting scale (`0.3` vs `pop-in`'s `0.6`) — so it is a deeper `pop-in`,
> not a different motion quality. An overshoot-and-settle bounce needs keyframes that pass scale
> `1` before settling back to it; that is a new keyframe block, not a parameter, and hasn't been
> authored yet.

---

## B. Scroll reveal & parallax — 13 names

Primitives 1, 25, 26. `css` with native timelines; observer fallback for `on:enter`.

`reveal-once` · `parallax-y` · `parallax-x` · `parallax-scale` · `parallax-rotate` ·
`depth-layer` · `scroll-progress-bar` · `scroll-progress-bar-y` · `scroll-progress-ring` ·
`scroll-fade` · `scroll-desaturate` · `scroll-skew` · `reveal-direction-aware`

> `parallax-*` and `scroll-*` use `timeline:` in `data-kui`, with optional `range:` — they are
> progress-linked and reverse on scroll-up by design. The scroll-linked keyframes in this group
> use linear easing by default so motion follows scroll progress directly.

Use `parallax-scale from:1 to:1.06`, `parallax-rotate from:-180deg to:0deg`, or
`scroll-skew from:20deg to:0deg` to set both ends. The old `scale:` and `angle:` keys are
aliases on `parallax-scale` and `parallax-rotate` respectively. If both endpoint keys are
written, `to:` wins and differing values warn.

> **Animating across a pin.** A `view` timeline stalls the moment an element is pinned — a stuck
> element stops travelling through the viewport, so its progress freezes for exactly the span you
> wanted to animate over. Use `timeline:pin` there instead: it seeks the animation from the
> `--kui-progress` the pinning primitive publishes, so the driver and the effect it drives can sit
> on one element. `data-kui="pin-section distance:200vh, parallax-rotate from:-180deg to:0deg
> timeline:pin"` holds a card still and unwinds half a turn across the hold. `timeline:pin` needs
> no browser scroll-timeline support — it is a paused animation and a negative delay.

**Shared pin timing with `--kui-pin-duration`.** Set a CSS time on the pinned element to map its
full scroll range to one elapsed time for every `timeline:pin` track inside it. At 50% of a `1.2s`
stage, a `600ms` track with zero delay is complete and a `1.2s` track is halfway. Scroll back to
seek earlier frames. Each track keeps its own duration, delay, stagger and repeat count. Set the
stage span to cover the latest track end, including its delay, stagger and all iterations.
By default, each animated element uses its own compiled span, including its group's stagger.
A nested pin starts with that default and can set a span of its own.

These four travellers cross on two routes. Each pair sets its own `cascade:` gap, and each traveller
sets its own `from:` and `to:` stops along the route. The last blue traveller starts at `60ms + 180ms`
and takes `960ms`, finishing exactly at `1.2s`. Its fade starts alongside its path with `at:with`.
The signal lamp uses ordinary time playback and keeps bobbing while scroll is still.

```css
.crossing { --kui-pin-duration: 1.2s; min-height: 170px; }
.crossing .flight, .crossing .flight > span { position: absolute; inset: 0 auto auto 0; }
.crossing .amber { color: #b45309; }
.crossing .blue { color: #2563eb; }
.crossing .signal { position: absolute; inset: 12px auto auto 158px; }
```

```html
<section class="crossing" data-kui="pin-section distance:150vh" aria-label="Crossing flight paths">
  <div class="flight amber" data-kui="cascade:120ms">
    <span data-kui="motion-path path:'M 24 24 L 264 144 L 312 96' from:0% to:90% 600ms 60ms ease:linear timeline:pin">▲</span>
    <span data-kui="motion-path path:'M 24 24 L 264 144 L 312 96' from:10% to:100% 600ms 60ms ease:linear timeline:pin">▲</span>
  </div>
  <div class="flight blue" data-kui="cascade:180ms">
    <span data-kui="motion-path path:'M 304 24 L 64 144 L 16 96' from:0% to:95% 960ms 60ms ease:linear timeline:pin">◆</span>
    <span data-kui="motion-path path:'M 304 24 L 64 144 L 16 96' from:5% to:100% 960ms 60ms ease:linear timeline:pin,
      scroll-fade opacity:0.25 960ms at:with ease:linear">◆</span>
  </div>
  <span class="signal" data-kui="floating-shapes distance:4px 3s on:load" aria-hidden="true">●</span>
</section>
```

> `scroll-skew` writes the `transform` shorthand, because CSS never gave skew an independent
> property beside `translate`/`rotate`/`scale`. It is the only effect in the catalog that touches
> `transform`, and it declares its own `skew` channel to keep it that way.

> **`reveal-direction-aware`** plays once on entry. It starts below the element while scrolling
> down and above while scrolling up, using the most recent vertical movement of the scroll
> container. With no movement yet it starts below. The origin stays fixed throughout playback.
> It accepts `distance:` (default `24px`), `opacity:` (default `0`), ordinary time-based timing, and
> `on:manual` for programmatic activation. Under reduced motion the content remains at rest.
>
> ```html
> <article data-kui="reveal-direction-aware distance:36px 600ms">Field notes</article>
> ```
>
> `reveal-once` is itself byte-identical to section A's `fade-up` — same primitive, same
> keyframes, no parameter differs. It earns its keep by living in this section: someone scanning
> for scroll-triggered reveals finds it here without needing to know `fade-up` is the same
> animation under the entrance vocabulary.

---

## C. Scroll mechanics — 12 names

Primitives 27, 29. `js`. This is the JS-heaviest group in the catalog.

`pin-section` · `pin-until` · `pin-spacer` · `scroll-progress` · `scrollytelling-step` ·
`stacking-cards` · `horizontal-scroll` · `sequence-scrub` · `video-scrub` · `scroll-snap-x` ·
`scroll-snap-y` · `scroll-spy`

> `scroll-snap-x target:img autoplay:3s` steps through an inner snap strip with at least two items.
> `autoplay:` defaults to off and takes a period with a 2s minimum. Use `pause:<selector>` to
> connect a pause button and `hover:none` to keep autoplay running on hover.

> **`smooth:`** on `scroll-progress` takes `true` or `false` (default). With `true`,
> `--kui-progress` springs towards the latest scroll value. With `false` or under reduced motion,
> it publishes the raw value directly. Step marks always use raw progress.
> Use `scroll-progress page:true smooth:true` to publish smoothed document-wide progress.
> A bar can read it with `scale: var(--kui-progress, 0) 1` and `transform-origin: left`.

Use `pin-until sticky-above:lg` to enable sticky positioning at `lg` and wider while
publishing `--kui-progress` at every width. Use `sticky-below:` to hold below a breakpoint.
An authored spacer reserves the scroll range at every width. The standard `above:` and
`below:` conditions control the entire effect.

Add `.kui-pin-fill` to make the pin at least as tall as the viewport room below its
`offset-top:`. Use `.kui-pin-bleed` in a centered page container for a clipped,
viewport-wide pin with that exact height. The bleed fits the usable width when the
page has a classic scrollbar.

> **`--kui-pin-offset` — set once, and every pin clears your header.**
>
> All four pinning names take `offset-top:`, which becomes the element's sticky `top`. It is spelt
> for the side it sets because plain `offset:` already means something else in the catalog — on
> `header-shrink`, `header-hide-on-scroll` and `back-to-top-fade` it is a scroll *threshold* in
> pixels, not a position, and both spellings were writing `--kui-offset`. Its default is
> not `0px` but `var(--kui-pin-offset, 0px)`, so the library still defaults to zero for a page with
> no chrome, while a page that has a fixed or sticky header answers it in one place:
>
> ```css
> :root { --kui-pin-offset: 5.5rem; }   /* header underside + a little air */
> ```
>
> Without it, every pin on such a page parks its top edge underneath the header and holds it there
> for the whole pin — the failure is invisible in a static screenshot and obvious the moment you
> scroll. Writing `offset-top:` on each pin instead puts one number in a dozen attributes, and
> they drift. An authored `offset-top:` still wins outright. Scope the token to a subtree rather
> than `:root` when only part of the page is under the header.

Put `data-kui="stacking-cards target:figure offset-top:5.5rem step:1.25rem"` on the cards' parent.
Each matched sibling adds `step:` times its `--kui-i` rank, starting at zero. `step:` defaults to
zero, and no timing `cascade:` is required.

For a single scrub, write `sequence-scrub offset-top:calc(var(--kui-pin-offset, 0px) + 2vh)`.
If you reuse that offset, set `--scrub-top: calc(var(--kui-pin-offset, 0px) + 2vh)` on the scrub
or an ancestor and write `sequence-scrub offset-top:var(--scrub-top)`. This sets sticky `top`
when the default `spacer:true` is used.

> **`target:` — let the library mark the elements, so you write one rule instead of one per step.**
>
> `scrollytelling-step` publishes `data-kui-step` on the section, which is enough to style the
> section itself. Styling *the step that is currently live* is the part CSS cannot express on its
> own, and without help it costs one selector per step:
>
> ```css
> /* four steps, one property group — and every line of it wrong the moment you add a fifth */
> [data-kui-step='0'] li:nth-child(1),
> [data-kui-step='1'] li:nth-child(2),
> [data-kui-step='2'] li:nth-child(3),
> [data-kui-step='3'] li:nth-child(4) { color: white; }
> ```
>
> Point `target:` at the step elements and the library stamps `data-kui-step-state` on each of them
> — `before`, `active`, or `after`:
>
> ```html
> <section data-kui="scrollytelling-step distance:200vh steps:4 target:'.stops > li'">
> ```
> ```css
> .stops li[data-kui-step-state='active'] { color: white; }        /* the live one   */
> .stops li:not([data-kui-step-state='after']) { opacity: 1; }     /* everything done */
> ```
>
> Two rules, and neither of them mentions how many steps there are.
>
> Use `target:@children` as shorthand for `target:':scope > *'` to select the host's direct
> children when searching inside the host.
>
> **Quote a selector containing spaces or commas.** The `data-kui` grammar separates parameters with
> spaces and effects with commas, so `target:.stops > li` would parse `> li` as two stray tokens.
> Quoting is the escape, and it lets one `target:` drive several parallel groups at once — the copy
> and the progress dots beside it, say:
>
> ```html
> target:'.stops > li, .dots > span'
> ```
>
> Position is counted **within each matched element's parent**, so two sibling lists of four both
> number 0–3 rather than 0–3 and 4–7.
>
> The live index is also published as `--kui-step`, a plain number, for the cases a selector cannot
> reach — selectors match, they do not do arithmetic. Moving one element a fixed amount per step is
> one rule instead of one rule per step:
>
> ```css
> .frame img { transform: translateY(calc(var(--kui-step, 0) * -25%)); }
> ```
>
> `data-kui-step-state` is a state contract, not a look: the library stamps it and styles nothing,
> because `target:` marks whatever you point it at and that is as often a line of copy as a coloured
> bar. To get the shipped segment styling — off state, lit state, the transition between them — put
> `.kui-step-track` on the container holding them. `step-progress` in section O opts its own children
> in automatically.
>
> Same parameter, same validation, on `scroll-spy` (`target:#nav-link-features` — marks the nav link
> for this section with `data-kui-active`), on `step-progress` in section O, and on `sequence-scrub`
> below. A selector that matches `<html>` or `<body>` is rejected with a warning rather than
> stamping the whole document, and so is one that does not parse.
>
> `scroll-spy` also has a container form for a nav with more than one link: author `sections:` —
> not `target:` — on the shared ancestor of the nav and the sections, and `target:` there names
> every link at once rather than one section's own. One instance measures every section's own
> height instead of an authored `distance:`, and takes `offset-top:` for a sticky header, same
> spelling as the pinning family though not the same shared token — the per-section form above is
> unchanged and still wants `distance:` and one attribute per section.
>
> `scrollytelling-step`, `scroll-spy`, and `sequence-scrub`/`video-scrub` are three of `target:`'s
> nine original homes — primitives that read the parameter themselves rather than having it lifted
> off them — but the parameter is not limited to them: **any effect in the catalog** may be
> retargeted — `fade-up target:h1` animates the `h1`, not the element the attribute is written on —
> with `scope:page` to search the whole document instead of just this element's descendants. A
> retargeted effect installs on each match as if it carried the attribute itself (its own trigger,
> its own lifecycle), which these nine don't: they still resolve `target:` inside their own
> `prepare` and stamp their own state contract (`data-kui-step-state` above) rather than becoming a
> derived host. See [Animating a different element](getting-started.md#animating-a-different-element--target-and-scope)
> for the general grammar, the effects that refuse retargeting because their CSS reaches past
> themselves, the collision and grouping rules, and `target:`'s one remaining limitation: a
> `scope:page` group, or any group without `observe: true` running, still resolves once when the
> host is first processed rather than staying live against later DOM insertions.

> **`sequence-scrub target:` — prefer authored frames over a `src:` pattern.**
>
> A frame sequence has two forms. Point `target:` at images that already exist and the scrub reveals
> one at a time:
>
> ```html
> <div class="stage" data-kui="sequence-scrub target:'.stage img' distance:220vh">
>   <img src="./frames/0.jpg" alt="A landing page fading up from grayscale as you scroll">
>   <img src="./frames/1.jpg" alt="">
>   <img src="./frames/2.jpg" alt="">
> </div>
> ```
>
> The older form rewrites one element's `src` from an `{i}` placeholder —
> `sequence-scrub frames:5 src:./frames/{i}.jpg` — and it is still there for sequences too long to
> author as tags. Everywhere else, prefer `target:`, for four reasons:
>
> 1. **The frames are loaded before the scrub starts.** `src:` fetches each frame at the moment
>    scrolling reaches it, so the first pass through is always cold. Measured on `demo/scroll.html`
>    before the switch: zero frames present at load, all five fetched mid-scroll.
> 2. **Per-frame `alt`, `srcset`, `<picture>`,** and any filenames at all — not just a numbered run.
> 3. **No `{i}`,** so nothing needs an exception in the CSS-escape guard on `data-kui` values.
> 4. **No URL to validate.** `src:` is an author-supplied URL template, so it carries a same-origin
>    check to stop a CMS-authored `data-kui` becoming a tracking pixel or an internal-host probe.
>    Real `<img>` tags are already covered by the page's own CSP.
>
> `frames:` is ignored when `target:` is set — the frame count is the number of elements you wrote,
> and a second source of truth for one number can only ever disagree. Frames are marked with the
> same `data-kui-step-state` contract as above, because a frame sequence *is* a stepped thing. The
> shipped stacking (absolutely positioned, `object-fit: cover`, only `active` visible) applies to
> the direct children of a `sequence-scrub`/`video-scrub` element, or to anything inside
> `.kui-frame-stack` when the frames are not direct children.

---

## D. Text & typography — 27 names

Primitives 17–19, 13, 23, 24.

| Group | Names |
|---|---|
| segmentation | `split-chars` `split-words` `split-lines` |
| reveals | `text-reveal-up` `text-reveal-down` `text-reveal-mask` |
| motion | `text-wave` `text-jitter` |
| typing | `typewriter` `typewriter-loop` |
| resolve | `scramble` `decode` `glitch` |
| color | `gradient-shimmer` `gradient-sweep` `highlight-sweep` `text-outline-fill` |
| line | `underline-draw` |
| variable font | `var-weight` `var-width` `var-slant` `var-axis` |
| structural | `word-cycler` `marquee` `marquee-scroll-linked` `redaction-reveal` `text-3d-extrude` |

Use `marquee speed:80` for a time-driven marquee whose track contains two identical copies. One cycle covers half the track width, and the runtime recalculates its duration when that width changes. An explicit duration such as `marquee 12s` controls the cycle when supplied. An explicit easing shapes the within-cycle pace. `speed:0` leaves the default timing in place, and scroll-linked marquees take their pace from scroll.

`typewriter words:'Websites|Apps|Games'` loops the list. Without a word list, `typewriter loop:true`
types and erases the original text on each cycle. `typewriter-loop` is the equivalent preset.

> **`erase:`** on `typewriter` and `typewriter-loop` takes `delete` (default) or `scatter`.
> In a word list or loop, `delete` removes one grapheme at a time. `scatter` drifts, rotates and
> fades the decorative letters over 400ms after the `interval:` hold. A non-looping sentence ends
> fully typed with either setting. Try `typewriter-loop erase:scatter interval:1200ms` to scatter
> the original text after each hold.

Finishing during the exit restores the complete current word; teardown restores the authored nodes.
The `rhythm:natural` option varies typing delays from 0.75 to 1.23 times `step`, with 1.8-step
comma/semicolon/colon pauses and 3-step sentence punctuation pauses, bounded below by 1ms.
It also combines with scatter; omitted rhythm and scramble keep their fixed interval.
Deletion and whole-word holds keep their existing timing; finish and teardown cancel the pending timeout.
Use `interval:1500ms` to set how long each completed list word rests before deletion.
`word-cycler words:'Animate|Spring|Easing' swap:scramble step:40ms` replaces its fade with symbol scrambling.
Its `from:start|end|center|edges` chooses where letters scramble and resolve, in both directions.
`split-words hold:true on:load` keeps the split until teardown and lights each word from inherited `--kui-progress`.
Place it inside `pin-section distance:150vh` to reuse its scroll progress; the held split installs no timers or listeners.
Authored markup and the accessible reading copy are retained; `hold` uses an opacity scrub instead of timed direction and stagger.
A held `split-lines` measures once and does not rewrap; prefer words for long text.

> All splitting uses `Intl.Segmenter` (grapheme clusters, not code units), preserves one
> accessible reading representation, and restores selectable text on cleanup.

> **`var-axis` is the generic one; the other three are not shorthands for it.** `var-axis
> axis:GRAD from:0 to:150` animates any OpenType axis by its four-character tag — `GRAD`, `opsz`,
> `SOFT`, `CASL`, `MONO`, or whatever a foundry invented — through `font-variation-settings`. The
> tag is case-significant (`wght` is lowercase because it is a registered axis; every vendor axis
> is uppercase) and is validated as exactly four letters or digits; anything else warns and the
> effect falls back to `wght`. `from:`/`to:` are plain unbounded numbers, because an axis range
> belongs to the font rather than to CSS — a value past the end is clamped by the font, not
> rejected.
>
> `var-weight`, `var-width` and `var-slant` stay because they animate `font-weight`,
> `font-stretch` and `font-style` — the high-level properties, which behave sensibly on
> *non-variable* fonts too and which the CSS Fonts spec says to prefer wherever one exists.
> `var-slant` in particular is not `var-axis axis:slnt`: the `slnt` axis leans right for
> *negative* values and `oblique` leans right for positive ones, so the two spellings tilt
> opposite ways. Reach for `var-axis` when CSS gave your axis no property of its own.
>
> One `var-axis` per element. It writes the whole `font-variation-settings` declaration, so a
> second one — or a `var-weight` beside it — is refused as a channel conflict rather than
> silently letting the last one win.

> **`text-reveal-mask` under tight leading.** The reveal ends on `clip-path: inset(0)`, which clips
> to each item's *border box* — so display type set below `line-height: 1` gives it a box shorter
> than the glyphs, and the resting state shaves ascenders off text that is not animating at all.
> `--kui-mask-bleed` grows the clip window by that much padding and hands the space straight back
> as an equal negative margin, leaving your leading untouched. A length, not a switch, because it
> has to match that leading: `.headline { --kui-mask-bleed: 0.1em }` on any ancestor inherits down
> to the generated spans, so you never write a rule against `.kui-split-item` yourself. Default `0`.

---

## E. SVG & icons — 18 names

Primitives 15, 16. CSS draws plus JavaScript morphs and text-path offsets.

`text-path` · `draw-stroke` · `draw-signature` · `draw-underline` · `checkmark-draw` · `cross-draw` ·
`chart-line-draw` · `gradient-stroke` · `heart-fill` · `bookmark-fill` · `chart-area-fill` ·
`chart-bar-grow` · `logo-build` · `hamburger-to-x` · `play-to-pause` · `plus-to-minus` ·
`icon-morph` · `blob-morph`

> **The draws** animate `stroke-dashoffset` from the shape's own length down to zero. Set the
> length with `length:` — `data-kui="checkmark-draw length:48"` — or with `--kui-path-length` in
> your own CSS. Draw effects never measure your SVG: `getTotalLength()` is a layout read on every
> element on every mount, to recover a number already sitting in your markup.
> For a continuous `draw-stroke` without measuring the real length, author `pathLength="100"`
> on the path so its normalized length matches the default dash length of 100.

Add `values:'42,48,45'` to any of the three chart presets on an SVG with a `viewBox`.
kUInetic generates the plotted shapes. Keep labels and any baseline in your markup.
Omit `values:` to animate authored shapes.

> **`gradient-stroke`** travels the stroke *colour* between `--kui-stroke-from`, `--kui-stroke-via`,
> and `--kui-stroke-to`, and loops. By default it moves from `currentColor` through the theme
> accent and back. The literal reading of the name — an animated
> `<linearGradient>` paint server — is not reachable from CSS scoped to the path, because the
> gradient is a separate element in `<defs>`. It owns the `stroke` channel, so it will not compose
> with a draw; the conflict detector says so rather than silently dropping one.

> **Fills.** Add `outline:true` to a fill effect on one SVG `<path>`. kUInetic draws a stationary
> outline behind it. Without the option, authored SVG stays unchanged.
>
> Add `toggle:click` to a fill on a native button or inside one. The button's initial
> `aria-pressed` sets the starting pose. Each click flips that state and reverses the same
> fill playhead in place. For an outlined heart or bookmark, apply the effect to its filled path.
>
> ```html
> <button type="button" aria-label="Bookmark" aria-pressed="false">
>   <svg viewBox="0 0 16 16" aria-hidden="true">
>     <path data-kui="bookmark-fill outline:true toggle:click" d="M4 2h8v12l-4-3-4 3Z" />
>   </svg>
> </button>
> ```

> **Curved text.** Use `curve:'…'` on plain text for an automatically repeated label and a
> measured offset. Use an authored `<textPath>` when you need explicit `from:` and `to:` offsets.

> **The three icon toggles** use CSS transitions keyed to the button's ARIA state. By default,
> the app updates the state. On a native button, `toggle:click` lets kUInetic update it on click.
>
> | | attribute | generated bars on an empty button |
> |---|---|---|
> | `hamburger-to-x` | `aria-expanded` | three |
> | `play-to-pause` | `aria-pressed` (`true` = playing, so the icon shows pause) | two |
> | `plus-to-minus` | `aria-expanded` (`true` = open, so the icon shows minus) | two |
>
> ```html
> <button type="button" data-kui="hamburger-to-x" aria-expanded="false" aria-label="Menu"></button>
> ```
>
> With `toggle:click`, `play-to-pause` updates the label between “Play” and “Pause”, and
> `plus-to-minus` uses “Expand” and “Collapse”. For `hamburger-to-x` and `plus-to-minus`,
> `aria-controls` can name the panel whose `hidden` state the button controls.
>
> In an accordion, put `plus-to-minus` on the decorative icon inside the header. If the
> icon has no `aria-expanded` of its own, it follows the nearest ancestor with that
> attribute. The accordion updates its header state and the icon rotates independently.
>
> ```html
> <button type="button" aria-expanded="false" aria-controls="answer">
>   Details
>   <svg data-kui="plus-to-minus" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
>     <path d="M2 8h12" stroke="currentColor" stroke-width="2" transform-origin="center" />
>     <path d="M2 8h12" stroke="currentColor" stroke-width="2" transform-origin="center" />
>   </svg>
> </button>
> ```
>
> `--kui-bar-gap` is how far an outer bar travels to meet the centre. Set it to match your own
> bar spacing.
> `hamburger-to-x parts:dots 260ms` uses four authored decorative HTML parts in a square instead;
> they pair into two crossing strokes when `aria-expanded` becomes true and reverse when false.
> Both `.kui-bar` and automatically marked parts work; the application still owns the state.
>
> **Authored bars still work as before.** The `.kui-bar` classes are optional. A host with none
> of its own gets `data-kui-part="bar"` stamped on its bars instead — the children
> of a lone `<svg>` (its `line`/`rect`/`path`/`polyline`/`circle` elements), or, for plain markup,
> every direct child that carries no text of its own (a label span is left alone). Either shape
> works with zero classes:
>
> ```html
> <button data-kui="hamburger-to-x" aria-expanded="false" aria-label="Menu">
>   <span></span><span></span><span></span>
> </button>
> ```

> **`logo-build`** goes on the *parts* of a mark, with `data-kui="cascade:90ms"` on their wrapper. That
> stagger is what makes it a build rather than one more scale-in.

> `icon-morph` / `blob-morph` use primitive 16 (arbitrary path interpolation). The named
> icon pairs are precomputed matched-point-count morphs — cheap and exact.

The first hover or focus starts the interactive morph, including with `on:hover`. Path data can
mix `M/L/H/V/C/Z` commands. Unsupported commands warn and leave the path unchanged.

Use `label:'Diamond preview'` on a morphing SVG path to give it an accessible name and
an image role. Existing `role`, `aria-label`, and `aria-labelledby` attributes take precedence.

Write `icon-morph to:#rounded` or `blob-morph to:#rounded` to reference another SVG
`<path id="rounded" d="…">` in the same document or shadow root. For a self-contained example,
put it in the same SVG's `<defs>`. The animated path keeps its starting `d` and snapshots
only the destination's `d` at setup. Transforms, viewBox conversion, templates, and external
URLs are not supported. A missing, self-referencing, non-path, or invalid destination warns
and leaves the whole morph inert.

Use `icon-morph loop:true to:'M0 0H20V20H0Z|M10 0L20 20H0Z'` with a starting `d` to loop through
the starting path, each destination and back to the start. The pipe list can mix literal path
data and references such as `to:'#rounded|M10 0L20 20H0Z'`. `duration` is per leg, the delay waits
once before the first leg, and easing applies to each leg. Unlike outlines work; commands are
`M/L/H/V/C/Z`, and the whole chain must fit the 200-character text limit.
Optional `colors:'var(--accent)|var(--accent-ink)|var(--accent)'` gives one fill per shape, including
the start, and claims the stroke/fill channel. Without WAAPI, geometry still loops. A hidden tab
pauses the loop. Reduced motion and zero duration keep the starting shape.

---

## F. Numbers & data viz — 14 names

Primitive 20, plus 15 and 26.

`count-up` · `count-down` · `count-currency` · `count-percent` · `count-compact` ·
`odometer-roll` · `number-formatting` · `progress-ring` · `progress-bar` · `progress-segments` · `gauge-sweep` ·
`star-rating-fill` · `sparkline-draw` · `donut-sweep`

> Counters expose the final value to assistive tech and never spam `aria-live` mid-animation.
> `format:` chooses `number` (the default), `currency`, `percent`, or `compact`. The `count-*`
> presets select the corresponding formats. Currency uses an ISO 4217 `currency:` code (default `USD`).
> Percent takes a numeric fraction, so `count-percent 1800ms to:0.94` displays 94% in English.
> Compact takes the full number, so `count-compact to:128400` displays 128.4K in English.
> For `count-*`, `decimals:` sets the exact number of fractional digits (integer 0–6, default 0); compact formatting ignores it and shows at most one.
> For live rolling digits, use `<span id="total" data-kui="odometer-roll attribute:data-value 500ms on:load" data-value="9">9</span>`.
> Set each destination with `document.getElementById('total').setAttribute('data-value', String(nextValue))`; increases roll up, decreases down, and width follows the digit count.
> The accessible value updates immediately; `from`/`to` still govern fixed playback when `attribute:` is omitted.

> **App-formatted character changes.** `<span data-kui="number-formatting attribute:data-value 400ms" data-value="$123.49">$123.49</span>`
> animates matching characters, new and removed characters, and measured width whenever the app
> writes `data-value`. The app owns currency, decimal and compact toggles; the effect never formats
> or rounds the string. First scope is ordinary LTR text, including proportional fonts.
> Reduced motion updates immediately; ordinary `odometer-roll` remains a rolling integer renderer.

---

## G. Media & images — 25 names

Primitives 5, 6, 7, 4, 30, 31, 50.

`wipe-up` · `wipe-down` · `wipe-left` · `wipe-right` · `wipe-circle` · `wipe-diagonal` ·
`mask-reveal` · `curtain-reveal` · `ken-burns` · `ken-burns-out` · `blur-up` ·
`duotone-hover` · `grayscale-hover` · `saturate-hover` · `image-parallax-frame` ·
`before-after-wipe` · `lightbox-open` · `slat-assemble` · `bg` · `background` ·
`video-backdrop` · `video-hero` · `image-flight` · `line-boil` · `video`

> `image-parallax-frame` uses linear easing by default on its scroll or view timeline.

> Add `data-kui="video"` to a muted video to play it only while visible and active.
> On a slideshow, `media:active` opts its muted slide videos in without tagging each clip.

> **Measured image flight:** put a button inside an authored `data-kui-flight-source` wrapper
> holding its product image, with `data-kui="image-flight image:img destination:#basket lift:60px on:click"`.
> The image selector searches that closest wrapper; destination searches the page. These are separate
> selectors because `target:` would relocate the effect away from the trigger. The app owns basket
> state and button availability. Landing emits the normal `kui:finish`; cancellation emits `kui:cancel`
> and suppresses finish. Repeated taps replace the previous flight; scroll, resize and removed endpoints
> cancel decoration. Lift accepts absolute lengths. Failed/late image decode cancels after 150ms.
> A basket with `data-kui="ripple extent:2 startScale:1 450ms"`
> and `data-kui-on="kui:finish from:.add-to-basket"` supplies the landing response; override its
> `::after` to a transparent square with a border in `var(--accent)` for a square outline.

> **`line-boil`** makes a still drawing's lines wiggle a few times a second, like hand-drawn animation
> filmed frame by frame: `<img data-kui="line-boil amount:3 fps:10" src="drawing.png" alt="">`.
> `amount:` is the furthest a line can wander, in pixels (default `3`); `fps:` is how many new
> drawings play each second (default `10`, 1 to 30). It looks best on bold line art and flat colour
> and works on any element, including `<video>`. It is an SVG displacement filter applied with CSS
> `filter`, so it claims the filter channel and replaces an author filter on the same box while it
> runs. Hosts with the same two settings share one filter and one clock, so they repaint together.
> It stops changing off screen and in a hidden tab, removes its SVG on teardown, and does not run
> under reduced motion: the image stays still and undistorted. The drawn edge moves too, so inside
> an `overflow: hidden` frame make the image a few pixels larger than the frame. Displacement is
> repainted in full on every tick, so cost scales with the filtered area.

`curtain-reveal start-size:60vmin` opens a centred square crop to the full image;
use a viewport or pixel length for a square, since percentages resolve separately on each axis.
It beats `start-inset:`. Inside a viewport-sized
`pin-section distance:150vh`, a viewport-sized image with `object-fit:cover` can use
`curtain-reveal start-size:60vmin timeline:pin ease:linear, parallax-scale from:0.35 to:1 timeline:pin ease:linear`.
The initial visible square is about 21vmin.

> **`bg`** and **`background`** are two names for one effect: they turn an element into its own
> full-bleed backdrop and leave every child the author wrote rendering on top of it, untouched.
> `src:` is the only required parameter, and it takes a path *or* a full URL — `/media/hero.mp4`,
> `https://cdn.example.com/hero.mp4`, `//cdn.example.com/hero.webm` all work, on your own origin or
> anyone else's. A URL ending `.mp4`/`.webm`/`.mov`/`.m4v`/`.ogv` builds a `<video>`, anything else
> an `<img>`. Only `http:` and `https:` are accepted: `javascript:`, `data:`, `file:` and `blob:`
> are refused with a warning.
>
> This is looser than `sequence-scrub`'s same-origin-only `src:`, deliberately. A background is the
> one media case where the file routinely lives on a CDN or a bucket, and a scrub's `src:` is a
> `{i}` template firing one request per frame — a far larger channel than one fixed fetch. If your
> site accepts `data-kui` from untrusted authors, set a `Content-Security-Policy` with
> `img-src`/`media-src`; that is the control designed for this, and the one thing a library cannot
> do on your behalf.
>
> ```html
> <section data-kui="bg src:/media/hero.mp4 poster:/media/hero.jpg overlay:black overlay-opacity:45%">
>   <h1 data-kui="split-lines">Text still animates, on top.</h1>
> </section>
> ```
>
> | param | default | what |
> |---|---|---|
> | `src:` | — | required; path or full URL to an image or video file (http/https) |
> | `poster:` | — | still shown before a clip's first frame decodes |
> | `fit:` | `cover` | `cover` or `contain`. No `fill`: it stretches, and the rule here is crop, never stretch |
> | `focus:` | `center` | which part a `cover` crop keeps — `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right` |
> | `overlay:` | `transparent` | scrim colour painted over the media and under your children |
> | `overlay-opacity:` | `100%` | scrim opacity, for tuning legibility |
> | `autoplay:` | `in-view` | `in-view`, `always`, or `never` |
> | `rate:` | `1` | clip `playbackRate`, `0.25`–`4` |
> | `loop:` | `true` | whether a clip restarts when it ends |
>
> **`src:` must be a media file, and a YouTube link is not one.** A watch URL is a web page; handed
> to `<video>` it fails to decode and leaves the section blank. Playing one needs the iframe embed
> API — a third-party document with its own player, consent and cookie story, and no `object-fit`
> to cover a box with — so it is a different mechanism, not a branch inside this effect. A
> `youtube.com`/`youtu.be` `src:` is refused by name and says so, rather than failing silently.
>
> **There is no `controls:`, deliberately.** The layer paints at `z-index: -1` behind whatever you
> put in the element, so a native control bar there is keyboard-focusable and occluded by your own
> content — a player you can tab into and cannot see. Every layer this effect builds is
> `aria-hidden` and `pointer-events: none`, with no way to switch that off. A clip meant to be
> controlled is a content `<video controls>` you write yourself, not a background one.
>
> **`overlay:` is the parameter that makes this usable**, because the point of a backdrop here is
> animated text on top of it, and text over unmodified footage is illegible about half the time —
> one light frame arrives and the headline vanishes for those seconds. The scrim is its own layer
> between the media and your children, so it darkens the picture without touching the text.
>
> A video is created `muted playsinline preload="metadata"` and, by default, plays only while any
> part of it is on screen, pausing again when it leaves. That observer is the effect's, so a page
> never writes one; `autoplay:always` opts out of the pairing and `autoplay:never` leaves the clip
> on its poster. Under `prefers-reduced-motion` every mode lands on the poster — which is why this
> is the one JS-tier name in the section that is not `reducedMotion: disable`: refusing to install
> would leave the element with no background at all rather than a calmer one.
>
> No CSS, no wrapper, no class names. The library claims `position: relative` on the host only if
> it is unpositioned, plus `isolation: isolate` so the layers' `z-index: -1` sits between the host's
> own background and its children instead of escaping behind an ancestor. Teardown deletes both
> layers and gives the two properties back. Those two properties are why this name declares the
> `layout` channel as well as `media`: composing it with another name that positions the same
> element — `pin-section`, `scroll-snap-*` — is a reported conflict rather than two effects quietly
> disagreeing about what `position` the host has.
>
> **`video-hero`** and **`video-backdrop`** are the same effect with the scrim already on —
> `overlay:black overlay-opacity:45%` — because the point of a clip behind a section is text on top
> of it, and that is the parameter the paragraph above says makes the effect usable. Reaching for
> `bg` and discovering the legibility problem yourself is the step these two names delete; bare `bg`
> is still there when you want unscrimmed footage.
>
> They differ from each other only in `autoplay:`. **`video-hero`** forces `always`, because the
> first screen is exactly where a visibility heuristic catching the clip mid-stall is most visible,
> and a short hero clip is cheap enough to leave running. **`video-backdrop`** keeps the default
> `in-view`, so a clip further down the page stops costing decode budget once it is scrolled past.
> Every other parameter is `background-media`'s own and is not restated by either name, so
> `fit:cover` still fills a 390px phone without letterboxing or stretching (`focus:` picks which
> part of the frame a narrow viewport keeps), `loop` still defaults to `true`, and the forced
> `muted`/`playsinline` pair still has no switch — that is browser autoplay policy, not a choice,
> and unmuting can only ever come from a real click. Neither name claims a height: a hero's box is
> your layout, and a backdrop that forced `100svh` on its host would break every card-sized use of
> the same name. Give both a `poster:`, which is what a reduced-motion visitor sees — a static
> frame, not a blank box.
>
> ```html
> <section data-kui="pause-scope pause:#hero-pause, video-hero src:/media/hero.mp4 poster:/media/hero.jpg">
>   <h1 data-kui="split-chars on:load">Animate anything</h1>
>   <button type="button" id="hero-pause"></button>
> </section>
> ```
>
> Both video presets honor `pause-scope` on the same element or an ancestor. The library sets the
> button's Pause/Play text and `aria-pressed`. A paused backdrop stays paused as it leaves and
> re-enters view. Resuming honors `autoplay:` and reduced motion.
>
> **`slat-assemble`** slices a wrapped `<img>` into `slats:` background-sliced strips and flies
> them in staggered, landing assembled over the original picture — the one `prep` name in this
> section: it builds the slats once at activation, then every frame is `translate`/`rotate`/
> `opacity` on synthetic children, same as `split-text` in section D. Every slat paints the *same*
> image URL as its own `background-image`, so N slats cost one fetch and one decode, not N — see
> `installSlatStage` in `media-shared.ts` for the band geometry. `axis:vertical` (default)
> cuts columns that fly in vertically; `axis:horizontal` cuts rows that fly in horizontally.
> `angle:` is the general form of the same idea — `0deg` is `axis:vertical`, `90deg` is
> `axis:horizontal`, and anything between (`angle:35deg`) cuts diagonal bands. An authored angle
> wins over `axis:`; bare numbers and `deg`/`rad`/`grad`/`turn` are all accepted, and the value is
> normalised to `[0, 180)` because a band at 200deg is the same set of bands as one at 20deg.
> Slats always travel *along* their own band, never across it — a band moving across its own width
> uncovers the gap it left.
> `from:` picks the stagger order — `alternate` (default), `start`, `end`, `edges`, or
> `random-ish` (a deterministic scatter, not `Math.random`) — independent of which side each slat
> flies in from, which always alternates by position.
>
> **`fold:`** on `slat-assemble` takes `true` or `false` (default). With `true` each slat hinges
> around its long axis as it flies in. With `false` the slats slide in flat. Try
> `slat-assemble slats:8 angle:35deg fold:true` to hinge diagonal slats.
>
> Use `slat-assemble slats:8 repeat:3` for consecutive runs or `slat-assemble slats:8 every:5s`
> to assemble, hold, and replay.
>
> ```html
> <figure data-kui="slat-assemble slats:8 axis:vertical from:alternate">
>   <img src="./photo.jpg" alt="…" />
> </figure>
> ```
>
> No CSS or class names required — the wrapper only needs one `<img>` child; everything else,
> including a defensive `position: relative` claim if the wrapper is unpositioned, is the
> library's own work.

---

## H. Layout & FLIP — 9 names

Primitive 28. `js`. One technique unlocks the whole group.

`flip-reorder` · `flip-filter` · `flip-sort` · `flip-shuffle` · `accordion-height` ·
`expand-to-modal` · `grid-to-list` · `tab-indicator-slide` · `masonry-reflow`

`tab-indicator-slide follow:` takes a document-wide selector for the first element whose horizontal position and width the indicator follows, such as `follow:'[aria-selected=true]'`.

`flip-reorder attribute:data-layout scale:true 500ms` also animates when that attribute changes on
the host or a descendant. Use an attribute only your layout changes: any change to it stops a move in
flight, so `attribute:class` restarts on unrelated class changes too. `nested:true` also measures the
host and all descendants and corrects inherited scale and translation; it expects positive,
axis-aligned boxes with no authored transforms. New or zero-size nodes appear at once. An interrupted
change restarts from the previous endpoint. The cached layout survives scrolling and refreshes when
the host, its parent, the page or the viewport resizes; a resize during a move refreshes after it finishes.
Make the layout change and the DOM change in the same task: a resize between them becomes the new
starting point, and the move does not animate. A shift that resizes neither the host, its parent nor
the page, such as content growing in a fixed-height panel above the host, is not seen until the next
change, which then includes it.
Any watched DOM change inside the host ends a move in flight, so avoid live-updating content in the
moving items. Removed nodes are not kept: selection, removal and notifications stay yours.

To let FLIP make the change itself, connect native buttons with `controls:`:

- `flip-filter controls:'#filters button[value]' by:data-tone` shows children with the clicked
  button's value. Use `value=""` to show all available items.
- `flip-sort controls:'#sort button[value]' by:data-size` sorts numeric child values using
  buttons with `value="asc"` or `value="desc"`. Missing and non-numeric values stay at the end.
- `flip-shuffle controls:'#shuffle button'` shuffles when a button without a `value` is clicked.
  Add `by:data-tone` to let valued buttons in the same group filter the items.

Standalone declarations still animate DOM changes supplied by the application. The buttons
apply their changes immediately under reduced motion.

With `flip-reorder leave:fade 300ms`, the app marks an attached direct child with
the `data-kui-leaving` attribute and removes it on its bubbling `kui:leave-end` event. The original row fades
out of flow while survivors close the gap; removing the mark reverses the request and restores
its styles and inert state. Scroll or resize completes pending departures immediately.
Reduced motion completes every signal immediately without animation, even before activation.
This mode installs at preparation and ignores cancel; it supports axis-aligned direct children and refuses `nested:true`.
It never captures already removed content; the app still owns focus and list state.

For the todo strike animation, use `underline-draw position:50% 300ms on:click` on the text.
The existing background-size keyframe draws the line at mid-height; omission keeps the underline at
the bottom. This is a one-shot animation; the application owns checked state and row removal.

> **Boundary:** these animate elements *you* control. `accordion-height` animates height or `axis:width`;
> it does not own `aria-expanded`, focus, or keyboard handling. Accessible accordion/carousel/
> menu **components** are deliberately out of scope.
> For content resizing, replace content first, then change the watched `attribute:` (e.g. `el.toggleAttribute('data-size')`); intrinsic content changes alone are not observed.
> Width hosts need intrinsic width (`display:inline-block; width:max-content; box-sizing:border-box`); width mode sets nowrap and resizes without scaling children.
> Nest width and height hosts for two dimensions and change the inner watched attribute; the outer observer sees it too.
> Both axes retain the displayed size on interruption; even plain `accordion-height` reads that size before cancelling instead of jumping to the old destination.
> Renamed attributes require an authored closed state; for aspect-ratio, use `<div style="width:100px;height:auto;aspect-ratio:1" data-kui="accordion-height attribute:data-ratio 600ms"></div>` with CSS changing the ratio on `[data-ratio]`.

---

## I. Hover & pointer — 37 names

Primitives 21, 22, plus CSS.

| Group | Names |
|---|---|
| button | `lift` `lift-shadow` `pop` `magnetic` `shine-sweep` `split-flap` |
| press | `press-depth` |
| border | `border-draw` `border-glow` `beam-border` `beam-border-auto` |
| link | `underline-slide` `underline-center` |
| icon | `icon-wiggle` `icon-spin` `icon-bounce` |
| card | `tilt-3d` `tilt-parallax` |
| group | `group-dim` `group-expand` |
| label | `masked-label-swap` `masked-label-swap-x` `masked-label-swap-diagonal` |
| intent | `hover-intent` |
| preview | `anchored-preview` `anchored-preview-bottom` `anchored-preview-left` `anchored-preview-right` |
| search | `search-expand` |
| cursor | `cursor-follow` `cursor-lag` `cursor-label` `cursor-spotlight` `cursor-invert` `cursor-trail` |
| proximity | `proximity-field` `proximity-glow` |

> **`tilt-parallax`** moves descendants with a numeric `data-depth` as the pointer moves.
> Higher positive depths move farther. `strength:` sets the movement in pixels at the edge
> for a layer of depth `1` (default `24`). Lay out the layers in your own markup and CSS.
>
> ```html
> <div data-kui="tilt-parallax strength:32">
>   <img src="/media/clouds.jpg" alt="" data-depth="0.15">
>   <span data-depth="0.8">Cloud study</span>
> </div>
> ```
>
> **`tilt-3d`** tilts its host as one plane. To tilt a whole grid, apply it to the grid container.
> `maxAngle:` sets the tilt at the edge (default `14` degrees), and `perspective:` sets the
> viewing distance (default `800px`).
>
> ```html
> <ul class="gallery-grid" data-kui="tilt-3d maxAngle:10 perspective:1000px">
>   <li>North</li><li>South</li><li>East</li><li>West</li>
> </ul>
> ```
>
> Both effects settle when the pointer leaves. On touchscreens they track the primary finger
> during contact and settle on release. The browser can scroll normally. Both effects stay at
> rest under reduced motion.

`cursor-spotlight gradient:flashlight` darkens the box and lights a circle round the pointer. The
veil stays up at rest, with the light parked in the middle on setup, pointerleave and blur.
`--kui-spotlight-size` sets the light's radius (default `180px`) and `--kui-spotlight-veil` the veil
colour (default `rgb(0 0 0 / 0.86)`). On touchscreens, the veil appears during contact and lifts
on release.

**`cursor-trail`** reuses image URLs in a pool of up to 24 inert photos under the host's text.

- **`images:`** is a CSS selector string for source `<img>` descendants. It defaults to an empty
  string. Supply a selector that matches at least one image with a source URL to enable the trail.
- **`spacing:`** is the length the pointer travels between photos (default `60px`). The effect
  clamps the converted distance to at least `1px`.

Use `cursor-trail images:'.trail-src' spacing:40px` on a container with images marked `class="trail-src"`.
`--kui-trail-width` and `--kui-trail-height` size the photos. Fine hover pointers only. Touch and
reduced motion leave ordinary content. CSS fades the photos. Pointer exit, scrolling and visibility
changes clear pointer history while existing photos finish fading. Teardown removes the trail.

The dot followers `cursor-follow`, `cursor-lag`, `cursor-label`, and `cursor-invert` accept
`over:` for descendants supplying per-target shapes and content. They also accept these options.

- **`snap:`** takes `pointer` (default) or `center`. With `center`, the dot springs to the centre
  of the hovered descendant matched by `over:`. It follows the pointer elsewhere in the host.
- **`dot-class:`** is a string of space-separated CSS classes added to the generated `<span>`
  under `<body>`. The default is an empty string. Quote a value containing multiple classes.

Use `cursor-follow over:.curve-badge snap:center dot-class:'curve-cursor gallery-cursor'` to snap
over badges and style the generated dot with either class. `match:rect` fits the hovered box.
`match:text` uses its font size for a thin caret.
Library motion classes remain `kui-cursor-media` (clip reveal for pictures) and `kui-cursor-ticker` (clipped marquee rows).
An authored class can set `--kui-cursor-size`, `--kui-cursor-radius`, `--kui-cursor-color` and `--kui-cursor-period` on the dot.
Set these on the dot class. Percentage centering follows the dot's own size.
Targets may carry `data-kui-cursor-label="View gallery"`, always assigned as plain text.
For rich content use a live hidden child such as `<span hidden data-kui-cursor-content><img src="city.jpg" alt=""></span>`.
That existing node moves into the decorative dot while selected, then returns to its authored position and hidden state.
This is trusted page markup, not an HTML-string or template API; no attribute text is parsed as HTML.
Keep it decorative: source controls and application behavior belong outside the follower.
Use ordinary CSS animation on moved rich content; effects registered only inside a narrowly scoped animator root do not travel with it.
Target rects update on pointer/focus events; text height and content are read on target entry, with no observer or continuous measurement.
Touch and reduced motion keep the existing opt-out; keyboard focus on a matching descendant shows the follower at its centre.
Three nested `cursor-lag` hosts with different stiffness/damping already give multifollow; no chain driver is needed.

> The button, border, link, and icon hover presets also respond to keyboard focus and to touch
> while the primary finger is down.

> **`border-draw`** paints its ring on a masked pseudo-element, not with `border-image`. That is
> worth stating because it changed: `border-image` ignores `border-radius` outright — the spec draws
> a border image against an uncurved nine-slice grid — so the old spelling put four square corners
> on every rounded card it was used on, with no workaround available inside that approach. The ring
> is now a conic gradient on a `::before`, masked down to its own perimeter, which is the same
> technique `beam-border` and `gradient-border` already used and which follows the corner radius.
> One behaviour change comes with it: the ring is an overlay rather than 2px of real border, so it
> no longer occupies layout, and a page that leaned on it for spacing will see content shift out by
> that much. Params: `color:`, plus `width:` (the ring's thickness, default `2px`, previously a
> hardcoded literal) and `outset:` (default `0px`, pulls the ring out over a host's own border — the
> same compensation `beam-border` documents, needed for the same reason). It claims `::before`, so
> it is refused against `beam-border`, `beam-border-auto` and `cursor-spotlight`.

> **`masked-label-swap`** stacks two copies of a label in a clipped box: on hover, focus or press one
> slides out as the other slides in. `masked-label-swap-x` is the horizontal axis and
> `masked-label-swap-diagonal` travels on both; vertical is the unsuffixed default because that is
> what a changing number or price reads as, where a changing call to action reads better sideways.
> The "old number slides out, upgraded number slides in" pattern is this same effect with numerals
> in the two parts, so it needs no name of its own. Markup is two marked children and no CSS:
> `<button data-kui="masked-label-swap"><span data-kui-swap="from">Download</span><span
> data-kui-swap="to">Get the file</span></button>` — real elements with real text, not
> `::before`/`content`, which cannot be selected or copied and reaches assistive technology
> inconsistently. Params: `distance:` (travel, `100%` by default). For horizontal movement, the
> labels share the width of the larger copy. The effect also accepts duration, delay, and ease. It
> claims `discrete` (it pins `display: inline-grid` to stack the copies) and a `label-swap` box
> channel of its own, so `lift, masked-label-swap` composes and two axes on one host do not.

`masked-label-swap stagger:25ms` rolls grapheme clusters one after another on both hover and leave.
The default `stagger:0ms` keeps whole-label motion; interactive descendants remain intact.
The `stagger` option suits the vertical and diagonal presets; on `-x` each letter travels only its own width.

> **`hover-intent`** reveals a hint only once the pointer has *rested* on the trigger — `delay:`
> defaults to `1000ms` here, the one non-zero delay default in the catalog, because an instant
> version of this is a different effect that should have a different name. Leaving early cancels it
> outright, and that comes free rather than from a script: a CSS transition reads its parameters
> from the after-change style, so a delay carried only by the state rule means an early leave
> reverts the property and cancels the pending transition before it ever started. Markup is one
> marked child: `<button data-kui="hover-intent" aria-describedby="t"><span data-kui-hint id="t"
> role="tooltip">…</span>Archive</button>`. On a touchscreen the fallback is `:active`, which with
> the same delay is long-press-to-reveal. The hint is `pointer-events: none` in every state,
> deliberately — a panel you can move the pointer *into* is a menu, which needs trajectory intent
> (predicting a pointer heading toward it) and is a genuinely different, JavaScript-shaped feature.
> Params: `distance:` (the small rise as it arrives, default `4px`), `color:` / `bg-color:` /
> `radius:` (the card — default `#f4f4f0` on `#111111`, `12px` corners; the library draws the
> card, so a page writes markup and no CSS), `place:top|bottom|auto` (default `top`; `auto` flips
> below when the top does not fit the viewport, re-measured on scroll and resize only while the
> hint is shown), `tease:` (show the hint once for that long when the trigger first scrolls half
> into view; off by default), `target:` (names the hint, in place of `data-kui-hint`), plus
> duration/delay/ease. Whatever the side, the hint slides sideways to stay at least 8px inside the
> viewport, so a trigger near the edge never clips it.

> **`target:` on the two-box names.** `masked-label-swap target:.label` relocates the effect onto
> the label: the trigger's state reaches the second box as an *inherited custom property* read by
> a standalone part rule, so no rule reaches past the element carrying `data-kui-fx`, and any rule
> spelled the obvious way instead would force `requiresOwnSubtree` and take `target:` away
> silently. `hover-intent` and `anchored-preview*` read `target:` the other way round: it names
> the *part* — `data-kui="hover-intent target:.tip"` stamps `data-kui-hint` on `.tip`, and the
> effect stays on the trigger. Moving a tooltip's effect onto its hint would leave nothing to
> reveal.

> **`anchored-preview`** springs a second element out from its trigger on hover or focus — a name
> tag beside an avatar, a preview image popping out beside a linked word. One primitive, four placements:
> the suffixes are spellings of `place:` (`anchored-preview-left` is `place:left`), and
> `place:auto` keeps the preset's side but flips to the opposite one along the same axis when it
> does not fit the viewport. Every placement also slides along its cross axis — sideways for
> top/bottom, up and down for left/right — to stay at least 8px inside the viewport, so an image on
> a word near the edge of a phone is never cut off. `anchored-preview` (no
> suffix) springs from the top, matching where a tooltip normally reads; `-bottom`, `-left` and
> `-right` are the other three sides. On touch screens, tap a focusable trigger to keep the preview
> open until focus moves away.
>
> ```html
> <span data-kui="anchored-preview" class="avatar-wrap" tabindex="0">
>   <img class="avatar" src="jane.jpg" alt="">
>   <span data-kui-preview class="name-tag">Jane Doe</span>
> </span>
> ```
>
> The trigger has to be its own focusable, hoverable element — an `<img>` can't contain the preview,
> which is why the markup above wraps both in a `<span tabindex="0">` rather than putting `data-kui`
> on the image itself. Params: `distance:` (how far the preview travels while springing in, default
> `10px`), `gap:` (how far it rests from the trigger once arrived — a separate length on purpose, so
> a bigger spring does not also push the resting position further away), `scale:` (the "sprung from"
> starting size, `0..1`, default `0.85`), `color:` / `bg-color:` / `radius:` (for a name tag;
> defaults change nothing, since the preview is often an image), `place:top|bottom|left|right|auto`,
> `tease:` (as `hover-intent`'s), `target:` (names the preview), plus duration/delay/ease. Like `masked-label-swap`, the
> preview is a real, selectable element rather than `::before`/`content`, and its state reaches it as
> an inherited custom property rather than a descendant selector — the same mechanism the note above
> describes. `target:` names the preview, so `data-kui="anchored-preview-bottom
> target:.preview-img"` needs no `data-kui-preview` in the markup. The preview is `pointer-events:
> none` in every state, for the same reason `hover-intent`'s hint is: a panel you can move the
> pointer *into* is a menu, which needs trajectory intent (predicting where a pointer is heading) and
> is a different, JavaScript-shaped feature this name deliberately does not attempt.
>
> CSS anchor positioning (`anchor()`/`position-anchor`) is the textbook fit and was considered; it is
> the one "modern CSS technique" this project's own notes record as having a *harmful* fallback — an
> unsupported `anchor()` puts the element in the wrong place rather than a neutral one — so this
> reuses the inherited-custom-property mechanism instead, which needs no feature detection at all.

> **`search-expand`** grows a search icon into a full input field on focus, hover, or once the field
> already holds text — an explicit `inline-size` transition between two authored lengths, not a FLIP
> measure/invert/play (it grows in place; nothing relocates) and not `interpolate-size:
> allow-keywords` (deferred pending Safari support elsewhere in this catalog too).
>
> ```html
> <label data-kui="search-expand">
>   <svg aria-hidden="true">…</svg>
>   <input data-kui-search-field type="search" placeholder="Search…">
> </label>
> ```
>
> The host is a `<label>`, not a `<div>` — clicking anywhere in it, icon included, natively focuses
> the `<input>` with no JavaScript and no matching `for`/`id` pair, which is what lets a collapsed,
> icon-only control stay one click from typing. Params: `collapsed:` (icon-only width, default
> `2.5em`), `width:` (expanded width, default `240px`; both accept a percentage for a flexible
> header), plus duration/delay/ease. The input's own fade uses the same inherited-custom-property
> mechanism as `masked-label-swap`, so `target:` still
> relocates the whole effect.

> **`proximity-field` and `proximity-glow`** are the cross-element version of `cursor-spotlight`
> (table above) — the Linear/Vercel/Raycast bento-grid effect, where one light source tracks the pointer
> across a whole grid and nearby cards illuminate at their nearest edge *without* being hovered
> themselves. `proximity-field` goes on the shared container and only tracks the pointer; it paints
> nothing itself. `proximity-glow` goes on each card and is pure CSS — a ring on a masked
> `::before`, the same technique `beam-border`/`border-draw` use, reading two custom properties the
> field publishes.
>
> ```html
> <div data-kui="proximity-field" class="grid">
>   <div class="card" data-kui="proximity-glow">…</div>
>   <div class="card" data-kui="proximity-glow">…</div>
>   <div class="card" data-kui="proximity-glow">…</div>
> </div>
> ```
>
> The field writes raw viewport coordinates on `pointermove` — no rect subtraction, no spring, no
> `requestAnimationFrame` — and every card paints the identical `radial-gradient(...)`, positioned
> with `background-attachment: fixed`, so distance falloff and the shared-light illusion both come
> from one CSS declaration rather than any per-card math. `proximity-glow` params: `color:` (default
> falls back to `--accent`), `radius:` (the light's reach, default `220px`), `width:` (ring
> thickness, default `1px`), `outset:` (pulls the ring out over the host's own border, default
> `0px`), plus duration/ease. It shares the `pseudo-before` channel with `border-draw`,
> `beam-border`, `beam-border-auto` and `cursor-spotlight`, so it refuses to compose with any of
> them — two rings fighting over one `::before` is a real conflict, not a false positive.
>
> **A transform on an ancestor breaks the illusion.** `background-attachment: fixed` measures
> against the viewport only when nothing between the card's `::before` and the viewport establishes
> its own containing block — a `transform`, `filter`, `perspective`, or `will-change: transform` on
> an ancestor (a card also running `tilt-3d`, say) breaks it for that card specifically. Nothing
> warns about this; it is a visual check, not a compile-time one. The proximity light follows the
> primary finger during contact. A shared light source has no single point to use for keyboard focus.

> **`press-depth`** scales a pressed control down while its shadow collapses toward the surface.
> On touchscreens, the control returns to rest when the visitor lifts their finger.
> `<button>` and `<a href>` hold `:active` for a Space/Enter
> press too, so the keyboard equivalent is native rather than a mirrored rule; a
> `<div role="button">` gets no `:active` from a keypress in any engine and needs a real button.
> Params: `scale:` (default `0.96`), `depth:` (the shadow's offset, blur and spread scale together
> from this one length, default `2px`), `color:`. Claims the `scale` and `shadow` channels and
> deliberately *not* `translate`, so `data-kui="lift, press-depth"` — raise on hover, sink on
> press — composes; `lift-shadow` and `border-glow` both write `box-shadow` on the same box and
> are refused. Its primitive is `press`, so a future pressed treatment is a new name on the same
> parameters and timing namespace rather than a second implementation.

> **`group-dim`** goes on the **container**, not the cards: hover or focus one child and every
> other child recedes. It reads whatever children are already there, so the page writes no
> structural CSS — `<ul data-kui="group-dim">` over any list, grid or row. A child stays lit when
> it is hovered, focused, or *contains* the focused element, which is what makes it work for the
> usual case where the focusable thing is a link inside the card rather than the card itself.
> Params: `opacity:` (how far the others recede, `0.4` or `40%`, default `0.4`), plus the usual
> duration/delay/ease — the delay is hover intent, applied on the way in and never on the way out.
> It claims a channel of its own (`group`) because it paints its children's opacity rather than
> its own, so `fade-in, group-dim` on one container composes; a second `group-*` effect would not.
> On touch screens, tapping a focusable child dims its siblings until focus moves away.
> Because its rules reach past the element carrying them, `target:` refuses to relocate it.

**`grow:`** on `group-expand` is the active direct child's unitless `flex-grow` (default `4`,
minimum `1`). Use `group-expand grow:6` on a container of cards or links to give the active one
a grow factor of 6. Neighbours use 1. This applies at viewport widths of 48rem or more with a fine
hover pointer and `:has()` support. Keyboard focus takes priority over hover.
A mouse click does not pin a card open.
Mark the detail image and text with `data-kui-expand-content`; titles stay outside that marker. With no hover
or below 48rem, the cards stack with every detail visible and taps follow normal links.
Reduced motion changes size and visibility immediately, including when a delay is authored.
It refuses `target:` relocation.
Keep a visible link or focusable card outside any hidden detail so keyboard users can reach it.
Use wrapping content and responsive media; the library bounds card widths and breaks long words.
Hidden details keep their box, so give the row a `min-height` taller than its tallest narrow card,
or the page below moves on hover.

---

## J. Ambient backgrounds — 15 names

Primitives 8, 9, 11, 12. Almost entirely `css`.

<!-- `noise-overlay` cut 2026-08-26 — human call, the rewritten version wasn't useful. Preset,
     rule, and @keyframes are commented out (not deleted) in ambient.ts / ambient.css; restore
     the row here alongside them to revive. -->
`gradient-mesh` · `aurora` · `gradient-rotate-border` · `gradient-border` ·
`scanline` · `dot-grid-drift` · `line-grid-drift` · `floating-shapes` · `float` · `bob` · `orbit` ·
`starfield` · `glow-pulse` · `spotlight-follow` · `wave-blob`

> `gradient-border` sweeps from `from:` to `to:` and back. `gradient-rotate-border` defaults
> to four colors. Both paint their animated ring on `::before`, leaving the host's background,
> padding and content intact. Use either effect directly on a card or container with content.

> **Colours.** `from:` sets `--kui-ambient-c1`; `to:` sets `--kui-ambient-c2`. Both inherit, so an
> outer `aurora from:#f0f to:#0ff` retints any ambient effect nested inside it — that sharing is
> deliberate. The prefix is not decorative: the unprefixed `--kui-c1`/`--kui-c2` are also read by
> `shine-sweep` and `confetti-burst`, so writing there would recolour unrelated descendants. Every
> rule still falls back to the unprefixed twin, so hand-set `--kui-cN` keeps working; set
> `--kui-ambient-c3`/`--kui-ambient-c4` by hand for `gradient-mesh`'s and
> `gradient-rotate-border`'s extra stops.
>
> `to:` is only accepted by the four two-stop names — `gradient-mesh`, `aurora`,
> `gradient-rotate-border`, `gradient-border`. The other seven paint a single colour, so they take
> `from:` alone (primitive `ambient-tint`) and warn on `to:` rather than silently ignoring it.

> `orbit` spins forever: `data-kui="orbit 3.5s"`, `angle:` for a partial turn. It defaults to
> `linear` easing rather than the section's usual `ease-in-out`, because an eased rotation
> visibly stutters once per revolution at the iteration boundary. Set `transform-origin`
> yourself — what a thing orbits around is layout, not motion.

> Continuous ambient motion is `reducedMotion: 'disable'`, not `'shorten'` — a 1ms aurora
> is meaningless.

---

## K. Feedback & status — 17 names

Primitives 9, 10, 13, 15.

`skeleton-shimmer` · `skeleton-to-content` · `spinner` · `spinner-dots` · `spinner-ring` ·
`progress-indeterminate` · `toast-slide-in` · `toast-slide-out` · `shake-error` · `wobble` ·
`ripple` · `badge-pop` · `count-bump` · `heart-burst` · `confetti-burst` · `copy-confirm` ·
`pull-to-refresh`

`wobble direction:pointer on:hover` chooses its initial displacement and tilt from where the
pointer enters or the primary finger touches. Plain `wobble` keeps its fixed motion and `y:` option.

`ripple origin:pointer` and `confetti-burst origin:pointer` start at the click, or at the center for non-pointer activation.
Inspect `:scope > [data-kui-feedback-layer="ripple"]` on the host. Its `::after` paints the disc,
and the layer is absent when the library respects reduced motion.
`confetti-burst origin:center` keeps the burst centered without popping the control itself.

`confetti-burst pieces:48 on:click` replaces the five gradient dots with a bounded set of strips
and dots that rise, tumble and fall after release. `size:`, `fan:` and `color1:`–`color5:` apply;
generated pieces fall back through `--kui-confetti-cN`, `--kui-cN`, `--accent` and `currentColor`,
and stay hidden at rest. `pieces:` accepts integers from 1 to 96; pieces play once even when
`repeat:` repeats the host pop, and that combination warns. Keep overflow visible on
the host and its ancestors; `distance:` and `spill:` still describe the five-gradient default.

---

## L. Page transitions — 8 names

Primitives 1, 5, 35, 36, 47, plus the View Transitions API.

`page-fade` · `page-slide` · `curtain-wipe` · `loading-bar` · `smooth-scroll-to` ·
`page-morph` · `view-swap` · `curtain`

> **Colour panel:** `curtain` shares `view-swap`'s `controls` / `aria-controls`, `attribute`,
> `value` and quoted space-separated `values` grammar. The panel covers before the state changes.
> `cover` and `reveal` independently accept `wipe`, `clip-wipe`, `doors`, `fade`, `iris`, `blinds`,
> `stagger-wipe`, `shutter`, or `pixels`. Pixels fade a bounded grid with stagger inside each phase;
> a resize during cover finishes the accepted state and removes the decoration. `scope:true` confines it to the controlled element. `origin:click` follows
> the pointer for an iris, falling back to centre for keyboard activation. `value:next` cycles
> `values`; `colors:'one=var(--accent) two=var(--secondary)'` maps destination colours, falling back
> to `color:var(--accent)`. Map entries cannot contain whitespace. `duration` sets each phase.
> Controls share one panel per target; latest request wins. Hidden tabs and reduced motion commit
> once immediately. No snapshots or component logic.
> A static scope gets owned `position:relative` until teardown, which can reposition its absolute children.

> The first five are ordinary entrance effects that happen to look like a page arriving. The next
> two are the View Transitions API, which is a different thing entirely: it animates the
> *relationship* between two states of the page, so a card can become the detail view it links to
> rather than one thing fading out while another fades in. The browser does all of the work — it
> measures where the element was and where it ended up — which is why neither name has a distance,
> an angle, or anything else to configure.

> **`page-morph`** names an element so the browser can morph it into its counterpart on the other
> view. Put it on both halves of the pair. `name:` defaults to `auto`, which means "use this
> element's `id`" — exactly what the native `view-transition-name: auto` keyword does — so naming
> a pair is just giving both elements the same `id`:
>
> ```html
> <!-- index.html -->
> <a href="/pricing"><img id="hero-shot" src="/hero.avif" data-kui="page-morph"></a>
>
> <!-- pricing.html -->
> <img id="hero-shot" src="/hero.avif" data-kui="page-morph">
> ```
>
> Write `name:something` when the two elements cannot share an `id`. Only `load` and `manual`
> activations are accepted: an `on:enter` would leave every off-screen half of a pair unnamed,
> which is not a slower morph but no morph at all.

> **The one line the library does not write for you.** Cross-document transitions are opted into
> with an at-rule, and an at-rule cannot be scoped to a selector — a stylesheet that shipped one
> would opt every consuming site into animating every same-origin navigation. So it is yours:
>
> ```css
> @view-transition { navigation: auto; types: kui-page-slide; }
> ```
>
> `types:` picks the motion for the page *behind* the morph. Options include `kui-page-fade`,
> `kui-page-slide`, `kui-curtain-wipe` and `kui-tv-static`. The last shows shifting monochrome
> noise between the snapshots. Use it on navigation with `types: kui-tv-static`, or on a
> `view-swap` control with `type:kui-tv-static`. Omit `types:` for the
> browser's own cross-fade. Tune all of it from `:root` with `--kui-vt-duration`,
> `--kui-vt-delay`, `--kui-vt-ease` and `--kui-vt-distance` — these are page-level rather than
> per-effect because the `::view-transition` pseudo-elements hang off the document root and no
> value set on your card can reach them. `page-morph` says so out loud: it refuses `duration`,
> `delay` and `ease` by name instead of accepting them and doing nothing.

> **`view-swap`** is the same-document half — one page rewriting itself, with no navigation. It
> goes on the **control**, and it wraps a state change you already declare in markup:
> `aria-controls` says which element changes, and the library flips `data-open` on it (the same
> attribute section Q's open/close family reads) inside `document.startViewTransition()`. It does
> not manage focus, does not move anything, and is not a router.
>
> ```html
> <button aria-controls="detail" aria-expanded="false"
>         data-kui="view-swap type:kui-page-slide">Details</button>
> <section id="detail" data-kui="fade-open">…</section>
> ```
>
> Params: `controls:` (a selector, when `aria-controls` is not the right answer), `attribute:`
> (default `data-open`), `type:` (a view-transition type, the same vocabulary as the at-rule
> above), and `delay:`. `aria-expanded` on the control is kept in step when it is already there,
> and never added when it is not.

> **Without support, nothing breaks.** No View Transitions API: the at-rule is skipped, every
> rule in `view-transitions.css` contains a pseudo-element the browser cannot parse and is
> dropped, `page-morph` warns by name and writes nothing, and `view-swap` applies its state
> change directly. The API but no transition *types* (they shipped later): you get the browser's
> default cross-fade, and `view-swap` detects it and omits the type rather than passing an
> argument that would throw. Under `prefers-reduced-motion: reduce`, `page-morph` never names
> anything and `view-swap` skips the transition entirely — the page still navigates and still
> swaps, it just cuts.

---

## M. Navigation — 8 names

A header can reveal when a different element leaves the viewport. Put `data-kui="fade-down on:leave/enter via:#hero"` on the header to reveal it after `#hero` leaves and reverse when the hero returns. The observer uses the first selector match and waits for a real leave after intersection. Use `on:leave` for a one-shot reveal.

`menu-stagger-open` · `menu-fullscreen` · `header-shrink` · `header-hide-on-scroll` ·
`dropdown-open` · `drawer-slide` · `mega-menu-drop` · `back-to-top-fade`

> Same boundary as section H — animation only, no menu state machine or focus trapping.

---

## N. 3D & perspective — 13 names

Primitives 14, 38, 46, 48.

`card-flip-x` · `card-flip-y` · `flip-card` · `cube-rotate` · `book-page-turn` ·
`fold-panel` · `carousel-3d` · `carousel-3d-high` · `carousel-3d-low` ·
`carousel-3d-inside` · `carousel-orbit` · `carousel-stack` · `carousel-loop`

### Named parts for composites

Composite effects can expose a child's role as `data-kui-part="role"`. Select the role with
`[data-kui-part~="role"]` so the selector also matches a part with a modifier such as
`data-kui-part="control injected"`. Scope the selector to the composite host so it only reaches
the intended instance.

Use the markup documented by each effect. For example, a positional `flip-card` marks its first
two faces `front` and `back`, and `hamburger-to-x` marks its positional bars `bar`. The library
adds these markers during setup. When you supply the documented classes, use those classes in
your styles. `parts:` selects an effect's structure where supported.

`cube-rotate` turns a single surface a full revolution by default. `cube-rotate parts:cube`
uses `data-kui-cube-face` to mark six authored children as front, back, right, left, top and bottom, then turns 90 degrees
to present the next face. Set `--kui-cube-size` and matching host width and height.
`angle:` overrides the turn in either form. Add `tumble:true 8s ease:linear repeat:infinite` for
a continuous three-axis turn of the six-face cube. Face paint is authored, so fixed brightness is
an approximation of world lighting. For entrance sequences, animate an outer wrapper and use
`angle:` on the inner cube for a still pose. Tilt wrappers around rotating dashed SVG circles
provide the ring recipe. These are flat strokes with no tube shading.

`book-page-turn` hinges on the left edge and holds the turned page at its final angle
(`-160deg` by default), showing the reverse of a single surface. Add `repeat:2 yoyo:true` to
return to the front. Put the page directly inside a `.kui-book-spread` to place the spine at
the center of a two-page space.

> **`card-flip-y` and `flip-card` are not the same thing**, and the similar names are worth
> reading twice. `card-flip-y` is an *entrance*: one keyframe, half a turn, played once, nothing on
> the other side. `flip-card` is a component with a front, a back, and a state in between — which a
> keyframe cannot express, because a one-shot animation has no way to come back.
>
> `flip-card` is a CSS transition keyed off `aria-pressed` on the control inside the card, read with
> `:has()`. The accessibility state *is* the visual state, so the two cannot drift apart. At the
> default `trigger:click`, toggling that attribute is yours to do — one line — the same as the icon
> toggles in section E.
>
> ```html
> <div data-kui="flip-card">
>   <div class="kui-face-front"> ... </div>
>   <div class="kui-face-back"> ... </div>
>   <button type="button" class="kui-flip-control" aria-pressed="false">Flip</button>
> </div>
> ```
>
> Faces are matched by class, not by position, so the control can sit anywhere in the source order.
> Keep it outside both faces: a button on the front face rotates away with it and stops being
> clickable the moment you use it once.
>
> **The classes are optional.** A card with no `.kui-face-front`/`-back`/`.kui-flip-control` still
> works: the library stamps `data-kui-part` on the same structure positionally instead — the first
> two non-button direct children become the faces, and an authored `button[aria-pressed]` (any
> class, or none) becomes the control. Write the shortest version you actually need:
>
> ```html
> <div data-kui="flip-card">
>   <div>Front</div>
>   <div>Back</div>
> </div>
> ```
>
> **No control at all, and the library injects one** — `<button type="button" class="kui-flip-control"
> aria-pressed="false">Flip card</button>`, appended as the card's last child and wired to toggle
> its own `aria-pressed` on click, cleaned up (removed, listener detached) on teardown. For the
> three hover triggers, the injected button starts visually hidden and only appears on
> `:focus-visible` — hover already has a pointer path in, so the injected control exists purely as
> the keyboard fallback and stays out of the way otherwise. A card that authors its own control,
> classed or positional, is never touched by any of this.

> **`trigger:` — four ways in, and the only part of `flip-card` that runs JavaScript.**
>
> - `click` — the default. Nothing is wired; you toggle the control, exactly as above.
> - `hover` — turns to the back while the pointer is inside, and back to the front when it leaves.
> - `hover-latch` — turns to the back on the first hover and stays there. Leaving does nothing.
> - `hover-toggle` — turns to whichever face is not showing. Leaving does nothing; the *next*
>   hover turns it back.
>
> ```html
> <div data-kui="flip-card trigger:hover-toggle"> ... </div>
> ```
>
> `click` is unchanged and stays entirely yours: the library wires no listener at all, so a card
> written before this parameter existed keeps working without it. The other three differ only in
> what happens *after* the pointer leaves, which is the whole reason there are three of them —
> `hover` is a peek, `hover-latch` is a reveal you pay for once, `hover-toggle` is a two-position
> switch you drive by passing over it.
>
> **Why any of this needs JavaScript.** `:hover` is true exactly while the pointer is inside the
> element and false the instant it is not, so a stylesheet can express `hover` and nothing else
> here. `hover-latch` and `hover-toggle` both ask the card to stay turned after the pointer has
> gone, and a selector has no memory of having once matched — the state has to outlive the thing
> that set it, which is a variable, not a rule. So the library sets `aria-pressed`, the same
> attribute a click sets. There is still exactly one source of truth, and the transition doing the
> turning is the same one in all four modes.
>
> The control is required in every mode, because it is where the state lives. A hover card usually
> wants no visible *Flip* button, which is a matter of hiding it rather than leaving it out. Hide it
> in CSS, not with the `hidden` attribute: `hidden` is a UA `display: none` at the lowest
> specificity there is, so any `display` your own stylesheet gives `.kui-flip-control` beats it —
> which is how a supposedly hidden control ends up rendering as an empty pill in the card's corner.
>
> ```html
> <div id="reveal" data-kui="flip-card trigger:hover-toggle">
>   <div class="kui-face-front"> ... </div>
>   <div class="kui-face-back"> ... </div>
>   <button type="button" class="kui-flip-control" aria-pressed="false">Flip</button>
> </div>
> ```
> ```css
> #reveal > .kui-flip-control { display: none; }
> ```
>
> The three hover values wire nothing on a coarse pointer — `(hover: hover) and (pointer: fine)`
> decides it. On a touch screen `pointerenter` fires from a tap, so a hover-flipped card would turn
> on the same tap that was reaching for something on the face in front of it. The control stays a
> real button there, which is the accessible path on those devices anyway — so if you hid it, bring
> it back under `@media (hover: none)`, or the back face is unreachable on a phone.
>
> Reduced motion is the same shape of gap for a different reason: `flip-card` declares
> `reducedMotion: 'disable'`, so the animator never activates the primitive and the hover listener
> is never attached. The card still turns on a click — the transition comes from the stylesheet,
> which is stamped either way — so bring the control back there too.
>
> The trigger looks for that one element and only as a direct child (`:scope > .kui-flip-control`),
> the same relationship the `:has()` rule uses, so a `flip-card` nested inside another card's face
> keeps its own state instead of writing its parent's.

> **The spatial carousel — `carousel-3d`, and the only name here that places more than one element.**
>
> Every other name in this section rotates *one* box about its own centre. This one arranges N
> children on a ring in space, which is a layout rather than an animation, and it is what a
> cover-flow, a coverwheel and a panorama all are.
>
> ```html
> <div data-kui="carousel-3d tilt:18deg" aria-label="Featured work">
>   <img src="one.jpg" alt="…">
>   <img src="two.jpg" alt="…">
>   <img src="three.jpg" alt="…">
>   <img src="four.jpg" alt="…">
>   <img src="five.jpg" alt="…">
> </div>
> ```
>
> That is the whole markup. The children are the slides; no wrapper, no per-slide class, and no
> page CSS. The library stacks them in one grid cell, gives each one its place on the ring, and
> makes the container grabbable and arrow-key operable. It disables native image dragging on both
> bare and wrapped slide images and restores their original `draggable` values on teardown.
>
> **`tilt:` takes a real CSS angle**, not a 0–1 scalar: `18deg`, `-14deg`, `0.05turn`. **Positive
> tilts the camera up and over the ring**, looking down at it. It is clamped to ±80 degrees, because
> past that the ring is edge-on and every card is a line. Three presets carry a tilt for you —
> `carousel-3d` (a gentle 12 degrees), `carousel-3d-high` (30, a close raised camera), and
> `carousel-3d-low` (−18, looking up at it).
>
> **`radius:` defaults to the ring the content asks for.** Left unset, the library derives the
> circumradius of a regular polygon whose sides are as long as a card plus its `gap:` — the
> arrangement where neighbours just touch — from the measured width of the first slide. Set it
> (`radius:340px`) when you want a specific one. Nothing else needs solving by hand.
>
> **`radius:` is a ceiling, not a promise.** A ring whose cards would reach past the page — a
> `radius:200px` ring on a phone, a wide concave ring on a laptop — shrinks to the largest radius at
> which every card, at every angle it can turn to, stays inside the page, and grows back when the
> page widens. A ring that already fits keeps its radius to the pixel. The ring fits the nearest
> ancestor that scrolls sideways (`overflow-x: auto` or `scroll`), or else the page. Under an
> ancestor with `overflow-x: clip` or `hidden` it is not fitted at all: clipping is how you say the
> ring should bleed past that edge and be cut, and it keeps the radius it asked for.
>
> **`arc:` is how much of a turn the slides spread over.** `360deg` is a full ring, which is the
> default for the outward-facing names; anything less is a slice.
>
> **`facing:` decides whether a slide keeps its own outward orientation (`radial`, the default) or
> stays square to the viewer (`camera`).** A bare image turns in place after it is positioned.
> For other markup, the counter-rotation lands on the slide's element children:
>
> ```html
> <div data-kui="carousel-3d tilt:26deg facing:camera">
>   <div><article class="card"> … </article></div>
>   <div><article class="card"> … </article></div>
> </div>
> ```
>
> **`axis:x` turns the ring into a drum about a horizontal axis.** The next slide waits at the top
> and rolls down to the front as the position grows. The radius comes from the card height, the
> front card sits at its true size, and the host reserves the drum's projected height and scales
> itself down to fit the viewport (unless an ancestor clips vertical overflow). `tilt:` looks at
> the drum from the side, so most drums want `tilt:0deg`. Mouse and pen drag vertically; touch keeps
> scrolling the page, so a drum never traps a phone. ArrowUp and ArrowDown step it. Use it on an
> outward depth ring or with `shape:helix`. It is ignored with a warning on inside rings, screen
> rings and spheres.
>
> ```html
> <div data-kui="carousel-3d axis:x tilt:0deg spin:30s hover:none pause:.drum-pause" aria-label="Work"> … </div>
> ```
>
> **`carousel-3d-inside` is the concave one, and it is a separate name rather than a parameter.**
> It puts the camera at the centre of the ring instead of outside it, so the slides surround the
> viewer. It defaults to `arc:120deg` and `facing:camera`, because from inside a *full* ring two
> thirds of the deck is behind your head, and a slide at the edge of the slice is legible as a shape
> rather than as words. Slides that end up behind the viewer are hidden outright — `visibility`, not
> `opacity`, so they take no tab stop and swallow no clicks.

> **Grab it, press it, or drive it from your own controls.**
>
> The container is draggable by default (`grab:false` turns the gesture off; the keyboard stays).
> A drag moves the ring *between* two slides rather than a whole card at a time, throws with the
> momentum you let go with, and always settles facing a slide. `travel:` is how many pointer pixels
> move it one place — 220 by default. A drag that started on a link does not follow it, and a drag
> selects no text: from the moment a press becomes a drag until the release, the page is
> `user-select: none` (your own value comes back afterwards).
>
> **`drag-axis:`** takes `x` (default) or `both` on `carousel-3d`, `carousel-3d-high`,
> `carousel-3d-low`, `carousel-3d-inside`, and `carousel-orbit`. On a sphere, `x` turns the
> slides with horizontal drag. Use `carousel-3d shape:sphere drag-axis:both` to also tumble the
> sphere vertically with a mouse or after a sideways touch start. A vertical touch start scrolls
> the page. The second axis needs an outward depth ring with `shape:sphere`. That works on
> `carousel-3d`, `carousel-3d-high`, `carousel-3d-low`, or `carousel-orbit` with `plane:depth`.
>
> **`depth-blur:`** sets a maximum CSS blur length for `shape:sphere`. The closest point on the
> sphere is sharp, and the blur increases with distance up to that length at the farthest point.
> Mark one flat artwork element directly inside each slide with `data-kui-sphere-artwork`.
> A bare image still works as a slide. Omit `depth-blur:` or use `0px` to keep all artwork sharp.
> With reduced motion, the sphere rests without automatic spin or blur and the controls still work.
>
> ```html
> <div data-kui="carousel-3d shape:sphere facing:camera drag-axis:both depth-blur:8px" aria-label="Landscapes">
>   <div><img data-kui-sphere-artwork src="coast.jpg" alt="Cliffs above the sea"></div>
>   <div><img data-kui-sphere-artwork src="hills.jpg" alt="Sunlit rolling hills"></div>
>   <div><img data-kui-sphere-artwork src="forest.jpg" alt="A trail into a pine forest"></div>
> </div>
> ```
>
> Arrow keys (both axes), Page Up/Down, Home and End all step the ring, and the container is given
> `tabindex="0"` unless you set one yourself. **Labelling is yours**: the library invents no ARIA
> role, for the same reason `step-progress` does not — a guessed `role` on markup it did not author
> announces something confidently wrong rather than nothing. Give the container an `aria-label`.
>
> `next:` / `prev:` / `jump:` take selectors and behave exactly as they do on `carousel` in section
> O: they look inside the ring first and fall back to the page only when nothing inside matches, so
> two rings with their own arrows do not drive each other, and one page-level `pause:` button can
> drive a whole band of rings without `scope:page`.
>
> **`controls:`** defaults to `none`. Opt into `dots` for numbered jumps, `arrows` for previous and
> next, `auto` for both, `thumbs` for image previews, or `pause` for just the motion toggle. With
> `spin:` or `autoplay:`, any opt-in mode includes Pause unless `pause:` supplies one. Authored
> `next:`, `prev:`, and `jump:` selectors override their corresponding generated controls. Generated
> controls sit beside the deck so they aren't clipped by it.
>
> ```html
> <div data-kui="carousel-3d next:.fwd prev:.back jump:.dot" aria-label="Case studies">
>   <figure> … </figure>
>   <figure> … </figure>
> </div>
> <button class="back" type="button">Previous</button>
> <button class="fwd" type="button">Next</button>
> ```

> **Let it move on its own: `spin:` and `autoplay:`.** Both are off by default.
>
> `spin:` turns the deck continuously, and its value is how long one full cycle takes — every slide
> passing once, one revolution of a full ring. **Negative runs the other way.** Three rows on one
> page can each have their own speed and direction:
>
> ```html
> <div data-kui="carousel-3d-inside spin:40s pause:#rings-pause" aria-label="Row A"> … </div>
> <div data-kui="carousel-3d-inside spin:-55s pause:#rings-pause" aria-label="Row B"> … </div>
> <div data-kui="carousel-3d-inside spin:30s pause:#rings-pause" aria-label="Row C"> … </div>
> <button type="button" id="rings-pause" aria-label="Pause the rings"></button>
> ```
>
> `autoplay:` is the stepped version — the deck rests on each slide for that long, then moves to the
> next with the ordinary transition, like `carousel-fade autoplay:`. Negative steps backwards. If
> both are set, `spin:` wins. The minimum is 2s for spin and for other spatial autoplay.
> `carousel-stack` accepts autoplay periods from 500ms. The countdown starts when the deck
> enters view and restarts after a pause. Use a shorter `duration:` to let each transition finish
> before the next step.
>
> **`timer:`** takes `true` or `false` (default) on the five ring presets listed above, plus
> `carousel-stack` and `carousel-loop`. With `true` and `autoplay:` enabled, the deck publishes
> `--kui-autoplay-progress` on the host as a number from 0 to 1 for the current wait. It resets to
> zero when the slide advances or autoplay pauses, and a resumed wait starts a full period. Under
> reduced motion it starts at zero and waits for playback. Only opted-in autoplay decks write
> the value, and `spin:` takes precedence over autoplay. With
> `carousel-stack autoplay:5s timer:true controls:pause`, an authored descendant can draw a bar with
> `scale: var(--kui-autoplay-progress, 0) 1` and `transform-origin:left`.
>
> Authored spatial-deck `jump:` controls now receive `data-kui-step-state` (`before`, `active`,
> `after`), `--kui-offset`, and `--kui-step-distance`: their signed circular distance from the live
> position in places, including fractional drag/spin drift. These are written directly on each
> control, including controls outside the host. Controls follow their flat click order, repeating
> every slide count; wrappers do not affect numbering. Use one control per slide in each group.
> Between step changes, frames update only cached distances, without queries or attribute stamps.
> A scaling window can read
> `scale: max(.1, calc(1 - abs(var(--kui-step-distance, 0)) * .3))` and
> `translate: calc(var(--kui-step-distance, 0) * 44px) 0`. The active mark follows the rounded live
> step. New controls are picked up on the next render. Both marks and styles restore on teardown.
> Generated dots and thumbnails publish the same state and distance variables and mark the active
> button with `aria-current="true"`. Existing host `--kui-step-position`, `--kui-step`,
> `--kui-item-count` and slide `--kui-offset` are unchanged.
>
> Grabbing, the arrow keys and your `next:`/`prev:`/`jump:` controls all still work: they take over
> immediately, their travel plays out, and the motion resumes from wherever the deck was left — it
> never snaps back to where the spin would have been. The motion also pauses while the pointer is
> over the deck, while it has keyboard focus, while it is scrolled out of view, and while the tab is
> hidden. **Under `prefers-reduced-motion` it does not start at all**; a visitor can still start it
> from your pause control.
>
> `hover:` — `pause` (default) holds the deck still while the pointer rests on it; `none` keeps it
> moving. Only the hover pause goes: keyboard focus, `pause:` and reduced motion still stop it.
>
> `pause:` names that control. It toggles the motion and carries `aria-pressed` (true while paused).
> An empty button with an accessible name gets the shared pause/play icon, removed on teardown.
> The contents of a non-empty button are left alone. Supply a button or opt into generated controls
> when content starts by itself and lasts more than five seconds (WCAG 2.2.2). Hover and focus only
> cover some visitors.

> **Change the effect on a live deck: it glides.** Rewrite `data-kui` on a running carousel and the
> cards fly from where they are to their new places, with no jump on the first frame. That includes
> moving into and out of `carousel-loop`. A card caught mid-glide or mid-step starts from where it
> is now. Changing the attribute needs a running animator with `observe: true`
> (`kuinetic({ observe: true }).start()`); without it nothing watches the attribute.
>
> ```html
> <div id="deck" data-kui="carousel-3d pause:#pause" aria-label="Work"> … </div>
> <button id="pause" type="button">Pause</button>
> <button type="button" data-effect="carousel-loop pause:#pause">Row</button>
> <button type="button" data-effect="carousel-3d pause:#pause">Ring</button>
> <script>
>   document.querySelectorAll('[data-effect]').forEach((button) =>
>     button.addEventListener('click', () => {
>       document.getElementById('deck').setAttribute('data-kui', button.dataset.effect)
>     }))
> </script>
> ```
>
> A paused deck stays paused when `data-kui` is rewritten on the same element, as long as the new
> value still supplies a pause control, authored or generated. Without one, the new deck
> starts running. **Slideshows do not carry a pause over.** `carousel-fade`, `carousel-slide` and
> `video-hero-slideshow` keep their own pause state, so a rewritten `data-kui` starts them playing
> again, paused only if the visitor has reduced motion.

> **Open the cards in the lightbox: `lightbox:true`.** A click on a card opens the shared lightbox
> gallery at that card, with every card of the deck in it — prev/next buttons, the arrow, Home and
> End keys, and a sideways swipe on a touch screen all move through them. No wrapper, no second
> attribute:
>
> ```html
> <div data-kui="carousel-3d lightbox:true" aria-label="Work">
>   <a href="full/cabin.jpg"><img src="thumbs/cabin.jpg" alt="Cabin"></a>
>   <figure><img src="studio.jpg" alt="Studio"><figcaption>The studio</figcaption></figure>
>   <a href="clips/launch.mp4"><img src="launch-poster.jpg" alt="Launch film"></a>
> </div>
> ```
>
> Each card is read the way `lightbox media:mixed` reads a row: a card linking to a video (YouTube,
> Vimeo, or an `.mp4`/`.webm`/`.ogg` file) plays it; a card linking around its picture shows the
> link's target, so the link should be the full-size image; a card with a bare picture shows that
> picture. The caption is the card's `figcaption`, else the picture's `alt`. A card with neither a
> picture nor a video is skipped.
>
> A drag still only turns the deck — the click that ends a drag never opens anything. A card turned
> away from the viewer is not clickable. Buttons, inputs and other controls inside a card keep their
> own click, and a modified click (Cmd/Ctrl/Shift, middle button) still follows the card's link. On
> the keyboard, the arrows bring a card forward and Enter or Space on the deck opens it; a card that
> is itself a link opens with Enter when tabbed to.
>
> With `autoplay:` or `spin:`, the deck pauses while its viewer is open and resumes from the same
> card when it closes; paging inside the viewer does not move the deck. The `pause:` control's
> state is kept.
>
> Every carousel takes it: `carousel-3d`, `-high`, `-low`, `-inside`, `carousel-orbit`,
> `carousel-stack` and the `carousel` step deck (section O). The gallery lives in the showcase
> module (section T), which the default build includes; if a page loads a build without it, the deck
> warns once that the cards will not open, and they stay ordinary links.

> **`carousel-orbit` is the same ring laid flat on the screen** — cards evenly spaced on a circle,
> like a clock face, around whatever sits in the middle, the whole circle turning.
>
> ```html
> <div data-kui="carousel-orbit spin:60s target:.card radius:320px" aria-label="Services">
>   <h2>CAROUSEL</h2>
>   <figure class="card"> … </figure>
>   <figure class="card"> … </figure>
>   <!-- …as many as you like -->
> </div>
> ```
>
> It is `carousel-3d`'s own primitive with `plane:screen`, so everything above applies: drag, keys,
> controls, `spin:`, `autoplay:`, `arc:`, `radius:`, `gap:`. Use `target:` to name the cards, and
> anything it does not name — the word in the middle — stays centred and off the ring. The live card
> sits at twelve o'clock and the rest follow clockwise in document order.
>
> `carousel-3d plane:screen copies:2` repeats the direct images on a full screen-plane ring.
> `copies:` counts total sets, including the originals (default `1`). Copies are decorative and
> inert. Only the originals get jump controls or gallery entries, and the keyboard opens the
> corresponding original when a copy is frontmost.
>
> `facing:` means the same thing it does in 3D: `camera` (the default here) keeps every card
> upright, `radial` turns each one with the ring, top edge outward like a watch bezel. Neither needs
> an extra wrapper element.
>
> The container becomes a centred square as wide as the circle plus one card, since cards placed on
> a circle take no layout space of their own. On a screen narrower than that, the radius shrinks to
> fit rather than pushing the page sideways. The container is a size container
> (`container-type: inline-size`), so give it a width if you put it in a flex row. Unset, `radius:`
> is the one where neighbouring cards just touch — usually too tight around a big word, so set it.

> **`carousel-stack` is a deck receding diagonally into depth.** The live card is in front, large
> and sharp; each card behind it steps up and to the side, smaller, softer and fainter. Going
> forward, the front card leaves toward you and fades, and the next one comes forward.
>
> ```html
> <div data-kui="carousel-stack autoplay:4s pause:.stack-pause" aria-label="Case studies">
>   <figure> … </figure>
>   <figure> … </figure>
>   <figure> … </figure>
>   <figure> … </figure>
>   <figure> … </figure>
>   <figure> … </figure>
> </div>
> ```
>
> It shares the ring's deck, so drag, keys, `next:`/`prev:`/`jump:`/`pause:`, `spin:` and
> `autoplay:` all work the same way. Its own parameters are the shape of the diagonal: `shift:`
> (sideways step per card, `48px`; negative goes left), `rise:` (upward step, `36px`; negative goes
> down), `shrink:` (scale lost per card, `0.08`), `blur:` (`2px` per card), `fade:` (opacity lost
> per card, `0.2`) and `depth:` (how many cards show behind the front one, `3`, from 1 to 8). Cards
> past the depth are hidden with `visibility`, so they are not tab stops. The container is padded on
> the diagonal's sides so the cards behind do not overlap what sits around it.
> `pile:flat` defaults `shift:`, `rise:`, `shrink:`, `blur:`, and `fade:` to zero. An explicit
> key still wins, as in `pile:flat rise:6px`. Depth, throw, and resting rotation are unchanged.
>
> With at least `depth + 3` cards, a card going from the front to the back of the deck is never seen
> crossing it. With fewer, it appears at the back as it arrives.
>
> `leave:swipe` throws the front card sideways instead, and a drag either way advances one card. It
> goes by `leave-x:` (`300px`) and `leave-rotate:` (`15deg`) and fades as it goes, by `leave-fade:`
> (opacity lost over the throw, `1`). `leave-fade:0` keeps the card opaque until the step's `duration`
> ends, when it disappears at once. `rest-rotate:` gives the cards loose resting angles.
> `travel:` sets pointer pixels per card and defaults to `220`, independently of the throw.
> With `leave:swipe travel:auto`, it uses the magnitude of `leave-x:` (default `300px`).
> Other modes, non-pixel values, and magnitudes below `1px` warn and fall back to `220`.

> `carousel-stack shape:fan target:img controls:auto` keeps the active card upright and splays
> overlapping neighbours around a low pivot. Direct images need no layout CSS. Add `copies:2`
> for two visual sets of direct images. Copies are inert, and dots and keyboard lightbox opening
> refer to the originals. The diagonal and swipe settings apply only to the default stack.

> **`carousel-loop` is a horizontal flex row with mixed-width slides.** Author slide widths and
> the host's `gap` in CSS; direct children are the slides unless `target:` selects direct children.
> The host clips horizontal overflow, keeps vertical touch scrolling, and centres the live slide.
> Let an enclosing grid or flex item shrink with `min-inline-size: 0` if its intrinsic width overflows.
> It shares the deck's keyboard, optional controls and automatic-motion parameters, but has no
> `travel:` parameter: dragging follows measured slide spacing and releases to the nearest place.
> A loop needs one cycle at least as wide as the viewport plus its
> widest slide and largest centre-to-centre step (room to recycle between animated steps).
> Otherwise it becomes a static, locally scrollable strip with native touch scrolling;
> resize rechecks coverage. Direct images can opt into inert copies with `copies:auto` and coast with `release:free`.
> `copies:auto` works only when every slide is a direct `<img>`; with any other slide it warns and
> keeps the original strip.
> In that static fallback, deck arrow keys are consumed without visible motion, and spin/autoplay
> still tick invisibly. While looping, keyboard-visible focus centres its slide without moving on
> mouse focus. Measured relayouts and jumps beyond the recycling room land without a transition.
> `spin:` advances places at a constant rate, so wider intervals travel faster in pixels.
>
> ```html
> <div data-kui="carousel-loop" aria-label="Artwork" style="gap:20px">
>   <a href="/one" style="width:180px">One</a>
>   <a href="/two" style="width:260px">Two</a>
>   <a href="/three" style="width:200px">Three</a>
>   <a href="/four" style="width:240px">Four</a>
> </div>
> ```
>
> For authored child motion, `calc(var(--kui-offset) - var(--kui-ring-drift))` is the signed
> number of places from the live slide; multiply it by a length, angle or opacity slope in CSS.
> Give child transforms and opacity the row's timing so keys, autoplay and release move together:
>
> ```css
> .motion-row.item-offset img, .motion-row.parallax img {
>   transition-property: transform, opacity;
>   transition-duration: var(--kui-spatial-row-duration, 620ms);
>   transition-timing-function: var(--kui-spatial-row-ease, ease);
>   transition-delay: var(--kui-spatial-row-delay, 0ms);
> }
> .motion-row:is([data-kui-ring-dragging='true'], [data-kui-ring-spinning='true'], [data-kui-ring-wrap='true']) img {
>   transition: none;
> }
> @media (prefers-reduced-motion: reduce) {
>   .motion-row.item-offset img, .motion-row.parallax img { transition-duration: .01ms; }
> }
> ```
>
> The lab parallax recipe overscans by 60px per edge and moves 24px per place, covering 2.5 places.
> Its signed offset flips at the circular seam; wider viewports with few slides may expose an image
> edge. The recipe is sized for the 560px lab viewport; increase overscan or reduce travel for others.
>
> **`yaw:`** is the angle that turns every card about its vertical axis in `carousel-loop shape:line`
> (default `-25deg`). Use `carousel-loop shape:line yaw:0deg` to keep the cards facing forward
> along the depth line. The setting applies only to the line layout.

> **The one thing that will silently break it: a flattening property on the ring itself.**
>
> `transform-style: preserve-3d` — which is what makes the ring three-dimensional at all — collapses
> to flat 2D when **the ring's own element** has `overflow` other than `visible` (in Chrome that
> includes `clip`), `opacity` below 1, a `filter`, `backdrop-filter`, `clip-path`, `mask-image`,
> `mix-blend-mode`, or `isolation: isolate`. The cards then paint in DOM order as overlapping cards
> with no depth, and nothing errors. This is a browser rule, not a library one, and the ring's
> element is yours — so the library warns instead, naming the property. Move it to a wrapper.
>
> Ancestors are safe. The ring establishes its own 3D space, so a ring inside a modal, a drawer, a
> faded or blurred section, or a band with `overflow: clip` (the way to let a ring bleed off the
> page, above) still renders in 3D.
>
> Two related gotchas. A 3D effect *nested inside* a slide (`card-flip-y` on a card in
> the ring) joins the ring's own 3D space rather than getting one of its own, which is rarely what
> you want. And `target:` may name elements that are not the container's direct children, but the
> grid cell that stacks the slides only reaches direct children — a deeper `target:` needs your page
> to stack them itself.
>
> Under `prefers-reduced-motion` the travel between slides is shortened by the policy layer and
> everything else keeps working: the arrows still step, the drag still follows, the right slide is
> still marked. Reduced motion is a request for less movement, never for less function.

---

## O. Forms & inputs — 13 names

Primitives 1, 10, 15.

`label-float` · `input-underline-grow` · `focus-ring-grow` · `validate-shake` ·
`validate-check` · `strength-meter` · `toggle-morph` · `checkbox-draw` · `radio-fill` ·
`range-fill` · `submit-to-spinner-to-check` · `step-progress` · `carousel`

> `focus-ring-grow` grows on focus and reverses on blur. In forced colors, the focused control or
> its wrapper gets a system-color outline.

> **`carousel`** is the same primitive as `step-progress` under the name you would actually type on
> a deck of slides — an index that wraps reads as a progress bar when its steps are segments and as
> a carousel when they are slides, and mostly only the stylesheet separates those.
>
> One thing does differ, because it has to: this name defaults to `scope:self`, so `target:`
> resolves *inside* the deck rather than page-wide — two carousels on one page would otherwise mark
> both decks' slides. Controls (`next:`, `prev:`, `jump:`, `pause:`) never take `scope:`: each looks
> inside the deck first and uses the page only when nothing inside matches. An inside match always
> wins, so two decks with their own arrows drive only themselves, and arrows in a section header
> outside the deck need no `scope:page`. `step-progress` still defaults to `scope:page` for
> `target:`.
>
> Bare images can be slides, including inside a track selected with `target:`. Native image
> dragging is suppressed while the deck is active and the original attributes are restored on
> teardown.
>
> `controls:none` (the default) generates nothing. Use `dots`, `arrows`, `auto` (both), `thumbs`,
> or `pause`. The controls are placed inside the deck and include Pause with `autoplay:` unless
> `pause:` supplies it. Authored `next:`, `prev:`, and `jump:` selectors take precedence.
>
> ```html
> <div data-kui="carousel controls:auto" aria-label="Featured work">
>   <img src="one.jpg" alt="…">
>   <img src="two.jpg" alt="…">
> </div>
> ```
>
> To use your own controls, name them with selectors:
>
> ```html
> <div data-kui="carousel target:'.slide, .dot' next:.arrow-next prev:.arrow-prev jump:.dot">
>   <button class="arrow-prev" aria-label="Previous">←</button>
>   <div class="track">
>     <article class="slide">…</article>
>     …
>   </div>
>   <button class="arrow-next" aria-label="Next">→</button>
>   <nav><button class="dot"></button>…</nav>
> </div>
> ```
>
> - `next:` / `prev:` — elements whose click steps the index. Both **wrap**, so the deck is endless
>   in both directions: forward from the last slide lands on the first, back from the first lands
>   on the last.
> - `jump:` — elements that select a slide outright. Not "jump to the first" or "jump to the last":
>   it names a *set* of controls, and each one goes to **its own position** among them in document
>   order. The third dot selects the third slide. So dots written in the same order as the slides
>   need no numbering by hand, and adding a slide cannot desynchronise the pair.
>
> **`steps:` is optional here, and usually wrong to write.** The step count is not a choice; it is
> a fact about how many slides exist, and stating it twice means a sixth slide that silently never
> gets reached. Left off, the library counts the elements `target:` matched — per parent, taking
> the largest group, so a five-slide deck with five dots counts five and not ten — and re-counts on
> every step, so a slide added later is picked up without touching the attribute. Write `steps:`
> only to override that.
>
> All three are selectors resolved exactly like `target:`, including the quoting rule for one
> containing a space or comma. Naming any of them **replaces** the click-the-container behaviour
> rather than adding to it — a deck whose whole frame advances on click makes its own text
> unselectable, and the arrows are already the affordance.
>
> **`peek:`, `rest:` and `main:` — how crowded the deck is, from the attribute.** `peek:` is how
> far each place on the ring moves a slide (a percentage of the slide's own width, default `56%`),
> `rest:` is the scale of every slide that is not live (default `0.78`), and `main:` is the scale
> of the one that is (default `1`). They reach the stylesheet as `--kui-peek`, `--kui-rest` and
> `--kui-main`:
>
> ```html
> <div data-kui="carousel target:'.slide, .dot' next:.next prev:.prev jump:.dot peek:34% rest:0.9 main:0.82">
> ```
>
> ```css
> .slide { translate: calc(var(--kui-offset, 0) * var(--kui-peek, 56%)) 0; scale: var(--kui-rest, 0.78); }
> .slide[data-kui-step-state='active'] { scale: var(--kui-main, 1); }
> ```
>
> Lower `peek:` to crowd the deck, raise it to let the neighbours breathe. Per §7 the defaults are
> the `var()` fallbacks and are never written inline, so a deck naming none of them carries no
> inline style at all.
>
> **Reach for `main:` when `peek:` stops working.** The other two are measured *against* the live
> slide — one is a percentage of its width, the other a fraction of its scale — so when the live
> slide is as wide as the frame that clips it, no `peek:` can rescue the deck: the neighbours are
> already outside the clip, hidden *behind* the live slide rather than short of it. Shrinking the
> live one is the only move left, and on a phone, where a slide is most of the screen, it is the
> usual one.
>
> It is a scale and not a width on purpose. Every authored parameter lands on the element as an
> inline custom property, which a media query cannot override — and a width is exactly what a
> phone and a desktop need to disagree about. A multiplier means the same thing at both, so the
> page keeps owning the box (`width`, breakpoints and all) and the attribute owns the proportions
> inside it.
>
> Two rules for using it. **Keep it above `0`.** A negative scale is rejected, but `main:0` is
> accepted and paints nothing while the live slide stays visible to hit-testing and to the
> keyboard — the same invisible-but-clickable state the inactive slides use `visibility: hidden`
> to avoid. And **give your stylesheet the same number as the `var()` fallback.** The fallback is
> what paints before the library activates; if a deck transitions `scale`, a fallback that
> disagrees with the attribute makes the deck resize itself the moment it comes into view.
>
> Note what these are *not*: an `axis:` would only pick between two transforms the page already
> writes, which is why there is none. These are values the library publishes and `calc()`
> consumes — the same contract every other `cssProperty` parameter has.

> **`--kui-offset` — the one that makes it loop instead of rewind.** Every step element also
> carries its own signed place on the ring: `0` is live, `-1` is the slide behind it, `+1` the one
> ahead, and it *wraps* — at slide 1 of five, the last slide reads `-1`. Each slide places itself
> from that number, so there is no strip to run back across:
>
> ```css
> .slide { translate: calc(var(--kui-offset, 0) * 56%) 0; }
> ```
>
> Stepping off the end is then the same one-place move as any other step. Nothing is cloned and
> nothing is reordered. Drive the track off the container's `--kui-step` instead (below) and the
> wrap runs backwards across every slide in between, which reads as a jump to the beginning — the
> right choice for a filmstrip, the wrong one for a loop.
>
> **`--kui-step`.** Alongside `data-kui-step`, the element carries the live index as a *number*, so
> moving a strip is one rule instead of one per slide:
>
> ```css
> .track { transform: translateX(calc(var(--kui-step, 0) * -100%)); transition: transform 500ms; }
> ```
>
> Swap `translateX` for `translateY` and the same index drives a vertical deck. That is why there
> is no `axis:` parameter: the primitive owns the index, the page owns the direction, and a knob
> that only chose between two transforms would not be doing anything the stylesheet was not.
>
> **Let it step on its own: `autoplay:`.** Off by default — without it the deck moves only on its
> controls, a click, or a swipe. `autoplay:4s` rests on each slide for four seconds and steps to the
> next (negative steps backwards; floored at 2s):
>
> ```html
> <div data-kui="carousel autoplay:4s pause:.play-pause next:.next prev:.prev" aria-label="Quotes">
>   <blockquote> … </blockquote>
>   <blockquote> … </blockquote>
>   <button class="prev" type="button">Previous</button>
>   <button class="next" type="button">Next</button>
>   <button class="play-pause" type="button">Pause</button>
> </div>
> ```
>
> It is the spatial carousels' autoplay (section above), with the same rules: it pauses while the
> pointer is over the deck, while it has keyboard focus, while it is scrolled out of view and while
> the tab is hidden; under `prefers-reduced-motion` it does not start until the visitor presses
> your pause control; a press on the arrows or dots, a click or a swipe takes over and the timer
> resumes once the move has played out. `pause:` names your play/pause button, which carries
> `aria-pressed` (true while paused) — add one, since moving content that lasts more than five
> seconds needs a way to stop it (WCAG 2.2.2). Like the arrows, naming `pause:` retires the
> click-the-container form, so pressing it never also advances the deck.
>
> `lightbox:true` works here too (see the spatial carousel above): a click on a slide opens every
> slide in the lightbox gallery instead of advancing the deck, so name `next:`/`prev:`/`jump:`
> controls or wrap it in a swipe to move it.
>
> **Boundary, unchanged.** This is an index, not a carousel *component* — no ARIA, no roving focus,
> no swipe of its own. Section H states the same line for `accordion-height`, and a second name does
> not move it. For touch, add `swipe-x` (or `swipe-y` for a vertical deck) from
> the gestures group — on the deck itself (`data-kui="swipe-y, carousel"`) or on its wrapper: the
> deck steps itself on the swipe — left or
> up for next, right or down for previous — with no page script. For a carousel that
> owns controls and accessibility behavior, use the showcase names in section T.

> **`step-progress`** is the click-driven half of the step pair — it advances its own index on
> click and wraps, where `scrollytelling-step` in section C takes its index from scroll position.
> Both publish `data-kui-step` and both mark their step elements with `data-kui-step-state`, so the
> shipped styling serves either one:
>
> ```html
> <div data-kui="step-progress steps:4">
>   <span></span><span></span><span></span><span></span>
> </div>
> ```
>
> `target:` defaults to this element's own children here, because a stepper's segments normally
> *are* its children. Name a selector when they are not — see section C for the full parameter,
> including how to quote a selector containing spaces or commas.
>
> The library paints steps up to and including the live one with `--accent` and the rest with
> `--dim`, which reads as a progress bar. For a position indicator — one lit segment — override
> `[data-kui-step-state='before']` back to the off state in your own CSS.

---

## P. Motion paths — 5 names

Primitive 33. All `css`, with optional JavaScript setup for fitting and drawing the guide.

`motion-path` · `path-arc` · `path-wave` · `path-loop` · `path-swoop`

`viewbox:'0 0 300 300'` uniformly fits path coordinates into the parent, reserving
the traveller's size and subtracting its layout offset. It observes parent/traveller size changes;
CSS still drives progress. Omit `viewbox:` to keep the original fixed-pixel path.
Put a shrinking scale tween on a child of the traveller, since scaling the traveller also scales
its offset-path displacement. `anchor:center` places the frame's centre on the path;
`rotate:auto` separately turns it along the tangent. Add `guide:true` to draw a dashed SVG
guide along the route, including any `viewbox:` fit. The guide is off by default.

> **What this closes.** `orbit` and `float` are fixed shapes — a full turn, a bob. These follow an
> arbitrary curve, which is the one thing the catalog previously could not express at all and the
> reason GSAP's MotionPathPlugin had no counterpart here. It is native CSS end to end: `offset-path`
> holds the curve and a keyframe animates `offset-distance` along it, so the motion composites off
> the main thread. JavaScript is only needed for the optional fit and guide.
>
> **Bring your own curve.** Every name takes `path:`, as SVG path data. Quote it — it is full of
> spaces and commas, and the same rule applies as to a selector in `target:`:
>
> ```html
> <div data-kui="motion-path path:'M 0 0 C 60 -80 180 -80 240 0' 1400ms"></div>
> ```
>
> Coordinates are px, measured from the element's **own top-left corner**, so `M 0 0` is exactly
> where the element already sits and the rest of the path is a set of offsets from there. That
> holds in a flex row, a grid cell, or the middle of a paragraph — nothing has to know about the
> containing block. `path-swoop` is written the other way round for the same reason: it starts
> displaced and *ends* at `0 0`, so it flies in and lands precisely on its resting position.
>
> **Facing the direction of travel** is `rotate:auto` — GSAP calls it autoRotate — and is **off by
> default**, unlike the CSS property underneath. Tipping a card or a headline as it moves is almost
> never wanted; an arrow or a paper plane is the case that is, and it asks. `rotate:reverse` follows
> the tangent backwards, and any angle (`rotate:45deg`) pins a fixed rotation instead. Pair
> `rotate:auto` with `anchor:center`, because the anchor is also the pivot the rotation turns about
> and an arrow spinning on its corner looks broken.
>
> **Which point rides the path** is `anchor:`, defaulting to the element's top-left corner (that is
> what makes the coordinates read as offsets). `anchor:center`, `anchor:"top right"` and the other
> CSS position keywords are available; quote anything with a space in it.
>
> **A stretch of the path** rather than all of it: `from:` and `to:` are percentages of the curve's
> length, defaulting to `0%` and `100%`. `from:100% to:0%` runs the same curve backwards without
> rewriting the data by hand, and `from:20% to:80%` lets several elements each travel a different
> stretch of one shared route.
>
> **Distance waypoints.** Use two to eight percentages in a quoted list to replace `from:` and
> `to:`. The values are evenly spaced in time. Repeat one to hold at that point or decrease
> it to retrace part of the curve. An invalid list falls back to `from:` and `to:`. Relative to the authored path, `rotate:auto` follows its
> tangent even during a retrace. Use the same `target:`, `cascade:` and `at:` options as a tween
> to stagger travellers and time independent motion or appearance tracks.
>
> ```html
> <div data-kui="motion-path path:'M 0 0 Q 80 -75 160 0' distance:'0%,60%,60%,30%,100%' target:.card cascade:160ms 4s ease:linear">
>   <div class="card" data-kui="tween opacity:'0,1,1,0' 4s"></div>
> </div>
> ```
>
> **Scroll-driven** works too — `timeline:scroll` or `timeline:view` scrubs the travel against
> scroll position rather than a clock, which is the plane-crossing-the-page effect people otherwise
> build a ScrollTrigger rig for.
>
> **Where it is unsupported** (no `offset-path`), nothing breaks and nothing hides: the animation
> still runs and completes, and the element stays exactly where layout put it. The library warns in
> development so that stillness is not unexplained.

---

## Q. Discrete open/close — 6 names

Six primitives, `js` renderer, CSS-driven — the same shape as section I's hover family: a
near-no-op primitive that mirrors authored timing, the actual motion is a stylesheet transition
rather than a compiled `animation-*` track.

`fade-open` · `pop-open` · `scale-open` · `drop-open` · `slide-open-up` · `slide-open-down`

> **What this closes.** Every other entrance in this catalog needs the element already laid out and
> hidden-but-present for `on:enter`'s IntersectionObserver to ever measure it. An element that is
> actually `display: none`, a closed `<dialog>`, or a non-open `popover` never intersects, so it can
> never enter that way. `@starting-style` plus `transition-behavior: allow-discrete` animates the
> transition from the moment the browser first resolves the element's style — no observer involved —
> which is the only way to animate something genuinely entering or leaving the DOM.
>
> ```html
> <button popovertarget="menu">Menu</button>
> <div id="menu" popover data-kui="pop-open 240ms">…</div>
>
> <div class="panel" data-kui="drop-open" data-open>…</div>
> ```
>
> Works with a native `popover`, a native `<dialog>` (shown via `.showModal()`), or a plain element
> toggled by the author's own `[data-open]` attribute — the library reacts to whichever one the
> author is already using and owns none of them, the same "supplies the motion, not the component"
> boundary the navigation and layout modules state for themselves.
>
> **`on:` cannot defer these.** There is no `transition-play-state` to hold a `@starting-style`
> transition paused behind an activation, so every name here is `supportedActivations: ['manual']`.
> Writing `on:enter`/`on:click` warns by name instead of silently doing nothing; the transition
> still fires on its own the moment the element's open/closed state changes.
>
> **Unsupported browsers see the rest state, not a broken one.** No `@supports` guard exists or is
> needed: a browser that cannot parse `@starting-style` shows the element already open, with no
> entrance animation; one that cannot parse `transition-behavior` flips `display` instantly instead
> of easing it. Nothing is stranded, nothing is invisible, nothing sits in the wrong place.

---

## R. Static transforms — 1 name

Primitive 34. `js`, and the smallest JS-rendered primitive in the catalog: one property, written
once, on activation.

`rotate-static`

> **What this is not.** Section A's `rotate-in`/`rotate-out`/`roll-in`/`swing-in` are *entrances* —
> they animate from an authored angle down to `0deg` and the motion is the whole point.
> `rotate-static` never animates: it sets a fixed tilt and leaves it there, the way you would reach
> for `angle:180deg` on `rotate-in` if you wanted the element to *arrive* rotated but instead want
> it to simply *be* rotated, indefinitely, with nothing to watch. Reach for section A when you want
> motion into a resting angle; reach for this when the angle **is** the resting state.
>
> ```html
> <span data-kui="rotate-static angle:-4deg">on sale</span>
> ```
>
> `angle:` is the one parameter, and it is deliberately the same `type: 'angle'` grammar
> `rotate-in`'s own `angle:` uses — `45`, `45d`, `45deg`, and the `rad`/`grad`/`turn` units all mean
> what they mean there. **There is no default angle**: unlike `rotate-in`'s `-8deg` or `orbit`'s
> `360deg`, the bare name has no canonical look of its own to default to, so a `rotate-static` with
> no `angle:` writes nothing at all rather than picking an arbitrary one. That is a genuine no-op,
> which matters more than it sounds: writing a default `0deg` would flatten a rotation you had
> already set yourself in CSS, so the bare name would silently undo your own stylesheet. An
> explicit `angle:0deg` is a different instruction and is still honoured — that one really does
> mean "flatten this". An angle it cannot parse (`angle:banana`) warns and leaves the element
> alone, for the same reason.
>
> **Works on anything** — text, a number, an image, an icon, a whole card — because it makes no
> assumption about content at all. Where `background-media` is a full-bleed backdrop plus DOM
> surgery, this is the smallest version of the same "persistent state, not an animation" idea: one
> property write and nothing else. Composes with anything that does not also claim the `rotate`
> channel:
> `rotate-static angle:6deg, fade-up` tilts and fades in together, and `rotate-static angle:-8deg,
> split-chars` tilts the whole heading while its own characters animate independently.
>
> **No timing tokens**, refused by name the same way `background-media` refuses all three: there is
> no later moment for a `delay` to push a single synchronous write to, no span for a `duration` to
> stretch it across, and no curve for an `ease` to bend it along. `rotate-static angle:45deg 400ms`
> warns rather than silently discarding the `400ms`.
>
> Writes the CSS **individual** `rotate` property, never `transform` — the same convention every
> other rotation in this catalog follows (`entrance.css`, `ambient.css`'s `orbit`), and the reason a
> static tilt never collides with an unrelated `translate`/`scale` effect on the same element.

---

## S. Materials — 1 name

Primitive 37. `js`, and like section R it never animates: a *material* is what an element is made
of, not something it does.

`glass`

> **The whole family in one attribute.** Glassmorphism is four separate things stacked on one box —
> a blurred backdrop, a translucent tint, a light rim, a sheen — and only the first two are new.
> The other two already had names, so this section adds one effect and two sets of parameters
> rather than four effects:
>
> ```html
> <div data-kui="glass, beam-border softness:0.8 arc:140deg, shine-sweep angle:135deg width:0.4, press-depth">
>   Frosted panel with a travelling rim light, a sheen on hover, and a press response.
> </div>
> ```
>
> Four effects, four different physical surfaces — the host box, its `::before`, its `::after`, and
> its `:active` state — so the channels are disjoint and all four run. `glass` claims
> nothing but `background` and `backdrop`, deliberately: claiming `border` would have made the rim
> light impossible and claiming `shadow` would have refused the press.
>
> **Params:** `blur:` (backdrop blur radius, default `16px`), `saturate:` (default `1.6` — the blur
> averages the backdrop toward grey and this puts the colour back), `opacity:` (how opaque the tint
> is, `0.12` by default; `0.8` and `80%` are the same request), `tint:` (the glass colour — white on
> a dark page, near-black on a light one), `rim:` (hairline colour, which also colours the sheen),
> `rim-width:` (default `1px`), `sheen:` (strength of the top-weighted highlight, default `0.16`,
> `0` to remove it), `radius:` (default `16px`; `radius:999px` is the pill).
>
> **It imposes no markup.** `<div data-kui="glass">` works on any box — no wrapper, no
> pseudo-element, no structural CSS in your page. Every rule lands on the element itself, which is
> also what leaves `::before` and `::after` free for the two effects above.
>
> **What it costs, and where that bites.** `backdrop-filter` is not compositor-cheap. The browser
> snapshots everything painted behind the element, blurs it, and composites the result — extra
> render passes whose cost scales with the panel's **area**, and which are paid again whenever
> anything *behind* the panel changes, even though the panel itself is static. A fixed glass header
> over a scrolling page re-blurs every frame. Two overlapping glass surfaces multiply it, because
> each one's backdrop contains the other. Keep the blurred area small, do not stack glass on glass,
> and remember `blur:0px` turns the pass off entirely while leaving the tint, rim and sheen — a
> legible non-glass surface you can fall back to behind your own media query.
>
> **Where it degrades.** A browser with no `backdrop-filter` shows the tint and the rim with no
> blur: a flat translucent panel, which is a resting state rather than a broken one, so there is no
> `@supports` guard. Under Windows High Contrast (`forced-colors: active`) the blur and the sheen
> are dropped outright — `backdrop-filter` is not a colour property, so the UA would not have
> overridden it, and a blur is exactly wrong in a mode that exists for legibility.
>
> **It needs something behind it to blur.** The effect is invisible on an element sitting on a flat
> page background, and clipped if an ancestor carries its own `filter` or `backdrop-filter`. That is
> the property's own rule, not this library's.
>
> **`glass-refract`** — warping the content behind at the panel's edges — is not planned and is not
> a gap. It needs an SVG `feDisplacementMap` over live DOM, which no engine composites predictably,
> or a WebGL renderer, which is out of scope for this library (see the note at the top).

---

## T. Showcase — 14 names

Presentation widgets from `src/showcase/` and companion controls. Unlike motion-only effects,
these manage UI behaviour such as dialogs, an ARIA carousel, and popovers. They ship inside
`kuinetic.js`. See [design.md §14](?doc=design#14-scope) for the scope boundary.

`device-frame` · `lightbox` · `video-lightbox` · `youtube` · `compare` · `hotspots` ·
`carousel-fade` · `carousel-slide` · `carousel-warp` · `video-hero-slideshow` · `scroll-story`
· `slow-mo` · `pause-scope` · `switcher`

> `youtube id:… title:'…'` generates an inline poster and play button, loads the player on click, and removes it on teardown.

> **A device chrome, drawn in CSS around whatever media you already have.** Wraps one image or
> video in a browser bezel, a phone notch, a tablet frame, or a laptop lid — no cropping, no
> structural markup beyond the one wrapper, nothing else built.
>
> ```html
> <div data-kui="device-frame kind:phone color:#2a2a2a">
>   <img src="app.png" alt="App home screen">
> </div>
> ```
>
> **Params:** `kind:` (`browser` default, or `phone`/`tablet`/`laptop`), `color:` (bezel colour,
> default `#111`), `radius:` (the frame's outer corner radius; each kind has its own CSS default),
> `screen-radius:` (the screen's corners, one value for all four). Left unset, the screen is
> rounded to match the frame — the radius less the bezel on each side — and never less than the
> frame's radius up to 8px, so every kind shows a rounded screen; `radius:0px` squares both.
>
> **All the chrome is CSS.** The one thing JavaScript does is stamp `data-kui-device="<kind>"`,
> because a stylesheet cannot branch on a custom property's *value* — every visible pixel of the
> bezel, the browser tab-bar dots, and the phone notch is drawn from that attribute alone.
>
> **No timing tokens**, refused by name: it writes its attribute once, synchronously, on
> activation, so `device-frame 400ms` warns rather than silently doing nothing.
>
> **No-JS:** the wrapped media renders bare and unframed. Nothing is ever hidden.

> **Modal media viewers.** `lightbox` opens linked gallery images in a labelled dialog with
> captions and arrow-key navigation. `video-lightbox` opens YouTube, Vimeo, or a direct video file
> from a real link. Every trigger under one `data-kui` is one gallery: prev/next buttons and the
> arrow/Home/End keys move through it without closing the viewer, and on a touch screen so does a
> sideways swipe (left for next, right for previous; vertical swipes still scroll). `media:mixed`
> puts images and videos in the same gallery — a link to a playable video is a video, anything
> else holding an image is an image. A native video pauses when you leave it and resumes when you come back; an
> embed stops when you leave it. Modified clicks keep the link's normal browser behavior. Every
> item fits the screen with its caption and counter in view, keeping its aspect ratio; only a
> picture more than 2.5 times as tall as it is wide is shown full-width and scrolled.
>
> ```html
> <div data-kui="lightbox">
>   <a href="full.jpg"><img src="thumb.jpg" alt="Dashboard overview"></a>
> </div>
> <a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ" data-kui="video-lightbox">
>   Watch the walkthrough
> </a>
> <!-- One gallery: image, video, image. target: names the items when the row holds other links. -->
> <div data-kui="lightbox media:mixed target:.item">
>   <a class="item" href="full.jpg"><img src="thumb.jpg" alt="Dashboard"></a>
>   <a class="item" href="https://youtu.be/dQw4w9WgXcQ"><img src="poster.jpg" alt="Walkthrough"></a>
>   <a class="item" href="demo.mp4"><img src="demo-poster.jpg" alt="Live demo"></a>
> </div>
> ```
>
> **Params:** `media:image|video|mixed` (set by the preset; `mixed` on `lightbox` joins both);
> `target:` selects triggers (default: linked images or bare images for `lightbox`, links for
> `video-lightbox`, both for `media:mixed`); `scope:self|page`, `scale:` (default `0.965`),
> `duration:` (default `280ms`), `ease:`, `loop:false` (hold at the ends), and
> `caption:figcaption|alt|title|none` (default `figcaption`, falling back to `alt`; `none` on
> `video-lightbox`), `arrows:bottom-right|bottom-left|bottom|bottom-apart|top-right|top-left|sides`
> (default `bottom-right`: side by side in the corner, with room kept so the picture never sits
> under them; the sides are physical, left is left even on an RTL page; `sides` is the old
> mid-screen layout), `arrow-gap:` (default `0.5rem`). Place them anywhere with
> `--kui-lightbox-nav-top/-right/-bottom/-left` on `.kui-lightbox-nav`. Video accepts `aspect:wide|tall|square` (YouTube Shorts default to tall).
> A focused native player keeps its own arrow keys for seeking, and keys pressed inside an embed
> stay in the embed; the prev/next buttons still move on. The same goes for touch: a drag along a
> native player scrubs it, and taps on an embed are the embed's — swipe on the space around them.
> While the page is pinch-zoomed, swipes pan the zoomed page instead of changing items.
>
> Add `data-kui-lightbox-skip` to a trigger matched by `target:` or to a wrapper around a group of
> triggers to leave them out of the gallery. With the default selector, put the marker on the link
> for a linked image. Other effects can still target the same elements.
>
> **From a carousel:** `lightbox:true` on any carousel (`carousel-3d*`, `carousel-orbit`,
> `carousel-stack`, `carousel`) opens its cards in this same gallery, read as `media:mixed` with the
> defaults above — no `lightbox` wrapper needed. See section N.
>
> `lightbox` builds nothing inside its host — the viewer opens over the page — so it composes with
> any showcase widget: `data-kui="carousel-fade, lightbox"` makes a slideshow whose pictures open
> full size. Two widgets that both build inside one host (`compare`, `hotspots`, `slow-mo`,
> `scroll-story`, the slideshows) cannot share it.
>
> **No-JS:** linked images and videos open through their original URLs. A bare image stays visible.
> `lightbox-open` is a one-shot image entrance effect, not this dialog widget.

> **Gallery opening:** `data-kui="lightbox open:wipe"` reveals the figure from left to right.
> `data-kui="lightbox open:pop"` scales it in with a small overshoot. Both run only when the
> gallery opens, not when changing items, and are skipped under reduced motion. An explicit
> `open:` takes precedence over `flight:true` and reports a warning if both are set.

> **Thumbnail flight:** `data-kui="lightbox flight:true"` flies fitted images through the dialog's
> top layer and back to their current thumbnails. The larger image gets a bounded 150ms decode wait;
> failed or late decodes, missing/offscreen thumbnails and unsupported crops use the
> ordinary viewer. Cover crops support percentage object positions with uniform scale and a clip.
> Tall images fly to the visible viewport slice; navigation cancels opening motion and close targets the current visible thumbnail.
> Resize, scroll, release and re-entry cancel the decoration. Reduced motion skips it.
> This option belongs to `lightbox`; carousel `lightbox:true` keeps its existing viewer defaults.

> **Interactive before/after media slider (`compare`).** Stacks two media elements (images or videos)
> and overlays an accessible range slider. Dragging or arrowing the slider reveals the "after"
> state via `clip-path` without layout reflows.
>
> ```html
> <figure data-kui="compare">
>   <img src="before.jpg" alt="Before: raw photo">
>   <img src="after.jpg" alt="After: graded">
>   <figcaption>Colour grade</figcaption>
> </figure>
> ```
>
> **Params:** `position:` (`50%` default), `axis:` (`x` default, or `y`), `autoplay:` (`never`
> default, `in-view`, or `always`), `duration:` (`3s`, one edge-to-edge sweep), `reverse:` and
> `loop:` (`true`/`false`, both `false` default).
>
> **Auto-drag:** `data-kui="compare autoplay:in-view loop:true 4s"` sweeps the divider until someone
> presses or focuses the slider; then it stops for good. It pauses off screen and never starts
> under `prefers-reduced-motion`. `autoplay:` and not `on:enter`, because `on:` decides when the
> slider is built, and a control must exist at load.
>
> **Three or more media:** `<figure data-kui="compare">` with N images is one frame split by N−1
> dividers — strip k shows image k. Drag anywhere: the nearest divider jumps to the press and
> follows, stopping at its neighbours (no minimum gap — two dividers may meet and hide the strip
> between; a press then takes the one on its side). Each divider is a keyboard range named
> "Divider k of N−1: A / B" (or "<aria-label>: divider k of N−1"), whose min and max are its
> neighbours. `positions:'20% 45% 80%'` sets the start (quoted, spaces — a comma would start a new
> step); the default is an even split, and `position:` stays the two-media spelling. `autoplay:`
> sweeps one divider at a time — each between its neighbours and home — in order (`reverse:true`:
> last first, heading toward 0%); a single moving wipe reads as "this against that", several at once
> do not.
>
> **Accessible:** Range slider is announced with `aria-valuetext` (e.g. "50% after") and takes its
> accessible name from the figure's `aria-label` or the two media `alt`s.
>
> **Timing tokens:** a positional duration sets the `autoplay:` sweep; delay and ease warn by name
> (the sweep starts on `autoplay:` and eases into each edge on its own curve).
>
> **No-JS:** Both media elements render sequentially in document order with their alts.

> **Image hotspots with native popover notes (`hotspots`).** Pins numbered or dot markers over an image
> using author-supplied `--kui-x` and `--kui-y` percentages, each opening its note via native
> `popover="auto"` and `popovertarget`.
>
> ```html
> <figure data-kui="hotspots">
>   <img src="dashboard.png" alt="Analytics dashboard">
>   <ol>
>     <li style="--kui-x:32%; --kui-y:48%"><strong>Live filters</strong> Update without reload.</li>
>     <li style="--kui-x:71%; --kui-y:20%"><strong>Export</strong> CSV or PNG, one click.</li>
>   </ol>
> </figure>
> ```
>
> **Params:** `target:` (defaults to `:scope > :is(ol, ul) > li`), `marker:` (`number` default, or `dot`).
>
> **Positioning:** Uses CSS anchor positioning (`position-area: top`) where supported, with JS fallback on `toggle` events.
>
> **No timing tokens:** Interactive popovers and markers have no timeline to time.
>
> **No-JS:** The image is followed by the plain numbered or bulleted list of notes, fully readable by crawlers and screen readers.

> **Accessible slide shows.** `carousel-fade` stacks slides and fades between them;
> `carousel-slide` moves a horizontal row. `carousel-warp` jumps to hyperspace: star streaks burst
> from `--kui-warp-origin`, the old slide flies past and the new one rushes in. `transition:`
> takes `fade|slide|warp`, so any slideshow can warp. `video-hero-slideshow` uses the fade layout with
> seven-second autoplay and dots. The existing `video-hero` name remains the single background
> video preset from section G.
>
> ```html
> <section data-kui="carousel-fade autoplay:6s" aria-label="Customer stories">
>   <ul><li>First story</li><li>Second story</li></ul>
> </section>
> ```
>
> **Params:** `target:` selects slides (default direct list items), `next:` / `prev:` /
> `jump:` bind authored controls, `controls:auto|dots|arrows|none` builds controls when none
> are authored, `autoplay:` sets an interval of at least two seconds, `swipe:` toggles touch
> navigation, `mute:` names a button for the active slide's video, and `duration:` / `ease:`
> tune the transition. A pause button is built whenever autoplay runs; autoplay is disabled with
> `controls:none` or authored controls because there would be no pause button. `hover:none` keeps
> it running under a resting pointer; keyboard focus and the pause button still stop it.
> Reduced-motion visitors start paused; a user pause stays in effect until they press Play.
>
> **Warp and composition.** Every slideshow stamps `data-kui-slideshow-leaving` on the slide it
> just left and `data-kui-slideshow-arriving` on the one that arrived (nothing on first render), for
> author CSS in any mode. `--kui-warp-origin` is the vanishing point (default `50% 50%`);
> `--kui-warp-color` is the streak colour (defaults to a `starfield`'s star colour). Reduced motion
> replaces the jump with a 200ms fade, and forced colours drop the streaks. The pause button also
> holds every other clock-driven effect composed on the same host, so
> `data-kui="starfield, carousel-warp autoplay:6s"` stops the stars with the slides; decks with a
> `pause:` control do the same.
>
> ```html
> <section data-kui="starfield, carousel-warp autoplay:6s" aria-label="Field notes">
>   <ul><li>First</li><li>Second</li></ul>
> </section>
> ```
>
> **No-JS:** Slides remain a plain visible list in document order, with no inserted controls.

> **Sticky scrollytelling (`scroll-story`).** Pairs a sticky media column with scrolling text steps.
> As each step reaches the viewport reference line, the active step index synchronises to both the
> step and media groups (`data-kui-step-state="active"`), crossfading media and playing videos with
> authored `autoplay` or `loop`. On narrow screens, the media forms a sticky top band while steps
> scroll beneath.
>
> ```html
> <section data-kui="scroll-story" aria-label="How it works">
>   <div>
>     <img src="1.png" alt="Step 1">
>     <img src="2.png" alt="Step 2">
>   </div>
>   <ol>
>     <li><h3>Connect</h3><p>…</p></li>
>     <li><h3>Configure</h3><p>…</p></li>
>   </ol>
> </section>
> ```
>
> **Params:** `target:` selects media items (default `:scope > :first-child > *`), `sections:` selects text steps (default `:scope > :last-child > *`), `offset-top:` sets the activation line (default `50vh`), `side:` sets the wide-screen media column (`end` default, or `start`).
>
> **Reduced motion:** Crossfade completes in 1ms; video autoplay is disabled.
>
> **No-JS:** Media and step list render in document order, fully readable with nothing hidden.

> **Slow motion (`slow-mo`).** Wrap animated content in
> `<div data-kui="slow-mo rate:0.25">…</div>` to add a native toggle that slows Web Animations
> and CSS animations and transitions in the subtree. `rate:` defaults to `0.25` (range `0.05`–`1`);
> `controls:none` starts slowed without a button. The toggle keeps reverse motion reversed.
> **Limit:** rAF-driven JavaScript effects such as count-up, typewriter, proximity, and springs
> have no `Animation` handle and are not slowed. Without JavaScript, content renders as authored.

> **Subtree pause (`pause-scope`).** The catalog uses `pause-scope` to pause its tiles. Use
> `<section data-kui="pause-scope pause:.btn">` with an authored button whose `aria-pressed` state
> tracks the pause. Set `paused:true` to start paused. The scope covers CSS animations, JavaScript
> animations with a Web Animations handle, managed video playback, and participating schedulers
> including slideshow autoplay.

> **Effect switcher (`switcher`).** Put `switcher stage:#preview` on a group of authored buttons.
> Each button's `value` replaces and replays the stage's `data-kui`, and the selected button gets
> `aria-pressed="true"`. Use `print:#caption` to display the applied attribute, or `attribute:data-layout`
> to set another attribute instead of replaying. Use `reopen:true` to close and reopen a `data-open`
> panel around an effect change.

---

## Totals

| Section | Names |
|---|---|
| A Entrance/exit | 49 |
| B Scroll reveal & parallax | 13 |
| C Scroll mechanics | 12 |
| D Text & typography | 27 |
| E SVG & icons | 18 |
| F Numbers & data viz | 14 |
| G Media & images | 25 |
| H Layout & FLIP | 9 |
| I Hover & pointer | 37 |
| J Ambient backgrounds | 15 |
| K Feedback & status | 17 |
| L Page transitions | 8 |
| M Navigation | 8 |
| N 3D & perspective | 13 |
| O Forms & inputs | 13 |
| P Motion paths | 5 |
| Q Discrete open/close | 6 |
| R Static transforms | 1 |
| S Materials | 1 |
| T Showcase | 14 |
| Gestures & physics | 14 |
| Generic tween | 2 |
| **Total shipped** | **320** |
| Documented but not yet shipped | 0 |

The shipped total counts `magnetic` once, although it appears under both Hover & pointer and
Gestures & physics.

Registry renderer split: **167 `css-keyframes`** · **153 `javascript`** (including setup-only widgets).
That ratio is the whole architecture — over half of the catalog is keyframes plus a
metadata row, and ships with zero runtime JS on browsers with native timelines.

---

## Gestures & physics

Fourteen names over four primitives (`draggable`, `swipeable`, `pressable`, `magnetic`), sitting
outside the lettered A–T sections above. `js`.

Use `data-kui="drag limits:viewport"` to clamp the dragged element to the layout viewport during
dragging and release, with no elastic overhang. If the element is larger than the viewport on an
axis, it can travel between the offsets that align its two edges with the viewport. Use a descendant
selector such as `handle:.titlebar` to start dragging from a specific part of the element.
Viewport-bounded dragging follows the pointer with reduced motion enabled and settles immediately on release.

For uneven elastic edges, `limits:parent` or a box selector measures the container's inner box
against the draggable element; a wider track can travel between its two ends. In this mode,
the `bounds` parameter sets maximum elastic overhang (80px when omitted), while `resistance` keeps its existing
meaning. Releases target the nearest valid offset, including inertia. `return:edge` ignores
release momentum and settles to the nearest valid offset; `return:true` still targets the origin.
`lock:dominant` freezes the stronger axis at the first threshold-crossing move, choosing x on a tie;
an explicit `axis` takes priority. `wrap:320` or `wrap:'320 240'` gives positive pixel periods;
only the rendered offset is taken modulo the period, preserving logical inertia across seams.
The author supplies repeated content around the visible viewport; no items or copies are generated.
Limits take priority when combined with wrap. Bounds are measured at setup, pickup and resize.
These options alone opt into axis-based touch-action, preserving pinch zoom, and cancel without release inertia when the
browser sends pointercancel; old hosts keep their existing touch-action and cancellation behavior.

`drag` · `drag-x` · `drag-y` · `drag-inertia` · `throwable` · `elastic-pull` · `rubber-band` ·
`snap-back` · `swipe` · `swipe-x` · `swipe-y` · `long-press` · `magnetic` · `magnetic-snap`

> The drag family differs only in what happens on release: nothing (`drag`), back to origin
> (`elastic-pull`, `rubber-band`, `snap-back` — spring stiffness varies), or onward with
> momentum (`drag-inertia`, `throwable`). One primitive, several parameter presets.
> `drag-x detents:'0 120 240'` snaps the release position to the nearest listed offset, written as space-separated pixel numbers without units on the enabled axis.
>
> `swipe` publishes the direction of a flick as `data-kui-swipe="left|right|up|down"`; `swipe-x`
> reports only left/right and `swipe-y` only up/down. The two axis-locked names also write
> `touch-action` on their own element — `pan-y pinch-zoom` for `swipe-x`, `pan-x pinch-zoom` for
> `swipe-y` — so a phone hands the swipe's axis to the page and keeps the other one for scrolling.
> A finger that starts on a `swipe-y` deck swipes it instead of scrolling the page; everywhere else
> the page scrolls as before, and teardown puts any authored `touch-action` back. `swipe` (both
> axes) leaves `touch-action` alone. Both are opt-in: a vertical deck without `swipe-y` never
> intercepts a scroll.
>
> ```html
> <section data-kui="swipe-y">
>   <div data-kui="carousel target:.slide">…</div>
> </section>
> ```
>
> A swipe name and `carousel` write different attributes, so they compose on one element —
> `data-kui="swipe-y, carousel"` — or the swipe can sit on the deck's wrapper. The `carousel` steps by itself: a flick left or up is
> next, right or down is previous. Only the outermost deck inside the wrapper steps — a gallery
> nested in one of its slides does not move with it. Every swipe also dispatches a bubbling
> `kui:swipe` event on the swipe's element, with `event.detail.direction` set to `left`, `right`,
> `up` or `down`, for a page that drives something else from it; `data-kui-swipe` is still published
> for CSS.

---

## Generic tween

Two names over one primitive family, sitting outside the lettered A–T sections above. `css`.

`tween` · `tween-from`

> Everything else in this document is a name with a fixed meaning. This is the escape hatch: you
> name the properties instead of the effect, and the compiler builds the keyframes. `tween`
> animates **to** the values you give, from wherever the element already is; `tween-from` animates
> **from** them to the element's natural state. Direction is in the name because the grammar's
> first token is the effect name and every later bare token is a duration, a delay or an easing —
> there is no slot for a bare `from`.
>
>     <div data-kui="tween x:100 opacity:0 rotate:45deg 800ms">
>     <div data-kui="tween-from y:40 opacity:0 600ms on:enter">
>
> **Properties.** `x` `y` `z` (translate) · `rotate` · `scale` `scale-x` `scale-y` · `opacity` ·
> `blur` `brightness` `saturate` `grayscale` `contrast` `hue-rotate` `invert` `sepia` (filter) · `color` · `background-color` · `border-radius`.
> A bare number takes the unit the property implies
> — `x:100` is `100px`, `rotate:45` is `45deg` — and a value containing spaces or a comma must be
> quoted, e.g. `x:"calc(100% - 20px)"`. Scientific notation and a leading plus work too:
> `x:1e3` means 1000px and `rotate:+45` means 45deg. CSS resolves angle expressions such as
> `rotate:'var(--r0),var(--r1)'` and `rotate:'calc(1turn / 4 + 10deg)'`. Number-valued properties accept percentages:
> `scale:50%`, `opacity:50%`, and `contrast:150%` mean 0.5, 0.5, and 1.5 respectively.
> `z` and `blur` require lengths without percentages; blur and numeric filter amounts cannot be
> negative. CSS-wide keywords (`inherit`, `initial`, `unset`, `revert`, `revert-layer`) warn and
> are dropped, because on a custom property they would affect that variable rather than the
> animated property.
>
> **Size and SVG geometry.** `width` and `height` accept CSS lengths and percentages.
> SVG geometry keys `cx`, `cy`, `r`, `rx`, `ry`, `svg-x`, and `svg-y` take the same values
> on supporting shapes. `svg-x` and `svg-y` map to SVG’s CSS geometry properties.
> Evenly spaced geometry tracks use shipped keyframes and can trigger layout. They override SVG presentation
> attributes for the duration and fill. Use `path-morph` for path data.
>
>     <div style="width: 80px" data-kui="tween width:180 height:60% 700ms"></div>
>     <circle cx="20" cy="20" r="6" data-kui="tween cx:80 r:'6,12,6' 700ms" />
>
> **Custom properties.** Write the case-sensitive name and a CSS value, for example
> `tween --progress:'0,0.8,0.3' 900ms`. A registration you supply with CSS `@property` or
> `CSS.registerProperty()` controls interpolation. For a new name, the runtime uses
> `CSS.registerProperty()` when available to infer a type from the first tween's values.
> The registration applies to that name throughout the document. Untyped values and names
> without a registration change discretely.
> Names beginning with `--kui-` are reserved for the library.
>
> Custom properties share the effect's timing, waypoints and timeline through a constructed
> stylesheet in the document or shadow root. This works with a `style-src` policy that omits
> `'unsafe-inline'`. On browsers without constructed stylesheets, the tween settles at its end value.
>
> **Relative values.** Use `+=` or `-=` before a single numeric value to offset the element's
> computed value when the tween activates or replays after reset. If its current `translate` is `30px 0`,
> `tween x:+=100` moves x to 130px and `tween-from x:-=50` starts x at −20px and returns to 30px.
> The same implied units apply, so `rotate:+=45` adds 45 degrees and `opacity:-=10%` subtracts
> 0.1. CSS combines compatible units, as in `x:+=2rem` over a pixel offset. A relative
> `scale` offsets both current axes, and an explicit `scale-x` or `scale-y` still takes
> precedence. Geometry tracks such as `width:+=20` and numeric custom properties such as
> `--size:+=20px` also use their computed values. With `toggle:true`, each click toward
> the destination reads the current value. An invalid offset or an incompatible computed
> value warns and leaves the property at rest. Relative offsets are scalar values.
>
> **Channels are read off your attribute**, not fixed in advance: `tween x:100` owns `translate`
> and so cannot be composed with `fade-up`, while `tween opacity:0` owns `opacity` and can be
> composed with anything that does not. That is why this is one family and not one effect.
>
> **A property is written whole.** `translate` is a single CSS property, so an axis you do not name
> falls back locally to its initial value. On an element already carrying `translate: 0 50px`,
> `tween x:100` returns its own y to 0, and a nested tween never picks up an unnamed axis from
> the outer tween. The same local fallback applies to `scale` and the eight `filter` functions.
> Name every axis you need to keep.
>
> **Several states, not just two: give a property a list.**
>
>     <div data-kui="tween x:'0,100,40' y:'0,-60,0' 1200ms">
>
> Two to eight comma-separated values, quoted because a bare comma separates effects. The values are
> spread evenly across the duration by default and the property is smoothed through all of them — the shape
> every other library spells as a keyframe array (`animate(el, { x: [0, 100, 40] })`), and the one
> thing the catalog had no primitive for at all.
>
> Each group uses one CSS animation. Repeat a value to hold it for a step.
> The Burst demo's `x:'0%,0%,var(--spot-x),var(--spot-x),0%'` divides its 6s cycle into
> four 1.5s legs: hold at rest, travel out, hold at the destination, then return.
>
> A list writes its own first state, so `tween` and `tween-from` do the same thing with one — and
> the element paints its rest state until the library installs, so add `data-kui-cloak` if that
> first frame is a long way from where the element sits.
>
> **Within a group, one list sets the rhythm and plain values ride along.** `tween x:'0,100,40'
> y:20` holds `y` at 20px across all three steps. Two lists of different lengths in the same group
> is a warning, and the shorter one holds at its last value. An axis-specific scale always wins
> over uniform `scale`, including when one is a list and the other is a scalar.
>
> Empty entries (`x:'0,,100'`, including leading/trailing commas) warn at their waypoint index and
> retain their place in the rhythm, using the plain property's fallback value. A list longer than
> eight entries is truncated with a warning naming its new endpoint. Commas inside CSS functions
> are preserved: `color:'rgb(0,0,0),rgb(255,255,255)'` has two waypoints.
>
> **Uneven timing.** Add one quoted `offsets:` list to place each waypoint at a percentage of the
> duration. This example reaches both middle values at 200 ms of the one-second tween.
>
>     <div data-kui="tween x:'0,100,40' opacity:'0.2,1,0.6' offsets:'0%,20%,100%' 1s ease:linear">
>
> Supply two to eight strictly increasing percentages, starting at `0%` and ending at `100%`.
> Every waypoint list in the tween must declare the same number of values as the offsets, including
> geometry and custom properties. Scalar values follow the usual rules, including relative scalars.
> An invalid offset list warns and falls back to evenly spaced timing. Uneven tracks use a
> constructed stylesheet and the browser interpolates between the stops.
>
> **Easing per group.** Add `translate-ease`, `rotate-ease`, `scale-ease`, `opacity-ease`,
> `filter-ease`, `color-ease`, `background-ease`, or `border-radius-ease` to give that group's segments their own curve:
>
>     <div data-kui="tween x:'0,100,40' opacity:'0,1,1' translate-ease:back-out opacity-ease:linear 1200ms">
>
> CSS curves, named kUInetic curves and `spring(...)` use the same validation as ordinary easing.
> A group without an override uses the effect's positional easing, then its named/theme easing,
> then `ease-out`. `x` and `y` share one `translate` property and therefore one curve; the same
> applies to scale axes and filter functions. The override works for both directions and for
> each segment of a waypoint list, without JavaScript interpolation.
>
> **Two positions.** `tween x:140 toggle:true 900ms ease:spring` installs a host click listener; each click transitions to the scalar destination or back to the current resting style, retargeting interruptions with a curve each way.
> This option supports scalars on `tween` only; waypoint lists and `tween-from` are excluded, and `delay:` is ignored by toggle transitions.
>
> **A zero-scale start warns about viewport activation.** `tween-from scale:0`, a list starting
> at zero (`tween scale:'0,1'`), or a zero scalar axis held beside a scale waypoint list all
> collapse the starting box. That can prevent `on:enter` from activating depending on geometry;
> it is not guaranteed, since observers can report zero-area intersections. Use a small non-zero
> scale, or `on:load`. The check follows axis overrides and recognizes percentages and signed
> zero. It cannot evaluate stylesheet values or `calc()` expressions at compile time.

`carousel-loop copies:auto` fills short rows with inert copies of direct images; copies are not links or slides.

Changing `data-kui` from one carousel to another on a live host glides each card from where it stands to its new place, using the new effect's `duration:` and `ease:`. Reduced motion lands at once. Row copies do not glide: they appear and leave with the row.
`release:free` adds a finite drag coast; ordinary rows still snap on release.
True `dir="rtl"` reverses inline layout, drag mapping and horizontal keys; positive `spin:` travels right in RTL.

Spatial decks accept `timeline:scroll distance:200vh`. The span moves one logical cycle and disables spin and autoplay. Add `start-offset:120` to begin 120 pixels later, or `start-offset:-120` to begin 120 pixels earlier. The offset shifts the whole span and follows the resolved scroll container.
The timeline also scrubs composed effects on that host and `control()` refuses its scroll-owned playhead; put time effects on a wrapper.
`speed:true` publishes signed physical pixels per second as `--kui-motion-speed` for drag, spin and scroll, with a finite decay to zero.

Use `curve:'…'` on plain text for an automatically repeated label and a measured offset. Use an
authored `<textPath>` when you need explicit `from:` and `to:` offsets. Those offsets must share a
numeric unit. Both modes support `timeline:scroll` or a timed duration with optional `loop:true`.

`carousel-3d shape:helix rise:32px arc:540deg radius:240px` fits a helix with visible far backs and faded open ends. Add `axis:x` to turn about a horizontal pole. Cards travel vertically, stay upright, and keep the far half inert. With `axis:x`, `rise:` sets the horizontal stride. Inside and screen rings warn and ignore the helix shape.

Keep scroll-driven text paths in a sticky stage for their full distance so the SVG stays visible throughout the travel.
The clipped `gallery-backstage` recipe is a near match per the owner’s Chrome check: its flat cards have small gaps where the sheet’s trapezoids touch; it adds no parameters.

`carousel-3d shape:sphere gap:0px spin:30s` keeps the ring's places and adds one latitude per card, so controls and the live card work as usual; the live card can sit near a pole. Far cards stay visible and cannot be clicked.

`carousel-3d shape:coverflow target:img controls:auto` centres the active image and angles the neighbouring cards away in depth. Direct images need no layout CSS. Add `copies:2` for two visual sets of direct images. Copies are inert, and generated dots and keyboard lightbox opening refer to the originals.

`carousel-3d shape:curve` bends each slide image across a set of 3D strips. Use one direct
`<img>` inside each slide wrapper, and give the images matching aspect ratios. The curve deepens
as a slide travels away from the centre. The same layout works with buttons, `spin:`, `autoplay:`,
or `timeline:scroll distance:200vh`. The authored images supply the alternative text. For example:

```html
<div data-kui="carousel-3d shape:curve controls:auto timeline:scroll distance:200vh" aria-label="Landscapes">
  <figure><img src="coast.jpg" alt="Cliffs above the sea"></figure>
  <figure><img src="hills.jpg" alt="Sunlit rolling hills"></figure>
  <figure><img src="forest.jpg" alt="A trail into a pine forest"></figure>
</div>
```

`carousel-loop shape:panels target:img controls:auto copies:auto lightbox:true` expands the selected card in a responsive window of up to three panels. A mouse can preview another panel without changing the selection. On touch, tap an inactive panel to select it, then tap the active panel to open the lightbox. Use the arrow keys to select and Enter to open. `copies:auto` fills a short window of direct images with decorative copies that do not add steps or gallery items.

`carousel-loop shape:line rise:-36px depth:70px yaw:-25deg spin:30s` places parallel cards on a depth line; clip an outer wrapper, never the host. `rise:` and `depth:` are per card stride, and a negative end margin on the cards overlaps them. Six cards is the least that loops; more cards reach further down the line. `timeline:scroll distance:200vh speed:true` drives the same line from page scroll and publishes speed.

`carousel-loop shape:line attribute:data-layout` moves the same cards between the line and a bounded column when the app sets `data-layout="column"` on the host; any other value is the line. The live card stays live, and the flight is a CSS transition. In the column, keys, `next:`, `spin:`, `autoplay:`, a mouse drag and `timeline:scroll` stop at the real first and last cards; a finger still scrolls the page, so use `timeline:scroll` for phones. Clip an outer wrapper, never the host. The app owns the switch, captions and theme. `copies:auto` is ignored here.
