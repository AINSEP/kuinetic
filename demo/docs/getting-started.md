# Getting Started

This page is the fast path: install it, write one attribute, see it move. For the full list of
320 named effects see the [Catalog](?doc=catalog); for why the library is built the way it is —
the channel model, activation vs. timeline, the packaging strategy — see
[Architecture](?doc=design).

---

## Install

Two files, no build step, no bundler config, and no JavaScript of your own.

```html
<link rel="stylesheet" href="./kuinetic.css">
<script src="./kuinetic.js"></script>
```

That is the whole integration. The script starts itself once the document is ready, and it runs
with `observe: true`, which keeps a `MutationObserver` going so elements added to the page later —
by your own app code, a CMS, or a client-side router — get picked up automatically. The animator it
made is on `window.__kuinetic` if you need a handle on it.

To drive it yourself instead — a fully static page where you want the smallest possible init, or
anything else you would rather control — put `data-kui-manual` on the tag. The script then does
nothing at all until you say so:

```html
<link rel="stylesheet" href="./kuinetic.css">
<script src="./kuinetic.js" data-kui-manual></script>
<script>
  kuinetic.kuinetic({ observe: true }).start()
</script>
```

From a CDN, the same two files without downloading anything:

```html
<link rel="stylesheet" href="https://unpkg.com/kuinetic/dist/kuinetic.min.css">
<script src="https://unpkg.com/kuinetic/dist/kuinetic.min.js"></script>
```

Or with a bundler, where the named export replaces the `kuinetic.kuinetic` global:

```js
import { kuinetic } from 'kuinetic'
import 'kuinetic/css'

kuinetic({ observe: true }).start()
```

The call is not optional here, and that is deliberate: importing a module never starts anything. A
`<script>` tag is a decision to run something; an `import` is a decision to *have* something, and a
library that scanned your document because you imported it would be unusable in SSR, in hydration,
and in tests.

---

## Your first animation

One attribute. No JS to write.

```html
<h1 data-kui="fade-up">Hello.</h1>
```

```live
<div class="doc-demo-box" data-kui="fade-up 700ms" data-kui-on="load">Hello.</div>
```

That box played once, on load. On a real page you'd normally leave the activation as its default —
`on:enter` — so it plays the moment the element scrolls into view instead. This demo pins it to
`on:load` (`data-kui-on="load"`) only because a small boxed example has no scroll runway of its
own to demonstrate "on:enter" with.

---

## Timing and easing

Three positional args, always in this order: duration, delay, easing.

```html
<div data-kui="fade-up 900ms 150ms ease-out">
```

```live
<div class="doc-demo-box" data-kui="fade-up 900ms 150ms ease-out" data-kui-on="load">900ms, 150ms delay</div>
<div class="doc-demo-box" data-kui="bounce-in-up 900ms 300ms" data-kui-on="load">bounce-in-up, 300ms delay</div>
```

### Springs

Besides the named curves (`ease-out`, `back-out`, `expo-out`, `spring`, `bounce`, …) and the CSS
functions (`cubic-bezier()`, `steps()`, `linear()`), you can ask for a spring and tune it:

```html
<div data-kui="fade-up 700ms spring(bounce:0.5)">
<div data-kui="fade-up 700ms ease:spring(stiffness:400 damping:20 mass:1)">
```

`bounce` runs from `0` (settles straight onto the target, no overshoot) to `0.85` (several visible
crossings). Bare `spring()` is `bounce:0.33`, which is what the `spring` keyword has always looked
like — so you can add the parentheses without changing anything, then tune.

`stiffness` / `damping` / `mass` are the same numbers `spring.ts` uses for gestures, if you think in
those terms. Missing ones default to `180` / `17.9` / `1`.

```live
<div class="doc-demo-box" data-kui="fade-up 700ms spring(bounce:0)" data-kui-on="load">bounce:0</div>
<div class="doc-demo-box" data-kui="fade-up 700ms spring(bounce:0.4)" data-kui-on="load">bounce:0.4</div>
<div class="doc-demo-box" data-kui="fade-up 700ms spring(bounce:0.75)" data-kui-on="load">bounce:0.75</div>
```

**The duration is still yours.** A real spring's duration falls out of its constants; a CSS
animation's is declared. kUInetic keeps yours: the spring is sampled into a `linear()` curve that
starts at 0, ends at 1, and fills exactly the duration you wrote. The constants decide the *shape* —
how far it overshoots and how many times it crosses back — never how long it takes.

One consequence is worth knowing before it surprises you: because the time axis is normalised, the
three constants are not independent. Only their ratio `damping / (2 × √(stiffness × mass))`
survives, so `spring(stiffness:400 damping:20)` and `spring(stiffness:100 damping:10)` are the same
curve. Each knob still changes the curve; none of them makes the animation faster. That is what
`bounce:` is: the one number that actually varies, spelled directly.

A spring that never settles cannot be an easing, so `bounce` above `0.85` (equivalently `damping:0`)
is capped, with a warning naming the value.

---

## Hover and interaction effects

Not every effect is a scroll reveal. Some are driven by real interaction — the `on:` activation
switches from `enter` to `hover`, `click`, `focus`, or `manual`.

```html
<button data-kui="shine-sweep">Hover me</button>
```

```live
<button class="doc-demo-box" data-kui="shine-sweep" style="cursor: pointer;">shine-sweep — hover me</button>
<div class="doc-demo-box" data-kui="tilt-3d maxAngle:16" style="cursor: pointer;">tilt-3d — hover me</div>
```

Use `cursor-follow over:.badge snap:center dot-class:badge-cursor` on a container to spring its
follower to the centre of hovered `.badge` descendants. Style the generated dot with
`.badge-cursor` in CSS. For a photo trail, use `cursor-trail images:'.trail-src' spacing:40px`
on a container with source images marked `class="trail-src"`.

---

## Any event can start an animation

`on:` is not a list of six names. Anything you could pass to `addEventListener` works, so an
animation can be triggered by a form field, a submit, a drag, a media element, or an event your own
code dispatches — still without writing a line of JavaScript.

```html
<input data-kui="shake-error" data-kui-on="invalid">
<form data-kui="glow-pulse" data-kui-on="submit">
<div  data-kui="fade-up" data-kui-on="cart:updated">
```

The names the library adds on top are the ones the DOM has no event for, or where one name is
tidier than two: `load`, `enter` and `leave` (visibility), `manual` (API only), `hover`/`unhover`,
`focus`/`blur`, and `click`.

Prefer a native `<button>` for click triggers. A custom host needs `role="button"` and a focusable
`tabindex` (usually `tabindex="0"`). Enter activates it on keydown, and Space activates it on release
if focus hasn't moved. This also works on button sources selected by `via:` or `from:`.

Add `from:#btn` to listen on another element: `data-kui-on="click from:#btn"` activates the effect
when `#btn` is clicked. After an unpaired remote trigger's CSS animation finishes, activating it
again restarts it from the beginning. Plain local `on:click` still reverses a finished animation,
and paired triggers still play it back out on their exit event.

```html
<button id="t-play">Play</button>
<img alt="Product preview" data-kui="tween 900ms rotate:'0deg,-9deg,9deg,0deg' on:click via:#t-play">
```

`via:` listens on matching elements elsewhere in the document. Quote selectors containing spaces
or commas. After this animation finishes, pressing Play again restarts it, just as it would with
`data-kui-on="click from:#t-play"`. Inside `data-kui`, `from:` remains an effect parameter.

Prefix a scalar tween value with `+=` or `-=` to offset its computed value at activation.
For example, `data-kui="tween x:+=100 on:click"` moves the element 100px from its current
x translation. `tween rotate:-=45` subtracts 45 degrees. A replay after reset reads the
computed value again.

### Playing an animation back out

Write two activations separated by a slash and the effect plays forward on the first and backwards
on the second, landing exactly where it started.

