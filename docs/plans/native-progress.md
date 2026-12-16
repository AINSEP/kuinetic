# kuinetic/native — progress (resume file)

Read this first when resuming. The plan is `docs/plans/native.md`; the "Claude review overrides"
at its top and the owner amendments at its bottom win over the plan body.

- Branch: `feat/native`, from `main` @ `6c01115` (`release: 0.5.0`). Draft PR: AINSEP/kuinetic#14.
- Cut: commit 9 (CSS-animation routing; one worklet playhead drives every track), the TS
  language-service plugin in commit 56 (catalog gate stays). Commit 55 consumes app-supplied
  PCM/spectrum only, no mic demo.
- Tests are allowed in the cloud session (owner-approved); never on the owner's Mac.
- Workflow: one plan commit at a time, a fresh Sonnet subagent implements, the coordinator reviews,
  runs `npm run ci` (+ native jest/Metro once it exists), commits, pushes, updates this file and the
  PR body. Independent review of every 8 plan commits.

## Done

| Plan # | Commit | SHA | CI (cloud) |
|---:|---|---|---|
| — | docs(plans): native plan | 61530ed | n/a |
| 1 | feat(native): package subpath, peers and Expo SDK 58 example shell | 310c9ca | cloud `npm run ci` green (8203 tests, 100%, 1549/1549 browser); GH `ci` green |
| 2 | ci(native): jest-expo contract suite and packed Metro export job | bb8beaa | cloud `npm run ci` + `ci:native` green; GH `ci` + `native` green |
| 3a | feat(shared): direct object path for normalizeFx | 58f707f | cloud `npm run ci` green; GH `ci` + `native` green |
| 3b | feat(native): Kui, Kui.Text and Kui.Provider hosts | 80dc37b | cloud `npm run ci` + `ci:native` green; GH `ci` + `native` green |
| 4a | feat(native): resolve and sequence declarations through shared | 0c8308c | cloud `npm run ci` + `ci:native` green (30 jest); GH `native` green |
| 4b | feat(native): channel composition, native capabilities and host wiring | da3eb5a | cloud `npm run ci` + `ci:native` green (46 jest) |
| 5a | feat(native): worklet sampler for compiled declarations | 5026f62 | cloud `npm run ci` + `ci:native` green (56 jest) |
| 5b | feat(native): UI-thread playhead with transport controls | 3bbba29 | cloud `npm run ci` + `ci:native` green (71 jest) |
| 5c | feat(native): useKui controller and motion prop | 5f63d4d | cloud `npm run ci` + `ci:native` green (75 jest) |
| 6 | feat(native): Kui.Pressable, press/focus activation and presence | e4c5df0 | cloud `npm run ci` + `ci:native` green (91 jest) |
| 7a | refactor(shared): move the reduced-motion policy fold into shared | d38ad58 | cloud `npm run ci` + `ci:native` green (91 jest) |
| 7b | feat(native): reduced motion and app lifecycle | 696ea1e | cloud `npm run ci` green (8259, 100%, 1549/1549); `ci:native` green (106 jest, 100%, iOS+Android). ~550 lines (half one test file), slightly over budget |
| 8a | feat(native): convert shared tracks to native style tracks | 0f79302 | cloud `npm run ci` + `ci:native` green (121 jest) |
| 8b | feat(native): paint style tracks from the playhead on every host | 83214f8 | cloud `npm run ci` + `ci:native` green (135 jest) |
| 8c | feat(native): reduced-motion crossfade on native hosts | 7257388 | cloud `npm run ci` green (8259, 100%, 1549/1549); `ci:native` green (136 jest, 100%, iOS+Android) |
| review 1–8 | fix(native): review fixes for press accessibility, waiting hosts, presence and controller swaps | 1138c95 | cloud `npm run ci` + `ci:native` green (139 jest) |
| review 1–8 | fix(native): web-matching reduced-motion disable, cold-start hold, worklet checks | 9427431 | cloud `npm run ci` + `ci:native` green (145 jest) |
| 9 | (cut by the review overrides: no CSS-animation routing) | — | — |
| 10 | feat(native): parent cascade staggers keyed Kui children | (this commit) | cloud `npm run ci` green (8259, 100%, 1549/1549); `ci:native` green (155 jest, 100%, iOS+Android) |
| B01 | Renderer binding, parameter validation and Basics example | ab628b6 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B02 | Screen and nearest-scroll visibility, `Kui.ScrollView` and Visibility example | 0205af3 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B03 | `Kui.FlatList` row viewability, once-fired key retention and Lists example | a0b1c02 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B02-fix | Cancel pending visibility frames and preserve `Kui.Pressable` callback styles | 067f95f | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B04 | Visible cadence, busy-tick handling and automatic playback holds | 62e2e45 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B05 | Tween channels, waypoints, per-group easing, tap toggle and Tween example | cec7754 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B04-fix | Start and replay cadence at positive zero when there is no cascade delay | 7b01ef8 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B06 | Bounded arc-length tables and private SVG geometry dependency | 96e31ce | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B07 | Path travel, fitted SVG guide and Path example | 7370845 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B06-fix | Align arc-length interpolation with cumulative distances and accept omitted empty Worklets closures | eb7227a | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B08-rework | UI-thread pan, bounds, axis locking, wrapping, detents and Gestures example with shared worklet directives | c8dfbe0 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B07-fix | Assert path anchor offsets and the fitted SVG guide matrix in Jest | 2285726 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B08-fix | Build the pan hook configuration without a spread in the workletized object | f24edc9 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B09 | UI-thread gesture release, swipe and long press with typed inputs and Gestures presets | af137d2 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B10 | Keyed `Kui.Carousel`, slide and fade, accessible navigation, swipe and autoplay | 1cdfc5e | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B11 | Measured mixed-width `carousel-loop`, bounded short decks and Carousel presets | 5519435 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| Review 1 | Review 1 fixes | 60001fe | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B15 | Single-surface flips, accessible flip card, fold and book turn | ace4d1f | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B17 | Text splitting, measured line reveals and Text example | ccafb4b | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B20 | Scroll and view timelines, progress indicators and Scroll example | 3c8e444 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B25 | Keyed FLIP, measured cascade columns and Layout example | 6ed1cec | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B27 | Controlled form field visuals and Forms example | 6941c2f | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B31 | SVG stroke drawing, fills, charts, keyed logos and Svg example | e24139b | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B45 | App-supplied PCM and spectrum, scoped audio bands and Audio example | 1bc5afd | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B12 | Keyed `carousel-stack` and flat `carousel-orbit` with pose-based paint, tap and accessibility eligibility | c572bc5 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B18 | Typing, scramble, decode, glitch and word cycling in the Text example | 0a5e060 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B19 | Measured text paint and SVG typography in the Text example | bf755da | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B22 | Locale-aware counters, rolling digit columns, formatted tokens and Numbers example | 7ea1957 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B23 | Scroll pinning, stacking cards, horizontal strips and Scroll presets | b4f96e4 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B26 | Measured accordion, anchored expansion and tab-indicator Layout presets | 6f2e875 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B28 | Form strength, keyed step progress, submit feedback and Forms presets | 89845cd | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B29 | Controlled navigation and discrete presence, scroll-linked headers and Navigation example | 81ddb3a | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B13 | Projected outward ring with high and low presets, measured fit and shared paint and tap ordering | ad526b1 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B24 | Keyed snap, spy and scroll-to, frame and player scrubbing, and Scroll presets | 5641390 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B32 | SVG morphs, icon toggles and path text in the Svg example | 8f5f7a2 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B35 | Native wipes, SVG media filters and Media example | 56db75f | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B37 | Ambient gradients, patterns, accents, glass and Ambient example | 2df7609 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B38 | Press, hover and focus poses, SVG accents and Interaction example | 53d4f51 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B34 | Feedback style tracks, loading indicators, bounded bursts, copy confirmation and refresh | 6366391 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B47 | Bounded SVG particle and fluid simulation and Simulation example | aef97f1 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B21 | Variable font axes, measured marquee, projected extrusion and Text presets | d530b5b | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B30 | Page tracks, scoped curtains, cancellable live swaps and Pages example | 393e7f6 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B33 | Controlled and animated SVG meters, accessible values and Meters example | c97c926 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B14 | Inside ring, helix, drum, sphere and coverflow on the projected Carousel deck | 41507b0 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B16 | Six keyed cube faces, quarter turn and three-axis tumble in Spatial | a349ab6 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B36 | Framed media, paired wipes, slats, measured image flights and prepared boil frames | 7ebc355 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B41 | Native device frames, accessible comparisons, hotspots and Widgets example | 4fbb4e5 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B39 | Measured touch geometry, group and proximity effects, clipped cursor overlays and Interaction grid | 042e045 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B40 | Masked labels, intent, anchored previews and search expansion | 0ec7055 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B42 | Keyed image lightbox, accessible modal controls and measured opening flight | 7284798 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B46 | Keyed scene windows and projected time, scroll, touch and audio camera layers | 7d2b254 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B43 | Native video, backgrounds, keyed video lightbox and hero decks, and SVG warp | 7f79ab1 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B44 | Sticky keyed scroll story, slow motion, nested pause scopes and switcher | f7a8488 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B10–B16 | Review 2 fixes (family A) | d91bddb | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| — | Review 2 fixes (family B) | 0ef1e33 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| Review 2 fixes (family C) | Scroll, layout, form and navigation regressions | a8a8562 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| Review 2 fixes (family D) | SVG handoffs and geometry, meter accessibility, feedback, media and ambient scroll holds | 7833a27 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| Review 2 | Review 2 fixes (family E) | 114118d | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B48 | Native catalog support, observable case index, generated declaration types and Catalog example | 174d208 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| B49 | Native guide, catalog-to-family preset picker, packed route and web isolation gates | e101157 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |
| Final review fixes | Repair scrub, scope, media and replay behavior, enforce preset coverage and expose device fixtures | 92ecfd1 | GitHub CI green (ci, native, visual-pages at 92ecfd1); device verification pending |

