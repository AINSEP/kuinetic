# kuinetic/native: build batches for plan rows 11–57

Planned by Codex (gpt-6.2-sol, high) on 2026-12-04 at `79212d5`. Approved by Claude with the conditions below. Codex builds each batch with `codex exec` on the owner's Mac WITHOUT running tests; Claude reviews, commits and pushes; GitHub CI (`ci`, `native`) runs the tests.

## Approval conditions (win over the batch text)

- **Line estimates are ceilings, not targets.** The total (≈40k) is above the original plan's 18–25k for the whole project. Build the smallest change that meets each batch's acceptance cases. No speculative options, no duplicate mechanisms, no extra layers.
- **Owner decisions, settled from the owner's standing rules:**
  1. `parts` (named React content) and typed `inputs` (controlled runtime state, sources, callbacks) are the host-data shape. Animation options stay in `fx`/`data-kui`. Add an `inputs` field only in the batch that first consumes it.
  2. B06: Claude installs `svg-path-properties` before B06 runs (the builder has no network). Bundle it privately with its license notice, as the original plan says.
  3. No binary example assets (fonts, video, audio). Use synthetic geometry, frames and fake player/audio inputs. Real assets wait for device verification.
  4. `audio-mic` stays registered as adapted for an app-supplied stream; missing input settles to silence with a dev report. No mic adapter.
  5. Green CI means "software complete, device verification pending". Never claim device behaviour.
- Independent review after B09, then after every ~8 batches.
- **Worklet directives (settled by Claude, 2026-12-04):** shared functions the UI thread calls carry an inline `'worklet'` directive in `src/shared` (precedent: `timing/playback.ts`, `path/arc-length.ts`). The directive string is inert on the web and ships in the web bundle on purpose. Do not move annotation to a build-time rewrite, and reviewers should not flag the web-bundle bytes it adds (CSS bytes, the compile fingerprint and export pins stay fixed).

Planner(Direct): I propose **49 build batches for rows 11–57** on `feat/native` at `79212d5`. The plan builds on the existing parser, compiler, playhead, presence, lifecycle and cascade. It keeps projected and inside rings, non-GL scenes and app-supplied audio in scope. Commit 9, shader rendering and the TypeScript language-service plugin are cut. The largest early gap is that the compiler can accept a step that paints nothing. Close that gap before expanding the catalog, then add each family with a public-import example and observable contract tests. I inspected the checkout read-only and ran no tests.

| ID | Title | Plan rows | Est. lines | Depends on | Parallel-safe with |
|---|---|---:|---:|---|---|
| B01 | Renderer binding, validation and example shell | 56–57 groundwork | 980 | Current HEAD | B06 |
| B02 | Screen and nearest-scroll visibility | 11 | 850 | B01 | B06 |
| B03 | FlatList viewability and key retention | 12 | 825 | B02 | B06 |
| B04 | Cadence and automatic playback holds | 12 | 540 | B02 | B05, B06 |
| B05 | Tween channels, waypoints and toggles | 13 | 940 | B01 | B04, B06 |
| B06 | Arc-length tables and private geometry dependency | 14 | 590 | Current HEAD, owner-supplied dependency artifact | B01–B05, B08 |
| B07 | Path travel and SVG guide | 15 | 680 | B01, B02, B06 | B11 |
| B08 | Pan, bounds and detents | 16 | 820 | B01, B02 | B06 |
| B09 | Gesture release, swipe and long press | 17 | 900 | B08 | B17 |
| B10 | Carousel host with slide and fade | 18 | 875 | B03, B04, B09 | B18 |
| B11 | Mixed-width loop carousel | 19 | 660 | B10 | B07, B15, B17 |
| B12 | Stack and flat orbit | 20 | 620 | B10 | B17, B22 |
| B13 | Outward projected ring | 21 | 900 | B12 | B18 |
| B14 | Inside ring, helix, drum, sphere and coverflow | 22 | 930 | B13 | B19, B22, B45 |
| B15 | Flips, fold and book turn | 23 | 800 | B01 | B11 |
| B16 | Cube faces and tumble | 24 | 660 | B13, B15 | B18 |
| B17 | Text splitting and measured reveals | 25 | 890 | B01, B02 | B09, B11, B12 |
| B18 | Typing, scramble, decode and cycling | 26 | 730 | B04, B17 | B10, B13, B16, B25, B31 |
| B19 | Text paint and SVG typography | 27 | 700 | B17 | B14, B25 |
| B20 | Scroll and view timelines | 30 | 950 | B03, B05, B07 | B28 |
| B21 | Font axes, marquee and extrusion | 28 | 810 | B19, B20 | B26 |
| B22 | Counters, formatting and odometers | 29 | 730 | B17 | B12, B14 |
| B23 | Pinning, stacking and horizontal travel | 31 | 880 | B20 | B27 |
| B24 | Snap, spy, scroll-to and scrub | 32 | 885 | B23 | B28 |
| B25 | Keyed FLIP and measured cascade | 33, remainder of 10 | 820 | B02 | B18, B19 |
| B26 | Measured size, expansion and indicators | 34 | 800 | B25 | B21, B32 |
| B27 | Form field visuals | 35 | 800 | B01 | B23 |
| B28 | Form progress and submit lifecycle | 36, plain-host `carousel` from 18 | 700 | B10, B27 | B20, B24, B32 |
| B29 | Navigation and controlled open/close | 37 | 810 | B20 | B32, B36 |
| B30 | Page motion, curtains and live swaps | 38 | 920 | B25, B29 | B36 |
| B31 | SVG drawing, fills, charts and logo parts | 39 | 850 | B01, B06 | B18 |
| B32 | SVG morphs, icon toggles and path text | 40 | 740 | B31 | B26, B28, B29 |
| B33 | Meters | 41 | 640 | B20, B31 | B36 |
| B34 | Feedback tracks and bursts | 42–43 | 1,080 | B04, B09, B31 | B36 |
| B35 | Native wipes and SVG media filters | 44 | 890 | B31 | B40 |
| B36 | Media framing, slats, flights and boil frames | 45 | 875 | B20, B25, B35 | B29, B30, B33, B34, B38 |
| B37 | Ambient paint and glass | 46 | 860 | B04, B31 | B40 |
| B38 | Press, hover, icon and border tracks | 47 | 800 | B09, B31 | B36 |
| B39 | Touch geometry and cursor overlays | 48 | 900 | B08, B38 | B44 |
| B40 | Label swaps, previews and search | 49 | 780 | B26, B39 | B35, B37, B43, B47 |
| B41 | Device frames, compare and hotspots | 50 | 820 | B08, B35 | — |
| B42 | Image lightbox and opening flight | 50 | 850 | B36, B41 | B45 |
| B43 | Video, media backgrounds and showcase decks | 51 | 1,080 | B14, B24, B42 | B40 |
| B44 | Scroll story, slow motion, pause scope and switcher | 52 | 815 | B04, B23, B24, B43 | B39 |
| B45 | App-supplied PCM and spectrum | 55 | 900 | B04 | B14, B42 |
| B46 | Scenes and camera layers | 53 | 850 | B13, B20, B39, B45 | — |
| B47 | Bounded SVG particle and fluid simulation | 54 | 950 | B04, B09, B31 | B40 |
| B48 | Catalog coverage and native declaration types | 56 | 1,000 | All renderer batches | — |
| B49 | Packed example verification and native docs | 57 | 640 | B48 | — |

### Build and review contract

- **Copy into every builder brief. Never run tests of any kind on the owner’s Mac.** One `codex exec` run per batch using `gpt-6.2-sol` at high reasoning. The local command allowlist is `npm run typecheck`, `npx eslint <changed files>`, `npm run lint:deps`, `npm run check:generated`, `npm run build:dist` and git. Write tests for GitHub CI. Root typecheck covers native source and native tests. The packed fixture runs the example’s own typecheck in CI. `check:generated` currently compares against `HEAD`, so a batch that changes generated types also needs the post-commit CI result.
- Claude reviews, commits and pushes each batch. Require green `ci` and `native` on that SHA. Inspect `visual-pages` as well. The workflow currently makes it advisory. `native` requires jest-expo at 100% branch, function, line and statement coverage and packed Expo Metro exports for iOS and Android. A red check goes back to the builder with the failing log. Do the broader review after B09, when rows 10–17 are complete. Keep the draft PR and progress ledger current. Merge, tag, publish and version changes stay with the owner.
- **Parallel** means the listed pair has disjoint planned writes and may branch once both sets of prerequisites are green. The table lists scheduling opportunities, not every possible pair. Shared integration files are marked below. Recheck the combined branch in CI after any parallel landing.
- **API baseline.** Each host keeps `fx` and `data-kui` as the string, flat object or readonly array. `data-kui` wins with a dev warning. `useKui(fx)` attaches with `motion={controller}` and drives the same compiled declaration on the existing playhead. Keep finite normalized seek and parent `cascade:`. Use keyed React content and controlled host data for input and output. Effect options, including timing, belong in the declaration. The proposed host data shape below uses `parts` for keyed React content and `inputs` for typed runtime values, sources and callbacks.
- **Files and checks.** In the briefs, `N/` means `src/native/`, `T/` means `test/native/`, `S/` means `src/shared/`, and `E/` means `examples/native/screens/`. `+` marks proposed files. **R** means edit `N/renderers.tsx` from B01. Every batch inherits the unchanged `test/fixtures/shared-core-pins.json` gates in `test/shared-core-pins.test.ts` and catalog parity in `test/shared-catalog.test.ts`. The latter verifies **318 default, one 3D and 27 advanced registrations**. Shared changes listed below are the intended ones. For hot shared code, use the canonical function and its transitive worklet closure, following the existing shared timing precedent. Check the relevant `test/shared-*.test.ts` suites and add Babel closure assertions in the batch’s native test. Keep the pinned CSS bytes, compile fingerprint and web exports fixed. These pins do not hash every emitted JS file. If worklet annotation changes a shipped web artifact, apply the annotation on the native emit/test path before landing it.
- Keep the existing package layout, SDK 58 tuple and one worklet playhead. Rows 11–57 supply missing native inputs and outputs. Row 10 already covers keyed ranks, explicit columns, reordering and nesting. Row 11 adds the missing visibility input, row 17 turns the RNGH smoke into a feature contract, and row 57 extends the pack verifier already in place. Neither the existing Jest mocks nor the two Metro exports establish runtime behavior on a device.