```html
<div data-kui="fade-up" data-kui-on="pointerenter/pointerleave">
<div data-kui="fade-up" data-kui-on="hover/unhover">
<div data-kui="fade-up" data-kui-on="enter/leave">
```

`enter/leave` is the one worth knowing: plain `on:enter` fires once and stays, which is right for a
reveal, and the pair keeps the observer live so the element fades back out when it scrolls away and
in again when it returns. Existing markup is unaffected — `on:enter` on its own still fires exactly
once.

### The four crossings — `actions:`

`enter/leave` is two moments out of four. Scrolling *down* an element enters the viewport and later
leaves out of the top; scrolling back *up* it re-enters from the top and leaves again out of the
bottom. `actions:` names what happens at each, in that order:

```html
<div data-kui="fade-up on:enter actions:play/pause/resume/none">
```

That one is the reason the feature exists: the reveal plays on the way in, **freezes where it is**
when you scroll past, and **carries on from there** when you come back — which `enter/leave` cannot
express, because its only two verbs are "play" and "play backwards".

| Verb | What it does |
|---|---|
| `play` | start it, or turn a reversing element back around |
| `pause` | freeze the playhead where it is |
| `resume` | carry on from there (starts it, if it never started) |
| `reverse` | play back out to the from-state — what `enter/leave`'s exit half does |
| `reset` | rewind to the from-state and stop there |
| `restart` | rewind and keep playing |
| `complete` | jump to the end state |
| `none` | nothing |

Slash-separated so it needs no quoting, and in the same order GSAP's `toggleActions` uses. Slots
you leave off are `none`, so `actions:play` is "play on the way in and nothing else" — today's
default for a plain `on:enter`.

Three things worth knowing:

- **It refines `on:`, so it needs one of the observed activations** (`enter`, `leave`, or a pair
  containing one). On `on:hover` there are no crossings and the library says so rather than binding
  verbs nothing will reach.
- **Writing it keeps the observer live.** A plain `on:enter` is spent by its first firing; an
  element that named the other three crossings is asking to be told about them.
- **The five verbs that move a playhead need one.** JavaScript-rendered effects (`split-flap`,
  `count-up`, `draggable`) expose none, and a scroll-driven element's playhead belongs to the
  scroller — both are named in a warning rather than doing nothing quietly.

Reversing needs a real playhead, which only CSS-rendered effects have. Pair an exit with a
JavaScript-rendered effect (`split-flap`, `draggable`, `count-up`) and the library warns rather than
doing nothing quietly. And because the list is open, a misspelled event can no longer be rejected as
"unknown" — so `data-kui-on="clik"` warns that no such DOM event exists and suggests `click`
instead.

---

## Text effects