## Next

- All 49 batches, review 1, review 2 (families A–E) and the final review fixes are on
  feat/native at 92ecfd1, with GitHub `ci`, `native` and `visual-pages` green.
- Still open: the owner's Opus review, device verification on iOS and Android (items below),
  and the owner's release decisions (merge to main, version, tag, publish).

## How to verify (cloud)

- Web gate: `PLAYWRIGHT_BROWSERS_PATH=<shim> npm run ci` (see below).
- Native: `npm run ci:native` = `test:native` (jest-expo, 100% gate on `src/native/**`) +
  `verify:native` (npm pack → isolated copy of examples/native → npm install → tsc → `expo export`
  ios + android, checks source maps for the native entry, private path vendor and required routes,
  rejects web/shader modules, and checks ordinary web resolution in a separate install).
- GitHub: jobs `ci` (web) and `native`. Check with
  `gh api repos/AINSEP/kuinetic/commits/<sha>/check-runs`.

## Environment notes (cloud)

- Playwright-core 1.61.1 wants chromium build 1228; the container has 1243 in /opt/pw-browsers
  and the 1228 download is blocked. Run CI with `PLAYWRIGHT_BROWSERS_PATH` pointing at a dir that
  symlinks `chromium-1228` / `chromium_headless_shell-1228` to the 1243 builds.