## Batch briefs

### B01 · Renderer binding, validation and example shell

- **Files and API.** Add `N/renderers.tsx`, `T/binding.test.tsx` and `E/Basics.tsx`. Edit `N/kui.tsx`, `N/context.tsx`, `N/index.ts`, `N/compile/{index,resolve,capabilities,types,schedule}.ts`, `T/{compile.test.ts,kui.test.tsx}` and `examples/native/App.tsx`. Replace channel-only capability guesses with a fixed renderer dispatch and attachment-time checks for host and required parts. Keep plain-data plans and authored sequencing. A family binding declares outputs it actually paints. Use `parts` for named nodes, with new `inputs` fields added by the consuming batches. Keep binding errors on the attached host so `useKui` remains host-independent.
- **Shared.** `S/fx.ts` → `normalizeFx`; `S/params.ts` → `validate`, `isSafeCssValue`; `S/catalog/index.ts` → `DEFAULT_TIER_CATALOG`, `THREE_D_TIER_CATALOG`, `ADVANCED_TIER_CATALOG`; `S/composition/channels.ts` → `findConflicts`, `additiveResolution`; `S/sequence.ts` → `resolveSequence`, `startsAfter`. Use `SCROLL_PROGRESS_RING_TRACK` from `S/scroll/tracks.ts` and `PROGRESS_RING_TRACK` from `S/motion/meters.ts` to disambiguate their duplicate track ID. No shared edit. Keep `test/fx-direct.test.ts` and `test/shared-composition.test.ts`.
- **CI and example.** String, object and array spellings of `fade-up` paint the same midpoint. A malformed parameter warns once and takes the schema fallback. A trackless effect without a renderer reports unsupported, and a dropped composition step gets one diagnostic. The two ring names resolve to different descriptors. The main risk is treating successful compilation as visible support. Assert real bound output, including a valid timed step beside an unsupported one. Turn the smoke screen into **Basics** and use the installed Expo Metro `require.context` support to discover `E/*.tsx` screens with explicit titles. This keeps subsequent route additions out of `App.tsx`. **Device pending:** host binding, ref forwarding and Fabric wrapper behavior.

### B02 · Screen and nearest-scroll visibility

- **Files and API.** Add `N/visibility.ts`, `N/scroll/ScrollView.tsx`, `T/visibility.test.tsx`, `E/Visibility.tsx`. Edit `N/{activation.ts,kui.tsx,context.tsx,index.ts}`. Add `Kui.ScrollView` and its prop type with forwarded native ref and callbacks. Batch dirty stable-box measurements, and measure in one window coordinate system. Register on layout, scroll, content resize, window resize and focus. Preserve a separate animated inner box where measuring the paint node would feed its transform back into visibility.
- **Shared.** `S/activation.ts` → `resolveActivationSpec`, `isOneShot`; `S/toggle-actions.ts` → `applyToggleVerb`; `S/params.ts` → `decimalNumber`; `S/scroll/progress.ts` → `clamp01`; `S/motion/entrances.ts` → `REVEAL_ONCE`. No shared edit. Deliver observed edges through the existing director.
- **CI and example.** A touching edge and a zero-area host both fail `threshold:0%`. One overlapping point of area qualifies at 0%. A half-covered box qualifies at 50%. An inner scroller uses its own bounds and the screen, even when a third ancestor would change the result. First visible observation enters, an `enter/leave` pair reverses once per edge, and a stale measure from an unmounted or replaced host is ignored. **Visibility** gets threshold and nested-scroll presets. **Device pending:** Fabric and window coordinates, rotation, clipping and scroll-event measurement lag.

### B03 · FlatList viewability and key retention

- **Files and API.** Add `N/scroll/FlatList.tsx`, `T/flat-list.test.tsx`, `E/Lists.tsx`. Edit `N/kui.tsx` and `N/index.ts`. Add generic `Kui.FlatList<Item>` with native ref, normal `renderItem` and stable `keyExtractor`. Compose the native viewability callback and configuration with row-level delivery. Keep the once-fired set per list and prune it against live data keys.
- **Shared.** `S/activation.ts` → `isOneShot`, `resolveActivationSpec`; `S/params.ts` → `decimalNumber`. No shared edit. Use B02’s threshold conversion and director.
- **CI and example.** `[a,b] → [b,a]` keeps `a`’s fired bit. A remounted finite row restores the finished pose with no replay or completion callback. Removing `a` then adding it makes it eligible again. A 50% row under a 25% list config gets a development diagnostic. A changed app callback receives the next event without replacing the stable native callback. **Lists** shows virtualization, reorder, remove and return. **Device pending:** actual recycling, native viewability thresholds and viewability timing during fast scroll.

### B04 · Cadence and automatic playback holds

- **Files and API.** Add `N/cadence.ts` and `T/cadence.test.tsx`. Edit `N/{kui.tsx,device.ts}`, `N/playhead/index.ts` and `E/Visibility.tsx`. Reuse the visibility input and device hold. Route eligible ticks to the director, restart or an installed family cycle hook. Keep manual playback controls usable. Public addition is `every:` behavior on existing hosts.
- **Shared.** `S/timing/cadence.ts` → `everyToMs`, `clampPeriod`, `cadenceAction`, `motionActive`. No shared edit. Keep `test/shared-cadence.test.ts` and `test/parse-every.test.ts`.
- **CI and example.** `every:500ms` clamps to 2s with a warning. A first eligible tick activates a ready host once. A 3s run survives a tick at 2s and replays only when done and eligible. A cycle hook receives one cycle call. Ten seconds offscreen or backgrounded yields zero catch-up ticks, and an independent pause survives foregrounding. Add busy and offscreen presets to **Visibility**. **Device pending:** timer throttling, inactive transitions and motion resumed after a long hold.

### B05 · Tween channels, waypoints and toggles

- **Files and API.** Add `N/compile/tween.ts`, `T/tween.test.tsx`, `E/Tween.tsx`. Edit R, `N/compile/{resolve,schedule,styles,types}.ts`, `N/playhead/sample.ts` and `N/style.ts`. Add `tween` and `tween-from` through `fx`. Resolve actual group claims before composition, retain omitted endpoints until host style is known, and sample group easing from the same elapsed value. Accept projected `z` and filters only where the attachment has a supported projection or SVG surface. B35 completes the SVG filter delivery.
- **Shared.** `S/tween/model.ts` → `readTween`, `planTween`, `fillEndpoint`, `scaleAxisEndpoint`; `S/tween/properties.ts` → `TWEEN_GROUP_CHANNELS`; `S/tween/waypoints.ts` → `MAX_WAYPOINTS`; `S/tween/descriptors.ts` → `TWEEN_PRESET_DESCRIPTORS`. No shared edit. Keep `test/shared-tween-model.test.ts`, `test/shared-tween-tracks.test.ts` and `test/tween-waypoints.test.ts`.
- **CI and example.** Base opacity `.4` to `1` samples `.7` halfway with linear easing. `scale:2 scale-x:3` ends at x=3, y=2. A quoted three-stop group hits the authored middle stop and a nine-stop list is refused. Group ease takes precedence over positional ease. Two eligible taps reverse a scalar tween from its current point. An opacity tween composes with a disjoint rotation and reports an overlap with a concurrent fade. **Tween** shows base styles, waypoints, per-axis scale and toggle. **Device pending:** projected depth and native transform/filter ordering.

### B06 · Arc-length tables and private geometry dependency

- **Files and API.** Add `S/path/arc-length.ts`, `N/path/geometry.ts`, `N/path/vendor/{svg-path-properties.js,svg-path-properties.d.ts,LICENSE.svg-path-properties}`, `scripts/copy-native-path-vendor.mjs`, `T/arc-length.test.ts` and `test/shared-arc-length.test.ts`. Edit `package.json` to copy the pinned upstream module and license into the native emit. Keep the third-party import inside the native adapter. Public API and example route arrive in B07. Receive the pinned artifact before dispatch so the builder’s command allowlist stays intact.
- **Shared.** `S/path/fit.ts` → `fitPath`, `parseViewBox`; `S/scroll/progress.ts` → `clamp01`. Add the pure table builder and sampler to the new shared file, accepting a geometry sampler through an argument. Keep the dependency out of `src/shared/` and the web graph. `S/path/morph.ts`’s `parsePath` excludes `A/S/Q/T` and is unsuitable for travel. Keep `test/shared-path.test.ts` plus the new table parity cases.
- **CI.** `M0 0 L100 0` gives x=50 and tangent 0° halfway. A semicircular arc reaches its apex within a declared tolerance. `M0 0 L10 0 M100 0 L110 0` jumps between contours without ever interpolating from 10 to 100. Invalid and zero-length paths yield a diagnostic or static pose. Large inputs hit a documented sample cap. **Device pending:** B07 checks painting and the guide. Geometry accuracy here is a deterministic CI contract.

### B07 · Path travel and SVG guide

- **Files and API.** Add `N/path/travel.tsx`, `T/path.test.tsx`, `E/Path.tsx`. Edit R and `N/style.ts` for a path-offset stage before ordinary translate, rotate and scale. Add `motion-path`, `path-arc`, `path-wave`, `path-loop` and `path-swoop`. Honor shared `guide:`, cache by path and fitted geometry, and keep SVG guide and mover on the same table.
- **Shared.** `S/path/motion-path.ts` → `MOTION_PATH_DESCRIPTOR`, `MOTION_PATH_PRESETS`, `MOTION_PATH_TRACK_SETS`; `S/path/fit.ts` → `fitPath`, `parseViewBox`, `ANCHORS`; B06’s table sampler. Add shared numeric handling for authored `from/to`, anchor and tangent direction in `S/path/arc-length.ts`. Keep `test/shared-path.test.ts` and `test/motion-path-fit.test.ts`.
- **CI and example.** `from:25% to:75%` on a 100-point line produces 25/50/75 at the endpoints and midpoint. A centered 20-point host offsets its anchor by 10. Reverse and yoyo retrace the table and use the documented tangent direction. A resized viewbox invalidates the cached table once. Path travel and static rotate both contribute at mid-run. **Path** shows presets, guide toggle and controller reverse/seek. **Device pending:** SVG alignment, pivot and transform ordering.

