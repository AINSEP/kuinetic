# GSAP and Motion capability map · 2026-12-11

kUInetic takes the animation mechanism, then expresses it in its own HTML attributes and CSS. Use original content and choreography. DaisyUI and the application supply the UI, semantics, and state. This is a source and history audit of the worktree at `ff67746`, checked against the advancing `main` and named branches. No tests ran.

The baselines are the August map, both parity outlines, and the catalog. [August 26-row map](../motion-research-gsap-motiondev.md) · [Parity outline](../implementation-outline-gsap-parity.md) · [Remainder outline](../implementation-outline-gsap-remainder.md) · [Catalog](../catalog.md)

Batch numbers come from `ADS-memory/.local-artifacts/motion-examples/batches.md`. Its `final.md`, `plan.md`, and the build folder's `REST-PLAN.md`, `TRIMMED-SCOPE.md`, `BEND-SPEC.md`, and lane reports establish prior scope and handoffs. Source and Git history determine landing status.

## 1. What shipped since August

| August row | Status and evidence |
| --- | --- |
| 1–3 | Already shipped at the baseline. `1a20b13` added `at:`, `3051693` open events and exit pairs, and `0af0b21` control and lifecycle events. `ff67746` adds shared-trigger broadcast behavior. `8707e87` adds finished-entrance hover replay. |
| 4–5 | CSS offset-path and scroll scrubbing were already shipped in `bd446b1`. `4df3fba` adds responsive `viewbox:` fitting and a route guide. `a57e5be` adds `text-path` for timed or scroll-driven SVG lettering. Distance waypoints are tracked below. |
| 6–7 | Existing pin and ambient primitives cover the mechanism. `76b94d5` fixes delayed and sequenced pin endpoints. `c0e73b9` shows timed letter entrances and independent ambient bobbing. Use separate channels or wrappers for effects with competing transforms. |
| 8 | Shared progress and stagger are shipped. `bfa6478` adds held word splits driven by inherited `--kui-progress`. `d6aef05` provides named/axis timeline consumption, and `src/core/declarations.ts` includes the stagger span in a pin's scrub timing. Use one stage progress source for text and nearby art. Separate native tracks can share an authored CSS timeline name and use `range:`. Mixed-duration siblings still normalize their timings separately. |
| 9–10 | Already covered. `167c65c` and `3977b7b` implement viewport and container gates. `2bcad8f` lands one-dimensional ordering, and `e9c8a8a` extends flat selector ranking across parents. |
| 11–12 | Done in `a347b3c` and `c42bda4`. `cols:auto` or a fixed column count, `order:x/y`, and `along:` supply spatial rank. `spread:` fixes the first-to-last start budget. Measured grids refresh on scan. |
| 13–14 | Easing the stagger distribution remains open. Four-way viewport actions shipped in `ffc02cb` as `actions:`. See `test/browser/crossing-skipped-jump.test.mjs` and `test/activation.test.ts`. |
| 15–16 | `a57e5be` ships spring catch-up on `scroll-progress smooth:true`. CSS can consume the result, including via the `timeline:pin` progress reader. Native scroll/view playheads follow raw input. Scroll-state marks and foreign viewport sentinels exist. Arbitrary class mutation remains a gap. |
| 17 | `f5e76d3` compacts staggered one-shot viewport arrivals reported together, including a per-arrival `spread:` budget. Its scope is ordinary sibling groups in one observer delivery. See `test/stagger-enter.test.ts`. |
| 18–19 | Authored XY geometry lists remain open. Property waypoint lists shipped in `1371bc8`. `e9c8a8a` raises the limit to eight and `85ca76b` adds per-group easing. Waypoint offsets are evenly spaced. |
| 20–22 | `a655e5b` ships `repeat:` and `yoyo:` for eligible CSS tracks, and `a3009a8` adds repeat for eligible finite JS effects. `e9c8a8a` adds CSS time-track `repeat-delay:`. Foreign triggers landed in `8d2fec3` (`from:`), with inline `via:` and the separate viewport sentinel in `248b64c`. Tunable `spring(...)` landed in `70f7567`. The separate bounce token has a fixed curve. |
| 23–26 | Cross-element labels and nested timelines remain open. The other rows describe teaching or UI patterns. `0d4c21e` adds editable Show Code values and `83d2990` generates captions. DaisyUI supplies the interface for any new examples. |

