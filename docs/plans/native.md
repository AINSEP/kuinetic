# kuinetic/native: full-scope plan (Codex 6.2 Sol, reviewed by Claude, 2026-12-02)

> **Claude review overrides. These win over the plan below.**
> - **Base branch:** create `feat/native` from the finished `feat/shared-core` head after commit 57, NOT from main. Shared-core is not merged; merging needs the owner.
> - **Cut commit 9 (Reanimated CSS-animation routing).** Use one driver, the worklet playhead, for every track. Two drivers with parity checks double the testing for a later perf tweak.
> - **Cut the TypeScript language-service plugin in commit 56.** String hints stay `EffectName | (string & {})` as agreed. Keep the catalog gate, exactly one status per registered name.
> - **Commit 55 (audio):** consume app-supplied PCM/spectrum only. No mic adapter demo.
> - **Owner API rules (from amend-native):**
>   - The component is `Kui`; `fx` / `data-kui` take string | flat object | array. `data-kui` wins with a dev warning.
>   - No split description props, and no `Motion.*` / `Kui.Group`; a parent `cascade:` staggers children.
>   - `useKui(string)` returns the controller, attached with `motion={controller}`.
> - **Tests:** run them in the cloud (allowed there). Never on the owner's Mac. Never merge, tag, publish or bump the version.

**Build `kuinetic/native` as one release on top of the completed shared-core refactor.** The proposed catalog covers **328 of 346 registered names**: 58 full, 270 adapted, 18 unsupported. The local `feat/shared-core` worktree was at `239c15c`, before the full extraction. I reconciled the inventory against its generated name map and the tier registrars. The counts below are planned support, pending implementation and device verification. No files changed and no tests ran.

## Implementation contract

**Start `feat/native` from `main` after shared-core lands through commit 57.** Pin the merge SHA in the implementation brief. Native consumes descriptors, tracks, normalization, timing, composition, geometry and state machines from `src/shared/`. It supplies native measurements, inputs and rendering. When a shared function needs to run in a worklet, make the existing implementation worklet-safe and keep its web parity checks. The arc-length adapter cut from the refactor is new geometry and belongs in this project.

**Public API.** Export `Kui`, `Kui.Text`, `Kui.Pressable`, `Kui.ScrollView`, `Kui.FlatList`, `Kui.Carousel`, `Kui.Provider` and `useKui`. `fx` and `data-kui` both accept the web string, one flat typed declaration or a readonly declaration array. `data-kui` wins with a dev warning when both are set. Strings parse into the shared representation. Objects enter it directly and receive the same validation and diagnostics. The inspected `normalizeFx` still serializes and reparses objects, so the direct object path needs a shared change with parity fixtures. Generate name and per-effect parameter suggestions from the catalog, including editor completion at effect-name positions inside strings. Keep effect configuration in the declaration. React props carry host data and runtime state such as `present`, carousel `paused`, refs and callbacks. Parent `<Kui fx="cascade:65ms">` staggers keyed Kui children. `useKui(fx)` attaches through `motion` and controls the whole declaration with play, pause, restart, cancel, reverse, rate and finite `seek(0…1)`. Unbounded runs support playback controls and have undefined normalized seek. [Owner amendments](</Users/la/.claude/harness-tmp/claude-501/-Users-la-Programming-kUInetic/1ee66988-a135-4b97-b501-c065f5157c7b/scratchpad/codex/amend-native.md>)