### B08 · Pan, bounds and detents

- **Files and API.** Add `N/gesture/{index.tsx,pan.ts}`, `T/pan.test.tsx`, `E/Gestures.tsx`. Edit R. Bind the installed RNGH 3 `usePanGesture` API to a stable measured host. Add drag declarations with authored axis, bounds, lock, wrap and detents. Reuse the nearest-scroller relationship and effect-layer transform merge.
- **Shared.** `S/gesture/descriptors.ts` → `DRAGGABLE_DESCRIPTOR`, `GESTURE_PRESETS`; `S/gesture/drag.ts` → `parseDetents`, `parsePeriods`, `measureRange`, `project`, `nearestStop`; `S/gesture/math.ts` → `applyAxis`, `dominantAxis`, `resist`. Make the hot numeric functions and reachable callees worklet-safe. Keep `test/shared-gesture.test.ts`.
- **CI and example.** An x-only drag of `(60,20)` never writes y. Dominant lock sticks after a diagonal second update. Two authored detents choose the nearer stop, a resized box recomputes bounds, and a canceled pan releases ownership. A vertically dominant gesture inside a vertical scroller leaves the horizontal drag idle. **Gestures** shows bounded, wrapping and nested drag. **Device pending:** RNGH/Fabric builds, recognizer arbitration, hit slop and native scroll cancellation.

### B09 · Gesture release, swipe and long press

- **Files and API.** Add `N/gesture/release.ts` and `T/release.test.tsx`. Edit `N/gesture/{index.tsx,pan.ts}` and `E/Gestures.tsx`. Add inertia, elastic return, rubber band, snap-back, swipe and long-press declarations. Add typed callback inputs for completion, swipe direction and long press. Use the shared spring on a UI frame while a gesture is settling.
- **Shared.** `S/gesture/math.ts` → `endVector`, `releasePlan`, `swipeDirection`, `rubberBand`; `S/spring.ts` → `stepSpring`, `isSettled`, `springConfigFrom`, `MAX_SETTLE_MS`; `S/gesture/descriptors.ts` → `SWIPEABLE_DESCRIPTOR`, `PRESSABLE_DESCRIPTOR`, `GESTURE_PRESETS`. Mark the actual spring step and its callees worklet-safe. Keep `test/shared-gesture.test.ts` and `test/motion-round7-gestures.test.ts`.
- **CI and example.** Re-grab a throw at x=42 and start the next drag at 42. A canceled settle cannot deliver its stale callback. Velocity below the declaration’s threshold emits no swipe. A completed long press emits once and a failed hold emits zero. Reduced motion settles without inertia and preserves the input callback. Add release, re-grab and long-press presets to **Gestures**. **Device pending:** platform velocity units, press cancellation, real UI spring smoothness and accessibility activation.

### B10 · Carousel host with slide and fade

- **Files and API.** Add `N/carousel/{Carousel.tsx,poses.ts}`, `T/carousel.test.tsx`, `E/Carousel.tsx`. Edit R, `N/kui.tsx`, `N/index.ts`. Add generic `Kui.Carousel` with keyed data, `renderItem`, `keyExtractor`, `paused`, active-index change callback and accessible navigation. Bare `carousel` on this host selects slide presentation. The same name on an ordinary host keeps the step-progress meaning implemented in B28.
- **Shared.** `S/carousel/indexing.ts` → `nextStep`, `prevStep`, `reconcileActiveIndex`; `S/carousel/transition.ts` → `slideOffsetPercent`, `fadeOpacity`, `SLIDESHOW_DEFAULTS`; `S/showcase/slides.ts` → `autoplayPlan`, `SLIDESHOW_PRESET_DESCRIPTORS`; `S/timing/cadence.ts` → `motionActive`. No shared edit if fixed poses are prepared before sampling. Keep `test/shared-carousel.test.ts` and `test/shared-showcase-slides-compare.test.ts`.
- **CI and example.** Empty data has no active slide. One slide has no advancing controls or timer. Active `b` follows its key after reorder. `autoplay:500ms controls:none` leaves autoplay off. Pause and reduced motion preserve manual Next. An interrupted transition never fires a stale slide-change callback. **Carousel** starts with slide and fade. **Device pending:** swipe response, offscreen pause, active-slide focus and RTL.

### B11 · Mixed-width loop carousel

- **Files and API.** Add `N/carousel/loop.ts`, `T/carousel-loop.test.tsx`. Edit `N/carousel/{Carousel.tsx,poses.ts}` and `E/Carousel.tsx`. Add `carousel-loop` using measured widths and the same keyed control state. Use the shared coverage decision to fall back to bounded travel on small decks.
- **Shared.** `S/carousel/loop.ts` → `rowGeometry`, `pixelAt`, `loopCovers`, `rowPositionAt`, `recycleShift`, `rowTarget`; `S/carousel/descriptors.ts` → `SPATIAL_ROW_DESCRIPTOR`, `ROW_PRESET_DESCRIPTORS`; `S/carousel/place.ts` → `wrapPlace`. Annotate the reachable hot loop math if used from the UI runtime. Keep `test/shared-carousel-loop.test.ts` and `test/carousel-loop.test.ts`.
- **CI and example.** Widths `[80,140,100]` with a 10-point gap produce unequal adjacent distances. Crossing the cycle boundary keeps the visible card continuous. An on-screen card is ineligible for ordinary recycling. A viewport wider than available coverage uses bounded navigation, and RTL reverses physical swipe direction while retaining the active key. Add mixed-width and short-deck presets to **Carousel**. **Device pending:** seam flashes, clip behavior and resize during a drag.

### B12 · Stack and flat orbit

- **Files and API.** Add `N/carousel/stack-orbit.ts`, `T/carousel-depth.test.tsx`. Edit `N/carousel/{Carousel.tsx,poses.ts}` and `E/Carousel.tsx`. Add `carousel-stack` and `carousel-orbit`. Keep keyed children mounted and derive deterministic paint, hit and accessibility eligibility across poses.
- **Shared.** `S/carousel/stack.ts` → `stackPlace`, `stackFace`, `stackPose`; `S/geometry/three-d/ring.ts` → `orbitPose`, `orbitWantedRadius`, `orbitRadius`, `ringSpacing`; `S/carousel/descriptors.ts` → `STACK_PRESET_DESCRIPTORS`. Annotate hot pose helpers if sampled directly. Keep `test/shared-carousel-stack.test.ts` and `test/carousel-orbit-stack.test.ts`.
- **CI and example.** Stack place 0 has opacity 1 and paints above place 1. A leaving card passes through the correct z crossing, ties use stable keys, and a visually culled card cannot intercept a tap. Only the eligible card participates in accessibility navigation. Add stack and flat orbit presets. **Device pending:** sibling z order, clipping, overlapping hit targets and VoiceOver/TalkBack traversal.

### B13 · Outward projected ring

- **Files and API.** Add `N/projection.ts`, `N/carousel/ring.ts`, `T/carousel-ring.test.tsx`. Edit `N/carousel/{Carousel.tsx,poses.ts}` and `E/Carousel.tsx`. Add `carousel-3d`, `carousel-3d-high` and `carousel-3d-low` with independent sibling planes and one ordering/hit policy. Reuse measured deck geometry and swipe state.
- **Shared.** `S/geometry/three-d/ring.ts` → `ringSpacing`, `ringAngle`, `ringWantedRadius`, `ringRadius`, `depthPose`, `ringFacesCamera`, `RING_PRESET_DESCRIPTORS`; `S/geometry/three-d/fit.ts` → `reachableAngles`, `solveRingFit`; `S/carousel/place.ts` → `nearestPlace`, `snapPosition`. Annotate numeric pose code where needed. Add host-free projection math only where shared has no equivalent. Keep `test/shared-three-d-ring.test.ts`, `test/shared-three-d-fit.test.ts` and `test/carousel-3d.test.ts`.
- **CI and example.** A four-card complete ring has 90° spacing. An edge-on plane is excluded from hit targets. Overlapping visible faces agree on paint and tap order through a depth crossing. High and low resolve distinct tilt defaults, and shrinking the viewport recomputes the fit. Add outward, high and low presets. **Device pending:** perspective, edge-on flicker, actual hit order and Android z/clipping under rotation.

### B14 · Inside ring and spatial variants

- **Files and API.** Add `N/carousel/spatial.ts`, `T/carousel-spatial.test.tsx`. Edit `N/carousel/{ring.ts,poses.ts,Carousel.tsx}` and `E/Carousel.tsx`. Add `carousel-3d-inside` and supported `shape:`/`axis:` variants on the same deck. Reuse B13’s projection and hit policy. Expose variant choices in the declaration only.
- **Shared.** `S/geometry/three-d/fit.ts` → `helixCentre`, `projectHelix`, `projectDrum`, `projectSphere`, `fitProjectedBounds`, `sphereLatitude`, `sphereNormal`; `S/geometry/three-d/ring.ts` → `depthPose`, `ringTravelSign`, `ringPole`, `sphereFacesCamera`, `coverflowFace`, `RING_OWN_PARAMETERS`. Workletize hot numeric closures only. The `project*` fitting helpers are bounds calculations. Supply any missing numeric per-card placement in `+S/geometry/three-d/deck-poses.ts` using those shared conventions. Keep `test/shared-three-d-fit.test.ts` and the existing `test/carousel-{helix,drum,sphere}.test.ts` cases.
- **CI and example.** A plane past the near plane is culled with finite output. The same pole and horizontal drag produce the expected outward versus concave sign. An x-axis drum advances through vertical projection, a sphere gets distinct latitudes, and a finite arc stops at both ends. Add inside, helix, drum, sphere and coverflow presets. **Device pending:** near-plane clipping, inside-facing hit behavior, fit and drag reach across screen sizes.

### B15 · Flips, fold and book turn

