# kUInetic 0.5.0: shared core + `kuinetic/react`. Final plan (2026-12-02)

This plan merges a three-way debate between Codex 6.2 Sol, Claude Sonnet and Gemini 4 Neon. Claude reviewed it for overbuilding. The source files sit next to this one: `codex-r1/r2`, `claude-r1/r2`, `gemini-r2`. Gemini's round 1 came back empty because a tool permission was denied, so its round 2 was written after reading the other two.

## Settled by all three
- **One npm package.** No workspaces and no copying.
  - `src/shared/` is a host-free leaf.
  - `src/core/` keeps thin re-export shims, so the web API, exports, `data-kui` behaviour and CSS don't change.
  - `src/react/` ships now. `src/native/` comes later, with no stub export.
- **Boundary guards (they run in CI):**
  - `tsconfig.shared.json` with `lib:["ES2022"]`, `types:[]` and `noEmit`, run in `typecheck`.
  - ESLint on `src/shared/**`: no browser globals, and imports restricted.
  - A separate dependency-cruiser pass with `tsPreCompilationDeps:true`, so type-only edges count. The rule is `shared-is-a-leaf`.
- **Behaviour that must survive the move, pinned first:**
  - The `compileTargets` order: resolve → `refuseContainerGate`/`refusePlayback` → `resolveSequence` on the unpartitioned list → `partitionByTarget`.
  - Hoist scoping (`animator.ts` ~L434).
  - Export and CSS snapshots.
- **The motion data gap:** `css-keyframes` motion lives only in `src/css/*.css`.
  - Add `PrimitiveDescriptor` and `PresetDescriptor`, which hold metadata, schemas, defaults, channels and optional `tracks`.
  - Keep the web bindings separate: `renderer`, `prepare`, `cycle`, `generatedTargets`, `cssProperty` and the timing contract.
  - Pilot `tracks` on `fade-up` and `zoom-in` only. `generate-preset-css.mjs` generates their CSS, which must be byte-identical to today's (keep the gate fallbacks and the omitted endpoints).

## Disputes and how they were decided
| Point | Decision | Why |
|---|---|---|
| Move the compile planner into shared now (Codex) | **No.** Keep `compile.ts` in core and share only the pure `sequence`, `repeat`, `params.validate` and `js-params`. | Claude and Gemini objected: it designs for a consumer that doesn't exist yet. Split it when native needs it. |
| Rewrite `parse()` into a pre-hoist intermediate form (Codex) | **No.** Keep `parse()` as it is. `normalizeFx(objects)` produces the same `ParsedValue`, which goes into the same `bundles.expand` + `scopeHoists`. | It avoids churning 955 lines that are 100% covered. |
| Move leaf files before splitting (Claude r1) | **Split first.** `activation`, `breakpoints`, `easing`, `registry`, `sequence` and `unquoted-selectors` import DOM-bearing modules or types. | Codex and Gemini checked this against the code. |
| Move `path-morph`, carousel solvers and text state machines | **Not now.** | Nobody needs them yet. |
| `FxStep` shape | **Public:** flat, like the string and the owner's pick: `{ effect:'fade-up', duration:400, on:'enter', distance:'20px' }`. **Internal:** `normalizeFx` maps it to `EffectSpec` (`name` + nested `params`). | In the string grammar, step keys and effect params already share one flat namespace, so the flat object can't collide where the string can't. The generated `EffectParamsMap` types each effect's keys. |
| React entry into the animator | Add `Animator.processDeclaration(el, parsed)`, which `process()` reuses. One animator owner per mounted element. SSR writes `data-kui` using the existing quoting in `play.ts` (`toAttributeValue`, ~L117). | Gemini found the quoting helper. |
| Tooling | Add `.tsx` to `vitest.config.ts` and `knip.json`. | Gemini caught it. |

## Commits. Each must stay green in GitHub CI at 100% coverage. No local tests.
1. **S (~120 lines).** Pin the compile order, hoists, exports and CSS snapshots.
2. **S (~60).** Add `tsconfig.shared.json`, the ESLint and depcruise guards, and an empty `src/shared/`.
3. **M (~200).** Split `types.ts` and the pure halves of `activation`, `breakpoints`, `easing`, `spring` and `timingProperty`, behind shims.
4. **M (~180).** Move `repeat`, `toggle-actions`, `params.validate`, `js-params`, `parse`, `sequence`, `stagger-config` and `unquoted-selectors` (structural `has`) into shared.
5. **M-L (~250).** Split the descriptors from the web bindings, and pilot the `fade-up`/`zoom-in` tracks with byte-identical CSS generation.
6. **M (~200).** Generate `EffectParamsMap`, add `FxStep`/`Fx = string | FxStep | readonly FxStep[]`, `normalizeFx`, `Animator.processDeclaration`, and string/object parity tests. Strings get the hint `EffectName | (string & {})`.
7. **M (~220).** Ship `kuinetic/react`: `<Kui fx | data-kui>` with SSR `data-kui`, cleanup and an optional React peer. Update exports, Vitest and Knip.