Text-specific primitives split, type, or scramble the content — they still read correctly to
screen readers (see [Architecture §12](?doc=design#12-platform-considerations)). The rule behind
that: animation may change presentation, never content. The authored HTML is canonical — a screen
reader or a no-JS crawler reads it, unchanged, at every instant.

```html
<span data-kui="typewriter">Typed on load.</span>
```

Use `typewriter loop:true` to type and erase the original text in a cycle. `typewriter-loop`
is the equivalent preset. A `words:` list cycles through its entries on its own. Use
`typewriter-loop erase:scatter` to send the letters drifting and fading after each hold.

```html
<h2 data-kui="tween-from y:-1.1em rotate:-70deg opacity:0 900ms split:chars cascade:32ms on:enter every:6s">You can also tween and scroll</h2>
```

Use `split:chars` or `split:words` to animate generated text pieces without hand-written spans or
CSS. Stagger runs across all pieces, not separately inside each word. The text is read once by
assistive technology. Use one split unit per element, don't combine it with `target:` on the same
attribute, and apply it to text that doesn't contain links or controls.
When several CSS effects share one split, each step can set its own `cascade:` gap without making
another set of pieces or another trigger. `spread:` still takes precedence for the whole group.

```live
<span class="doc-demo-box" data-kui="typewriter" data-kui-on="load">Typed on load.</span>
<span class="doc-demo-box">count-up: <b data-kui="count-up 1400ms to:237" data-kui-on="load">237</b></span>
```

A few things follow from that rule:

- **Author a counter with its final value, not `0`.** `count-up 1400ms to:237` counts up to 237 —
  write `237` as the element's own text, as the example above does, not a placeholder. A visitor
  before JS runs, and any crawler that doesn't execute it, sees exactly what you wrote; the library
  warns when the authored number and `to:` disagree.
- **`word-cycler` is read as whatever text you authored**, not as the words it cycles through.
  `words:alpha|beta|gamma` names three strings to *show*; the library won't invent which one (or
  which combination) a screen reader should hear instead, so write the sentence you want read as
  the element's own text, separately from the words you want cycled.
- **`split-*`, `typewriter`, and `scramble`/`decode`/`glitch` skip an element that contains a link
  or a control** — `<a href>`, `<button>`, anything focusable — rather than flattening it out of
  the page. Apply these to a leaf element instead, one level below the link.

> **LCP note.** LCP is recorded at the first frame the element is visible. For a cloaked entrance
> that is the moment the runtime starts plus any authored `delay:`, so the cost is the script's
> download and start-up time, not the animation's length. Keep kuinetic.js small and early on pages
> whose hero heading or image is cloaked, and don't give the hero a delay.

---

## Image tiles

```html
<img src="dancer.jpg" alt="Dancer leaping through colored powder"
     data-kui="tween 1400ms scale:'1,0.3,1' split:tiles cols:8 rows:5 cascade:120ms order:center on:enter" />
```

Use `split:tiles cols:8 rows:5` on an `<img>` to animate its generated tiles. Both counts are
required, up to 256 tiles total, and `cols:` also controls grid stagger. Tiles follow the image's
position, and its `alt` remains the accessible name. Until the image loads, the plain image
stays visible. Tile triggers arm only after a successful image load, including a cached image
that's already loaded. At that point `on:load` plays immediately and `on:enter` waits for the image
to be visible. Don't combine `split:` with `target:` on the same element.
Tiles crop to cover the box by default. Add `fit:stretch` to fill the box without cropping.

---

## Motion paths

Give `motion-path` quoted SVG path data. Add `guide:true` to draw a dashed guide along the route.
If you use `viewbox:` to fit the path to its parent, the guide fits with it.

```html
<div data-kui="motion-path path:'M 0 0 C 60 -80 180 -80 240 0' guide:true 1400ms on:load">✦</div>
```

---

## Parameters you'll actually reach for

Every effect accepts these; individual effects add their own on top (`distance:`, `to:`, `charset:`, …
— see each effect's entry in the [Catalog](?doc=catalog)).

| Param | What it does | Example |
|---|---|---|
| duration | first positional arg, or `duration:` | `fade-up 800ms` |
| delay | second positional arg, or `delay:` | `fade-up 800ms 200ms` |
| easing | third positional arg, or `ease:` | `fade-up 800ms 200ms ease-out` |
| `spring(…)` | a tuned spring, in either easing slot — see [Springs](#springs) | `fade-up 700ms spring(bounce:0.5)` |
| `at:` | position this effect relative to the previous one in the comma list | `blur-in at:-200ms` |
| `repeat:` | how many times this effect plays — a number, or `infinite` | `shake-error repeat:3` |
| `repeat-delay:` | pause between plays of a time-driven CSS effect | `bob repeat:3 repeat-delay:300ms` |
| `yoyo:` | alternate direction between plays, so it goes there and comes back | `bob repeat:4 yoyo:true` |
| `every:` | replay on a cadence with a 2s minimum period | `flip-shuffle every:2.6s` |
| `above:` | run this effect only from a breakpoint up | `parallax-y above:md` |
| `below:` | run this effect only below a breakpoint | `fade-up below:md` |
| `on:` | activation: a library name, any DOM event, or a `start/end` pair | `fade-up on:hover` |
| `actions:` | what to do at each of a scroll trigger's four crossings | `actions:play/pause/resume/none` |
| `timeline:` | what drives progress: `time` `view` `scroll` `pin` | `parallax-rotate timeline:view` |
| `range:` | the scroll or view interval over which progress runs | `timeline:view range:'cover 45% cover 80%'` |
| `timeline:pin` | seek from a pinning primitive's own progress, for effects that must animate *while* pinned (a `view` timeline stalls when an element sticks) | `pin-section distance:200vh, parallax-rotate timeline:pin` |
| `threshold:` | how much of the element must be visible before `on:enter` fires | `fade-up threshold:30%` |
| `cascade:` | delay increment for animated children, or a CSS step's gap on shared `split:`/`target:` members | `cascade:60ms` |
| `spread:` | total time the whole cascade may take, however many children there are | `spread:600ms` |
| `order:` | where the cascade starts | `cascade:60ms order:center` |
| `cols:` | the group's column count, so the ordering is 2D — or `auto` to measure it | `cols:6 order:center` |
| `along:` | restrict a grid cascade to one axis | `cols:6 along:x` |
| `rm:` | reduced-motion policy for this element; may only be made *stricter* | `spin rm:disable` |
| `func:` | name a global function to call when this element finishes — see [below](#calling-a-function-when-it-finishes) | `fade-up func:onReveal` |

Two element-scoped settings also have longhand attribute forms — `data-kui-on` and
`data-kui-threshold`. Inline keys win (`on:hover` beats `data-kui-on="click"`). Author timeline
settings in `data-kui`. An explicit `range:` takes precedence over any trailing range in a quoted
`timeline:` value.
Timing has no longhand: duration, delay, and easing are read from the `data-kui` value only.

Cadence runs while the element and tab are visible, and respects pause scopes and reduced motion.
If any group starts or exits on a DOM event, such as `hover` or `click`, the library warns and
ignores `every:` for the whole declaration. The event trigger still works. Cadence can still be
used with `load`, visibility triggers, or `manual`.
If finite work from the previous run is still busy, that tick is skipped. An eligible tick
replays the whole declaration, so any infinite loops restart too. Put a loop on a separate
element if it needs to keep its phase between replays.

---

## Composing more than one effect

Comma-separate effects whose channels don't collide and they play together as one compiled
declaration — no extra markup, no wrapper element.

```html
<h1 data-kui="slide-up 800ms, blur-in 400ms">
```

```live
<div class="doc-demo-box" data-kui="slide-up 800ms, blur-in 400ms" data-kui-on="load">slide-up + blur-in</div>
```

Two effects that write the same CSS property can compose if the compiler can prove their playback
windows don't overlap and their keyframe inputs can coexist. Unresolved collisions keep the
first effect. The default console warning identifies the element, the conflicting effects, and
which effects were dropped. Replaying the element won't repeat the same refusal. To silence
diagnostics, pass `kuinetic({ reporter: silentReporter() })`.

Mutually exclusive viewport gates (`fade-up below:md, fade-left above:md`) also let effects share
a property. See [Architecture §4](?doc=design#4-composition-the-channel-model).

---

## Sequencing — `at:`

Comma-separated effects run in parallel by default. `at:` moves one of them **relative to the
one before it in the list**, so you stop hand-computing delays:

```html
<h1 data-kui="fade-up 600ms, blur-in 400ms at:-200ms">
```

`blur-in` starts 200ms *before* `fade-up` ends — a 400ms delay, which the compiler works out for
you and re-works if you change either number.

```live
<div class="doc-demo-box" data-kui="fade-up 600ms, blur-in 400ms at:-200ms" data-kui-on="load">overlapped by 200ms</div>
<div class="doc-demo-box" data-kui="fade-up 600ms, blur-in 400ms at:+100ms" data-kui-on="load">100ms gap after fade-up</div>
```

| Spelling | Where it starts |
|---|---|
| `at:-200ms` | 200ms **before** the previous effect ends — they overlap |
| `at:+100ms` | 100ms **after** the previous effect ends — a gap |
| `at:after` | exactly when the previous effect ends |
| `at:with` | the same instant the previous effect starts |
| `at:with+150ms` | 150ms after the previous effect *starts* |

Each `at:` chains off the one before it, so a three-effect list reads front to back:

```html
<h1 data-kui="fade-up 600ms, blur-in 400ms at:-200ms, zoom-in 300ms at:+50ms">
```

For a timed handoff on one property, use `at:after` or add a gap with `at:+100ms`.

```html
<div data-kui="tween-from 600ms rotate:-160deg, tween 1s at:after repeat:infinite rotate:10deg"></div>
```

The first step holds through any gap, and the next one doesn't apply until its start. Finite
repeats and their `repeat-delay:` count toward the end. An infinite step can follow a finite one,
but it has no end to follow. Repeating a preset or waypoint track with different values may still
warn if both tracks read the same keyframe inputs, even when their times don't overlap.

Three things worth knowing:

- **`at:` is always relative.** `at:200ms` is refused, with a warning, because it would be nothing
  but `delay:200ms` under a second name.
- **It positions against the previous *effect*, not the previous *element*.** Use `cascade:`
  on the parent to space out the start of sibling effects.
- **It compiles to a delay**, so a scroll-driven `timeline:view`/`timeline:scroll` ignores it —
  position those with `timeline:view range:'entry 0% cover 60%'` or a scroll range instead. It does work
  on `timeline:pin`, where the delay is the scrub head.

---

## Playing it more than once — `repeat:` and `yoyo:`

`repeat:` is how many times the effect plays. `yoyo:true` makes alternate plays run backwards, so
it goes there and comes back.

```html
<button data-kui="shake-error 300ms repeat:3" data-kui-on="click">try again</button>
<div data-kui="bob 900ms repeat:4 yoyo:true" data-kui-on="load">up, down, up, down</div>
<div data-kui="glow-pulse repeat:infinite">ambient</div>
```

```live
<div class="doc-demo-box" data-kui="shake-error 300ms repeat:3" data-kui-on="load">repeat:3</div>
<div class="doc-demo-box" data-kui="bob 900ms repeat:4 yoyo:true" data-kui-on="load">repeat:4 yoyo:true</div>
```

Playback settings are **per effect**, not per element — `glow-pulse repeat:infinite, fade-up` loops the pulse and
leaves the fade playing once, which is the whole reason they are written inside the comma list
rather than on the element.

| Timing key | What it controls |
|---|---|
| `repeat:` | Number of whole runs of one effect |
| `repeat-delay:` | Pause between runs of one effect, with no pause after the last |
| `loop:` | A primitive's built-in cycle, such as typing then deleting in `typewriter` |
| `cascade:` | Gap between authored children or `target:` / `split:` members |
| `stagger:` | Gap between parts a primitive generates itself, as in `split-lines` |
| `step:` | Typing or scramble tick |
| `interval:` | For typing, how long the completed text holds before erasure |

| Written | Means |
|---|---|
| `repeat:3` | plays **three times** in total |
| `repeat:1` | plays once — the default, and the same as writing nothing |
| `repeat:infinite` | loops forever |
| `repeat:0` | never plays; the element jumps to the effect's end state. Warned, because it is rarely what anyone means |

> **Coming from GSAP?** `repeat:` here is the *total* number of plays, matching CSS's
> `animation-iteration-count` exactly, so what you write is what appears in devtools. GSAP's
> `repeat: 2` means three plays; ours means two.

Use `repeat-delay:` for a pause between plays of one time-driven CSS keyframe effect. It takes a
nonnegative literal `ms` or `s` value, with an explicit whole `repeat:` count above one or
`repeat:infinite`. With `yoyo:true`, it holds at each turnaround. For example,
`tween y:-28px 2s repeat:infinite repeat-delay:450ms yoyo:true` pauses for 450ms at either end.
If the browser lacks the required animation timing support, it plays without the gap. Reduced
motion also omits the gap. Use `every:` instead to replay the entire element on a cadence,
including restarting any infinite loops composed on it, once the finite effects have finished.

Five things worth knowing:

- **`yoyo:` and not `direction:`.** `direction` is already a parameter on the split-text effects
  (`split-chars direction:up`), and one word cannot mean two things.
- **An even `repeat:` with `yoyo:true` ends where it started.** That is what yoyo *is* — but for an
  entrance effect, "where it started" is invisible, so `fade-up repeat:2 yoyo:true` finishes with a
  blank element. The library warns and names the fix: use an odd count.
- **`repeat:infinite` needs a clock.** On `timeline:view`, `timeline:scroll` or `timeline:pin` the
  progress comes from a finite scroll range, "forever" has nowhere to go, and the browser renders
  the element frozen at its end state. The repeat is dropped with a warning; a *finite* count works
  fine on all three, and on `timeline:pin` the scrub runs through every play across the pin.
- **`at:after` measures the whole playback.** `fade-up 400ms repeat:3, blur-in at:after` starts the
  blur at 1200ms, not 400ms. Add `repeat-delay:200ms` and it starts at 1600ms, with two gaps. Anchoring to the end of a `repeat:infinite` effect is refused with a
  warning — it has no end — so use `at:with` to start alongside it instead.
- Repeatable JavaScript effects such as `slat-assemble` and `count-up` accept positive whole counts
  or `infinite`. They replay whole runs. `yoyo:` is ignored.

---

## Naming a composition — `data-kui-define`

Once an attribute is three effects long you don't want to retype it on twelve cards. Give it a
name once, in a `<template>`, and use the name:

```html
<template data-kui-define="card-in"
          data-kui="fade-up 700ms, blur-in 400ms at:-200ms"></template>

<article data-kui="card-in"></article>
<article data-kui="card-in"></article>
```

```live
<div class="doc-demo-box" data-kui="fade-up 700ms, blur-in 400ms at:-200ms" data-kui-on="load">card-in</div>
```

A `<template>` never renders, so the definition can sit anywhere in the page — including *below*
the elements that use it. It needs no `hidden`, no CSS, and no script.

**A local value overrides the bundle**, the way a more specific CSS rule wins:

```html
<article data-kui="card-in 300ms">   <!-- the whole bundle, but faster -->
```

Anything you write beside the name — a duration, a delay, an easing, a `key:value` — replaces that
field on every effect the bundle expands to.

You can compose a bundle with an effect the same way you compose two effects, and the same
channel rules apply — if the bundle already writes a property, an effect that also writes it is
refused with a warning naming both:

```html
<article data-kui="card-in, shine-sweep">
```

A bundle can also name another bundle. A bundle that reaches itself warns with the path it took
and drops that one reference, so nothing hangs.

The default reporter prints these bundle warnings to the console.

| What you wrote | What you'll hear |
|---|---|
| `data-kui="crd-in"` | `unknown effect "crd-in"` — plus `did you mean the bundle "card-in"?` |
| two `<template>`s with the same name | the first definition wins |
| a name the catalog already uses | the built-in effect wins, your definition is ignored |
| `data-kui-define="card in"` | a name can't contain spaces, commas, colons, brackets or quotes |
| a definition with nothing in `data-kui` | it names no effect, so it animates nothing |
| `cascade:` inside a definition | stagger belongs on the group element, not in a bundle |

---

## Animating a different element — `target:` and `scope:`

`data-kui` normally animates the element it is written on. `target:` points it at something else
instead — a selector for what should actually move, authored on whichever element makes sense to
hold the attribute:

```html
<header data-kui="fade-up target:h1">
  <p class="eyebrow">New</p>
  <h1>The headline that actually animates</h1>
</header>
```

Only the `h1` moves. `header` never does — it just carries the instruction. Any effect can be
retargeted this way, not only the nine primitives that already read `target:` for their own
reasons before this existed — `scroll-progress`, `scroll-spy`, `scroll-snap`, `horizontal-track`,
and `media-scrub` (catalog section C), `step-progress` (section O), `spatial-ring` (section N, the
`carousel-3d` family), and `audio-source`/`model-3d` (the advanced and 3D tiers) — those nine still
read it themselves and are unaffected by anything below.

CSS steps with the same `target:` can each set a `cascade:` gap on the shared matches. The group
still supplies a fallback gap and shares its ordering. A `spread:` budget takes precedence.

**Each match animates as if it carried the attribute itself.** `fade-up target:li` on a list gives
every `<li>` its own trigger, its own `data-kui-state`, its own lifecycle events — not one shared
animation relocated onto twenty elements. `on:`, `timeline:`, `range:`, `threshold:`, `actions:`, and the
stagger keys (`cascade:`/`spread:`/`order:`/`cols:`/`along:`) written *in the targeted segment*
belong to that segment alone; the same keys written in an untargeted segment on the same element
stay element-wide and are inherited by every target group that doesn't override them. `rm:` and
`func:` are always element-wide — one reduced-motion policy, one callback, whichever segment they're
written in. So a composition like this compiles the way it reads — one flip on the card, a
scroll-driven scale on the video only, a separate pop on the play button:

```html
<div data-kui="flip-card trigger:hover, parallax-scale target:video timeline:view, pop target:.yt-play scale:1.08">
```

`timeline:view` belongs to the `video` segment alone; it never has to agree with `flip-card`'s own
(unrelated) timeline. A `target:` or `split:` group can override just `range:` and keep the host's
timeline. A group that sets its own `timeline:` uses that timeline's default range unless the group
also supplies a range.

**A host with no untargeted segment has nothing of its own to run**, so its `data-kui-state`
mirrors its matches' instead: `running` the moment any of them starts, `finished` once every one
has settled — and it dispatches its own `kui:start`/`kui:finish` exactly once each, so you can
listen on the host instead of on every match individually. A host that *does* keep an untargeted
segment (`flip-card` above) keeps its own independent lifecycle, unaffected by its targets. Either
way, an event that fires on a match still bubbles and still carries `event.detail.host`, pointing
back at the element that authored it, alongside the usual `effects`/`activation`/`timeline`/`reason`.

**`target:` always means "search inside myself"** — the element carrying the attribute, by
default. Add `scope:page` to search the whole document instead, for the case where what should
animate genuinely lives somewhere else on the page:

```html
<nav data-kui="glow-pulse target:'#cart-badge' scope:page"></nav>
```

Use `fade-up target:@children` to animate the host's direct children. The shorthand expands to
`target:':scope > *'` and uses the effect's usual `scope:` rules.

Quote a selector containing spaces or commas, the same escape every other selector-taking
parameter in this library uses — `target:.stops > li` would otherwise parse `> li` as a second,
stray effect segment. Forgetting the quotes on a selector that opens with a class/id/attribute/
universal/pseudo marker (`.`/`#`/`[`/`*`/`:`) or a combinator is common enough that the library
recognizes the shape and warns by name — `pop target:.a, .b` reports that `.b` looks like it
continues the previous `target:` and should be quoted (`target:'.a, .b'`). It only catches a stray
segment whose *first token* looks like a selector, though: `pop target:.a, li > a` splits into a
stray `li > a` whose first word (`li`) reads as a perfectly plausible effect name, so that shape
still fails silently — when in doubt, quote it.

Collisions are resolved in this order:

- **A match that is the host itself is skipped and warned** — mostly a `scope:page` concern, where
  a broad selector can resolve to include the element carrying the attribute.
- **A match that already carries its own `data-kui` is skipped and warned.** An authored element
  always animates itself; a `target:` group never overrides it.
- **A match already claimed by another `target:` host is skipped and warned** — whichever host's
  scan reached it first keeps it. A match claimed by *two of the same host's own groups* is not a
  collision: it installs once, compiled from the union of both groups' effects, so a conflict
  between them is caught exactly as it would be in a hand-written comma list on that element.

**A selector that matches nothing warns.** The host also carries
`data-kui-unmatched="<selector>, <selector>"` —
every group selector (and any unquoted-selector warning from above) that came back empty — so you
can find the miss by inspecting the element, no reporter required. It's removed the moment every
group finds at least one match.

**Grouping matches for one staggered reveal.** Add `cascade:`, `spread:`, or `order:` to the
targeted segment (or leave it element-wide) and the whole group binds *once*, on the host, instead
of once per match:

```html
<ul data-kui="fade-up target:li distance:14px cascade:90ms">
  <li>…</li>
  <li>…</li>
  <li>…</li>
</ul>
```

One `IntersectionObserver` on the `<ul>` starts every `<li>` in document order, each delayed by its
own `--kui-i × 90ms` — the classic list reveal, the same shape a `cascade:` group on authored
children already gives you (see the next section). Selector matches without `cols:` now form one
list, even across different parents. `order:` and `spread:` apply to that entire list. For parallel
non-grid waves, give each list its own selector group. `cols:`/`along:` alone don't group a target — a
column count or an axis has nothing to order without `cascade:`/`spread:`/`order:` alongside it, so
`target:li cols:3` with no other stagger key still fires each `<li>` independently. A one-shot
trigger (`on:enter`) only starts members still at rest; a toggle (`click`, `hover`) reaches every
member on every firing, finished or not. **v1 limitation:** a grouped target only wires the two-way
activate/deactivate — [`actions:`'s four-way crossing](#the-four-crossings--actions) doesn't
cross-bind to the group yet.

**Late-inserted matches are picked up automatically, but only under `observe: true` and only for
the default `scope:self`.** Append a new `<li>` to a live `target:li` host and it gets its own
derived state and the group is re-ranked in document order without reinstalling the existing
instances. A `scope:page` group
still resolves once, same as before this existed. Without `observe: true`, or for a `scope:page`
group, re-run the two steps that install effects by hand instead (the `kui` from
[Controlling a running animation](#controlling-a-running-animation) below):

```js
kui.reset(headerEl)
kui.process(headerEl)
```

Two more things worth knowing:

- **A selector matching `<html>`/`<body>`, or one that does not parse, is refused with a warning**
  rather than stamping the whole document.
- **A handful of effects cannot be retargeted at all**, because their CSS assumes a child or
  sibling exists right next to the element it animates — `card-flip-x`, `hamburger-to-x`,
  `label-float`, and a dozen more in that shape. `target:` on one of these is dropped with a
  warning and the effect runs on the host as if you had not written it, rather than compiling to
  something that silently animates nothing.
- **Nesting two 3D-establishing effects warns, it doesn't block.** A derived match running
  `card-flip-y`/`cube-rotate`/`flip-card` and similar inside a host or ancestor that's *also*
  running one gets a console warning — `preserve-3d`/`perspective` contexts don't compose when
  nested — rather than a silently broken flip. And a `cloak: true` preset retargeted with
  `scope:page` warns too: the pre-JS cloak only hides descendants of the element carrying
  `data-kui`, so a page-scope match outside that subtree flashes unstyled before the library ever
  runs; use `scope:self`, or drop the cloaked preset from that group.

---

## Staggering a group

Write `cascade:` in the **parent's** `data-kui`. Each direct child that declares an effect starts
one step after the previous one by default. A nested wrapper with only group settings does not
take a place in the outer group.

```html
<div class="grid" data-kui="cascade:90ms">
  <article data-kui="fade-up"></article>
  <article data-kui="fade-up"></article>
  <article data-kui="fade-up"></article>
</div>
```

If the wrapper also animates, write its effect alongside the group key, as in
`data-kui="fade-up cascade:90ms"`.
With `cascade:300ms` on the outer parent and three animated groups each declaring `cascade:60ms`,
the group starts are `0/300/600ms`. The second group's three children start at `300/360/420ms`.

### Budgeting the whole group — `spread:`

`cascade:` is a gap *per child*, so the group's total length grows with the child count: a
200-item list at `cascade:50ms` takes ten seconds to finish entering, and nobody ever intended
that. `spread:` states the total instead and lets the gap fall out of it:

```html
<div class="grid" data-kui="fade-up spread:600ms">
<div class="grid" data-kui="spread:600ms">
```

Three children or three hundred, the last one starts at 600ms. Adding children tightens the gaps
rather than lengthening the sequence.

- **They are alternatives, not a pair.** `spread:` is the budget; the step is what the budget
  divides out. An element that writes both gets the budget and a warning naming the step it
  ignored.
- **It composes with `order:`.** `order:center` puts the two middle children on the same beat, so
  a six-child group has three beats rather than six — the last beat still starts at 600ms, with
  wider gaps.
- **A group with one animated child gets no gaps at all**, which is a step of `0ms` rather than a
  division by zero.
- The value is passed through to CSS, so `spread:var(--reveal-window)` works exactly as
  `cascade:var(--step)` does.

### Choosing where the stagger starts — `order:`

By default the group runs first child to last. Add `order:` to change where the wave begins:

```html
<div class="grid" data-kui="cascade:90ms order:center">
```

| `order:` | Order | Use it for |
|---|---|---|
| `start` | first child to last (the default) | a list reading top to bottom |
| `end` | last child to first | a list that should resolve *toward* the heading above it |
| `center` | outward from the middle | a grid blooming from its centre |
| `edges` | inward from both ends | a row closing on its middle |
| `random` | scattered | a wall of tiles with no reading order |
| a number | outward from that child index | drawing the eye to one card in the grid |

Both keys are optional and can appear in either order. `data-kui="order:edges"` orders the group
and leaves the step to CSS. `data-kui="cascade:90ms"` starts in DOM order.

### Staggering across a grid — `cols:`

Everything above ranks children by **DOM index**, which is the right answer for a list and the
wrong one for a grid: on four rows of six, `order:center` fans out from child 11 — somewhere in the
middle of row two — rather than from the middle cell. Tell the group how wide it is and the same
orderings become real 2D proximity:

```html
<div class="grid" data-kui="fade-up cascade:60ms cols:6 order:center">
<div class="grid" data-kui="cascade:60ms order:center cols:auto">
```

`cols:auto` measures the laid-out children instead, which is the case a fixed number cannot serve —
a grid that is four columns wide on a desktop and two on a phone. For selector groups, both
fixed and measured grids are ranked per parent so each grid keeps its own layout and origin.

Once a group has a grid:

- **`center` and `edges` become concentric**: `center` blooms outward from the middle cell,
  `edges` closes inward from the border of the block. `end` is the bottom-right corner.
- **`order:` also takes a point**, as `x/y` fractions of the grid: `order:1/0` is the top-right
  corner, `order:0.5/0.5` the middle, `order:0/1` the bottom-left. A slash rather than a comma so
  it needs no quoting. Fractions rather than cell coordinates so the same
  attribute keeps meaning the same thing when the grid reflows to a different width.
- **`along:x` or `along:y` restricts the wave to one axis** — `x` staggers strictly by column
  whatever row a child is in, so the grid wipes left to right in hard columns; `y` does the same by
  row. Use `along:` for the group because `axis:` is an effect parameter (`parallax-y axis:x`).
- **The step becomes a gap per unit of cell distance, not per item.** A child two columns and one
  row away starts `√5 × step` after the origin. `spread:` composes with this correctly — the budget
  is divided by the largest distance, so the group still finishes on time.
- **`cols:auto` is measured when the group is scanned, and a later resize does not re-measure it.**
  It re-measures on any `scan()`, which covers DOM changes but not a bare window resize. If the
  exact wave at every width matters more than convenience, write the number.
- **A group with no layout yet cannot be measured** — `display: none`, or a detached subtree — and
  says so rather than guessing; the ordering falls back to DOM index.
- `random` ignores the grid, because a scatter is a scatter in any shape.

Five things worth knowing:

- **`random` is the same scatter every time.** It is a deterministic function of the group's size,
  not `Math.random()`, so a re-render, a re-activation, or a page reload will not reshuffle a list
  under the reader — and an order you saw in a bug is an order you can reproduce. The trade-off is
  that two same-sized grids on one page scatter identically.
- **A number is a child index, counting from 0**, and it is *clamped* to the group with a warning if
  it falls outside — `order:0` is `order:start` and `order:<last>` is `order:end`, so the clamp lands on
  a real ordering rather than on a long delay before anything moves.
- **`cascade:` is not the same key as `stagger:`.** `split-lines stagger:320ms` is an *effect
  parameter* — the gap between the pieces `split-text` generates for itself — and several effects
  read it directly to know when they have finished. `cascade:` is the gap between group members.
  They land on the same CSS custom property, so writing both on one element is a
  conflict worth avoiding.
- **`from:` inside `data-kui` is never a group ordering.** `count-up from:0` and `motion-path from:20%`
  are effect parameters; the group ordering there is always `order:`.
- **The order is DOM order, not visual order.** In RTL that is what you want — `start` is the child
  where its row begins. Under `flex-direction: row-reverse` you have separated the two yourself, and
  `order:end` is the fix.

---

## Breakpoints — `above:` and `below:`

"Fade up on desktop, nothing on mobile" is one token:

```html
<h1 data-kui="fade-up above:md">
```

Below `md` that element simply does not animate — it renders where it belongs, fully visible, as if
it carried no `data-kui` at all. From `md` up it fades in normally.

Each effect in the comma list carries its own condition, so one element can have two treatments:

```html
<h2 data-kui="fade-up below:md, fade-left above:md">
```

Those two would normally refuse to compose — both animate opacity and position — but because
neither can be live at a width the other is, they are not competing for anything.

| Spelling | When it runs |
|---|---|
| `above:md` | viewport is **at least** `md` wide |
| `below:md` | viewport is **narrower than** `md` |
| `above:md below:xl` | between the two — `md` up to, but not including, `xl` |

The two are exact complements, so `below:md` and `above:md` between them cover every possible width
with no overlap and no gap. The breakpoint itself belongs to `above`, the same way CSS's own
mobile-first `min-width` cascade works.

The scale is Tailwind's, in `rem` so it tracks the reader's font size:

| Name | Width |
|---|---|
| `sm` | `40rem` (640px) |
| `md` | `48rem` (768px) |
| `lg` | `64rem` (1024px) |
| `xl` | `80rem` (1280px) |
| `2xl` | `96rem` (1536px) |

Three things worth knowing:

- **It compiles to a media query, not to JavaScript.** A gated effect is a real `@media` rule in the
  shipped stylesheet, so resizing the window switches treatments instantly, with no script running
  and nothing to tear down — and the right thing happens even if the library's JS never loads. That
  is the whole reason there is no `kuinetic.matchMedia()` to call.
- **Only these five names.** A width you invent (`above:900px`) is refused with a console warning
  naming the five that work, because a stylesheet compiled ahead of time cannot hold a width that
  did not exist when it was compiled. Match your layout to the scale, or restyle the effect with
  your own media query.
- **A few effects are rendered in JavaScript** — pinning, counters, text splitting, dragging (the
  Catalog marks them). Those are gated too, and re-evaluated when the viewport crosses the
  breakpoint, but crossing one restarts the effect rather than morphing it.

## Different numbers on different screens

Write the numbers in the tag when one set fits every screen: `tween x:'6%,-56%' timeline:view`.
When phones need other numbers, name them as CSS custom properties in your own CSS and read them
in the tag:

```css
.strip-stage { --strip-from: 6%; --strip-to: -56%; }
@media (max-width: 640px) { .strip-stage { --strip-from: 0%; --strip-to: -80%; } }
```

```html
<div class="strip-stage" data-kui="tween x:'var(--strip-from),var(--strip-to)' timeline:view">
```

The names are yours, not library keywords; the effect reads whatever the screen sets.

---

## Knowing when an animation finished

Every animated element dispatches a `CustomEvent` at each of its own lifecycle points. They're plain
DOM events on the element itself, so you listen with `addEventListener` and write nothing
library-specific:

```js
document.querySelector('.hero').addEventListener('kui:finish', (event) => {
  console.log(event.detail.effects) // ['fade-up', 'blur-in']
})
```

| event | when |
|---|---|
| `kui:start` | the activation fired and the effects began |
| `kui:finish` | every finite effect on the element completed |
| `kui:reverse-finish` | the element finished playing *backwards* and is back at its from-state |
| `kui:cancel` | the effects were torn down or cancelled before completing |

`kui:finish` is the forward run only. An element playing out — the exit half of
`data-kui-on="pointerenter/pointerleave"`, or a `control().reverse()` — settles at
`data-kui-state="ready"` and reports `kui:reverse-finish` instead, so a listener that reveals the
next section on `kui:finish` doesn't fire it again on the way out.

They bubble, so one listener on `document` covers a whole page of animations:

```js
document.addEventListener('kui:finish', (event) => {
  event.target.classList.add('is-revealed')
})
```

`event.detail` carries `{ effects, activation, timeline, reason }`. `effects` is the same name list
`data-kui-fx` holds, so a delegated listener can tell which effect just finished without reading
the DOM. `reason` distinguishes routes to the same event — in particular, `kui:finish` arrives with
`reason: 'reduced-motion'`, and no preceding `kui:start`, for an effect that was skipped because
the visitor asked for reduced motion. The element really is at its end state, so anything you chain
off `kui:finish` still runs for those visitors.

There is deliberately **no per-frame event**. A `CustomEvent` for every animated element on every
frame would drag every compiled animation back onto the main thread, which is the one thing this
library is built to avoid. Read progress instead — see below.

### Calling a function when it finishes

`func:` names a global function to run when that element finishes. It is registered as an ordinary
`kui:finish` listener, so it fires at exactly the moment the event does and receives exactly what
the event gives a listener:

```html
<div data-kui="fade-up func:onReveal">…</div>
<script>
  function onReveal(event) {
    // `this` is the element; `event.detail` is the same payload a listener gets
    this.classList.add('is-revealed')
  }
</script>
```

**If your project has a build step, use `addEventListener('kui:finish', fn)` instead.** It works
with bundlers and ES modules, lets several listeners share one element, and needs no global at all.
`func:` exists as sugar for the no-build site — a page with a `<script>` block, an attribute, and no
module graph to hang a listener off — which is a real and large part of who this library is for.

Four things to know before you reach for it:

- **It only fires on `kui:finish`.** Not on start, not on cancel, and not on the `kui:reverse-finish`
  of an exit. Those have listeners; this key does not try to cover them.
- **The name has to be on `window`.** A top-level `function onReveal() {}` in a classic `<script>`
  puts it there, and so does `window.onReveal = …`. `const`, `let`, and anything inside a
  `<script type="module">` deliberately do not — that is a JavaScript rule, not a library one.
  A name that resolves to nothing warns and the animation continues.
- **It is looked up when the animation finishes, not when the page is scanned**, so a `<script>`
  that runs after kUInetic started still works.
- **Never build a `func:` value out of untrusted input.** The attribute names a function and the
  library calls it, so whoever controls the attribute controls which global function runs. On a
  hand-written page that is you. On a page where `data-kui` is assembled from a CMS field, a URL
  parameter, or anything an end user can influence, it is them — and any function the page put on
  `window` becomes reachable by name. There is no `eval` here and the value can never *be* code, but
  it can *name* code. For templated markup, keep the callback in an `addEventListener` and leave
  `func:` out.

---

## Controlling a running animation

`control()` hands you the playhead of anything already animating. It takes the same targets `play()`
does — a selector, an element, or any iterable of elements — and its methods chain:

```js
const kui = kuinetic({ observe: true }).start() // from a <script> tag: const kui = window.__kuinetic

const hero = kui.control('.hero')
hero.pause()
hero.seek(0.5)        // progress is normalized 0..1, never milliseconds
hero.timeScale(0.25)  // quarter speed; a negative value runs backwards
hero.play()
hero.reverse()       // plays out to the from-state; calling it twice is still one exit

hero.progress // 0..1, the least-advanced element in the selection
hero.state    // 'idle' | 'running' | 'paused' | 'finished'
```

`play()` takes authored parameters from the first step with the requested name and writes explicit
overrides back to `data-kui`.

To slow a whole section with a button, wrap it in `data-kui="slow-mo rate:0.25"`.
Use `controls:none` to start slowed without a button; see [slow-mo](?doc=catalog#t-showcase--10-names).

Progress spans the element's **whole** timeline — from the instant the activation fired to the end
of its last composed effect, authored delays included. So for
`data-kui="fade-up 600ms, blur-in 400ms delay:600ms"`, `seek(0.5)` lands at 500 ms, halfway through
the second of the two.

Two kinds of effect have no playhead to hand you, and `control()` says so by name rather than
quietly doing nothing:

- **JavaScript-rendered effects** (drag, pin, scroll-spy, the counters). They have no `Animation`
  object and no shared notion of progress, so pause, seek and `timeScale` do not reach them.
- **Scroll-driven effects** (`timeline: view | scroll | pin`). Their playhead belongs to the
  scroller — pausing or seeking one would be overwritten on the next scroll frame.

`reverse()` is the one method here that isn't a playhead call — it tells the animator which way the
element is travelling, so the element settles at `data-kui-state="ready"` and reports
`kui:reverse-finish`, and a later `pointerleave` won't play it out a second time. To travel forwards
again, activate the element (`play()`, `kui.activate()`, or its own entrance event): the animator
turns a reversing playhead around rather than restarting it. `handle.play()` is the counterpart to
`pause()` and does not change direction.

Both are listed on `handle.uncontrolled`, and the animator's reporter explains why. An element that
composes both kinds is still controlled as far as it can be: the CSS half responds, the rest is
named.

Want a value each frame? Read `progress` from your own loop, and pay only for the one element you
care about:

```js
const hero = kui.control('.hero')
const frame = () => {
  bar.style.width = `${hero.progress * 100}%`
  if (hero.state === 'running') requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
```

---

## Theming — the three colours it reads from your page

kUInetic ships with no colour palette of its own. A handful of effects — toggles, radios, the range
fill, step indicators, focus rings, cursor glows — read three **generic, un-namespaced** custom
properties straight off your page: `--accent`, `--muted`, `--border`. The library never defines any
of the three; it only reads them, each behind its own hardcoded fallback, so nothing breaks if your
page has none of them.

This is deliberate — a zero-config theming seam. If your page already sets `--accent` for its own
buttons and links, kUInetic's toggles and focus rings pick up the same colour automatically, with no
opt-in on your part. It cuts the other way too: if `--accent` is set on a shared ancestor for
something unrelated to branding, kUInetic's controls change colour along with it, with nothing in
your markup asking for that.

| Token | Fallback | Reads as |
|---|---|---|
| `--accent` | `#d2691e` | the "on" / filled / active colour |
| `--muted` | `#9a8d80` | the "off" / unfilled colour |
| `--border` | `#2a2422` | an unfilled track colour |

### What changes if you set them

`--accent` is read in 11 places across 9 effects:

- **`toggle-morph`** — the checked track (`forms.css:239`)
- **`radio-fill`** — the selected dot (`forms.css:263`)
- **`range-fill`** — the native thumb/track via `accent-color` (`forms.css:275`), and the filled
  portion of its own self-painted gradient (`forms.css:278`)
- **`step-progress`**, and `scrollytelling-step` (they share the `data-kui-step-state` contract that
  paints this) — the `before`/`active` segments (`forms.css:384`)
- **`border-draw`** — the focus-visible ring, behind `--kui-border-draw-color` (`interaction.css:248`)
- **`border-glow`** — the focus-visible and hover glow, behind `--kui-border-glow-color`
  (`interaction.css:265`, `:831`)
- **`cursor-spotlight`** — the pointer-follow glow, colour-mixed to 30% opacity (`interaction.css:894`)
- **`cursor-follow`** / **`cursor-lag`** — the synthetic trailing dot's fill (`interaction.css:932`)
- **`cursor-label`** — the label pill's background (`interaction.css:965`)
- **`proximity-glow`** — the shared light source, behind `--kui-proximity-glow-color`
  (`interaction.css:1122`)

(`cursor-invert`'s dot shares that same `interaction.css:932` rule with `cursor-follow`/`cursor-lag`,
but a more specific rule right after it overrides the fill back to a literal white via
`--kui-invert-color` — its `mix-blend-mode: difference` trick needs exact white to hold its contrast
guarantee, so `cursor-invert` is not actually affected by `--accent`.)

`--muted` is read in 2 places: `toggle-morph`'s unchecked track (`forms.css:219`) and
`step-progress`/`scrollytelling-step`'s unlit segments (`forms.css:374`).

`--border` is read in 1 place: the unfilled portion of `range-fill`'s track (`forms.css:282`).

### Which effects have an escape hatch, and which don't

Of those 15 reads, 4 are wrapped in a library-owned `--kui-*` property that sits *between* the
effect and the host token:

- `--kui-border-draw-color` (`interaction.css:248`)
- `--kui-border-glow-color` (`interaction.css:265`, `:831`)
- `--kui-proximity-glow-color` (`interaction.css:1122`)

Set one of those on the element and the effect stops consulting `--accent` at all.

The other 11 read `--accent` / `--muted` / `--border` directly, with nothing in between: all 8 uses
in `forms.css` (`toggle-morph`, `radio-fill`, `range-fill`, `step-progress`) and 3 more in
`interaction.css` (`cursor-spotlight`, the `cursor-follow`/`cursor-lag` dot, `cursor-label`). None of
these eleven has a per-effect knob. To keep one of them from picking up your page's token, either
override the rule itself at the `file:line` above, or keep your token from reaching kUInetic's
elements in the first place — define it on a narrower ancestor than the one your kUInetic controls
live under, or give your design system's slot a different name and translate it only where you
actually want kUInetic to pick it up.

### Why `--muted` and `--border`, not `--dim` / `--line`

The names were picked to match what the *demo* pages already call these slots. `demo/style.css` —
the pre-consolidation demo stylesheet — used `--dim`/`--line`, but every other demo page
(`system.css` and the standalone inline pages) calls the same two slots `--muted`/`--border`. Naming
the read after the minority spelling would have made it resolve to the hardcoded fallback almost
everywhere (`forms.css:214-218`, `:279-282`).

---

## Presentation components (showcase)

The showcase module (`src/showcase/`) provides pre-built presentation widgets for common marketing and portfolio patterns — dialogs, carousels, before/after comparisons, image hotspots, and device frames. Unlike animation-only primitives that leave DOM state to the author, showcase components manage accessible widget behavior, ARIA roles, and keyboard interactions directly.

### Lightbox (`lightbox`)

Wraps image thumbnails or links and opens an accessible modal viewer (`<dialog>`) with gallery navigation, image captions, and Esc/arrow key support:

```html
<div data-kui="lightbox">
  <a href="full-1.jpg"><img src="thumb-1.jpg" alt="Dashboard overview"></a>
  <figure>
    <a href="full-2.jpg"><img src="thumb-2.jpg" alt="Settings panel"></a>
    <figcaption>Settings panel</figcaption>
  </figure>
</div>
```

**Params:** `target:` selects image links or bare images (the default searches links and images inside the host), `scope:` (`self` default, or `page`), `scale:` (default `0.965`), `duration:` (default `280ms`), `ease:` (default `cubic-bezier(0.22, 1, 0.36, 1)`), `loop:` (`true` default, or `false`), `caption:` (`figcaption` default, which uses the enclosing `<figcaption>` and falls back to the image's `alt`; `alt`, `title` for the link's or image's `title`, or `none`).

### Video lightbox (`video-lightbox`)

Opens YouTube, Vimeo, or direct video files in an accessible modal shell, resolving embeds lazily and tearing down audio playback immediately on close:

```html
<a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ" data-kui="video-lightbox" title="Product walkthrough">
  <img src="poster.jpg" alt="Product walkthrough (2:14)">
</a>
```

**Params:** `target:` selects links (the default searches links inside the host), `scope:` (`self` default, or `page`), `aspect:` (`wide`, `tall`, or `square`; otherwise the video source determines it), `scale:` (default `0.965`), `duration:` (default `280ms`), `ease:` (default `cubic-bezier(0.22, 1, 0.36, 1)`).

### Before/after comparison (`compare`)

Stacks two media children and adds an accessible range slider that adjusts `--kui-compare` to clip the after image:

```html
<figure data-kui="compare position:50%">
  <img src="before.jpg" alt="Before: raw render">
  <img src="after.jpg" alt="After: graded output">
  <figcaption>Colour grading</figcaption>
</figure>
```

**Params:** `position:` initial divider position (default `50%`), `axis:` (`x` default, or `y`).

### Accessible carousel (`carousel-fade`)

Stacks slides in a fade crossfade with auto-generated prev/next buttons, dot indicators, touch swipe, and an autoplay pause/play button:

```html
<section data-kui="carousel-fade autoplay:6s" aria-label="Customer stories">
  <ul>
    <li><img src="story-1.jpg" alt="Case study 1"><p>Fintech scaling story</p></li>
    <li><img src="story-2.jpg" alt="Case study 2"><p>Retail migration story</p></li>
  </ul>
</section>
```

**Params:** `target:` selects slides (default `:scope > :is(ul, ol) > li`), `controls:` (`auto` default, or `dots`/`arrows`/`none`), `autoplay:` (off by default; minimum `2s` when set), `swipe:` (`true` default, or `false`), `next:`, `prev:`, `jump:` for authored navigation, `mute:` selector for a button controlling the active slide's video, `duration:` (default `500ms`), `ease:` (default `ease`). Authored navigation or `controls:none` disables autoplay so it cannot run without a pause button. Also available with horizontal sliding via `carousel-slide`, or seven-second autoplay and dots via `video-hero-slideshow`.

### Sticky scrollytelling (`scroll-story`)

Pairs a sticky media column with scrolling text step cards, switching active steps and media crossfades as steps reach the viewport reference line:

```html
<section data-kui="scroll-story side:end" aria-label="How it works">
  <div>
    <img src="step-1.png" alt="Step 1: connect">
    <img src="step-2.png" alt="Step 2: configure">
  </div>
  <ol>
    <li><h3>Connect</h3><p>Link your account in seconds.</p></li>
    <li><h3>Configure</h3><p>Set rules and alert thresholds.</p></li>
  </ol>
</section>
```

**Params:** `target:` media group (default `:scope > :first-child > *`), `sections:` step text group (default `:scope > :last-child > *`), `offset-top:` trigger line (default `50vh`), `side:` media column placement (`end` default, or `start`).

### Image hotspots (`hotspots`)

Places interactive pin buttons over an image using author-provided coordinates (`--kui-x` and `--kui-y`), opening notes via native popovers with CSS anchor positioning where supported and a JavaScript positioning fallback elsewhere:

```html
<figure data-kui="hotspots marker:number">
  <img src="dashboard.png" alt="Analytics dashboard">
  <ol>
    <li style="--kui-x: 32%; --kui-y: 48%"><strong>Filters</strong> Update without page reload.</li>
    <li style="--kui-x: 71%; --kui-y: 20%"><strong>Export</strong> CSV or PNG in one click.</li>
  </ol>
</figure>
```

**Params:** `marker:` marker appearance (`number` default, or `dot`), `target:` note list items (default `:scope > :is(ol, ul) > li`).

### Device frame (`device-frame`)

Draws device chrome — a browser top bar with decorative dots, phone notch, tablet or laptop bezel — entirely in CSS around existing media:

```html
<div data-kui="device-frame kind:phone color:#2a2a2a">
  <img src="app.png" alt="Mobile app home screen">
</div>
```

**Params:** `kind:` chrome style (`browser` default, or `phone`/`tablet`/`laptop`), `color:` bezel colour (default `#111`), `radius:` corner radius override.

### Slow motion (`slow-mo`)

Adds a button to slow all Web Animations, CSS animations, and transitions in its subtree to quarter speed (or an authored rate) for animation inspection:

```html
<div data-kui="slow-mo rate:0.25">
  <div data-kui="fade-up 600ms on:enter">
    Slow motion preview
  </div>
</div>
```

**Params:** `rate:` speed multiplier (default `0.25`, range `0.05`–`1`), `controls:` (`button` default, or `none` to start slowed without a button).

### Effect switcher (`switcher`)

Put `switcher` on a button group and point `stage:` at a separate element. Clicking a button
applies and replays its `value` as the stage's `data-kui` and marks the choice with `aria-pressed`.

```html
<div data-kui="switcher stage:#preview">
  <button type="button" value="fade-up 500ms">Fade up</button>
  <button type="button" value="zoom-in 500ms">Zoom in</button>
</div>
<div id="preview" data-kui="fade-up 500ms">Preview</div>
```

### Showcase no-JS behaviour

Without JavaScript, these examples retain their authored HTML. Linked lightbox images open their full-size files, and video-lightbox links navigate to the provider or video file; a bare lightbox image remains an image. Compare shows its two media elements in document order without a slider. Carousels remain visible lists of slides, and scroll-story shows its media followed by the step list. Hotspot notes stay in their numbered list below the image. Device-frame shows its media without chrome, and slow-mo leaves its content as authored without a toggle. The showcase styles that hide or clip active widget content require attributes stamped by JavaScript, so they do not hide content when scripts are disabled.

---

## Common mistakes

- **Mixing up `on:` and `timeline:`.** `on:enter` plays once and stays finished. `timeline: view()`
  is continuously scroll-linked and reverses on scroll-up. They're separate axes, not two tiers of
  the same thing — see [Architecture §5](?doc=design#5-activation-and-timeline-are-separate-axes).
- **Expecting a duration on a progress-timeline effect.** `800ms` is meaningful on `fade-up`; it's
  close to meaningless on `parallax-y` or `progress-ring 1200ms timeline:scroll` — progress there
  comes from scroll position, not a clock.
- **Two effects fighting over the same channel.** `fade-up` (opacity + translate) and `slide-left`
  (also translate) collide; compose `fade-up` with `blur-in` (filter) instead, or check the
  Channels column in the [Catalog](?doc=catalog) before combining two names.
- **Putting the cascade on each child.** Put `data-kui="cascade:60ms"` on the parent list
  to stagger its direct animated children.
- **Reaching for `from:` inside `data-kui` to order a group.** It's an effect parameter, as in
  `count-up from:0` or `motion-path from:20%`. Group ordering is `order:` on the parent, beside the step.

---

## Where next

- **[Catalog](?doc=catalog)** — all 320 named effects, grouped by category, with renderer and
  channel metadata for each.
- **[Architecture](?doc=design)** — the attribute grammar, the composition model, and why the
  library is built the way it is.