- **Files and API.** Add `N/spatial/{index.tsx,flip.tsx}`, `T/flip.test.tsx`, `E/Spatial.tsx`. Edit R. Add single-surface flip aliases and two-face `flip-card`, plus `fold-panel` and `book-page-turn`. Use keyed `front` and `back` content when needed. Preserve the visible face’s accessibility and input eligibility.
- **Shared.** `S/motion/rotation.ts` → `FLIP_PRESETS`, `ROTATION_TRACK_SETS`; `S/geometry/three-d/scenes.ts` → `THREE_D_TRACK_SETS`, `THREE_D_PRESET_DESCRIPTORS`, `flipTriggerEvents`, `nextFlipState`, `flipFaceIndexes`. Prepare numeric endpoints from the shared tracks. No shared edit. Keep `test/shared-three-d-scenes.test.ts` and `test/shared-motion-scale-rotation.test.ts`.
- **CI and example.** At 89° front is interactive, at 91° back is, and at the crossover both are never interactive. Reverse from 60% preserves the angle on the first reversed frame. A left-hinged page holds the hinge at x=0. Missing back content produces a useful binding diagnostic. **Spatial** shows face focus, book and fold presets. **Device pending:** face culling, transform origins, front/back text, focus handoff and reversal flicker.

### B16 · Cube faces and tumble

- **Files and API.** Add `N/spatial/cube.tsx`, `T/cube.test.tsx`. Edit `N/spatial/index.tsx` and `E/Spatial.tsx`. Add `cube-rotate`, six keyed face slots and the authored `parts:cube`/`tumble:true` variants. Reuse B13’s sibling-plane projection.
- **Shared.** `S/geometry/three-d/scenes.ts` → `CUBE_FACES`, `CUBE_FACE_ROTATIONS`, `cubeHasSixFaces`, `selectCube`, `THREE_D_TRACK_SETS`. No shared edit. Keep `test/shared-three-d-scenes.test.ts`.
- **CI and example.** Six faces bind in shared face order. Five faces give one diagnostic and a usable fallback. A quarter turn changes the front-facing key, while a tumble has finite ordered poses on all axes. `tumble:true` without cube parts reports the shared warning. Add a labeled six-face cube to **Spatial**. **Device pending:** visible seams, depth, perspective and hit testing while tumbling.

### B17 · Text splitting and measured reveals

- **Files and API.** Add `N/text/{index.tsx,split.tsx}`, `T/text-split.test.tsx`, `E/Text.tsx`. Edit R. Drive `Kui.Text` splitting and reveals from string content and measured line layout. Keep a stable accessible label, with decorative runs hidden from the accessibility tree.
- **Shared.** `S/text/segments.ts` → `segmentGraphemes`, `segmentWords`, `bucketByLine`; `S/text/reveal.ts` → `SPLIT_PRESET_DESCRIPTORS`, `SPLIT_TRACK_SETS`, `splitRevealFinishMs`; `S/stagger.ts` → `staggerOffsetsMs`. No shared edit. Keep `test/shared-text-segments.test.ts` and `test/shared-text-reveal.test.ts`.
- **CI and example.** `A👩🏽‍💻é` becomes three grapheme runs and one accessibility label. A mocked two-line layout becomes one line after width change and an old layout event cannot restore the old split. RTL text keeps logical reading order. Font scaling invalidates the right geometry. **Text** starts with a narrow multiline and an RTL preset. **Device pending:** shaping, ligatures, bidirectional order, line metrics, wrapping, dynamic type and screen-reader output.

### B18 · Typing, scramble, decode and cycling

- **Files and API.** Add `N/text/playback.tsx`, `T/text-playback.test.tsx`. Edit `N/text/index.tsx` and `E/Text.tsx`. Add typing, scramble, decode, glitch and cycling presets. Use bounded JS label updates driven by the declaration and shared lifecycle. Reuse B04’s cycle hook and keep the settled underlying string available to accessibility.
- **Shared.** `S/text/playback.ts` → `typewriterTick`, `naturalTypeDelay`, `scrambleTick`, `scrambleCycleTick`, `scrambledFrame`, `nextWordIndex`, `PLAYBACK_PRESET_DESCRIPTORS`; `S/text/segments.ts` → `segmentGraphemes`. No shared edit. Keep `test/shared-text-playback.test.ts` and `test/motion-typewriter-round9.test.ts`.
- **CI and example.** Typing `A👩🏽‍💻` never displays a partial emoji. Replacing it mid-run with `OK` cancels old ticks and settles to `OK`. Seeded scramble resolves to the authored string. Background/resume causes no display-update burst, and a word cycle produces one spoken value. Add replay and replacement controls. **Device pending:** JS-to-text update cost, visible shaping and announcements.

### B19 · Text paint and SVG typography

- **Files and API.** Add `N/text/paint.tsx`, `T/text-paint.test.tsx`. Edit `N/text/index.tsx` and `E/Text.tsx`. Add highlight, underline, redaction, shimmer, gradient sweep and outline/fill. Use measured Text for rectangular paint and SVG where the treatment requires SVG text. Keep the original accessible string.
- **Shared.** `S/text/tracks.ts` → `TEXT_PRESET_DESCRIPTORS`, `GRADIENT_SHIMMER_TRACK`, `GRADIENT_SWEEP_TRACK`, `gradientSweepVariant`, `HIGHLIGHT_SWEEP_TRACK`, `UNDERLINE_DRAW_TRACK`, `REDACTION_REVEAL_TRACK`, `TEXT_OUTLINE_FILL_TRACK`. No shared edit. Keep `test/shared-text-tracks.test.ts`.
- **CI and example.** Two measured lines yield two line-bounded highlights. At 50% a linear underline covers half its measured extent. A redaction or SVG outline adds zero duplicate accessible text. Relayout replaces the stale clip. Add common multiline and contrast presets. **Device pending:** SVG text metrics and baseline, color contrast, clipping and text-size changes.

### B20 · Scroll and view timelines

- **Files and API.** Add `N/scroll/{bindings.tsx,timeline.ts}`, `T/scroll-timeline.test.tsx`, `E/Scroll.tsx`. Edit R, `N/scroll/{ScrollView,FlatList}.tsx`, `N/compile/index.ts` and `N/playhead/index.ts`. Deliver UI-thread offsets, insets and measured bounds to the existing sampler. Compose caller `onScroll`. Add `timeline:scroll` and `timeline:view`, progress bars/ring and the named parallax/scroll presets. B35 provides the SVG desaturation surface. One source owns each sampling path.
- **Shared.** `S/scroll/progress.ts` → `clamp01`, `progressBetween`, `progressFrom`, `stepIndexAt`; `S/scroll/ranges.ts` → `VIEW_RANGE_NAMES`, `resolveAnimationRange`; `S/scroll/tracks.ts` → `parallaxEndpoint`, `SCROLL_PRESET_DESCRIPTORS`, `SCROLL_PROGRESS_RING_TRACK`; `S/timing/playback.ts` → `sampleElapsed`. Add host-free numeric range geometry in `+S/scroll/range-geometry.ts` where the existing module only formats browser ranges. Keep `test/shared-scroll.test.ts`, `test/shared-scroll-progress.test.ts` and `test/shared-motion-meters.test.ts`.
- **CI and example.** A 400-point extent at offset 100 gives `.25`. Negative overscroll and far-edge overscroll clamp to the endpoints. RTL and start insets normalize to the same logical position. A view range resizes without restarting time playback. A path driven to half scroll and a time-driven sibling both sample correctly. Include a scroll ring and an ordinary meter case to catch cross-binding. **Scroll** gets range, direction and nested-source presets. **Device pending:** native insets, RTL offset semantics, event order, overscroll and UI-thread response.

### B21 · Font axes, marquee and extrusion

- **Files and API.** Add `N/text/moving.tsx`, `T/text-moving.test.tsx`, `examples/native/assets/VariableDemo.ttf` and its license once supplied. Edit `N/text/index.tsx`, `E/Text.tsx`, `examples/native/{package.json,app.json}` as required for example font loading. Add variable-axis, marquee, scroll-linked marquee and projected extrusion declarations on `Kui.Text`. RN 0.88’s checked-in dependency types expose `fontVariationSettings` as a string or numeric axis record.
- **Shared.** `S/text/tracks.ts` → `varAxisVariant`, `VAR_WEIGHT_TRACK`, `VAR_WIDTH_TRACK`, `VAR_SLANT_TRACK`, `VAR_AXIS_TRACK`, `MARQUEE_TRACK`, `TEXT_3D_EXTRUDE_TRACK`, `TEXT_PRESET_DESCRIPTORS`; `S/scroll/progress.ts` → `progressBetween`. No shared edit. Keep `test/shared-text-tracks.test.ts`.
- **CI and example.** `wght` 300→700 gives 500 halfway, a custom four-letter axis is retained, and invalid input warns and preserves the base style. A measured marquee moves one repeat width across a cycle. At scroll progress `.5` it moves half that distance. Extrusion copies contribute zero accessibility nodes. Add named custom-font and scroll presets. **Device pending:** real axis application on Fabric, measured seam continuity, clipping and glyph quality.

### B22 · Counters, formatting and odometers

- **Files and API.** Add `N/text/numbers.tsx`, `T/numbers.test.tsx`, `E/Numbers.tsx`. Edit R. Add the count and odometer families on `Kui.Text`. Allow app locale as formatting context. Leave count formatting, range and timing in the declaration. Keep the roll columns keyed and bounded.
- **Shared.** `S/numbers/format.ts` → `formatCount`, `paddedDigits`, `groupDigits`, `odometerTokens`; `S/numbers/playback.ts` → `tweenTiming`, `tweenStep`, `reconcileTokens`; `S/numbers/descriptors.ts` → `COUNT_PRESET_DESCRIPTORS`, `NUMBER_TOKENS_DESCRIPTOR`. Run formatting on JS with a host formatter. No shared edit. Keep `test/shared-numbers.test.ts` and `test/motion-number-tokens.test.ts`.
- **CI and example.** With `en-US`, `.25` as a percent gives `25%` and 12.5 USD with two decimals gives `$12.50`. `99 → 100` adds a leading column and rolls the others without duplicating separators. Negative-to-positive keeps the sign separate. An interrupted run starts from the displayed value and finishes once at the new value. **Numbers** offers locale and rollover presets. **Device pending:** Hermes locale behavior, digit widths, motion readability and announcement cadence.