- SDK 58 tuple (from expo@58.1.1 bundledNativeModules.json): react 19.3.0, RN 0.88.1,
  Reanimated 4.7.1, Worklets 0.13.0, RNGH ~3.3.0, SVG 15.16.0. Optional peer ranges are tight
  (`~4.7.1`, `~0.13.0`, `~3.3.0`, RN `>=0.86 <0.89`) because a caret Reanimated range let npm pick
  4.8.0, which needs Worklets 0.14 (ERESOLVE). Confirm the RNGH pin against a real build.

## Device verification pending

- Final review, lightbox: On iOS and Android Fabric, use a cached 200×100 source,
  an 84×64 opener and `lightbox flight:true 200ms linear`. Delay delivery of the modal
  stage layout or window measurement by 300ms. Record the opening in slow motion. No
  destination image may flash during the wait. The first painted box must be the thumbnail
  and the next 200ms must carry it to the viewer. Repeat with a paused controller, seek to
  50% before releasing the delayed layout, and confirm the first painted frame is the
  midpoint, then seek back to the thumbnail.
- Final review, bursts: On both Fabric platforms, put a 100×80 ripple Pressable in a
  2×-scaled ancestor. Offset a hit-testable label 40 points right. Tap 12 points into
  the label and 24 points down from the host top. The circle must start at host-local
  (52, 24), which is the touch itself. Repeat unscaled and with focus/accessibility
  activation (the latter must use the host center). Confirm release still delivers
  the app's ordinary press and the observer does not capture a parent scroll.