### December changes and queued work

| State | Commit and capability |
| --- | --- |
| On the study branch | `2e476da` includes `78b99b1` helix axis/phone fit and `1fa5486` `carousel-3d shape:curve`. Its strips bend each image with deck position. The Motion lane D ribbon is a continuous curved surface moving through 3D space. [Carousel audit](../reviews/2026-12-11-carousel-3d.md) |
| On the study branch | `ff67746` includes latch (`45fc979`), scroll-deck start offset (`fe63767`), touch hover/tap, root margin, marquee pixel speed, same-delivery stagger and foreign viewport sentinels. `12c78c2` adds `kui-tv-static` for navigation and `view-swap`. The pseudo-element ask still needs a painter ownership decision. [Broadcast audit](../reviews/2026-12-11-broadcast-asks.md) |
| Main advanced during review | `67cfe0a` incorporates `codex/local-fixes` through `690b6d3`, including `target:children` (`7e02170`), viewport drag bounds/handles, row-loop coverage, and exit fade fixes. `d652bd0` incorporates `origin/codex/structure-css`, including declarative FLIP filter/sort/shuffle (`2cc8f82`), pin fill/bleed and viewport hold gating, and morph lifecycle/name fixes. Both requested branch ranges are empty at that main snapshot. |
| Tween power branch | `origin/codex/tween-power` through `43d9d1a` adds `width`, `height`, validated `--name` and CSS-backed SVG geometry (`540aeb0`), CSS distance waypoints that hold and retrace (`4dabe85`), and a ten-traveller crossing-path example (`1eeca08`). A continuous custom property needs an authored typed `@property`. SVG coverage follows the explicit geometry list. These commits sit outside main at `d652bd0`. |
| Separate fix in progress | Relative endpoint values such as `x:'+=100'` remain assigned to the existing tween fix. The local `savant/tween-relative` ref had no distinct implementation commit at review time. |

## 2. Representative mechanisms and gaps