### B23 · Pinning, stacking and horizontal travel

- **Files and API.** Add `N/scroll/pin.tsx`, `T/scroll-pin.test.tsx`. Edit `N/scroll/{bindings,ScrollView}.tsx` and `E/Scroll.tsx`. Add `pin-section`, `pin-until`, `pin-spacer`, `stacking-cards` and `horizontal-scroll` inside the managed scroller. Preserve space in the content tree and use an overlay only where the layout calls for it.
- **Shared.** `S/scroll/mechanics.ts` → `PIN_DESCRIPTOR`, `HORIZONTAL_TRACK_DESCRIPTOR`, `SCROLL_MECHANICS_PRESET_DESCRIPTORS`; `S/scroll/progress.ts` → `resolveDistance`, `isPinHolding`, `trackTravelFor`, `progressBetween`; `S/scroll/parameters.ts` → `stickyParams`. Reuse B20’s range worklets. No other shared edit. Keep `test/shared-scroll-progress.test.ts`, `test/scroll-mechanics-pin-honesty.test.ts` and `test/scroll-horizontal-managed.test.ts`.
- **CI and example.** A 200-point hold adds 200 to scroll travel and leaves a following section continuous when released. A 600-point strip in a 300-point box travels 300 and recomputes on resize. An inner scroller owns its pin. Overlapping cards keep deterministic z order. Add pin/strip and nested presets. **Device pending:** sticky release, scroll jumps, nested native scroll ownership and Android stacking.

### B24 · Snap, spy, scroll-to and scrub

- **Files and API.** Add `N/scroll/{navigation.tsx,scrub.tsx}`, `N/media/player.ts`, `T/scroll-controls.test.tsx`. Edit `N/scroll/{bindings,ScrollView}.tsx`, `N/index.ts` and `E/Scroll.tsx`. Bind keyed sections to native snap offsets and `scrollTo`. Add an app-supplied `KuiPlayer` type with the seek/duration contract needed here, and keyed frame sources. B43 extends the same adapter for transport.
- **Shared.** `S/scroll/navigation.ts` → `snapOffset`, `nearestSnapIndex`, `highestReachedIndex`, `offsetTopPixels`; `S/scroll/scrub.ts` → `frameIndexAt`, `mediaTimeAt`, `shouldSeek`, `frameSrc`; `S/scroll/mechanics.ts` → `MEDIA_SCRUB_DESCRIPTOR`, `SCROLL_SNAP_DESCRIPTOR`, `SCROLL_SPY_DESCRIPTOR`, `SMOOTH_SCROLL_DESCRIPTOR`. No shared edit. Keep `test/shared-scroll-scrub-navigation.test.ts`.
- **CI and example.** `{start:200,size:100,client:300}` center-aligns at 100. Progress 1 chooses the last of four frames. A 20s player seeks to 5s at `.25`, equal repeats are skipped, and an old seek result after replacement cannot win. A spy update cannot recursively issue another scroll. Add snap, spy and scrub presets with a deterministic frame source and fake player. **Device pending:** native snap settling, deceleration and real seek behavior.

### B25 · Keyed FLIP and measured cascade

- **Files and API.** Add `N/layout/{index.tsx,flip.tsx}`, `T/layout-flip.test.tsx`, `E/Layout.tsx`. Edit R and `N/cascade.tsx`. Render measured keyed changes for reorder, filter, sort, shuffle, grid/list and masonry. Use one inverse layout transform per change and rebase interruptions on the displayed box. Reuse the measured direct-child grid to resolve `cols:auto` where columns can be inferred. Keep the existing fallback for ambiguous layouts.
- **Shared.** `S/layout/flip.ts` → `deltaFor`, `relativeFrame`, `scrollStableBox`, `rebaseBox`, `flipVariantPlan`, `FLIP_PRESETS`; `S/stagger.ts` → `staggerRanks`, `staggerOffsetsMs`; `S/stagger-config.ts` → `resolveStaggerConfigFrom`. No shared edit if inverse deltas are prepared from layout snapshots. Keep `test/shared-layout-flip.test.ts` and `test/shared-stagger.test.ts`.
- **CI and example.** A 100×40 box moves x=10→110 and starts with inverse x=−100. Filter departure stays pinned while siblings move. A second reorder during the first starts at its displayed position. A two-column grid resized to one column gives the new ranks on the next play. **Layout** starts with filter, shuffle and responsive grid controls. **Device pending:** Fabric measurement order, interruption continuity, keyed mount/unmount and stagger timing.

### B26 · Measured size, expansion and indicators

- **Files and API.** Add `N/layout/size.tsx`, `T/layout-size.test.tsx`. Edit `N/layout/index.tsx` and `E/Layout.tsx`. Add `accordion-height`, `expand-to-modal` and `tab-indicator-slide`. Bind controlled `open`/active-key input and named indicator, content or destination parts. Reuse B25’s measurement generation.
- **Shared.** `S/layout/size.ts` → `sizeAxisFor`, `sizeEndpoints`, `autoHeightVariantPlan`, `interruptedBox`; `S/layout/indicator.ts` → `indicatorOrigin`, `indicatorPlacement`, `FLIP_INDICATOR_DESCRIPTOR`; `S/layout/flip.ts` → `deltaFor`. No shared edit. Keep `test/shared-layout-size-indicator.test.ts`.
- **CI and example.** Closing a 120-point accordion halfway and reopening starts at 60. A resize while open updates the natural-size endpoint. A tab change from x=10 to x=70 moves the same indicator. A missing anchor or unmount clears the overlay and ignores late measurement. Add accordion, expansion and dynamic-size tabs. **Device pending:** nested natural size, font scaling, measured anchors and modal focus.

### B27 · Form field visuals

- **Files and API.** Add `N/forms/{index.tsx,fields.tsx}`, `T/form-fields.test.tsx`, `E/Forms.tsx`. Edit R. Bind controlled values, focus, checked/invalid state and named field parts. Keep the app’s `TextInput`, switch or accessible pressable the source of truth. Add label, underline, focus, validation, toggle, checkbox, radio and range declarations.
- **Shared.** `S/forms/descriptors.ts` → `FORMS_PRESET_DESCRIPTORS`, `FORMS_TRACK_SETS`; `S/forms/logic.ts` → `rangePercent`, `rangeFill`, `rangeValueAt`, `snapRangeValue`. No shared edit. Keep `test/shared-forms.test.ts`.
- **CI and example.** An empty focused input floats the label. Blurring a nonempty input leaves it floating. `75` in `[50,100]` paints half the range. A checked-state update exposes one checked accessibility value. Pressing a radio calls the app callback without independently changing its controlled value. **Forms** shows accessible native controls and invalid/valid states. **Device pending:** keyboard/focus events, switch semantics, TalkBack and VoiceOver.

### B28 · Form progress and submit lifecycle

- **Files and API.** Add `N/forms/progress.tsx`, `T/form-progress.test.tsx`. Edit `N/forms/index.tsx` and `E/Forms.tsx`. Add `strength-meter`, submit-to-spinner-to-check, `step-progress` and plain-host `carousel`. Accept controlled step data and an app submission callback. Keep one in-flight submission with a generation guard.
- **Shared.** `S/forms/logic.ts` → `computeStrength`, `nextSubmitStage`; `S/forms/descriptors.ts` → `SUBMIT_FLOW_DESCRIPTOR`, `STEP_PROGRESS_DESCRIPTOR`, `SUBMIT_SPIN_TRACK`; `S/carousel/indexing.ts` → `nextStep`, `prevStep`, `reconcileActiveIndex`. No shared edit. Keep `test/shared-forms.test.ts` and `test/shared-carousel.test.ts`.
- **CI and example.** Empty password yields zero strength. Two taps during a pending promise invoke submit once. Resolve moves loading to done once. Reject returns to retryable idle and keeps the app’s error visible. A response after unmount is ignored. Reordering steps keeps the active key. Add success, rejection and three-step presets. **Device pending:** busy-state announcements and focus after async state changes.

### B29 · Navigation and controlled open/close

- **Files and API.** Add `N/navigation.tsx`, `T/navigation.test.tsx`, `E/Navigation.tsx`. Edit R. Add controlled drawer/menu/dropdown and discrete open effects. Reuse presence retention, cascade and scroll offsets for headers and back-to-top. Accept controlled open state and app-owned focus callbacks.
- **Shared.** `S/motion/navigation.ts` → `NAV_CSS_PRESET_DESCRIPTORS`, `NAV_TRACK_SETS`, `NAV_JS_PRESET_DESCRIPTORS`, `headerShrinkAt`, `headerHideAt`, `backToTopVisible`; `S/motion/discrete.ts` → `DISCRETE_PRESET_DESCRIPTORS`, `DISCRETE_VISIBLE_PROPERTIES`, `discreteClipFor`. Annotate the numeric header helpers only if sampled on UI. Keep `test/shared-navigation-discrete.test.ts`.
- **CI and example.** Open→close→open while moving retains the panel and resumes from its displayed pose. `back-to-top-fade` at a 400-point trigger changes at the documented boundary. Scroll down and then up past minimum delta toggles the header once each way. Reduced motion preserves focusable content and calls exit once. **Navigation** shows panel, menu and scrolling header. **Device pending:** focus handoff, keyboard layout and platform clipping.

### B30 · Page motion, curtains and live swaps