Then release 0.5.0 (owner OK required). Native v1 follows the amended `plan-native.md`, built on this base.

## Rules for the builder (Sonnet)
- Never run tests locally, in any form. Write the tests; CI runs them.
- One commit per step. Don't touch `todo.md`, `demo/showcase*.html`, `demo/stress-lab.html` or untracked files.
- If a step needs more than about 1.5× its line budget, stop and report.

---

# Part 2: extend the extraction to everything native v1 needs (commits 8–18, Codex)

**Append commits 8–18 before the 0.5.0 release.** The amended native scope covers 78 names. That includes 53 entrance, exit, reveal, and loop presets, plus `press-depth` and the tween, path, gesture, and carousel families. This is a read-only plan. No files changed and no tests ran.

### Adjustments to commits 1–7

- **1 and 5.** Pin the exact bytes and source order of the affected stylesheet blocks and shipped CSS. Make the two-preset pilot generate blocks **in their existing locations**. Shared tracks describe channels, stops, parameter references, and implicit endpoints. Web bindings supply CSS syntax, gate fallbacks, and formatting. Aliases point to the same track with their own defaults.
- **3 and 4.** Expose numeric easing samples in commit 3. Keep the current `core/sequence.ts` and `core/repeat.ts` entry points in commit 4 so commit 8 can split numeric playback from CSS expressions without changing callers.
- **6 and 7.** Put `normalizeFx` and the types it needs in shared so native inherits the string/object path. Keep existing web type exports and `<Kui>` behavior. Native will consume the same descriptors, validation, and diagnostics.

### Additional commits

Line estimates include tests and count moved code once. Each commit switches its existing web callers and adds its regression tests in the same change. **Write tests for every commit. Run them only in GitHub CI, with the existing 100% coverage gate.**