- Final review, marquee: In the installed Expo example, choose `marquee` from Catalog.
  On both platforms wait for “Native line includes the suffix,” then press “Seek marquee
  to 50%.” Capture the 80-point clip. Assert the painted clip shows `SUFFIX!!` in full
  and no ellipsis. The example supplies no rail width, and the measurement must come
  from the native text line. A truncated 80-point rail must fail this check.
- Final review, switcher: Put an uncontrolled TextInput in a local animated stage
  and then in a stage with an attached controller. Type text, focus the field and
  reselect the same stage. Motion should replay without losing the text or remounting
  the input. Use a keyboard/accessibility stage control to verify focus is not reset
  by the replay itself.


- B49: On physical iOS and Android devices, build the installed-tarball example with the SDK 58
  tuple. Verify that Catalog search results open the right family, unsupported rows have no launch
  action, and returning to the index and switching families teardown the prior demo. Run the
  [example device checklist](../../examples/native/README.md#device-checklist) and the existing
  per-family checks below. Metro exports do not verify native compilation, RNGH compatibility
  or device behavior.

- B48: Confirm the Catalog example and its typed scene paint on iOS and Android. Full and adapted
  statuses describe software fixtures only. The per-family device checks below still apply.

- Review 2 A (B13/B14/B16): On Android Fabric, seek a 120-point cube with pressable
  front/left faces and a linear 90° turn to 45° on the baseline. Inspect the shared
  vertical edge and tap 2 points to its right at centre height. On the fixed build,
  seek to 44°, 45°, and 46°. The flat fallback must show only front, left, left
  respectively. Repeat the tap at every angle and check only that face responds.
  On iOS at 45°, verify that both projected faces share the centre edge without a gap,
  and taps immediately either side reach the corresponding face.
  On Android, check outward/inside rings and helix, drum, sphere and coverflow fall back to a
  flat fade with just the selected card receiving taps. Verify vertical swipe still advances the drum.
- Review 2 A (B13): On iOS Fabric, mount a 300-point-wide `carousel-3d 400ms ease:linear
  tilt:0deg radius:30px perspective:1000px controls:auto` with four 80×60 pressables A–D.
  Press Next from A, pause, and seek to .49 and .51. Tap the same point each time, at the
  centre of the projected stage (x=150 points, y=half the stage height). Assert the tap
  log is A then B. Repeat near the radial silhouette (88° and 89°) and check the mirrored
  plane neither paints nor receives input at 89°.
- Review 2 A (B15): On iOS and Android Fabric with VoiceOver/TalkBack, run a linear
  flip with labelled front and back controls while JS is stalled for 500 ms across the
  89°–91° crossover. Confirm the hidden control stops accepting focus or taps at the
  paint crossover and the back becomes eligible. Reverse across the crossover and repeat.
- Review 2 B17/B19 (iOS and Android Fabric): load a narrow two-line `split-lines 10ms stagger:200ms`
  before the first text-layout event. Verify the second line starts at 200ms and completion fires
  once at 210ms after layout. With manual redaction still untriggered, record mount and a wide/narrow
  rotation frame by frame. Verify no uncovered glyphs and a single VoiceOver/TalkBack label.
- Review 2 B21 (iOS and Android Fabric): place a 160pt single-line marquee in an 80pt viewport.
  Verify the full suffix passes through at half a repeat, the seam shows no ellipsis or gap,
  and the same behavior holds after rotating or changing type size. Remove a live font-axis
  declaration and verify the authored axis value returns on the next commit.
- Review 2 B18 (iOS and Android Fabric): scroll several automatic `typewriter-loop` labels
  out of and back into a `Kui.ScrollView`. Verify no offscreen JS label deliveries and a
  resumed phase without a burst of updates.
- Review 2 C / B24: On iOS Fabric in RTL, use 800-point content and a 300-point viewport.
  Center a 100-point section at logical offset 100. Fling to physical 400 and confirm it
  selects the same section as an explicit jump reporting logical 100. Repeat on Android to
  confirm its logical snap offsets still settle correctly.
- Review 2 C / B25: On iOS and Android Fabric, capture the first presented frame when a keyed
  cell moves from x=10 to x=110 with JS onLayout delivery delayed by several display frames.
  It should present x=10 with inverse x=−100, hold during the delay, then move continuously
  to x=110. Repeat mid-animation and on a scaled grid/list resize.
- Review 2 C / B20: On iOS Fabric with a 44-point automatic top inset, confirm a dev warning
  explains the unsupported mode. Switch to `contentInsetAdjustmentBehavior="never"` and
  authored `contentInset={{ top: 44 }}`. Confirm the timeline advances from zero as
  `contentOffset.y` moves from −44 to 0.
- Review 2 family D, on iOS and Android Fabric: tap an offset label 40 pt inside a button at
  label-local (12, 24) and confirm the burst starts at host-local (52, 24) and stays anchored on release.
  Halfway through a 900 ms Ken Burns, left wipe and blur, confirm the crop, 50% clip and blur repaint
  together. Retarget a live linear flight from x=100 to x=300 near 55% (start x=0) and check frame-by-frame
  that its first replacement pose is x=55, with no 20 pt jump. Fail the first boil decode and confirm
  frames two and three still paint, with the last usable drawing held over failed slots.
  Check text-path and morph handoffs in both directions and compare VoiceOver/TalkBack with a paused,
  then reversed ring. Scroll the Ambient starfield off and back onscreen without resizing
  and confirm it holds and resumes without a catch-up jump.
- Review 2 E (B38–B40): On iOS and Android, scroll Interaction by 100 points without relayout.
  Touch inside Trail at its new location and open the preview near a viewport edge. Check that Trail
  follows the current finger and the preview stays in bounds. On Android API 29+, move the invert
  cursor over a blue card and confirm the white-bordered dark dot stays legible and passes hits
  through. With a mouse, leave a beam after five minutes and confirm idle frame work stops after a
  finite sibling’s exit. On Android, press Back with a nonempty search and confirm it collapses
  without clearing the query.
- Review 2 E (B41–B42): On Android, drag in a 200-point compare from x=97 to activation at x=103
  with dividers at 48% and 52%, then drag left. Only the first divider should move.
  On iOS and Android, open a measured flight while its controller is paused. Verify the thumbnail
  pose holds through modal layout, then seek to the midpoint and check the clip and image move together.
- Review 2 E (B45–B47): Verify a failed Expo sample subscription logs once and leaves zero bands.
  In a horizontal Kui scroller, check scene and camera poses at entry, midpoint and exit. With the
  fluid trail active, background and unmount the screen and verify frame work remains off.
- B44: On iOS and Android, verify sticky media boundaries, active surface focus and resume timing after nested holds or foregrounding.

- B43: Verify real iOS and Android video builds, surface stacking, playback/seek/mute, background audio and teardown.
- B46: On iOS and Android, verify projected paint and sibling hit order, touch response,
  audio-to-camera latency and frame headroom in Scenes.

- B42: Verify modal focus and focus return, swipe versus pinch and scroll, hardware Back,
  and opening-flight clipping on iOS and Android.

- B40: On iOS and Android, verify keyboard insets and actual input focus during resize,
  second-tap and Back dismissal, and VoiceOver/TalkBack label and preview order.

- B47: On iOS and Android, verify sustainable SVG node budgets, repaint during touch, battery and thermal cost, and touch latency.
- B34: On iOS and Android, verify press coordinates and clipping, native pull-to-refresh gestures, app clipboard behavior and particle throughput.
- B39: On iOS and Android, check mouse and stylus delivery, difference blending and its solid-dot
  fallback, hit pass-through during a press or scroll, and sampling latency while dragging.
  The native spotlight uses radial paint. Trail content comes from `parts.trail` and parallax
  layers use `parts["layer:<depth>"]`. Proximity glow adapts edge lighting to a distance-faded ring.

- B38: On iOS and Android, check focus and hover ordering, mouse and stylus hover,
  press cancellation, platform shadow differences and animated SVG beam repaint.
- B37: On iOS and Android, check gradient cost, SVG quality during resize, blur stacking and platform appearance.
- B41: On iOS and Android, verify divider drag versus parent scroll, media clipping after resize,
  and divider and hotspot focus with VoiceOver and TalkBack.

- B35: Verify SVG filter repaint, prepared versus live image rendering, and Android mask and overflow behavior on devices.
- B32: Verify animated SVG `d` and text-path repaint, text baselines, icon accessibility announcements, and per-frame morph cost on iOS and Android.
- B24: On iOS and Android, verify keyed snap settling, deceleration, nested scroller ownership,
  and seek behavior with a real player.
- B14: On iOS and Android, check near-plane clipping, inside-facing hit targets, and spatial deck fit and drag reach across screen sizes.
- B16: On iOS and Android, check seams, sibling depth and perspective, and hit testing while tumbling.
- B13: On iOS and Android, verify perspective, edge-on flicker and overlapping hit order. Check Android z order and clipping during rotation.
- B21: In Text on iOS and Android, verify Fabric applies axes on an app-supplied variable font,
  check marquee seam continuity and clipping during resize and scrolling, and inspect extrusion
  glyph quality and VoiceOver/TalkBack output.
- B36: On iOS and Android, verify decode timing and failure, slat seams, animated crops, hardware surfaces and mid-flight resize.

- B12: On iOS and Android, verify sibling z order, viewport clipping, overlapping hit targets and VoiceOver/TalkBack traversal.
- B11: On iOS and Android, check for seam flashes, viewport clipping and resize during a drag.
- B15: On iOS and Android, verify face culling, front/back text orientation, and focus and touch
  handoff with VoiceOver and TalkBack. Check the book and fold hinges and watch for reversal flicker.
- B18: On iOS and Android, check JS-to-text update cost, visible shaping during playback, and
  VoiceOver/TalkBack announcements during word cycling and text replacement.
- B19: In Text on iOS and Android, verify SVG glyph metrics and baseline, contrast, clipping after
  wrapping or resizing, Dynamic Type changes, and a single VoiceOver/TalkBack reading.
- B22: In Numbers on iOS and Android, verify Hermes locale formatting, digit widths and alignment,
  rollover readability, and VoiceOver/TalkBack announcement cadence.

- B17: In Text on iOS and Android, verify shaping and ligatures, bidirectional order and wrapping,
  clipping and line metrics, Dynamic Type changes, and a single complete VoiceOver/TalkBack label.
- B23: On iOS and Android, verify sticky release and scroll jumps, nested native scroll ownership,
  and overlapping card draw order on Android. Check horizontal strip alignment during resize.
- B29: On iOS and Android, verify focus handoff at panel edges, keyboard layout with an open
  panel, and platform clipping during drawer, dropdown and sticky header travel.
- B30: In Pages on iOS and Android, verify live overlay placement, route focus after a swap,
  and orientation changes before and after the commit point.

- B20: On iOS and Android, verify native insets, horizontal RTL offsets, scroll and layout event
  order, overscroll, nested scroll sources and UI-thread response in the Scroll example.
- B26: On iOS and Android, verify nested accordion content and font scaling, measured anchor
  alignment across resizes, and focus when opening and closing the expansion overlay.

- B25: On iOS and Android, verify Fabric measurement order, interruption continuity, keyed
  mount/unmount and stagger timing after responsive grid changes.
- B28: On iOS and Android, verify busy-state announcements with VoiceOver and TalkBack
  and focus retention after successful and rejected asynchronous submissions.

- B27: On iOS and Android, verify keyboard focus and blur with an empty and a filled TextInput,
  switch semantics, and single checked-state announcements and range adjustment with TalkBack and VoiceOver.

- B31: On iOS and Android, verify animated dash, stroke color and fill repaint, logo transform origins, chart baselines and SVG clipping.
- B33: In Meters on iOS and Android, verify SVG edge quality, palette contrast, paint cadence and VoiceOver/TalkBack announcements.
- B45: On iOS and Android, verify Expo playback sample delivery and cadence, audio route changes,
  interruption and resume, and end-to-end latency in the Audio example.

- Review 1: On iOS and Android, scroll with a Reanimated handler and confirm the app's scroll
  and drag callbacks fire alongside visibility updates. Scroll a horizontal list below the fold
  into and out of view and check row activation and cadence.
- Review 1: While editing an uncontrolled TextInput, add and remove `on:enter` and a gesture
  declaration and check focus and draft retention. Verify a disabled Pressable suppresses holds,
  including when disabled during a hold, and check bounded drag pickup and transform ordering.

- B10 covers swipe response, offscreen autoplay holds, active-slide focus with VoiceOver and
  TalkBack, and RTL slide and swipe direction on iOS and Android.
- B09: On iOS and Android, verify swipe and throw velocity units, hold and scroll cancellation,
  smooth UI-thread settling and re-grab, and accessibility activation on the Long press preset.
- B07-fix: On iOS and Android, verify that a 90° path rotation keeps the mover centered with the default pivot, and that the translated SVG guide stays aligned after resize.
- B08-rework: On iOS and Android, verify UI-thread pan with RNGH/Fabric gesture attachment,
  translated hit targets and hit slop. In Gestures, check horizontal drag versus vertical scroll,
  native scroll cancellation, pickup after a canceled drag, and bounds updates during parent resize.
- B08-fix: On iOS and Android, confirm the pan callbacks run on the UI thread in the Gestures example.
- B06-fix: In the Path example on iOS and Android, seek and reverse a closed route to verify
  UI-thread position and tangent through the return leg.
- B07: Verify SVG guide alignment after layout and resize, anchor pivots, and path transform
  ordering with ordinary transforms on iOS and Android.
- B06: In B07, verify UI-thread path painting and SVG guide alignment on iOS and Android.

- B05: Verify projected depth and native transform ordering on iOS and Android. Verify SVG filter
  ordering with the SVG delivery in B35.

- B04-fix: In the Visibility example on iOS and Android, verify that the offscreen cadence preset
  replays from its initial pose on the first eligible tick after returning onscreen.
- B04: Verify timer throttling, inactive transitions and motion resuming after a long hold on iOS and Android.
- B02-fix: On iOS and Android, switch away from the Visibility screen during scroll and verify
  that callback styles respond to presses while visibility measures the Pressable itself.
- B03 covers actual row recycling on iOS and Android, native item visibility thresholds, and
  viewability timing during fast scroll.
- B02 covers Fabric window coordinates for stable boxes and scroll viewports on iOS and Android,
  rotation, clipping in nested scrollers and measurement lag during scrolling.
- B01: Native host binding, ref forwarding and Fabric wrapper behavior on iOS and Android.

- Commit 10: Fabric child ordering and stagger timing under real UI-thread frames; `shorten`
  compression of the stagger lead-in.

- Commit 8: Fabric transform composition order, `transformOrigin`, percent `translate`, RTL on a
  real I18nManager, the Animated style update path on the UI thread (jest runs the JS mapper).

- Commit 7: real OS reduce-motion toggling (iOS + Android), background/foreground frame-loop
  resume and iOS `inactive`, `focused` driven by react-navigation `useIsFocused()`, a possible
  brief flash before the async initial reduce-motion read resolves.

- Commit 6: real RN Pressable press/release/cancel sequencing; VoiceOver/TalkBack `activate`
  delivery (possible double fire with onPress on iOS); TV/keyboard focus/blur;
  `createAnimatedComponent(Pressable)` on both platforms; JS-thread reads of playhead shared values
  in presence/instanceControl.

- Commit 5: the real UI-thread frame loop (useFrameCallback timing, scheduleOnUI/scheduleOnRN
  hops), worklet capture of the plain-data plan, the `'worklet'` directive on shared
  `sampleElapsed`/`playbackSpanMs` under the Babel plugin, frame-callback stop/start on
  pause/finish/unmount. Jest stubs useFrameCallback and calls the frame directly.

- Commit 1: example shell only exported via Metro; not run on a simulator or device.
- Commit 2: RNGH ~3.3.0 pin against a real native build; a real pan gesture on iOS and Android
  (jest only runs RNGH's mocked gesture controller).

## Open issues / decisions for the owner

- Left from the review of 1–8 (not fixed, by choice or pending a decision):
  - Easing drift: CSS `linear(...)` and `steps(n, jump-none|jump-both)` fall back to ease-out with
    a warning on native; `shorten` compresses delays into the 1ms run (web: delay 0, 1ms
    duration); native's loop rule also counts a preset's own `infinite` (stricter than web);
    an additive step not yet started is skipped (web fill-both would add its from-value).
  - The `react` peer range still allows ^18 (shared with web); RN 0.86+ needs React 19.
  - test/native/gesture.test.tsx is RNGH-mocked; a real gesture is device-pending.
  - iOS `inactive` pauses motion (Control Center, permission alerts). `Kui.Provider` `focused`
    is app-wide; `useKui` called above the Provider does not see it.
  - `normalizeFx` throws during render for an unwritable object step (same as web `fxToSource`).
  - Under `disable`, a run paused when the OS flips to reduced motion settles on the next play().

- Commit 8 renderer: `Kui.Pressable` with a `style` *function* cannot be animated (Reanimated
  tracks object/array styles only) — sent directly to React Native's Pressable with a dev warning
  when an effect needs to paint styles. Easing is applied once per
  step, so multi-stop loop tracks are approximate (CSS eases per keyframe interval). Percent
  translates use RN `'25%'` (host size). Flips, two-value `scale`, `calc()/var()` literals and
  properties beyond opacity/translate/scale/rotate are reported unsupported for now.
  `slide-inline-start/end` flip under RTL. Crossfade uses linear progress from 0 (web: ease-out
  from `--kui-from-opacity`).

- Reduced motion on native: the OS subscription is global (hosts outside a Provider still honour
  it); `disable` settles to the final state, `shorten` compresses the run to ~1ms and `crossfade`
  to 200ms (native constants mirroring base.css; shared has policy names but no durations).
  App `inactive` pauses too. `Kui.Provider` takes `focused` (e.g. from useIsFocused).

- Native-only `on:` aliases (src/native/activation.ts): `press` = finger down (pointerdown),
  `release` = finger up (pointerup; also cancel), `tap` = completed press (click). Web does not
  know these names, so `on:press` would warn on web. Shared names (`click`, `focus`, `hover`...)
  work on both.
- `present={false}` exits by reversing the playhead (exit-phase / `-out` steps are not singled out
  yet; revisit with styles in commit 8). Activation (`on:`) also drives `motion`-controlled hosts.

- `useKui` starts idle at 0 and needs `play()`; hosts without `motion` autoplay on mount (until
  activation lands in commit 6/11). With `motion` set, the controller owns the declaration and
  `fx`/`data-kui` on that host are ignored with a dev warning. Completion is an `onComplete`
  listener (a playhead can finish many times), not a promise.
- Native parses `steps(n[, start|end])`, `step-start`, `step-end` itself (shared has no evaluator);
  `linear(...)`, `jump-none`, `jump-both`, `bounce` fall back through shared's warning.

- Native composition (B01) uses renderer outputs as channel claims and shared `startsAfter` for
  timed handoffs, including scoped stagger. Unsupported steps still supply authored timing for
  sequencing. CSS delivery conflicts stay on web. Tween variant channels arrive in B05.

- Native diagnostics use a tiny native `Reporter { warn }` (src/native/diagnostics.ts) with the
  web reporter's shape, since `src/core` is off-limits to native. Unknown-effect check uses the
  shared tier catalogs (all 286 typed `EffectName`s are known); custom registrations would warn
  until a native registry exists. `Kui.Provider`'s reporter replaces, not chains, a parent's.

- vitest coverage excludes `src/native/**` (RN cannot run under vitest); native coverage moves to
  the native jest job with its own 100% threshold (from commit 2). Root devDeps now include expo, jest, jest-expo for that job.
- Native emit lands at `dist/native/native/index.js` (tsc keeps rootDir at `src` so the shared
  files sit beside it).

- Web `<Kui>` (src/react/kui.tsx) lets `fx` win over `data-kui`; native follows the owner rule
  (`data-kui` wins, dev warning). Web left unchanged on purpose.
- The Claude GitHub App is not installed on AINSEP/kuinetic, so PR events do not reach the
  coordinator session; CI is checked by polling.