- **Files and API.** Add `N/transitions/pages.tsx`, `T/pages.test.tsx`, `E/Pages.tsx`. Edit R. Reuse basic style tracks for `page-fade`, `page-slide` and `loading-bar` wherever they already paint. Add curtain and paired live-overlay bindings for `page-morph` and `view-swap`. Accept named source/destination content and a single app swap callback. The app owns routes, focus and the new screen’s data.
- **Shared.** `S/geometry/three-d/scenes.ts` → `THREE_D_PRESET_DESCRIPTORS`, `THREE_D_TRACK_SETS`; `S/transitions/curtain.ts` → `CURTAIN_PRESET_DESCRIPTORS`, `CURTAIN_TRACKS`, `curtainOrigin`, `curtainDestination`; `S/transitions/view.ts` → `VIEW_TRANSITION_PRESET_DESCRIPTORS`, `VIEW_TRANSITION_TRACKS`; `S/layout/flip.ts` → `deltaFor`, `relativeFrame`. No shared edit. Keep `test/shared-transitions-view.test.ts` and `test/shared-transitions-curtain-switcher-pause.test.ts`.
- **CI and example.** Play across the commit point twice and call the app swap once. Cancel before commit restores the source and calls zero swaps. Cancel after commit releases the overlay and leaves destination interactive. A resized anchor retargets or cleanly settles to the live destination. **Pages** shows curtain, live-card swap and cancellation. **Device pending:** live overlay placement, route focus and orientation changes during transition.

### B31 · SVG drawing, fills, charts and logo parts

- **Files and API.** Add `N/svg/{index.tsx,draw.tsx}`, `T/svg-draw.test.tsx`, `E/Svg.tsx`. Edit R. Add structured SVG artwork inputs where host geometry is needed. Use `useAnimatedProps` for explicit paths or keyed shapes. Bind draw, signature, underline, check/cross, fills, chart growth and logo build. Reuse B06 for unmeasured path length.
- **Shared.** `S/svg/draw.ts` → `SVG_DRAW_PRESET_DESCRIPTORS`, `SVG_DRAW_TRACK_SETS`, `authoredPathLength`, `dashAt`, `parseChartValues`, `chartPoints`, `chartBars`, `chartLinePath`, `chartAreaPath`. Annotate numeric `dashAt` if called from a worklet. Keep `test/shared-svg-draw.test.ts`.
- **CI and example.** Length 100 draws with dash offset 100/50/0 at 0/.5/1. All-zero chart values remain finite. A three-bar chart preserves keyed shapes on reorder. Invalid path data yields a stable fallback. **Svg** gets authored paths, keyed logo and chart presets. **Device pending:** animated dash/fill repaint, SVG origins, baseline and clipping.

### B32 · SVG morphs, icon toggles and path text

- **Files and API.** Add `N/svg/morph.tsx`, `T/svg-morph.test.tsx`. Edit `N/svg/index.tsx` and `E/Svg.tsx`. Add icon toggles, `icon-morph`, `blob-morph` and `text-path`. Prepare topology on JS and feed bounded numeric data to SVG props. Reuse B31’s artwork binding.
- **Shared.** `S/path/morph.ts` → `createMorph`, `parsePath`; `S/svg/morph.ts` → `loopMorphs`, `loopPosition`, `PATH_MORPH_PRESET_DESCRIPTORS`; `S/svg/icons.ts` → `iconSemantics`, `iconPose`, `ICON_TOGGLE_PRESET_DESCRIPTORS`; `S/svg/text-path.ts` → `parseOffsetRange`, `startOffsetAt`, `curveLayout`, `TEXT_PATH_PRESET_DESCRIPTORS`. Use prepared stops when the shared helper returns closures. Add a numeric shared sampler only if needed to preserve topology and reverse without serializing a callable object. Keep `test/path-morph.test.ts` and `test/shared-svg-morph-text-icons.test.ts`.
- **CI and example.** Two equal-topology shapes preserve segment count at midpoint. Invalid or incompatible contours warn and retain original artwork. Reverse retraces the same path data. A 10–90% text offset yields 50% halfway. A toggled icon reports the new label once. Add morph, toggle and path typography presets. **Device pending:** SVG `d` and text-path repaint, baselines and per-frame cost.

### B33 · Meters

- **Files and API.** Add `N/svg/meters.tsx`, `T/meters.test.tsx`, `E/Meters.tsx`. Edit `N/svg/index.tsx`. Add ring, bar, segmented, gauge, star, sparkline and donut meters. Accept controlled values and authored SVG data where needed. Use one accessible value for the whole meter.
- **Shared.** `S/motion/meters.ts` → `METER_PRESET_DESCRIPTORS`, `METER_TRACK_SETS`, `PROGRESS_RING_TRACK`; `S/svg/draw.ts` → `dashAt`, `chartPoints`, `chartLinePath`; `S/scroll/progress.ts` → `clamp01`. No new shared edit. Keep `test/shared-motion-meters.test.ts` and `test/shared-svg-draw.test.ts`.
- **CI and example.** A normalized input of 1.4 clamps to full. At `3/5`, three segments are active and the accessible value is `3 of 5`. A half ring leaves a half-length dash offset and stays independent of a neighboring scroll ring. Palette changes preserve geometry and label. **Meters** shows controlled and animated examples. **Device pending:** SVG edge quality, contrast, paint cadence and accessibility announcements.

### B34 · Feedback tracks and bursts

- **Files and API.** Add `N/feedback/{index.tsx,bursts.tsx}`, `T/{feedback,bursts}.test.tsx`, `E/Feedback.tsx`. Edit R. Enable existing style-track feedback where it already paints, then add skeleton gradients, spinner shapes, ripple origins, heart/confetti pools, copy-confirm and `RefreshControl`. Accept app copy and refresh callbacks, with a controlled refresh state. Keep platform clipboard access in the app adapter.
- **Shared.** `S/motion/feedback.ts` → `FEEDBACK_PRESET_DESCRIPTORS`, `FEEDBACK_TRACK_SETS`; `S/motion/bursts.ts` → `BURST_PRESET_DESCRIPTORS`, `BURST_TRACK_SETS`, `scatter`, `confettiPose`, `pullProgress`, `pullArmed`. Precompute seeded burst data and annotate only the hot pose if needed. Keep `test/shared-motion-feedback.test.ts` and `test/shared-motion-bursts.test.ts`.
- **CI and example.** A press at `(12,24)` seeds a ripple there. The fixed pool never grows after repeated taps. A copy rejection emits no success visual. Refresh runs once while pending. Reduced motion stops continuous spinner motion while preserving the busy state. Unmount clears scheduled bursts. **Feedback** shows success, failure, cancel and reduced-motion states. **Device pending:** press coordinates, clipping, platform refresh gestures, clipboard behavior and particle throughput.

### B35 · Native wipes and SVG media filters

- **Files and API.** Add `N/media/{index.tsx,masks.tsx}`, `T/media-masks.test.tsx`, `E/Media.tsx`. Edit R and `N/compile/tween.ts` for the SVG-filter binding. Add physical wipes, circle/diagonal masks, blur entrances, blur-up, desaturation and other image/SVG filters. Use a prepared image layer for effects that cannot reliably repaint a live filter.
- **Shared.** `S/motion/reveals.ts` → `WIPE_TRACK_SETS`, `WIPE_PRESETS`; `S/motion/media.ts` → `MEDIA_MASK_DESCRIPTOR`, `MEDIA_TRACK_SETS`, `MEDIA_TRACK_PRESETS`; `S/motion/filters.ts` → `BLUR_TRACK_SETS`, `MEDIA_FILTER_TRACK_SETS`, `BLUR_PRESETS`, `MEDIA_FILTER_PRESETS`, `COMBO_DESCRIPTORS`; `S/scroll/tracks.ts` → `DESATURATE_TRACK`. No shared edit. Keep `test/shared-motion-filters-materials.test.ts`, `test/shared-motion-media.test.ts` and `test/shared-motion-loops-wipes-press.test.ts`.
- **CI and example.** A 50% left wipe of a 200-point box exposes exactly 100 points with stable outer layout. A filter on explicit SVG artwork emits the supported props. The same filter on arbitrary native content gives a diagnostic and keeps content readable. An image-load failure never leaves a fully clipped host. **Media** starts with local wipe and filter samples. **Device pending:** filter repaint, prepared/live image differences and Android mask/overflow behavior.

### B36 · Media framing, slats, flights and boil frames

- **Files and API.** Add `N/media/framing.tsx`, `T/media-framing.test.tsx`. Edit `N/media/index.tsx` and `E/Media.tsx`. Add Ken Burns, parallax frame, before/after wipe, slats, image flight and line-boil. Take app image and prepared frame sources. Reuse the measured overlay and media mask paths.
- **Shared.** `S/motion/media.ts` → `KEN_BURNS_TRACK`, `KEN_BURNS_OUT_TRACK`, `PARALLAX_FRAME_TRACK`, `BEFORE_AFTER_WIPE_TRACK`, `overscanLength`, `overscanScale`; `S/media/slats.ts` → `slatOrder`, `slatTravelVector`, `slatBandClip`; `S/media/flight.ts` → `scaledFrames`; `S/media/boil.ts` → `boilIntervalMs`, `LINE_BOIL_DESCRIPTOR`. No shared edit. Keep `test/shared-media-geometry.test.ts` and `test/motion-image-flight.test.ts`.
- **CI and example.** Overscan covers every edge at the authored maximum pan. Slats cover the fitted image with deterministic order. An interrupted flight uses its last displayed box. Failed decode leaves the previous image visible. Boil loops over the supplied frames and stops on a hold. Add framing, flight and frame-source presets. **Device pending:** decode timing, seam quality, animated crop, hardware surfaces and resize.

### B37 · Ambient paint and glass

- **Files and API.** Add `N/ambient.tsx`, `T/ambient.test.tsx`, `E/Ambient.tsx`. Edit R. Confirm existing float, bob and orbit tracks through the catalog cases. Add SVG gradients, patterns and bounded accents for the rest of the family. `glass` accepts an explicit app blur part with a tint fallback. No library blur dependency.
- **Shared.** `S/motion/ambient.ts` → `AMBIENT_PRESET_DESCRIPTORS`, `AMBIENT_TRACK_SETS`; `S/motion/loops.ts` → `LOOP_PRESETS`, `LOOP_TRACK_SETS`; `S/motion/materials.ts` → `GLASS_DESCRIPTOR`, `GLASS_PRESET`; `S/timing/cadence.ts` → `motionActive`, `spinAdvance`. Annotate `spinAdvance` and its numeric closure only if called on UI. Keep `test/shared-motion-ambient.test.ts` and `test/shared-motion-filters-materials.test.ts`.
- **CI and example.** A pattern stays under its fixed node cap across resize. A deferred first frame after resume does not jump. Offscreen or reduced motion stops continuous work. `glass` without a blur part yields the authored tint, and with a part it keeps one content layer above it. **Ambient** offers paint presets, glass and a visible/hidden toggle. **Device pending:** gradient cost, SVG quality, blur stacking and platform appearance.