| Commit | Move and wire | Tests to write and main risk |
|---|---|---|
| **8. Numeric sequence and playback · ~300–430 lines** | Move the numeric decisions from `core/sequence.ts:resolveSequence/follow`, `compile.ts:memberFor/cascadeValue/refusePlayback`, and `instances.ts:applyRepeatDelays` into `shared/timing/{sequence,playback}.ts`. Share span and elapsed-time sampling, including gap holds and yoyo. Keep CSS expressions and WAAPI timing writes in web. Preserve resolve → gate/playback filtering → sequence the full list → partition by target. | Pin invalid keyed timing fallback, positional precedence, signed offsets, refused repeats and gaps, cross-target anchors, implicit infinite loops, zero/fractional counts, and yoyo boundaries. **Risk:** `at:after` anchors to the wrong end. |
| **9. Fades, slides, and `reveal-once` · ~240–340** | Move `effects/catalog/core.ts`’s `FADE`, `SLIDE`, `LOGICAL`, and `reveal-once` rows and their `css/entrance.css:kui-in*/kui-out*` tracks into `shared/motion/entrances.ts`. Model logical directions explicitly so web can use writing mode and native can supply RTL. | Table-test all 23 names and exact CSS bytes. **Risk:** reversed left/right origins, lost aliases, or an explicit endpoint replacing an implicit one. |
| **10. Zoom, rotate, character, and flip presets · ~250–350** | Move `catalog/core.ts`’s `ZOOM`, `ROTATE`, `CHARACTER`, and `FLIP` rows and matching `entrance.css` tracks into `shared/motion/{scale,rotation}.ts`. Carry axis, perspective, pivot, and easing defaults. | Cover all 22 names, alias overrides, transform order, and exact CSS including ready-state behavior. **Risk:** a zero-area start blocks activation or a flip changes its pivot. |
| **11. Loops, wipes, and press depth · ~250–360** | Move selected `catalog/ambient.ts:AMBIENT_PRESETS` tracks from `ambient.css`, the four rectangular `catalog/media.ts:MEDIA_CSS_PRESETS` wipes from `media.css`, and `catalog/interaction-states.ts:pressParams/PRESS_PRESETS` scale and timing into `shared/motion/{loops,reveals,press}.ts`. Keep press shadows and the `:active` selector in web. | Pin all nine names, including loop periods, repeat overrides, 33%/66% stops, wipe direction, and press timing. Byte-compare affected CSS. **Risk:** a loop’s repeat leaks to a composed track or a wipe moves the layout box. |
| **12. Tween model · ~390–530** | Move `effects/tween/properties.ts` vocabulary and identities, `waypoints.ts:readWaypoints/collectWaypoints` and slot validation, plus `index.ts:authoredValues/startStates` and the model parts of `buildVariant/groupEasing` into `shared/tween/`. Return ordered groups, endpoints, easing, and toggle eligibility. Hosts supply underlying values or preserve implicit endpoints. Web keeps custom-property names, keyframe selection, and rendering. | Cover 2–8 stops, padding and scalar broadcast, invalid-slot fallback, axis-over-uniform scale, underlying scalar endpoints, per-group easing precedence, toggle eligibility, and compiled parity. **Risk:** filling an omitted endpoint destroys the web cascade or changes native base-style behavior. |
| **13. Path data and fitting · ~760–900** | Move `core/path-morph.ts:parsePath/splitCubic/normaliseCount/toPathData/createMorph` behind a shim. Move `effects/motion-path/fit.ts:transformPath/viewBox/ANCHORS` and fit arithmetic, plus `index.ts:MOTION_PATH_PARAMS/MOTION_PATH_PRESETS` data, into `shared/path/`. Web keeps DOM measurement, guides, and CSS offset emission. | Retain morph fixtures and add relative-command, arc-flag, anchor/viewbox, and five-preset CSS parity cases. **Risk:** measuring from the transformed origin or changing SVG serialization. |
| **14. Path sampling · ~180–280** | Add the native plan’s pure arc-length adapter and bounded lookup-table builder under `shared/path/`. Use the planned SVG geometry dependency behind that adapter. Share `from/to`, tangent mode, and travel-direction math. Keep table caching, worklet wiring, and SVG guides with the host. | Cover lines, curves, arcs, disjoint subpaths, malformed and zero-length paths, reverse, and yoyo. **Risk:** interpolating across subpath jumps or using the morph parser’s narrower command set for travel. |
| **15. Gesture and spring math · ~350–490** | Move `core/gesture.ts:velocityFrom/swipeDirection/applyAxis/rubberBand`, `core/spring.ts:createSpringRunner`’s timestamp-driven state, `gestures/primitives.ts:springFrom/resist/settle` math, and `drag-options.ts:nearestStop/periods/measure/project` arithmetic into `shared/gesture/` and the shared spring module. Share the 12 v1 gesture rows and defaults. Web keeps pointer recognition, measurement, timers, and frame requests. | Cover velocity ties, axis lock, bounds/resize, detent ties, wrapping, cancellation, mid-throw pickup, retarget continuity, and settle timeout. **Risk:** a release jumps or carries velocity through cancellation. |
| **16. Carousel indexing, slide, and fade · ~210–310** | Move `effects/step-index.ts:nextStep/prevStep/clampStep` and the numeric slide/fade state and defaults from `showcase/slideshow.ts:markPassage/applyTiming/SLIDESHOW_PRESETS` and `showcase.css` into `shared/carousel/`. Include keyed active-index reconciliation. Define native `carousel` as an alias of `carousel-slide`. | Cover empty/single decks, wrap, item reorder/removal, and initial versus subsequent transitions. **Risk:** web `carousel` already means step progress. Preserve that registration. |
| **17. Carousel loop and stack · ~350–490** | Move `carousel/row.ts:readGeometry/pixelAt/shiftSlides` and drag-place math, `drag.ts:projectRelease/snapTo/wrapPlace/nearestPlace`, `deck.ts:snapPosition`, and `coast.ts:createCoast`’s decay step into `shared/carousel/`. Add shared stack poses from `stack.ts:stackPlace/stackFace` and `carousel.css`, including position, scale, opacity, and paint order. Web keeps measurement, copies, and styling. | Cover mixed widths, RTL, seam crossing, resize, insufficient loop coverage, and stack leave/depth boundaries. **Risk:** recycling a visible card or diverging from the CSS stack formulas. |
| **18. Stagger ranks and cadence · ~250–360** | Move `core/stagger.ts:staggerRanks` and its grid/origin/random helpers into `shared/stagger.ts`, with numeric `spread`/`cascade` offsets. Move period rules from `auto-motion.ts:clampPeriod/cyclesFor`, `cadence.ts:everyToMs`, and the pure tick decision from `Animator.cadenceTick/cadenceReady` into `shared/timing/`. Host adapters supply layout, visibility, pause, and completion state. | Cover seeded ranks, grid ties, zero-rank spread, the 2s floor, busy ticks, and pause/resume. **Risk:** double-applying stagger or replaying while finite work is active. |