**Runtime.** Use one Reanimated UI-thread playhead per controlled declaration. Resolve and validate through shared, sequence the full declaration, then bind native targets and channels. Preserve omitted endpoints, authored easing, `at:` precedence, repeat gaps and yoyo. Use Reanimated CSS animations for isolated tracks whose style properties, timing and lifecycle fit. Use worklets for seeking, composition, gestures, scroll and geometry. Register keyed React parts for effects that need targets. Report browser-only selectors, CSS expressions and unsupported host/channel combinations by effect and parameter. [Shared-core plan](</Users/la/.claude/harness-tmp/claude-501/-Users-la-Programming-kUInetic/1ee66988-a135-4b97-b501-c065f5157c7b/scratchpad/debate/plan-in-repo.md>) · [Reanimated supported properties](https://docs.swmansion.com/react-native-reanimated/docs/guides/supported-properties/)

**Package.** Keep one npm package. Add `./native` with ESM and declarations under `dist/`, using a separate emit that preserves worklet directives for the consuming app’s Babel transform. Wire it through `build:dist` and `prepack`. Use optional package peers for React, React Native, Reanimated, Worklets, RNGH and SVG, all required by the native entry. Pin the Expo SDK 58 New Architecture fixture to the verified SDK tuple. Expo’s branch currently lists React **19.3.0**, RN **0.88.1**, Reanimated **4.7.1**, Worklets **0.13.0**, RNGH **~3.3.0** and SVG **15.16.0**. Expo’s RNGH pin and RNGH’s published RN compatibility table disagree, so confirm the actual native build and gesture in commit 2 before locking the peer range. If the bundled pairing fails, verify a compatible RNGH 3.x on SDK 58 using development builds. Expo Video, Audio, Blur and Clipboard can live in the example’s host adapters. [SDK 58 manifest](https://github.com/expo/expo/blob/sdk-58/packages/expo/bundledNativeModules.json) · [RNGH compatibility](https://docs.swmansion.com/react-native-gesture-handler/docs/) · [Expo Reanimated setup](https://docs.expo.dev/versions/v58.0.0/sdk/reanimated/) · [Metro package exports](https://metrobundler.dev/docs/package-exports/)

**Visibility and accessibility.** `Kui.Provider` supplies the screen viewport, focus, app state and live OS reduced-motion preference beneath `GestureHandlerRootView`. `on:enter` measures the stable outer box against the screen and **nearest** library scroll viewport. A 0% threshold requires positive overlap. `Kui.FlatList` uses a stable row-level viewability configuration and `keyExtractor`; row thresholds must agree with the list configuration. Keep once-fired keys through recycling and remove them when data keys disappear. Native press, focus and visibility edges drive supported activation pairs. Pause offscreen/background cadence and autoplay. Resolve reduced motion through the shared policy and `rm:`, settle or fade where appropriate, and keep content, input, navigation and manual carousel controls usable. [FlatList viewability](https://reactnative.dev/docs/flatlist#viewabilityconfig) · [RN accessibility settings](https://reactnative.dev/docs/accessibilityinfo)

**Rendering limits.** Cube faces, card flips, the inside and outside rings, and spatial decks use independently projected siblings with deterministic paint order and hit testing. RN has no `preserve-3d` across child trees, scene-wide depth buffer or general `backdrop-filter`. Glass can use an explicit native blur target. SVG masks and filters apply to SVG artwork and image inputs. Page morphs use explicitly paired live content, with the app owning route changes and focus. **`expo-gl` is out.** Supporting the shader presets would require a texture, compositing and lifecycle renderer. The non-GL advanced scenes, camera layers, particles, fluid trails and audio drivers still ship. Skia, Lottie and WebView are outside the project. [RN transforms](https://reactnative.dev/docs/transforms) · [SVG filters](https://github.com/software-mansion/react-native-svg/blob/main/USAGE.md) · [Expo BlurView](https://docs.expo.dev/versions/v58.0.0/sdk/blur-view/) · [Reanimated shared-element limitations](https://docs.swmansion.com/react-native-reanimated/docs/shared-element-transitions/overview/)

## Numbered commits

Each commit targets **250–500 changed lines including tests**, excluding lockfiles and generated output. An **Opus coordinator** hands off one commit at a time to a **Sonnet subagent in the cloud**, reviews it, and waits for required checks on that exact SHA before dispatching the next. Each brief carries the pinned shared SHA, the effects and acceptance cases in scope, and the owner’s rule: **never run any tests on the owner’s Mac. Cloud runs and hosted CI are authorized.** Keep one draft PR with a SHA and CI result per commit. Split an oversized change into independently green commits. The owner handles merge and release.

| # | Commit | Implementation and acceptance cases |
|---:|---|---|
| 1 | Native package and Expo fixture | Wire peers, subpath, declarations and pack. Add the SDK 58 example shell and a public-import smoke screen. Verify clean web installs and native TypeScript resolution. |
| 2 | Required native CI | Add Jest 30 with `jest-expo`, Reanimated setup and RNGH 3 mocks. Install the actual tarball in an isolated Expo fixture and export via Metro for iOS and Android. Verify the base native build and a gesture on both platforms in the cloud. |
| 3 | Declarations and `Kui` hosts | Wire `Kui`, `.Text` and `.Provider`, direct shared object normalization, precedence and diagnostics. Check string/object/array equivalence, including quoted values and hoists. |
| 4 | Compiler and composition | Consume shared schemas, timing, capabilities and channel claims. Resolve before sequencing; bind targets afterward. Check conflicts, disjoint writes and unsupported steps. |
| 5 | Playhead and `useKui` | Add controls, progress/state, finite seek, rate, completion and detach. Check signed offsets, gaps, reverse, yoyo and interrupted playback. |
| 6 | Press, focus and presence | Add `.Pressable`, activation aliases, pair edges and controlled exit retention from the declaration. Check release, cancel, accessibility activation and re-entry. |
| 7 | Reduced motion and app lifecycle | Subscribe to OS preference and provider focus/app state. Check live changes, pending completion, loops, resume and usable final states. |
| 8 | Basic track renderer | Map shared fade, slide, zoom, rotate, character and static tracks to ordered native channels. Check base styles, pivots, omitted endpoints and RTL. |
| 9 | CSS animation routing | Route eligible tracks and simple loops through Reanimated CSS. Check sample parity with the worklet path and cleanup when a track changes drivers. |
| 10 | Parent cascade | Use shared rank math for keyed children, spread, order, grid columns and along-axis ranks. Check reorder, removals, resize and nested groups. |
| 11 | Screen and scroll visibility | Add `.ScrollView` and a batched measurement pass. Check initial entry, zero-area hosts, nearest viewport, content resize and focus changes. |
| 12 | List viewability and cadence | Add `.FlatList`, stable callback composition and once-per-key retention. Use shared `every:` scheduling. Check recycling, removed keys, busy ticks and background pause. |
| 13 | Tween | Bind shared scalar/waypoint groups and toggle. Cover supported static base styles, 2–8 stops, easing and axis precedence, projected `z`, and SVG-only filter channels where applicable. |
| 14 | Arc-length geometry | Restore the cut `svg-path-properties` adapter. Bundle its JS privately with the license notice. Verify bounded tables for lines, arcs, invalid paths, zero length and discontinuous subpaths. |
| 15 | Path travel | Use shared fit and travel math with native layout, cache and an optional SVG guide. Check anchors, viewboxes, tangents, reverse/yoyo and composition. |
| 16 | Pan and bounded drag | Feed RNGH pan events into shared axis, bounds, resistance and detent math. Check resize, wrapping, axis lock and scroll arbitration. |
| 17 | Release, swipe and long press | Reuse shared spring/release state on the UI thread. Check mid-throw pickup, velocity, canceled settles, hit slop and callback delivery. |
| 18 | Carousel host and slide/fade | Add `.Carousel` with keyed data, controls, swipe, pause and autoplay. Preserve the shared step-progress meaning of `carousel`; use slide presentation by default on the carousel host. Check empty, single and reordered decks. |
| 19 | Loop carousel | Drive the shared loop from measured mixed widths. Check seam crossing, insufficient loop coverage, RTL and resize. |
| 20 | Stack and flat orbit | Render shared poses and sort siblings. Check depth crossings, clipping, inactive-card accessibility and hit order. |
| 21 | Projected ring | Add `carousel-3d`, `-high` and `-low` with shared placement and fitting. Check edge-on cards, tap targeting and stable ordering during rotation. |
| 22 | Inside ring and spatial variants | Add the concave ring and shared helix, drum, sphere and other representable deck poses. Check near-plane culling, facing, fit and swipe at both ends. |
| 23 | Flips, fold and book turn | Render single- and two-face motion with native perspective, pivots and face culling. Check reversal at the crossover and focus on the visible face. |
| 24 | Cube | Render the six authored faces with shared scene poses, projected depth and back-face handling. Verify turn and tumble on both platforms. |
| 25 | Text splitting and reveals | Segment into `Text` runs, measure line layout, and keep one accessible text value. Check graphemes, RTL, font scaling, wrapping and relayout. |
| 26 | Text playback | Bind shared typing, scrambling, decoding, glitch and cycling state. Check replacement while running, bounded display updates and spoken output. |
| 27 | Text paint | Add highlight, underline, redaction and SVG gradient/outline treatments. Check wrapping, contrast, SVG clipping and access to the underlying text. |
| 28 | Variable fonts and moving text | Bind RN 0.88 font axes on supplied fonts. Add marquee and projected extrusion. Check custom axes, scroll-linked marquee and accessibility duplicates. [RN 0.88 variable fonts](https://reactnative.dev/blog/2026/10/19/react-native-0.88) |
| 29 | Counters and odometers | Use shared formatting and playback with native label updates and keyed digit columns. Check locale, sign changes, rollover and interruptions. |
| 30 | Scroll-linked tracks and progress | Feed UI-thread scroll offset and measured view bounds into shared range/progress math. Check RTL, insets, ranges, overscroll and resize. |
| 31 | Pinning and horizontal travel | Build managed sticky and overlay hosts using shared distances and progress. Check spacer continuity, nested scrollers and stacking order. |
| 32 | Snap, spy and scrub | Wire native snap/scroll-to, keyed sections, frame sequences and a player seek adapter. Check offsets, stale seek requests and scroll ownership. |
| 33 | Keyed FLIP | Feed measured before/after layouts into shared FLIP deltas and Reanimated layout animations. Check reorder, filter, grid/list, masonry and overlapping updates. |
| 34 | Layout size and anchors | Add accordion height, anchored expansion and tab-indicator tracking. Check measurements during interruption, unmount and font scaling. |
| 35 | Form field visuals | Bind controlled focus, values, checked state and validation to shared tracks. Check `TextInput`, switches, checkboxes, radio and range accessibility. |
| 36 | Form progress and submission | Use shared strength, stage and step calculations. Check async submit success/failure, duplicate activation and keyed navigation. |
| 37 | Navigation and discrete state | Add controlled panel/drawer/menu transitions and scroll-linked headers. Check quick toggles, app-owned focus and reduced motion. |
| 38 | Page motion and swaps | Add page tracks, curtains and explicitly paired live overlays for `page-morph`/`view-swap`. Check commit-once semantics, cancellation, size change and route-focus handoff. |
| 39 | SVG draw, fill and charts | Animate dash offset, fill, bar growth, and keyed logo parts with `useAnimatedProps` and shared geometry. Check path lengths and SVG transforms. |
| 40 | SVG morph, toggles and path text | Reuse shared path normalization, topology, icon poses and text offsets. Check malformed input, reverse, shape mismatch and SVG text baselines. |
| 41 | Meters | Bind ring, bar, gauge, stars, segment and sparkline output to shared models. Check clamping, palette, announcements and scroll-ring separation. |
| 42 | Feedback tracks | Add skeletons, spinners, indeterminate progress, toasts, shake, wobble and bump. Check finite/continuous lifecycles and reduced motion. |
| 43 | Feedback bursts | Add ripple, heart, confetti, copy confirmation and `RefreshControl`. Check press origins, bounded particle pools, failed copy and cancellation. |
| 44 | Media masks and filters | Add native rectangular wipes and SVG masks/filters for explicit artwork. Use prepared image layers where live blur updates repaint unreliably. Check clipping, reveal bounds and stable layout. |
| 45 | Media framing and geometry | Add Ken Burns, parallax frames, slats, before/after wipes, image flights and supplied line-boil frames. Check fitting, decode failure and resize. |
| 46 | Ambient paint and glass | Bind shared gradients, patterns and accent motion to SVG/native layers. Check bounded drawing, offscreen pause and explicit blur targets. |
| 47 | Interaction tracks and borders | Add press/focus/hover poses, link and icon tracks, border strokes and beams. Check native input precedence and shadow/blend capabilities. |
| 48 | Touch geometry and overlays | Add magnetic, tilt, group/proximity and cursor effects from shared geometry. Check active-touch sampling, clipping, passive input and blend fallback. |
| 49 | Interaction reveals | Add masked labels, intent, anchored previews and search expansion. Check safe bounds, long-press/focus activation, dismissal and keyboard layout. |
| 50 | Showcase widgets | Add device frame, compare, hotspots, image lightbox and its opening transition. Check modal focus, swipe versus zoom/scroll, and back dismissal. |
| 51 | Showcase decks and media | Add warp, direct video, backgrounds, video lightbox and hero decks through the app player adapter. Check active playback, seek, mute and teardown. |
| 52 | Showcase scroll and playback controls | Add scroll-story, slow-mo, pause-scope and switcher. Check sticky media, nested scopes and correct resume behavior. |
| 53 | Advanced scenes and camera | Bind shared scene windows and projection to keyed native layers and a supplied input source. Check z-order, local progress and audio-driven parameters. |
| 54 | Advanced SVG simulation | Run shared particle and fluid state on bounded SVG pools. Check seeded output, touch cancellation, frame budget and idle teardown. |
| 55 | Advanced audio | Consume app-supplied PCM or spectrum with shared band and envelope math. Demonstrate Expo playback and mic adapters. Check permission denial, silence, interruption and unsubscribe. [Expo SDK 58 audio](https://docs.expo.dev/versions/v58.0.0/sdk/audio/) |
| 56 | String completions and catalog gate | Add an opt-in TypeScript language-service plugin for name completion inside multi-step strings. Assert exactly one status per registered name and a renderer plus smoke case for each supported name. |
| 57 | Example and release verification | Complete the family screen index, controls, device fixtures and public docs. Verify the final packed artifact, web isolation and iOS/Android device behavior. |

Add the example screen alongside each renderer family, with a route per family and a preset picker for aliases and variants. Use the same public imports in the example and the packed Metro fixture. The required native job runs the Jest contract suite, checks the installed tarball, and runs both platform exports. The existing web CI and its coverage gate also run at every SHA. Mocked tests and Metro export verify contracts and packaging. Device acceptance covers Fabric measurement, gesture arbitration, Android clipping, SVG repaint, video surfaces, text layout, 3D draw order and touch targets. [Expo Jest](https://docs.expo.dev/develop/unit-testing/) · [Reanimated Jest](https://docs.swmansion.com/react-native-reanimated/docs/guides/testing/) · [RNGH Jest](https://docs.swmansion.com/react-native-gesture-handler/docs/guides/testing/)

**Estimate.** Budget **18,000–25,000 changed lines** including tests, example and documentation, and **12–18 serial engineering weeks**, including roughly 1–2 weeks of device verification and fixes. The largest risks are cross-platform 3D paint and hit order, nested scroll/gesture arbitration, SVG filter repaint, text shaping after segmentation, and seek/video-surface behavior. The early native build and the family device fixtures are the checks that can change those estimates.

## Registered effect inventory

**Full** means the authored motion and defaults carry over on supported native hosts and values. **Adapted** means a native input, render surface or lifecycle changes the contract in the way listed. **Unsupported** means the named effect has no renderer in this project. Rows group names with the same delivery or limitation. [Default catalog](‎/Users/la/Programming/kUInetic/docs/catalog.md) · [Advanced registrars](/Users/la/Programming/kUInetic/src/advanced/index.ts) · [Opt-in 3D registrar](/Users/la/Programming/kUInetic/src/3d/register.ts)

| Tier | Full | Adapted | Unsupported | Total |
|---|---:|---:|---:|---:|
| Default | 58 | 259 | 1 | 318 |
| Opt-in 3D | 0 | 0 | 1 | 1 |
| Advanced | 0 | 11 | 16 | 27 |
| **Total** | **58** | **270** | **18** | **346** |

| Registered names | Native status | Reason |
|---|---|---|
| `fade-in`, `fade-out`, `fade-up`, `fade-down`, `fade-left`, `fade-right`, `fade-out-up`, `fade-out-down`, `fade-out-left`, `fade-out-right`, `slide-up`, `slide-down`, `slide-left`, `slide-right`, `slide-out-up`, `slide-out-down`, `slide-out-left`, `slide-out-right` | Full | Shared opacity and translation tracks. |
| `zoom-in`, `zoom-out`, `zoom-in-up`, `zoom-in-down`, `pop-in`, `pop-out`, `rotate-in`, `rotate-out`, `rotate-in-left`, `rotate-in-right`, `roll-in`, `roll-out`, `swing-in`, `bounce-in`, `bounce-in-up`, `bounce-in-down`, `back-in-up`, `back-in-down` | Full | Shared scale, pivot, rotation and easing tracks. |
| `slide-inline-start`, `slide-inline-end`, `slide-block-start`, `slide-block-end` | Adapted | Native RTL and vertical block flow. |
| `flip-in-x`, `flip-in-y`, `flip-out-x`, `flip-out-y`, `card-flip-x`, `card-flip-y` | Adapted | Single-surface native perspective and rotation. |
| `blur-in`, `blur-out`, `fade-blur-up`, `fade-blur-in` | Adapted | Explicit image or SVG artwork receives the blur. |
| `reveal-once` | Adapted | Measured viewport intersection or keyed row viewability. |
| `parallax-x`, `parallax-y`, `parallax-scale`, `parallax-rotate`, `depth-layer`, `scroll-fade`, `scroll-skew` | Adapted | Native scroll and view progress feed shared tracks. |
| `scroll-desaturate` | Adapted | Color filtering on SVG image or artwork. |
| `scroll-progress`, `scroll-progress-bar`, `scroll-progress-bar-y`, `scroll-progress-ring`, `scrollytelling-step` | Adapted | Native progress values and keyed outputs. |
| `pin-section`, `pin-until`, `pin-spacer`, `stacking-cards`, `horizontal-scroll` | Adapted | Managed sticky or overlay geometry inside the library scroller. |
| `sequence-scrub`, `video-scrub` | Adapted | Keyed frame sources or app player seek. |
| `scroll-snap-x`, `scroll-snap-y`, `scroll-spy`, `smooth-scroll-to` | Adapted | Native offsets and registered keyed sections. |
| `split-chars`, `split-words`, `split-lines`, `text-reveal-up`, `text-reveal-down`, `text-reveal-mask`, `text-wave`, `text-jitter` | Adapted | Native text runs and measured lines. |
| `typewriter`, `typewriter-loop`, `scramble`, `decode`, `glitch`, `word-cycler` | Adapted | Shared text state at a bounded display-update cadence. |
| `gradient-shimmer`, `gradient-sweep`, `highlight-sweep`, `text-outline-fill`, `underline-draw`, `redaction-reveal` | Adapted | Native overlays or authored SVG text. |
| `var-weight`, `var-width`, `var-slant`, `var-axis` | Adapted | Native variation axes on a supplied variable font. |
| `marquee`, `marquee-scroll-linked`, `text-3d-extrude` | Adapted | Measured runs, scroll offsets or stacked depth copies. |
| `draw-stroke`, `draw-signature`, `draw-underline`, `checkmark-draw`, `cross-draw`, `chart-line-draw`, `gradient-stroke`, `heart-fill`, `bookmark-fill`, `chart-area-fill`, `chart-bar-grow`, `logo-build` | Adapted | Explicit SVG geometry, dash, fill and transform props. |
| `hamburger-to-x`, `play-to-pause`, `plus-to-minus`, `icon-morph`, `blob-morph`, `text-path` | Adapted | Keyed SVG parts, shared shape normalization or SVG text paths. |
| `count-up`, `count-down`, `count-currency`, `count-percent`, `count-compact` | Full | Shared number formatting and timing. |
| `odometer-roll`, `number-formatting` | Adapted | Keyed text tokens and rolling digit columns. |
| `progress-ring`, `progress-bar`, `progress-segments`, `gauge-sweep`, `star-rating-fill`, `sparkline-draw`, `donut-sweep` | Adapted | Explicit SVG paths or native progress views. |
| `wipe-up`, `wipe-down`, `wipe-left`, `wipe-right`, `wipe-circle`, `wipe-diagonal`, `mask-reveal`, `curtain-reveal` | Adapted | Native clipping boxes or SVG media masks. |
| `ken-burns`, `ken-burns-out` | Full | Shared pan and scale tracks. |
| `blur-up`, `duotone-hover`, `grayscale-hover`, `saturate-hover`, `line-boil` | Adapted | Layered images, SVG filtering, or supplied boil frames. |
| `image-parallax-frame`, `before-after-wipe`, `slat-assemble`, `image-flight` | Adapted | Measured frames, layered crops or an explicit image overlay. |
| `bg`, `background`, `video-backdrop`, `video-hero`, `video` | Adapted | Native image/player slots and shared focal positioning. |
| `flip-reorder`, `flip-filter`, `flip-sort`, `flip-shuffle`, `grid-to-list`, `masonry-reflow` | Adapted | Keyed React layout changes and shared FLIP deltas. |
| `accordion-height`, `expand-to-modal`, `tab-indicator-slide` | Adapted | Measured height, overlays or indicator anchors. |
| `lift`, `lift-shadow`, `pop`, `shine-sweep`, `split-flap`, `press-depth`, `underline-slide`, `underline-center`, `icon-wiggle`, `icon-spin`, `icon-bounce` | Adapted | Native press/focus and optional mouse or stylus hover. |
| `border-draw`, `border-glow`, `beam-border`, `beam-border-auto` | Adapted | SVG outlines, gradients and moving strokes. |
| `magnetic`, `magnetic-snap`, `tilt-3d`, `tilt-parallax`, `group-dim`, `group-expand`, `proximity-field`, `proximity-glow` | Adapted | Touch/focus and measured hosts drive the shared geometry. |
| `masked-label-swap`, `masked-label-swap-x`, `masked-label-swap-diagonal`, `hover-intent`, `anchored-preview`, `anchored-preview-bottom`, `anchored-preview-left`, `anchored-preview-right`, `search-expand` | Adapted | Clipped text runs, long press/focus or measured overlays. |
| `cursor-follow`, `cursor-lag`, `cursor-label`, `cursor-spotlight`, `cursor-invert`, `cursor-trail` | Adapted | Active touch, stylus or hover; inversion needs a supported blend layer. |
| `float`, `bob`, `floating-shapes`, `orbit`, `glow-pulse` | Full | Shared transform and opacity cycles. |
| `gradient-mesh`, `aurora`, `gradient-rotate-border`, `gradient-border`, `scanline`, `dot-grid-drift`, `line-grid-drift`, `starfield`, `spotlight-follow`, `wave-blob` | Adapted | SVG gradients, repeated shapes and explicit touch input. |
| `skeleton-to-content`, `toast-slide-in`, `toast-slide-out`, `shake-error`, `badge-pop`, `count-bump` | Full | Shared fixed motion tracks. |
| `skeleton-shimmer`, `spinner`, `spinner-dots`, `spinner-ring`, `progress-indeterminate` | Adapted | Native shapes and bounded loops. |
| `wobble`, `ripple`, `heart-burst`, `confetti-burst`, `copy-confirm`, `pull-to-refresh` | Adapted | Native touch origins, particles, clipboard results or refresh control. |
| `page-fade`, `page-slide`, `loading-bar` | Full | Shared tracks on app-mounted views. |
| `curtain-wipe`, `curtain`, `page-morph`, `view-swap` | Adapted | Explicit overlays, caller-owned swaps and measured live content. |
| `menu-stagger-open`, `menu-fullscreen`, `header-shrink`, `header-hide-on-scroll`, `dropdown-open`, `drawer-slide`, `mega-menu-drop`, `back-to-top-fade` | Adapted | Controlled panels or native scroll offsets. |
| `flip-card`, `cube-rotate`, `book-page-turn`, `fold-panel` | Adapted | Sibling planes, face culling and authored pivots. |
| `carousel-3d`, `carousel-3d-high`, `carousel-3d-low`, `carousel-3d-inside`, `carousel-orbit`, `carousel-stack`, `carousel-loop` | Adapted | Measured or projected sibling cards with native paint order. |
| `label-float`, `input-underline-grow`, `focus-ring-grow`, `validate-shake`, `validate-check`, `strength-meter`, `toggle-morph`, `checkbox-draw`, `radio-fill`, `range-fill`, `submit-to-spinner-to-check`, `step-progress`, `carousel` | Adapted | Controlled native inputs, shared state and keyed step/deck controls. |
| `motion-path`, `path-arc`, `path-wave`, `path-loop`, `path-swoop` | Adapted | Shared fit and arc-length sampling with optional SVG guides. |
| `fade-open`, `pop-open`, `scale-open`, `drop-open`, `slide-open-up`, `slide-open-down` | Adapted | Controlled presence and native enter/exit/layout animation. |
| `rotate-static` | Full | Shared static rotation on native axes and pivots. |
| `glass` | Adapted | Explicit blur target when supplied, tinted surface otherwise. |
| `device-frame`, `lightbox`, `lightbox-open`, `video-lightbox`, `compare`, `hotspots` | Adapted | Native frames, modals, media, gestures and anchored controls. |
| `carousel-fade`, `carousel-slide`, `carousel-warp`, `video-hero-slideshow` | Adapted | Keyed native decks, SVG warp and app player lifecycle. |
| `scroll-story`, `slow-mo`, `pause-scope`, `switcher` | Adapted | Managed scroll, scoped native clocks and controlled state. |
| `youtube` | Unsupported | The named effect is an inline provider embed; native linking can open the provider externally. |
| `drag`, `drag-x`, `drag-y`, `drag-inertia`, `throwable`, `elastic-pull`, `rubber-band`, `snap-back`, `swipe`, `swipe-x`, `swipe-y`, `long-press` | Adapted | RNGH input, shared release math and React callbacks. |
| `tween`, `tween-from` | Adapted | Shared waypoint/easing model with native base styles and channel limits. |
| `model-3d` | Unsupported | GLTF/GLB meshes require a separate 3D renderer. |
| `scene`, `scene-step`, `camera-scene`, `camera-layer` | Adapted | Mounted keyed steps and independently projected native layers. |
| `particle-dissolve`, `fluid-trail`, `cursor-fluid`, `fluid-cursor` | Adapted | Shared simulation over a bounded, touch-driven SVG pool. |
| `audio-source`, `audio-reactive`, `audio-mic` | Adapted | App-supplied audio stream with shared band and envelope math. |
| `shaders`, `shader-displace`, `shader-fluid`, `fluid-pointer`, `shader-liquid`, `liquid-distort`, `shader-particles`, `particle-field`, `shader-morph`, `image-morph`, `shader-gradient`, `gradient-liquid`, `gradient-bands`, `gradient-holo`, `shader-logo`, `logo-gradient` | Unsupported | GPU kernels and texture compositing require a dedicated renderer. |
---
## Earlier owner amendments

The API and owner rules below still bind. Their v1 scope cuts (3D ring out, nearest-scroller only and so on) and the "branch from main" line are SUPERSEDED by the full scope and the overrides at the top.

# Amendments to plan-native.md (Claude's review + owner rules, 2026-12-02). These win over the plan.

OWNER RULES
- The component is `Kui`, not `Motion`. The animation string goes in ONE prop, named `fx` or `data-kui` (both accepted, identical; if both are set, dev warning and `data-kui` wins). No `kui=` prop name.
  `<Kui fx="fade-up 400ms on:enter">`, `Kui.Text`, `Kui.Pressable`, `Kui.ScrollView`, `Kui.FlatList`, `Kui.Carousel`, `Kui.Provider`.
- The whole animation lives in the string, same grammar as web. No split description props (no typed from/to props on tween, no effect=/duration= props). Runtime control is fine as React control, not description: `useKui(string)` returns the controller (play/pause/seek/reverse/...), attached with `motion={controller}`; Carousel may take `paused`.
- TypeScript name suggestions for the string (effect names autocomplete inside fx="..."), plus dev-time warnings for unknown names/params like the web reporter. A typed builder helper or split props is an OWNER DECISION still pending — do not build either.
- Never run tests locally (any kind). Write them; CI runs them.

CUTS / SIMPLIFICATIONS (anti-overbuild)
- No `Motion.Group`. Like web, a parent `<Kui fx="cascade:65ms">` staggers its Kui children.
- `carousel-3d`, `-high`, `-low` (projected ring) move OUT of v1 to a follow-up. v1 carousels: carousel, carousel-slide, carousel-fade, carousel-loop, carousel-stack. Step 9 shrinks accordingly.
- on:enter in ScrollView: intersect with the NEAREST library scroll viewport + screen only, not every enclosing scroller.
- No `seekTime` unless an unbounded-repeat controller needs it to be usable; prefer seek(0..1) on finite runs and document that infinite loops can't seek.
- Baseline: Expo SDK 58 tuple only (approved).
- FlatList row-level visibility: approved.

ORDERING
- Start only after PR #10 (feat/page-scripts-to-library) is merged to main; branch `feat/native` from main. Steps 1-2 refactor src/core and must keep every web test passing (web re-exports unchanged).

OWNER DECISIONS 2026-12-02
- PR #10 merged to main. Branch feat/native from main.
- `fx` (and `data-kui`) accept THREE shapes: a string (default, docs/AI use it), one typed object, or an array of typed objects (one per comma step):
    fx="fade-up 400ms on:enter, zoom-in 250ms at:with"
    fx={{ effect: 'fade-up', duration: 400, on: 'enter' }}
    fx={[{ effect: 'fade-up', duration: 400, on: 'enter' }, { effect: 'zoom-in', duration: 250, at: 'with' }]}
  The object form IS the parser's existing declaration output, exposed and typed (effect names and each effect's params autocomplete). Strings are parsed into it; objects skip parsing. One pipeline, no second system. Same validation/warnings for both.
- Shared code goes in a new `src/shared/` folder (grammar, registry data, easing/spring math, sequence/stagger math, activation vocabulary). Rule: nothing in src/shared/ may touch the DOM or browser globals — enforce with an ESLint rule (no-restricted-globals / no-restricted-imports for src/shared/**) so it can't regress. src/core/ keeps its current public exports by re-exporting from shared, so web behaviour and imports are unchanged. Do NOT create one big browser.ts.