### B38 · Press, hover, icon and border tracks

- **Files and API.** Add `N/interaction/{index.tsx,tracks.tsx}`, `T/interaction-tracks.test.tsx`, `E/Interaction.tsx`. Edit R. Use the existing director for press and focus. Bind mouse/stylus hover where available. Add lift/pop, shadow, shine, split-flap, press-depth, underline, icon movement and SVG border/beam effects.
- **Shared.** `S/motion/hover.ts` → `HOVER_PRESET_DESCRIPTORS`, `HOVER_COMPACT_TRACK_SETS`, `SPLIT_FLAP_TRACK_SETS`, `BEAM_ROTATE_TRACK`; `S/motion/press.ts` → `PRESS_DESCRIPTOR`, `PRESS_TIMING`; `S/svg/draw.ts` → `dashAt`; `S/activation.ts` → `resolveActivationSpec`. No new shared edit. Keep `test/shared-motion-hover-states.test.ts` and `test/shared-motion-loops-wipes-press.test.ts`.
- **CI and example.** Focus, press, release with focus retained leaves the focus pose. Cancel clears press without a tap. A linear border draw at `.5` emits half-length dash offset. An unsupported shadow/blend capability preserves readability with one diagnostic. **Interaction** starts with press, focus and border controls. **Device pending:** focus/hover ordering, pointer affordances, shadow differences and SVG beam repaint.

### B39 · Touch geometry and cursor overlays

- **Files and API.** Add `N/interaction/touch.tsx`, `T/touch-geometry.test.tsx`. Edit `N/interaction/index.tsx` and `E/Interaction.tsx`. Add magnetic/snap, tilt/parallax, group dim/expand, proximity and cursor overlays. Reuse B08’s active touch coordinates and B02’s stable bounds. The touch overlay stays noninteractive. Passive hover is enabled only on supported input.
- **Shared.** `S/pointer/magnetic.ts` → `magneticTarget`; `S/pointer/tilt.ts` → `tiltAngles`, `focusTiltAngles`, `parallaxOffset`, `layerOffset`; `S/pointer/cursor.ts` → `hostLocalPoint`, `cursorDotTarget`, `distanceSampler`; `S/pointer/proximity.ts` → `PROXIMITY_FIELD_PRESET_DESCRIPTORS`, `PROXIMITY_GLOW_PRESET_DESCRIPTORS`; `S/motion/states.ts` → `STATE_PRESET_DESCRIPTORS`; `S/pointer/descriptors.ts` → `POINTER_PRESET_DESCRIPTORS`. Make only the live numeric paths worklet-safe. Keep `test/shared-pointer.test.ts` and `test/shared-motion-hover-states.test.ts`.
- **CI and example.** Touch at host origin `(100,80)` maps to local `(0,0)`. Moving beyond radius returns magnetic output toward rest. Cancel clears the active point and clipping hides an outside trail. Touch-only idle input creates no cursor overlay. Inversion on an incapable surface uses the documented supported blend fallback. Add a measured touch grid. **Device pending:** stylus/mouse delivery, blend behavior, hit pass-through and sampling latency.

### B40 · Label swaps, previews and search

- **Files and API.** Add `N/interaction/reveals.tsx`, `T/interaction-reveals.test.tsx`. Edit `N/interaction/index.tsx` and `E/Interaction.tsx`. Add masked label swaps, intent, anchored previews and search expand. Reuse measured anchors and controlled focus/open inputs. Provide long-press and focus activation plus explicit dismiss.
- **Shared.** `S/pointer/reveal.ts` → `chooseSide`, `shiftWithin`, `anchoredShift`, `previewSide`, `nextShown`, `nextLabelTap`; `S/pointer/descriptors.ts` → `REVEAL_PRESET_DESCRIPTORS`, `LABEL_SWAP_DESCRIPTOR`, `ANCHORED_PREVIEW_DESCRIPTOR`, `SEARCH_EXPAND_DESCRIPTOR`. No shared edit. Keep `test/shared-pointer-reveal.test.ts`.
- **CI and example.** A preview requested on the right with insufficient room flips to the left and stays inside bounds. Leaving before the intent delay cancels opening. A second tap or Back dismisses once. Keyboard resize retargets a search field without dropping characters. A label swap exposes one accessible name. Add edge-anchor and keyboard presets. **Device pending:** keyboard insets, actual focus, dismiss and VoiceOver/TalkBack order.

### B41 · Device frames, compare and hotspots

- **Files and API.** Add `N/showcase/{index.tsx,widgets.tsx}`, `T/showcase-widgets.test.tsx`, `E/Widgets.tsx`. Edit R. Add `device-frame`, `compare` and `hotspots`. Accept keyed media and hotspot content. Share one measured media box and provide accessible divider actions.
- **Shared.** `S/showcase/controls.ts` → `DEVICE_FRAME_KINDS`, `DEVICE_FRAME_PRESET_DESCRIPTORS`, `hotspotLabel`, `hotspotNoteSpot`, `HOTSPOTS_PRESET_DESCRIPTORS`; `S/showcase/compare.ts` → `resolvePositions`, `boundsOf`, `nearestDivider`, `sweepPercent`, `startPhase`, `COMPARE_DESCRIPTOR`. No shared edit if sweep poses are prepared. Keep `test/shared-showcase-slides-compare.test.ts` and `test/shared-showcase-media-controls.test.ts`.
- **CI and example.** Three media inputs with no positions start at 33% and 67%. With dividers coincident at 50%, touching at 50% selects the later divider and moving it cannot cross its neighbor. A hotspot near an edge gets a readable note placement and one accessible label. **Widgets** shows framed content, an accessible three-way compare and hotspots. **Device pending:** divider drag versus parent scroll, clipping and hotspot focus.

### B42 · Image lightbox and opening flight

- **Files and API.** Add `N/showcase/lightbox.tsx`, `T/lightbox.test.tsx`. Edit `N/showcase/index.tsx` and `E/Widgets.tsx`. Add `lightbox` and `lightbox-open` over keyed image data, native modal dismissal, and app focus return. Reuse B36’s measured flight and B08’s interaction arbitration. Include app-accessible controls for traversing and dismissing the modal.
- **Shared.** `S/showcase/lightbox.ts` → `galleryOpening`, `galleryStep`, `galleryArrows`, `galleryCounter`, `LIGHTBOX_PRESET_DESCRIPTORS`; `S/showcase/lightbox-flight.ts` → `boxVisible`, `fillFrames`, `coverFrames`; `S/motion/media.ts` → `LIGHTBOX_OPEN_TRACK`. No shared edit. Keep `test/shared-showcase-media-controls.test.ts` and `test/motion-lightbox-flight.test.ts`.
- **CI and example.** Opening `[valid,invalid,valid]` at the last key opens the second valid item and reads `2 / 2`. A no-loop boundary disables Next. Zoom ownership suppresses gallery swipe. Hardware Back dismisses once, invalidates a pending flight and returns focus to the opener. Add gallery and boundary cases to **Widgets**. **Device pending:** modal focus, swipe/pinch/scroll arbitration, Back delivery and clipping.

### B43 · Video, backgrounds and showcase decks

- **Files and API.** Add `N/media/video.tsx`, `N/carousel/warp.tsx`, `T/media-decks.test.tsx`, `E/MediaDecks.tsx`, `examples/native/adapters/video.tsx` and its local sample asset. Edit R, `N/media/{index.tsx,player.ts}`, `N/carousel/Carousel.tsx`, `N/showcase/lightbox.tsx`, `examples/native/package.json`. Extend B24’s player adapter with only the transport, mute and readiness operations needed. Add `bg`, `background`, `video`, `video-backdrop`, `video-hero`, `video-lightbox`, `carousel-warp` and `video-hero-slideshow`. Keep Expo Video confined to the example.
- **Shared.** `S/media/descriptors.ts` → `VIDEO_DESCRIPTOR`, `BACKGROUND_MEDIA_DESCRIPTOR`, `MEDIA_JS_PRESET_DESCRIPTORS`; `S/media/background.ts` → `focalPosition`, `paintsOverlay`, `isVideoSource`; `S/showcase/media-source.ts` → `mediaSourceOf`; `S/showcase/slides.ts` → `SLIDESHOW_PRESET_DESCRIPTORS`, `WARP_TRACKS`, `autoplayPlan`; `S/carousel/transition.ts` → `passageMarks`. No shared edit. Keep `test/shared-showcase-media-controls.test.ts` and `test/shared-showcase-slides-compare.test.ts`.
- **CI and example.** Changing active key A→B pauses A before starting B. Detach releases each player once. Muting the active player updates the shown control. Failed decode keeps the fallback poster and allows navigation. Warp exposes its two keyed layers and finite streak positions through the same transition. **Media decks** uses the fake adapter in tests and Expo playback in the example. **Device pending:** actual native video builds, surface stacking, playback/seek/mute, background audio and teardown.

### B44 · Scroll story, slow motion, pause scope and switcher

- **Files and API.** Add `N/showcase/playback-controls.tsx`, `T/showcase-controls.test.tsx`, `E/ShowcaseControls.tsx`. Edit R, `N/context.tsx`, `N/cadence.ts`, `N/playhead/index.ts`. Add the four declarations using B23 pinning and B24’s player. A pause scope contributes a hold to descendants. Preserve independent user, app and nested scope holds.
- **Shared.** `S/showcase/controls.ts` → `storyStep`, `storyVideoAction`, `slowedRate`, `restoredRate`, `slowMoLabel`; `S/transitions/pause.ts` → `PAUSE_SCOPE_DESCRIPTOR`, `pauseControlState`; `S/transitions/switcher.ts` → `switcherPressed`, `switcherCaption`, `switcherReplayDeclaration`, `SWITCHER_DESCRIPTOR`; `S/timing/cadence.ts` → `motionActive`. No shared edit. Keep `test/shared-showcase-media-controls.test.ts` and `test/shared-transitions-curtain-switcher-pause.test.ts`.
- **CI and example.** Leaving slow-mo after starting at 1.25× restores 1.25×. Lifting the inner scope still leaves its child held while the outer scope is paused. Step key B makes only B’s media active. Re-selecting the active switcher key does not replay unless the shared decision calls for it. **Showcase controls** demonstrates nested holds and a sticky story. **Device pending:** sticky media, surface focus and resume timing.