### Extension recipe

1. Pin the family’s current output and edge cases. Extract its descriptor and pure math, with measurements, input events, and timestamps supplied by the host.
2. Wire the web adapter in the same commit. Preserve its registration, diagnostics, and output. Keep shared imports within the existing leaf guard.
3. Add a native renderer that consumes the same descriptor and model. It supplies native measurements and input and applies the resulting styles or geometry.

FLIP, text splitting, scroll-linked and view timelines, the 3D ring, shaders, and view transitions stay web-only in this release. The native `carousel` alias is a proposed mapping. Path sampling is new shared code because web currently delegates travel to CSS.
---

# Claude's review of Part 2 (these notes override Part 2 where they conflict)

- **Commit 14 (path sampling) is cut from 0.5.0.** It's new native-only code with a new dependency. It belongs to the native build, not this refactor.
- **Commit 16: no native `carousel` alias here.** That's a native decision. Move the shared indexing and slide/fade math only.
- Everything else in commits 8–18 is approved, including the adjustments to commits 1–7.
- Every commit must leave the web exactly as it is: the same exports, the same `data-kui` behaviour and byte-identical CSS. The cloud agent runs the full CI locally to prove it (see below).

## Build instructions for the cloud agent (Claude Sonnet)

- Work on the branch `feat/shared-core`, which this file is on. Make one commit per numbered commit, in order: 1–13, 15, 17, 18, and 16 limited as noted above.
- **Tests: you are in a cloud environment, not the owner's computer, so the owner has explicitly allowed tests here.** CLAUDE.md's "no tests" rule protects the owner's Mac, which isn't where you run. Run `npm run ci` (or the relevant pieces) as you go, and keep 100% coverage and every suite green before each commit.
- Push the branch and open **one draft PR** against `main`. Update it as you go.
- **Never** merge, never run `npm publish`, never create or push a git tag (a tag push publishes to npm), and never bump the version. The owner does the 0.5.0 release.
- Don't touch `todo.md`, `demo/showcase*.html` or `demo/stress-lab.html`. Don't change demo pages unless a commit requires it.
- If a commit needs more than about 1.5× its line estimate, or a parity check can't be made byte-identical, stop and write the problem in the PR description. Don't force it.
- Keep a progress log in the PR description: each commit, its hash, and its CI status.

---

# Addendum: commits 19-57 (owner scope extension, approved by Claude, 2026-12-02)

This extension is for the coordinator that takes over from commit 18. Same rules as commits 1-18: one commit each, full CI green at 100% coverage before each commit, CSS byte-identical in its original stylesheet position, push to `feat/shared-core` only, no merge, no tag, no publish, no version bump, and a progress-log line in the draft PR description per commit.

**Goal.** Every registered name (all 346: 318 default, 1 opt-in 3D, 27 advanced) gets a shared descriptor (schema, defaults, channels, activations, timeline support, aliases). Every css-keyframes registration (165) gets shared tracks, with the CSS generated back byte-identical. Pure state, geometry and math move for every family, 3D and advanced included. Only browser-bound mechanisms stay web: registration adapters, CSS property names and cascade fallbacks, DOM queries and creation, measurement, observers, CSS scroll/view timelines and snap, preserve-3d compositing, View Transition execution, canvas/WebGL/textures/Web Audio. Timestamps, randomness and measurements are injected as inputs.