I selected 15 pieces from the public galleries. Evidence for Motion+ pieces comes from their public descriptions and the prior local frame notes where available. Current behavior was checked against source and published examples. Sources are the [GSAP showcase](https://gsap.com/showcase/) and [Motion gallery](https://motion.dev/examples).

| Piece | Transferable mechanism and current shape |
| --- | --- |
| [Sony Walkman, 2026](https://sonywalkman.aiziza.com/) | A spatial deck, a scroll shutter, and a separate ambient texture layer. Compose deck, scroll and ambient effects on distinct hosts. [Published effect breakdown](https://www.osmo.supply/showcase/sony-walkman-2026) |
| [FORMAT](https://format.obys.agency/) | Scroll continuously advances through distinct scene proportions. Pin progress covers choreographed phases. Its physics-driven interactions also use Matter.js. [Studio interview](https://www.commarts.com/webpicks/format) |
| [Grid stagger](https://motion.dev/examples/js-stagger-grid) | Radial start times from the centre or the clicked cell. `cols:` handles the spatial ranks. The app can set `order:` in markup before a group scan. |
| [Scroll word reveal](https://motion.dev/examples/react-text-scroll-word-reveal) | One progress value drives many word thresholds and a separate indicator. Use a progress publisher, held splits and an authored indicator. |
| [Scroll-linked spring](https://motion.dev/examples/vue-scroll-linked-with-spring) | The displayed value catches up to the scroll target. Use `scroll-progress smooth:true` where the output can read the published value. |
| [Infinitely looping path](https://motion.dev/examples/js-svg-path-offset-loop) | A visible SVG dash laps a closed path while its length can change. The prior batch 5 recipe uses normalized `pathLength`, authored `stroke-dasharray` and repeating `draw-stroke`. Tween power can also animate an authored typed dash-length variable. Use `motion-path` when the traveller is an element. |
| [Gallery: Helix](https://motion.dev/examples/react-gallery-helix) | One deck position advances cards on a helix. Use `carousel-3d shape:helix`. |
| [Gallery: Sphere](https://motion.dev/examples/react-gallery-sphere) | Cards have both latitude and longitude. `shape:sphere drag-axis:both` supplies this on a spatial deck. |
| [AnimatePresence modes](https://motion.dev/examples/vue-animate-presence-modes) | Waiting for exits and letting survivors reflow. Use the wait view-transition type or app-signalled FLIP exits depending on the host. |
| [Carousel: Offset-linked animations](https://motion.dev/examples/vue-carousel-item-offset) | An item's signed offset drives CSS motion on its content. Spatial decks publish item offsets and fractional control distances. |
| [Add to basket](https://motion.dev/examples/js-add-to-basket) | Measure two boxes, send an inert visual between them, then clean up. `image-flight` supplies the motion. The app owns cart changes. |
| [Gallery: Depth of field](https://motion.dev/examples/react-gallery-depth-of-field) | Camera depth controls per-card blur as the deck moves. The sphere needs a paint signal derived from depth. |
| [Three.js: TSL particle morph](https://motion.dev/examples/js-three-tsl) | One animated uniform interpolates a whole cloud of particles on the GPU. Lane D. |
| [Particle orb](https://motion.dev/examples/react-particle-orb) | Particles form a volumetric object with continuous updates. Lane D. |
| [Command Palette](https://motion.dev/examples/vue-command-palette) | OUT. Filtering, selection and keyboard routing are UI behavior. Animate the app's authored dialog with existing open/close effects. |

The scores are planning judgments for kUInetic. S is localized, M coordinates an existing primitive with setup/compilation, and L adds an ownership or rendering lifecycle. Value 5 means broad reuse or a direct owner priority.

| Mechanism still missing from the grammar | Smallest kUInetic shape | Size | Value | Evidence |
| --- | --- | --- | --- | --- |
| Different-length sibling tracks share one pin timing scale. | Let a stage supply an inherited CSS time to `timeline:pin`'s existing delay calculation. Existing per-host timing remains the default. | S | 5 | [FORMAT](https://format.obys.agency/), [Scroll word reveal](https://motion.dev/examples/react-text-scroll-word-reveal), August row 8 |
| One stagger group has non-uniform start gaps, independent of each item's easing. | Sample a monotone `stagger-ease:` at existing ranks during setup and apply the results to the existing `spread:` budget. CSS easing only changes motion after a track starts. | M | 3 | [GSAP Staggers](https://gsap.com/resources/getting-started/Staggers/), row 13 |
| Tween hits intermediate values at arbitrary fractions of its duration. | Add one optional offset list to existing tween waypoints. Emit literal CSS keyframe selectors at setup because keyframe percentages require literals. The browser drives playback. | M | 4 | [Motion keyframe times](https://motion.dev/docs/react-transitions#times), row 19 |
| Sphere card paint tracks camera-space depth during drag or spin. | Add a CSS depth-derived blur amount to the sphere. Apply the filter on the flat artwork layer inside the slot, preserving the depth-sorting parent. | S–M | 4 | [Gallery: Depth of field](https://motion.dev/examples/react-gallery-depth-of-field), batch 28 |
| Author route geometry directly as XY stops. | If requested, accept one point-list param on `motion-path` and convert to path data once with one fixed interpolation. CSS drives offset distance. Existing SVG geometry covers the motion today. | S–M | 2 | [GSAP MotionPath coordinate arrays](https://gsap.com/docs/v3/Plugins/MotionPathPlugin/), row 18 |
| Trigger any class on a foreign element when a range is active. | If a real consumer needs a selector signal, publish one owned data state through the existing scroll threshold/tracker. CSS timelines cannot mutate another element's attributes. | S–M | 2 | [GSAP ScrollTrigger toggleClass](https://gsap.com/docs/v3/Plugins/ScrollTrigger/), row 16 |
| Snap scroll position to stops defined by the animation. | Native scroll snap covers physical snap points. Numeric playhead stops require the scroll driver to own the settling scroll write. Keep this out of the round. | L | 2 | [GSAP ScrollTrigger snap](https://gsap.com/docs/v3/Plugins/ScrollTrigger/) |
| Trigger at a child's crossing inside a transform-driven horizontal track. | Derive a child's crossing range from the existing horizontal track's measured travel and report through the scroll tracker. A translated rail has no horizontal scroll offset for CSS to read. | M | 2 | [GSAP ScrollTrigger containerAnimation](https://gsap.com/docs/v3/Plugins/ScrollTrigger/), [Motion Horizontal Gallery](https://motion.dev/examples/vue-scroll-horizontal) |
| Retarget a shared native scrub playhead with a fixed-duration catch-up. | Keep the existing spring progress publisher for CSS consumers. Exact time-based catch-up would require a finite JS follower and a progress-owned playback path, since the native clock follows scroll directly. | M | 2 | [GSAP ScrollTrigger numeric scrub](https://gsap.com/docs/v3/Plugins/ScrollTrigger/), [Scroll-linked spring](https://motion.dev/examples/vue-scroll-linked-with-spring), row 15 |
| Relative endpoint from a live property value. | Use the existing tween fix to resolve the starting value once per activation and then let CSS interpolate. A CSS expression alone has no reliable input for the pre-animation computed value of the property it writes. | M | 4 | [GSAP Tween](https://gsap.com/docs/v3/GSAP/Tween/) |
| Seek via labels across nested sequences. | Existing `at:`, shared pin timing and completion events cover local sequencing and handoffs. General named nesting would need a JS timeline model. Keep it off this round. | L | 1 | [GSAP Timeline](https://gsap.com/docs/v3/GSAP/Timeline/), row 23 |
| GPU uniforms drive particle morphs, effect bindings, and a volume. | One opt-in renderer and bounded JS bindings to a scene's uniforms and buffers. CSS cannot move vertices or render these particle buffers. | L | 4 | [TSL particle morph](https://motion.dev/examples/js-three-tsl), [Particle orb](https://motion.dev/examples/react-particle-orb), [Motion gallery's vgpu Effect bindings listing](https://motion.dev/examples) |
| One continuous image strip deforms, rolls and travels through 3D. | Lane D `bend` over the shared renderer. A deforming mesh preserves one continuous surface through perspective. | L | 5 | Owner's Motion build notes, `build/BEND-SPEC.md` |
| Pointer field, follower chain, live drag reorder and flat shader backlog. | Deferred by owner. Their smallest shapes are measured per-item signals, springs attached to one leader, app-owned order plus FLIP, and opt-in shader programs, respectively. | M–L | 2 | [Magnetic filings](https://motion.dev/examples/vue-magnetic-filings), [Multi-follow](https://motion.dev/examples/vue-cursor-multifollow), [Reorder grid](https://motion.dev/examples/vue-reorder-grid), [Watercolour shader](https://motion.dev/examples/js-vgpu-majora-watercolour) |
| Runtime-generated dialogs, menu systems, cart, toast stack state, or sortable-list components. | OUT. Animate the authored UI and app signals with the existing discrete, flight and FLIP primitives. | — | — | [Command Palette](https://motion.dev/examples/vue-command-palette), [Add to basket](https://motion.dev/examples/js-add-to-basket), [Reorder grid](https://motion.dev/examples/vue-reorder-grid) |

## 3. Motion batch ledger

Done means the agreed motion mechanism is present in code or has an existing-primitive recipe. The November trim governs the tails of each batch.

| Batch | Status and landing evidence |
| --- | --- |
| 1–2 | Done. `04ccc59` adds circular/inset discrete reveals, backdrop animation and keyed `view-swap` with directional types. |
| 3 | Done. `508c2c1` builds curtains and `8458199` finishes pixels. Structure CSS later moves authored scene visibility into the curtain commit. |
| 4 | Done. `04ccc59` adds the wait transition and outgoing-before-incoming delay hooks. App-owned exits use the FLIP recipe in batch 20. |
| 5 | Done in the trimmed scope. CSS recipes and small params in `04ccc59`, dots morph in `8458199`, and pointer wobble in `4df3fba`. |
| 6 | Done. Drag limits, lock and wrap in `508c2c1`. The local fixes add hard viewport bounds and drag handles. The two-axis pointer field stays deferred under 23. |
| 7–8 | Done. `bfa6478` ships stepped text, held splits and cursor targets/content. `8458199` adds typing rhythm and scatter. Circular cursor lettering has an SVG recipe in lane A's prior build report. |
| 9–12 | Done. `04ccc59` adds fan-out motion. `daf74bb` adds radius/toggle tween, measured width and live rolling numbers. The host app owns menus and badges. |
| 13–14 | Done for mixed-width rows, loop/coast/RTL and authored control/timer signals. `a258f5b`, `723ea0a`, `a57e5be`. Offset-driven decoration is CSS. Interactive pagination, thumbnails and scrubber UI are app work. |
| 15–18 | Done. `d6aef05` adds hold/drag signals, scroll axis and named sources, wipes, and stack departures. `a57e5be` adds scroll/speed deck driving and spring progress. |
| 19 | Done. `4df3fba` adds bounded DOM confetti and cursor trails. |
| 20 | Done at agreed scope. `75bd5d8` adds FLIP on state changes, `9025222` adds app-signalled exits and number tokens, and `2cc8f82` adds declarative list controls on main. Arbitrary already-removed-node capture was cut. |
| 21–22 | Done. `75bd5d8` adds chained morphs. `9025222` adds lightbox and image flights, with later sizing fixes in `b132d50`. |
| 23–25 | Deferred. Per-item pointer field, linked followers and live drag reorder. |
| 26–27 | Done at agreed scope. CSS cube in `4df3fba`, line and helix in `054d47c` and `a57e5be`, and axis/fit improvements in `78b99b1`. The big inside ring uses the clipped-ring recipe. |
| 28–29 | Sphere, two-axis drag and line/column switching done in `054d47c`. **Open** from 28 is depth of field. Batch 29's line-to-column flight is landed. |
| 30 | Deferred. Flat shaders and live-DOM distortion stay parked. |
| 31 | **Open, large.** `57bae58` supplies the 3D scaffold. Renderer, packaging, effects and continuous ribbon remain lane D. Other materials, scene/orbit demos and glTF stay parked. |
| Phase 3 | Example pages are outside this build round. Add only the catalog examples required for new capabilities. |

## 4. Ranked Codex Cloud build plan

Each lane edits its own catalog section. The lead integrates generated notes or catalog artifacts if needed, and handles commits. Use original geometry and motion fixtures. Acceptance tests below are for the authorized Cloud round. Run **no tests of any kind on the owner's machine**. Every brief also excludes `todo.md` and `demo/showcase.html`.

### 1 · Lane A — Shared pin timing · S · value 5

- Scope. Keep the inherited `--kui-progress` source and expose one CSS time override on the pin stage, proposed `--kui-pin-duration`. At 50% of a 1.2s stage, a 600ms sibling should be done while a 1.2s sibling is halfway. Preserve each track's delay, duration and repeat count. The author sets a span covering the latest track end. Scope the override to its own pin stage, with a reset at nested pins. Document original crossing travellers, each with its own stagger and path stops, a synchronized second channel and an ambient time-based layer.
- Files. `src/core/declarations.ts`, pin styles, `docs/catalog.md` section B, and pin/browser fixtures. Do not touch stagger rank code (B), tween track emission (C), deck (E), or 3D (D).
- Acceptance. Catalog entry plus real compiler and browser tests at known scroll fractions, including backward scrubbing, different sibling durations, nested pin isolation, a late staggered endpoint, and omitted-override defaults. No local tests.

### 2 · Lane C — Uneven tween timing · M · value 4

- Scope. Start after tween-power lands. Add one explicit per-tween percentage list, proposed `offsets:'0%,20%,100%'`, shared by its waypoint channels. Require matching counts, strictly increasing declared positions and 0/100 endpoints. Reuse the incoming root-scoped CSS rule installer, keyed by shape and offset signature. Keep the static blocks for evenly spaced tracks. The browser interpolates all frames.
- Files. `src/effects/tween/`, `src/shared/tween/`, tween notes and the generic tween catalog section. Do not touch relative value resolution, motion-path distance lists, pin timing (A), or stagger configuration (B). Rebase over the separate relative-tween fix before integrating.
- Acceptance. Catalog entry plus real compiler/browser tests for an unequal middle stop on two channels, midpoints on both sides, reverse seek, malformed lists, channel ownership and rule cleanup across two hosts. No local tests.

### 3 · Lane E — Sphere depth of field · S–M · value 4

- Scope. Extend `carousel-3d shape:sphere` with one maximum blur length, proposed `depth-blur:`. Derive normalized depth from the existing slot angles, latitude and host pitch with CSS. Filter an authored flat artwork child. Keep direct images usable without the optional blur. No new frame loop, camera controls or deck shape.
- Files. `src/css/carousel.css`, `src/effects/carousel/index.ts` and the carousel descriptor/notes, catalog section N. Do not touch the playhead, gesture mechanics, row copies, curve strips, WebGL tier (D) or base compiler (A/C).
- Acceptance. Catalog entry plus real browser tests comparing near/far blur at two pitch angles and during spin/drag, with depth hit-testing and responsive widths. Confirm disabled treatment and a static reduced-motion view. No local tests.

### 4 · Lane B — Eased stagger starts · M · value 3

- Scope. Extend the existing `spread:` group budget with one `stagger-ease:` param using monotone CSS easing keywords. Reuse the numerical evaluator in `src/shared/numbers/playback.ts`. Shape normalized ranks after ordering and write through existing stagger offset hooks. Preserve the ranks, their ties, and the first and last start offsets. Use the same distribution for ordinary, selector and compacted viewport groups. Motion between starts keeps the effect's own easing.
- Files. `src/shared/stagger.ts`, `src/shared/stagger-config.ts`, `src/shared/parse.ts`, `src/core/stagger.ts` and the catalog's stagger contract. Do not touch pin delay arithmetic (A), tween schema (C), decks (E) or viewport crossing logic.
- Acceptance. Catalog entry plus real group tests for straight and eased start offsets, one item, tied grid ranks, partial arrivals, and teardown. Browser test confirms the last item starts at the same budget and the easing affects starts only. No local tests.

### 5 · Lane D — Optional three.js renderer and effects · L · value 5 when resumed

- Scope. Keep this lane independent and gated on 3D resumption. Land the shared renderer and packaging first, then a bounded TSL particle morph (`three-tsl`), an effect-bound uniform (`vgpu-effect`), `particle-orb`, and `bend`, in that order. Share one renderer lifecycle across these effects with opt-in loading, measured resize, paused idle work, and disposal. Use an authored fallback until the first successful frame. Start `bend` with continuous strip travel and visible real-image fallback per `BEND-SPEC.md`. Price the staged grid landing separately.
- Files. `src/3d/`, `package.json`, `scripts/build-tiers.mjs`, `scripts/build-standalone.mjs`, `docs/3d-tier-grammar.md`, and tier catalog entries. Publish the opt-in subpath and standalone 3D/all-in-one outputs with three.js as an optional peer. Do not touch default CSS decks (E), flat advanced shaders, base timing/stagger (A/B/C), or glTF/model loading.
- Acceptance. Catalog entry for each shipped effect plus real Cloud GPU-browser fixtures for rendered output, moving uniform/mesh, pause/resize, context failure or loss, reduced motion, and release. Bundle and import tests prove the base avoids three.js, while the 3D and all-in-one entry points register the effects. No local tests.

## 5. Owner decisions

1. Resume lane D in this Cloud round, or dispatch A, C, E and B first?
2. After the first continuous ribbon works, approve pricing for a separate peel-off/grid landing?
3. If an authored effect needs `::before` or `::after` playback, choose the rule for claiming that painter slot before scheduling the Broadcast ask.