### B45 · App-supplied PCM and spectrum

- **Files and API.** Add `N/audio.tsx`, `T/audio.test.tsx`, `E/Audio.tsx`, `examples/native/adapters/audio.tsx` and `+S/simulation/audio-frames.ts`. Edit R, `N/index.ts`, `examples/native/package.json`. Add a typed app subscription for PCM frames or byte-spectrum frames with sample rate. Publish a scoped band snapshot to descendants. Keep `audio-mic` as a compatibility alias for an app-supplied stream. The library neither captures audio nor owns permissions. The example uses deterministic data and an Expo playback-source example with no microphone demo.
- **Shared.** `S/simulation/audio.ts` → `computeFrequencyBands`, `snapFftSize`, `AUDIO_SOURCE_DESCRIPTOR`, `AUDIO_PRESET_DESCRIPTORS`. Add bounded PCM-to-spectrum conversion and smoothing to the new pure module. The existing web binding gets its spectral smoothing from Web Audio and the current shared module has no PCM converter. Keep it on the existing web path. Keep `test/shared-simulation.test.ts` and add `test/shared-audio-frames.test.ts`.
- **CI and example.** All-zero bytes yield zero bands. A synthetic low-frequency PCM tone lifts bass above treble. With smoothing `.5`, an input step from 0 to 1 first yields `.5`. Source failure is silent output, source replacement unsubscribes once and late frames are ignored. Pause/background stops work and leaves a deterministic restart. **Audio** shows supplied spectrum/PCM and the app playback adapter. **Device pending:** Expo sample delivery and cadence, audio route changes, interruption/resume and end-to-end latency.

### B46 · Scenes and camera layers

- **Files and API.** Add `N/scene.tsx`, `T/scenes.test.tsx`, `E/Scenes.tsx`. Edit R. Bind `scene`, `scene-step`, `camera-scene` and `camera-layer` to keyed mounted layers. Use time, scroll or supported touch input as authored. Resolve audio from B45’s nearest scope and reuse B13’s projection ordering. Keep scene window and camera configuration in each declaration.
- **Shared.** `S/scene/scenes.ts` → `parseWindow`, `parseTransitionValue`, `stepLocalProgress`, `buildStepTransforms`, `SCENE_PRESET_DESCRIPTORS`; `S/scene/camera.ts` → `parseDepth`, `computeLayerTransform`, `cameraScrollProgress`, `pointerTarget`, `stageTiltFor`, `stepTilt`, `CAMERA_PRESET_DESCRIPTORS`. If necessary, expose the same camera arithmetic as plain numeric data in `+S/scene/projection.ts` with parity against the existing transform output. Annotate the hot numeric closure. Keep `test/shared-scene.test.ts`.
- **CI and example.** Global `.5` in window `[.25,.75]` gives local `.5`. `0→100px` gives 50px. A zero or inverted window remains stable. An unselected audio band leaves camera depth unchanged, and selected bass affects only the authored response. Equal-depth ties keep stable keys. **Scenes** shows time, scroll, touch and synthetic audio. **Device pending:** projected layer paint/order, touch response, audio-to-camera latency and frame headroom.

### B47 · Bounded SVG particle and fluid simulation

- **Files and API.** Add `N/simulation.tsx`, `T/simulation.test.tsx`, `E/Simulation.tsx`. Edit R. Add `particle-dissolve`, `fluid-trail`, `cursor-fluid` and `fluid-cursor` with bounded SVG pools, fixed-step frame budgets and the existing lifecycle/gesture input. Use enough nodes to represent the effect while keeping a single idle teardown path.
- **Shared.** `S/simulation/particles.ts` → `spawnParticlesGrid`, `stepParticle`, `PARTICLE_PRESET_DESCRIPTORS`; `S/simulation/fluid.ts` → `createFluidDrop`, `stepFluidDrop`, `FLUID_PRESET_DESCRIPTORS`; `S/timing/cadence.ts` → `MAX_FRAME_MS`, `motionActive`. Workletize the reused numeric steps and reachable helpers. Keep `test/shared-simulation.test.ts`.
- **CI and example.** Identical grid, touch and dt inputs produce identical positions. A 1000ms stall advances only the documented capped steps. Excess drops stay within pool capacity. After cancel, expired drops are removed and an idle pool disables its frame callback. Background/unmount performs no late writes. **Simulation** exposes particle and fluid presets with a pause control. **Device pending:** sustainable node budgets, SVG repaint, battery/thermal cost and touch latency.

### B48 · Catalog coverage and native declaration types

- **Files and API.** Add `N/catalog-status.ts`, `N/fx-params.generated.ts`, `T/catalog.test.tsx` and a typed catalog-case index `T/catalog-cases.ts`. Edit R, `N/{index.ts,kui.tsx}`, `scripts/generate-fx-types.mjs` and `test/native/entry.test.ts`. Family tests contribute explicit per-name cases while they are built. Generate a native-only type supplement for the advanced and 3D names with the existing generator logic. The current shared generated map has **318** names. Keep native string hints and typed flat per-effect objects. No language-service plugin.
- **Shared.** `S/catalog/index.ts` → all three tier catalogs, `S/fx.ts` → `normalizeFx`, `Fx`, `FxStep`, `FxStepKeys`, `EffectName`; `S/fx-params.generated.ts` → `EffectParamsMap`. Reuse the existing `renderEffectParamsMap` in `src/effects/fx-types-source.ts` at build time only. No shared edit or new runtime web import. Preserve `test/shared-catalog.test.ts` and `test/fx-direct.test.ts`.
- **CI and example.** Compare the manifest with the 346 registered preset names already gated by web parity. Every name gets exactly one status. Every supported name gets an actual renderer, a mounted or sampled observable fixture and a family preset. Injected missing, duplicate or dead bindings fail. Keep explicit unsupported entries for `youtube`, `model-3d` and the 16 shader names. Unsupported entries report a reason without damaging an unrelated valid step. Type fixtures accept an advanced flat object and reject a misspelled parameter for a known name. **Device pending:** statuses describe implementation and adaptations. They do not attest to platform behavior.

### B49 · Packed example verification and native docs

- **Files and API.** Add `docs/native.md` and `examples/native/README.md`. Edit `README.md`, `docs/plans/native-progress.md`, `examples/native/App.tsx` and `scripts/verify-native.mjs`. No new public API. Complete route labels, the preset picker and the device checklist. Document the SDK tuple, provider setup, declaration formats, runtime adapters and each surface-specific limitation.
- **Shared.** No new shared imports or changes. Run the inherited pins and parity in CI as part of final web isolation. Keep the installed tarball check for `dist/native/native/index.js` and add assertions for the example routes, private path artifact/license and the absence of a web renderer or cut shader implementation in the native bundle. Check that ordinary web entry resolution does not pull in RN peers. Reuse the existing verifier instead of creating a second Expo fixture.
- **CI and example.** Both exports contain the package entry and expected example route modules. Removing the native entry, a required route or the vendor license fails the appropriate check. Packed example declarations resolve end to end from `kuinetic/native`. Close rows only against the reviewed SHA and green checks. **Device pending:** carry forward rows 1–10 from the existing ledger plus the items in these briefs.

## Owner decisions

| Decision | Recommended answer |
|---|---|
| Accept `parts` and typed `inputs` as the native host-data shape? | Yes. Use `parts` for named React content and `inputs` for controlled state, geometry sources, subscriptions and callbacks. Keep all animation options in `fx`/`data-kui`, and add each input field only with its first consumer. |
| How should the private arc-length module enter B06 under the builder command allowlist? | Supply a vetted, pinned `svg-path-properties` JS artifact and its upstream license before B06. Record its version and checksum and copy it into the native emit. The repo currently has no such dependency or vendored artifact. |
| Which example assets can be checked in? | Supply small, redistribution-cleared fixtures for a variable font, video and audio. Use synthetic geometry, frames and scores elsewhere, and retain deterministic fake player/audio inputs for CI. The existing web font files found here are WOFF2, so use a native-loadable variable TTF for the font fixture. |
| How should `audio-mic` behave with the mic demo cut? | Keep the registered name as adapted for an app-supplied stream. Missing or unavailable input settles to silence and reports the missing source in development. The app owns capture and permissions. |
| Can a device-unverified build be described as release-ready? | Record software completion when the reviewed SHA is green, with device verification pending. Keep the platform compatibility and visual claims pending real-device evidence, especially RNGH 3.3 with the SDK 58 tuple. |

## Totals and verification limits

- **49 batches, 40,315 estimated changed lines**, including authored implementation, tests, examples and docs. Excludes upstream vendored bytes, binary samples and generated output. The 346-name observable smoke matrix and the 100% native coverage gate account for substantial test work. Split any brief that grows past roughly 1,200 changed lines at an independently checkable boundary.
- **Catalog target: 328 implemented names and 18 unsupported.** Recompute full versus adapted counts from B48’s finished manifest. The historical counts in the original plan are estimates. All 47 remaining numbered rows are accounted for, with row 50 split, row 55 ordered before audio-driven camera work, and rows 42–43 delivered together.
- **CI can establish** deterministic parsing, composition, timing, geometry, state machines, callback and cleanup contracts, web parity pins, and installed-package type resolution and bundling for both platforms.
- **Device verification pending** includes native compilation and RNGH compatibility, actual Reanimated UI scheduling and Fabric measurement, recycling and scroll/gesture arbitration, accessibility and OS lifecycle, text shaping and variable fonts, 3D clipping/paint/hit order, SVG filters and repaint, real player surfaces and audio sampling, and sustained frame, battery and thermal behavior. No batch in this flow can close those checks.