| # | Move (to `src/shared/`) | Lines incl. tests |
|---|---|---|
| 19 | Tween CSS: `tween/index.ts` keyframesFor group/stop selection + `css/tween.css` into `tween/tracks.ts`; all 72 tween blocks byte-identical | 340-450 |
| 20 | Filters and materials: `catalog/core.ts` BLUR/COMBOS, `media.ts` filter rows, `materials.ts` glassParams, `transforms.ts` rotateStaticParams into `motion/{filters,materials,transforms}.ts` | 290-420 |
| 21 | Ambient: remaining AMBIENT_PRESETS + `ambient.css` into `motion/ambient.ts`, reusing the commit-11 loop models | 260-390 |
| 22 | Media tracks: remaining MEDIA_CSS_PRESETS, wipe/mask variants, prepareParallaxOverscan arithmetic into `motion/media.ts` | 270-410 |
| 23 | Media geometry: `media-shared.ts` slat* helpers, `background-media.ts` focalPosition/isVideoSource/paintsOverlay, `core/image-flight.ts` scaledFrames, line-boil cadence into `media/` | 350-450 |
| 24 | Feedback loops/notices: skeletons, spinners, indeterminate progress, toasts, shake, wobble from `feedback.ts`/`feedback.css` into `motion/feedback.ts` | 270-390 |
| 25 | Feedback bursts: ripple, badge/count bump, heart/confetti (confetti.ts scatter, piece poses), copy confirm, pull-to-refresh into `motion/bursts.ts` | 250-380 |
| 26 | Text styling: `text.ts` TEXT_CSS_*, `text-shared.ts` varAxisVariant value decisions + tracks into `text/tracks.ts` | 270-410 |
| 27 | Text segmentation and reveals: segmentGraphemes/segmentWords/bucketByLine/splitRevealFinishMs + split/reveal/wave/jitter tracks into `text/{segments,reveal}.ts`; line grouping takes measured positions as input | 320-450 |
| 28 | Typewriter and scramble: nextTypeState/scrambledFrame/naturalTypeDelay + state transitions of prepareTypewriter/Scramble/WordCycler/ScrambleCycle + scatter/caret tracks into `text/playback.ts` | 330-450 |
| 29 | Counters and odometers: numbers-shared formatCount/paddedDigits/groupDigits/odometerTokens, `numbers.ts` tweenTimingFor/tweenNumber, number-tokens reconciliation into `numbers/{format,playback}.ts` | 340-450 |
| 30 | Meters: METER_* + `numbers.css` into `motion/meters.ts`; keep the meter kui-progress-ring distinct from the scroll one | 200-320 |
| 31 | Scroll/view tracks: SCROLL/parallaxEndpoint, style-plan timelineProperties range defaults, `scroll.css` into `scroll/{ranges,tracks}.ts` | 290-430 |
| 32 | Scroll progress and pinning: scroll-scheduler progressBetween, tracker progressFrom/resolveDistance, preparePin/prepareProgress/trackTravel math, step-marking decisions into `scroll/progress.ts` | 320-450 |
| 33 | Scrub, spy, snap: prepareTargetScrub/prepareSrcScrub/applyFrame value decisions, section-index offsetTopPixels/highestReachedIndex, snap-autoplay snapOffset into `scroll/{scrub,navigation}.ts` | 300-440 |
| 34 | FLIP: `core/flip.ts` deltaFor/nestedFrame/relativeFrame, layout flipCoordinates/flipVariant numeric decisions + reorder/filter/sort/shuffle/grid/list/masonry descriptors into `layout/flip.ts` | 300-440 |
| 35 | Size and layout: sizeEndpoints/prepareAutoHeight/prepareIndicator arithmetic, departure geometry into `layout/{size,indicator}.ts` | 270-390 |
| 36 | Pointer and magnetic: prepareMagnetic, interaction-shared tiltAngles/parallaxOffset, cursor offsets, cursor-trail distanceSampler into `pointer/` | 330-450 |
| 37 | Hover/press/groups: HOVER_*, CONTINUOUS_BORDER_*, STATE_*, `interaction.css` into `motion/{hover,states}.ts` | 310-440 |
| 38 | Anchored and intent reveals: chooseSide/shiftWithin, masked-label, hover-intent, anchored-preview, search-expand models into `pointer/reveal.ts` | 270-410 |
| 39 | Forms: computeStrength/nextSubmitStage, range/step math, `forms.css` tracks into `forms/`; keep `carousel` step-progress meaning | 320-450 |
| 40 | Navigation and discrete: NAV_CSS_*/NAV_JS_*, header scroll decisions, DISCRETE_* into `motion/{navigation,discrete}.ts` | 340-450 |
| 41 | SVG draw and charts: SVG_PRIMITIVES/SVG_PRESETS draw/fill/chart/logo rows + `svg.css` into `svg/draw.ts` | 270-410 |
| 42 | SVG morph and path text: morph-loop loopShapes/loopColor, text-path offset mapping, icon-parts poses into `svg/{morph,text-path,icons}.ts`; reuse shared path normalisation | 300-440 |
| 43 | View transitions, TRIMMED: move only the descriptors and authored `view-transitions.css` tracks into `transitions/view.ts`. Leave resolveTransitionName/resolveSwapAttribute/resolveSwapValues in web (View Transitions API concepts with no native use) | ~150-250 |
| 44 | Curtains, switcher, pause: curtains destination/pixelGrid + tracks, switcher value/replay decisions, pause-scope descriptor into `transitions/{curtain,switcher,pause}.ts` | 310-450 |
| 45 | Showcase slides and compare: autoplayInterval, warp/video-hero models, compare sweepPercent/startPhase/resolvePositions/boundsOf/nearestDivider into `showcase/{slides,compare}.ts` | 330-450 |
| 46 | Showcase media and controls: lightbox gallery choices, lightbox-flight endpoints, media-source provider rules over parsed URL parts, device-frame/hotspots/scroll-story/slow-mo/YouTube descriptors and models into `showcase/` | 340-450 |
| 47 | Cube and flip scenes: THREE_D_*, cubeVariant selection, six-face layout, flip-parts face state, `three-d.css` into `geometry/three-d/scenes.ts` | 330-450 |
| 48 | Ring placement and facing: RING_PARAMETERS/CAROUSEL_PRESETS/faceAt/createRingView math, deck travelSign/offsetWrapped, `carousel.css` pose formulas into `geometry/three-d/ring.ts` | 350-450 |
| 49 | Ring fitting and spatial variants: fit.ts reachableAngles/solveRingFit, shape-fit projectHelix/Drum/Sphere/fitProjectedBounds, sphere latitude/normal into `geometry/three-d/fit.ts` | 340-450 |
| 50 | Deck geometry and model options: carousel archive/line/glide/sources interpolation and pose math into `carousel/geometry.ts`; `3d/model-3d` resolveModelOptions + angles into `geometry/three-d/model.ts` | 340-450 |
| 51 | Shader descriptors and options: SHADER_PARAMETERS/SHADERS_PRESETS/extractShaderOptions/buildPalette/parseAngleRadians into `shader/options.ts`; browser colour spellings via host callback | 350-450 |
| 52 | Shader uniforms and geometry: maskUniformsOf/resolveDrawBox/computeMousePos + uniform value calculations into `shader/{geometry,uniforms}.ts` | 330-450 |
| 53 | CUT: do not move the GLSL kernels (`advanced/glsl.ts`). They stay as web source; moving them is churn. | - |
| 54 | Advanced scenes and camera: scenes parseWindow/parseTransitionValue/buildStepTransforms + local progress, camera-3d parseDepth/computeLayerTransform/stepMouse into `scene/` | 320-450 |
| 55 | Particles, fluid, audio: stepParticle/spawnParticlesGrid, stepFluidDrop + init, computeFrequencyBands/snapFftSize + envelope into `simulation/` | 310-440 |
| 56 | Composition rules: `channels.ts` claimsOverlap/additiveResolution/findConflicts/deliveryClobbers + host-free combo decisions into `composition/`; preserve web compile order | 260-410 |
| 57 | Catalog and CSS verification: assemble the shared catalog per tier; assert it matches createRegistry/register3D/registerAdvanced independently (names, schemas, defaults, aliases, channels, activations, variants, tracks), full CSS bytes, public export parity, independent tier bundles | 230-340 |

**Skip as churn:** the pre-JS cloak animation, the unreferenced `kui-noise-overlay` block (keep their bytes), registrar shape checks, DOM ownership ledgers, CSS capability probes, the GLSL kernels, the path-sampling dependency.

If any commit cannot reach byte-identical CSS or behaviour parity within about 1.5x its estimate, stop that commit, note it in the PR, and continue with independent ones.

**Tooling notes from commits 1-5 (for the coordinator).**
- The builder ran on the owner's Mac, so it ran no tests locally and used the PR's GitHub CI as the test runner. A cheap local parity check that is not a test: bundle `test/support/compile-fingerprint.ts` with esbuild and compare its digest to `compileFingerprint` in `test/fixtures/shared-core-pins.json`; run `npm run generate:css` and confirm `git diff -- src/css src/showcase` is empty.
- `test/fixtures/shared-core-pins.json` pins the export names of every entry point, a sha256 per stylesheet and the compile fingerprint. Regenerate it only for an intentional change, and say why.
- Pilot pattern for tracks (commit 5): descriptors in `src/shared/motion/`, web rendering in `src/effects/catalog/track-css.ts`, and `scripts/generate-preset-css.mjs` splices generated `@keyframes` blocks into the hand-written stylesheet in place.
