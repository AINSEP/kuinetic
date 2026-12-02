# kUInetic — task list

Add anything you want here. Format is just checkboxes; an agent picks up whatever is unchecked.

**Ground rule for this repo:** if a demo page hand-writes an animation, that is a bug — the
library should own it. Never call something "not the library's job" without grepping
`src/effects` for an equivalent first. CSS-first: new JS primitives need sign-off.

---

## Owner reminders — 2026-11-18

- [x] scroll.html "Progress & steps": swapped the two wipe pictures for dark-premium/dark-03 (Arko Bureau) and dark-04 (orange asterisk studio), 2026-11-18.
- [ ] Demo pages: no multi-sentence "how it works" prose under demos — owner removed a batch from scroll.html on 2026-11-18 ("useless text"). Heading + contract line + Show code is enough.

## Tween gaps vs GSAP / Motion — owner's ask, 2026-11-28 ("put those on the to-dos, do it later")

Library work: Codex plans, Claude does the anti-overbuild check, Codex builds; tests written, never run.

- [x] **Nested tweens no longer leak axes.** `e9c8a8a` resets tween variables locally, including `--kui-tween-x`.
- [x] **More than 5 waypoints.** `e9c8a8a` raises the cap to 8 stops.
- [x] **Pause between tween repeats.** `e9c8a8a` adds `repeat-delay:` for time-driven CSS keyframes. JS effects are out of scope.
- [ ] **Relative values** (GSAP `x:"+=100"`). Not found in `src/`.
- [ ] **Animate any property.** Tween allows 18 properties (`properties.ts`); GSAP/Motion animate width/height, CSS variables, SVG attributes. Biggest gap.
- [x] **Angles accept `var()` and `calc()`.** `e9c8a8a` includes angles in numeric CSS-function validation.
- [x] **Selector stagger ranks across parents.** `e9c8a8a` ranks a flat selector match list across parents. Explicit grids still group by parent.
- [ ] **Wild choreographed motion paths, GSAP-showcase style.** Owner: "I feel like we don't have motion paths where we can do wildly complex animations… on GSAP I see it's probably a cascade of animations." Many elements on paths, staggered and layered. Mechanism, not the look.

## Page scripts the library should own — owner's ask, 2026-11-30 ("we're going to do that")

From the 2026-11-29 tag audit (`harness-tmp/.../8e804518-…/scratchpad/tag-audit/report.md`), never built in 0.4.0/0.4.1.
Each one deletes hand-written page script. Library work: Codex plans, Claude does the anti-overbuild check, Codex builds; tests written, never run locally.

- [x] **Switcher button: swap a stage's `data-kui` and replay it.** Hand-rolled on 4 pages (reveals R2, scroll S4, interactive N3, carousels C7): about 45 buttons and about 250 page-script lines, each also rewriting a printed tag and toggling `is-active`. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [x] **Library-owned pause button.** 5 pages hand-roll `wirePause()` (reveals R3, text X4, ambient A8, interactive N6, carousels). `pause-scope` exists but does not reach JS loops (typewriter, SVG SMIL) and does not own the button's label or `aria-pressed`. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [x] **FLIP layout effects miss class changes.** `interactive.html` re-appends every child (`touchMutation`) after a class toggle so `grid-to-list` / `expand-to-modal` notice. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [x] **`scroll()` timelines get trapped by a scrolling parent.** `text.html` forces `animation-timeline: scroll(root) !important` on `marquee-scroll-linked`. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [x] **Videos that play only while on screen.** `scroll.html`: 12 `<video data-autoplay-in-view>` plus a 22-line observer. Related: carousels play only the active slide's video (C8, ~22 lines). **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [x] **`flip-card` owns its control.** `scroll.html` ~50 lines: the `.kui-flip-control` button, `aria-pressed`, the "other side" label, and tearing down a YouTube iframe on the hidden face. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [x] **Form-check animations (`on:invalid` / `on:valid`).** `interactive.html` ~70 lines: on submit, shake invalid fields, mark them, focus the first; clear marks on input. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [ ] **Auto Show-code captions.** All 9 audited pages hand-copy each tag's `data-kui` text into a caption with a matching id and `data-show-code-target` (~300 copies). `show-code.js` already holds the clean source, so it could print the caption itself.
- [ ] **Icon click-toggles.** The same ~20-line `aria-pressed` / `aria-expanded` / label-swap script is copied in `icons-transitions.html`, `ambient-feedback.html` and `nav.js`.

Also from the 2026-11-29 audits, found missing by kuinetic-22's request audit (2026-11-30). Reports copied to `ADS-memory/.local-artifacts/2026-11-29-audits/` (`tag-audit.md`, `readability.md`, `request-audit.md`, `stress-lab.md`):

- [ ] **One spelling per page for delay and easing.** Promised 2026-11-29, never done. `tween.html:265-266` writes bare `1800ms linear`; `reveals.html` mixes `delay:` and bare; data-hover 4 sites, ambient/icons/interactive/scroll/text 1-2 each.
- [ ] **Docs for thin keys.** `dot-class:`, `images:`, `spacing:`, `grow:`, `fold:`, `timer:`, `yaw:`, `drag-axis:`, `smooth:`, `erase:`, `snap:` each have one passing mention in `docs/catalog.md` + `docs/getting-started.md`.
- [ ] **`tween.html` burst tilt back into the tag.** `.burst .card { rotate: var(--tilt) }` (~L133-141) can move into `data-kui` now that angles take `var()` (`e9c8a8a`).
- [ ] **Structure CSS the library should own** (tag-audit #11). Tween `origin:`, perspective for `z`, `.pic-frame` clip and parallax slack, backstage-ring rotate fix, book-page-turn spine, pin full-bleed, cube faces from images, path guide overlay, icon-morph `tabindex`/`role`/label.
- [ ] **Smaller audit leftovers** (tag-audit #12). Skeleton swap, pixel-curtain scene visibility CSS, flip-filter/sort/shuffle owning their reorder, tap-to-hold touch fallback.
- [ ] **Replay workaround on 3 pages.** `reset` + `getComputedStyle` + `process` to replay a finished one-shot; ambient-feedback's 11 click handlers and interactive `#replay` can use `via:` now that it replays.
- [ ] **Quick-fix leftovers.** `scroll.html` showcase-beat ×4 + `li` ×6 → one `target:` tag each (first try changed the scrub, reverted); data-hover hero stats → parent `cascade:`.
- [ ] **Tag readability proposals** (readability B7, B9, B11-B14). Drop `transition:` when the effect name implies it; `target:` skip marker instead of long `:not()` selectors; quote `words:` lists consistently; `duration:` vs positional time; name the magic `cubic-bezier` in tween; `data-kui-step="0"` should be implicit. (`define:` was declined by the owner.)

## Found by the 2026-11-30 chat audit (chats Nov 6 – Nov 28)

Reports: `ADS-memory/.local-artifacts/2026-11-30-chat-audit/` (the Nov 18 table was not saved; its findings are below). Each item was asked for or promised and never done or recorded.

To build or fix:
- [x] **More carousel styles: coverflow, fanned card deck, expanding panels.** Owner, 2026-11-28: "I do want to do the other carousel styles." Claude said Codex plans them first; never started. This reverses the 2026-08-28 "not doing coverflow" entry. Claude's cube-carousel question was never answered. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [x] **`llms.txt` and `llms-full.txt` on kuinetic.com.** Proposed 2026-11-08, never refused; the URL still 404s. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [x] **`origin:right-angle`** (SVG corner pivot). Codex skipped it on 2026-11-06; the owner never dropped it. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [ ] **Put the hidden "Style?" notes back on `carousels.html`.** Owner, 2026-11-18: "save the animation style name in the page, but hidden." `d1f0077` deleted all 36 with the explainer prose. Showcase and index still have theirs.
- [ ] **`carousel-warp` and `pause-scope` onto a Basic and an Advanced page.** Promised 2026-11-17 and 2026-11-28. `carousel-warp` is only on `showcase.html`.
- [ ] **Re-check 5 older `cascade:` grids on `data-hover.html` that reported "failed".** Noted 2026-11-07; later cascade rewrites may have fixed them.
- [ ] **Dark mode and real-touch checks** on Reveals, Ambient, Scroll and Data & Hover. Skipped 2026-11-07.
- [ ] **Never-reviewed sections:** "E — SVG & icons" on `ambient-feedback.html` and about 1,000 lines of `interactive.html`.
- [ ] **Picture repeats.** Showcase wall and the landing Showcase tile both use `astronaut/editorial-13`–`17`; Astra hero uses `editorial-06` twice; `interactive.html` flip demos repeat pictures 4-6 times; Reveals portraits reused on motif-editorial (18), motif-kinetic (4), motif-swiss (3), three-d (1). Unused astronaut pictures exist. New per-page pictures were also asked for.
- [x] **Lightbox opening styles (wipe, pop).** Needs library work. **Built 2026-11-30 on `feat/page-scripts-to-library`.**
- [ ] **Demo tiles for the new features:** `shape:coverflow`, `shape:fan`, `shape:panels` (Carousels), `open:wipe`/`open:pop` (Interactive → Media), `origin:right-angle` (Icons & Transitions → SVG). Claude builds these; check at desktop and 390px. Touch paths (flip-card `hover:none`, panels tap) still need a real phone.
- [x] **Overbuild review of `src/core/play.ts` and `pause-scope`.** Done 2026-11-30 by Codex: 4 tiny behaviour-preserving tidy-ups found, none worth a change (`ADS-memory/.local-artifacts/2026-11-30-chat-audit/` has the plan copy).
- [ ] **Show the owner how `flip-filter` items pop in** after its fix (promised 2026-11-08).
- [ ] **Artist credits before going public** on `clip-book`, `cartoon-14`, `terrace` (listed in `demo/assets/cartoon/SOURCES.md:22,24`).
- [ ] **`demo/cartoon.html` is untracked but `demo/nav.js:86-89` links to it.** Commit it, or drop the link.

For the owner to try by hand:
- [ ] A 1200ms hold on Android; the no-fade card vanishing at +260px; `pop press:` with a real held mouse button; the flip-card "Flip card" button on a real phone (Astra frames).

Owner to decide:
- [ ] Port motion-lab's ~6 unique pieces onto real pages (drop-open fan menu, circle/corner fade-open, curtain wipes, drag with throw, scramble text, springy cursor)? The page was deleted 2026-11-28 without an answer.
- [ ] `wipe-*` with `threshold:` above 0 may never start (`src/core/activation.ts:471`): bug, or documented behaviour?
- [ ] `carousel-loop`: a slide added while the row is still stays off-screen with a gap. Accept, or fix?
- [ ] Remove the 40px default margin on demo cards? Asked 2026-11-07, never answered.

## Older open items

### Library bugs

- [ ] (check) Reproduce Broadcast's `wipe-circle` and `curtain-reveal` enter failures in the theme.
- [ ] (check) Reproduce Broadcast's `carousel-3d` click targeting and lazy-image issues.
- [ ] (check) Identify which fine-pointer effects still lose motion on touch and review the owner’s phone-motion requirement (`src/effects/catalog/interaction-shared.ts:89`).
- [ ] (check) See whether `reset()` then `process()` leaves a finished manual effect on its last frame. Compare with the explicit replay path in `src/core/animator.ts:585`.
- [ ] (check) Look for a visible sliver in `masked-label-swap-x` with unequal labels. The text demo uses `distance:120%` (`demo/text.html:455`).
- [ ] (check) Verify the `carousel-3d-inside` center offset and clipping on the first frame when leaving `carousel-loop`.
- [ ] (check) Review default easing on scroll-linked parallax, depth, image-frame, fade, desaturate, skew, and progress effects.
- [ ] (check) Verify `scroll-story` overlap and dark background on phones (`src/showcase/showcase.css:630`).
- [ ] (check) Recheck `focus-ring-grow` on blur and in a comma chain. The current demo uses `on:focus/blur` (`demo/interactive.html:1189`).
- [ ] Let `label-float` compose with `input-underline-grow`. They animate different siblings but claim the same channels (`src/effects/forms/primitives.ts:70`).
- [ ] Preserve the picture’s aspect ratio in image flight. The flyer uses `objectFit: 'fill'` (`src/core/image-flight.ts:77`).
- [ ] (check) See whether Escape from `lightbox` keeps a `group-expand` card wide after focus returns.
- [ ] Fix host-content masking for `gradient-rotate-border` and `gradient-border`. Decide whether host-masking effects need a declared contract (`src/css/ambient.css:121`, `src/core/compile.ts:834`).
- [ ] Make composition refusals visible to authors. The default reporter is silent (`src/core/animator.ts:1809`).
- [ ] Let viewport gates disable a pin’s sticky hold while keeping its progress active. Scroll still uses a CSS override (`demo/scroll.html:123`, `src/effects/scroll-mechanics/primitives.ts:128`).
- [ ] Fix or document single-element `cube-rotate` and `book-page-turn` end states. Both demos still use single images (`demo/three-d.html:148`), and the keyframes end turned away (`src/css/three-d.css:45` and `src/css/three-d.css:89`).
- [ ] Finish auditing CSS animations for bad labels and effects that fail to play.

### Library features

- [ ] Build a responsive 3D carousel that bends images along a curve during timed and scroll playback. See the owner’s [curve reference](https://www.pinterest.com/pin/1107181889668067699/) and [second pin](https://www.pinterest.com/pin/1010917447609301375/).
- [ ] Add vertical spin for `carousel-3d shape:helix` and improve its phone fit. Preserve upright cards and front/back behavior. The ring-only axis gate is at `src/effects/carousel/index.ts:433`.
- [ ] The owner sets priority for Broadcast work. Add a latch for scroll-linked effects and support a start offset or external progress for scroll-driven `carousel-3d` (`src/effects/carousel/sources.ts:80`).
- [ ] Broadcast asks for a touch fallback for hover, a root margin for enter triggers, and a hover replay for finished entrances.
- [ ] Broadcast asks for pixel-per-second `marquee` speed, stagger only members entering together, and support declarative pseudo-element animation.
- [ ] Broadcast asks for a TV-static page transition and a header trigger keyed to another element leaving the viewport.
- [ ] Add pause control to `video-hero` and `video-backdrop`. Both use the background-media setup in `src/effects/catalog/media.ts:484`.
- [ ] Document one shared named-parts format for composites. The 3D catalog already has a shape-specific contract (`docs/catalog.md:1145`).
- [ ] Add same-channel, same-phase combo presets where needed. Two are registered in `src/effects/catalog/core.ts:444`.
- [ ] Get owner approval for a hard viewport bound for `draggable`. `limits:` still allows elastic overflow (`src/effects/gestures/drag-options.ts:83`), so Show code clamps its own drag (`demo/show-code.js:899`).

### Demo pages

- [ ] (check) Verify that Play to Pause renders vertical bars with the demo’s `.mini-toggle` styles (`demo/icons-transitions.html:120`).
- [ ] Show the remaining `curtain` covers beyond the pixel demo (`demo/reveals.html:495`).
- [ ] Replace or resolve the GEBO Galerie watermark on `demo/assets/futurism/gold-white-face.jpg`, used in Interactive (`demo/interactive.html:888`).
- [ ] (check) Inspect the helix wrap for a visible jump and confirm the sphere fits on phones (`demo/carousels.html:714`).
- [ ] (check) Verify the September audit fixes on desktop and at 390px. Commits `47edbd8`, `fa72983`, `44be19c`, and `8f1182b`.
- [ ] (check) Sweep demo declarations for composition refusals. The page suite samples warnings (`test/browser/page-invariants.test.mjs:517`).
- [ ] (check) Verify that `focus-ring-grow` appears on focus and disappears on blur in forced colors (`src/css/forms.css:83`).
- [ ] (check) Verify `view-swap delay:` teardown in a browser (`src/effects/catalog/view-transitions.ts:508`).
- [ ] Change `#stack-demo` autoplay from `2s` to `500ms` in `demo/carousels.html:767`.
- [ ] (check) Find why the stack takes longer than one interval to begin.
- [ ] Finish the owner-deferred showcase component demo. Cover all ten original presets in one page with Show code, including `video-lightbox` and `compare axis:y`.
- [ ] (check) Review showcase components at 1280px and 390px, especially vertical compare and touch scrolling, scroll-story centering, and controls on tall lightbox images.
- [ ] (check) Verify carousel depth under `clip-path`, reduced opacity, `filter`, and `backdrop-filter` ancestors. Existing coverage checks overflow (`test/browser/carousel-flattening.test.mjs:39`).
- [ ] Fix or remove `scripts/generate-nav-header.mjs`. It writes a hardcoded theme button (`scripts/generate-nav-header.mjs:214`), while `demo/nav.js:441` expects a mount. Update `demo/system.css:144` to match.
- [ ] Fix the mobile nav scrim so it covers the viewport. It still sits inside the blurred header (`demo/scroll.html:1389`, `demo/system.css:168`).
- [ ] Give index hero dots a 24×24px hit area without changing their appearance or overlapping targets (`demo/index.html:636`).
- [ ] Fill the entrance/exit coverage gaps in Reveals. Remaining exits include directional fade and slide, plus `zoom-out`, `pop-out`, both flips, `rotate-out`, and `roll-out` (`demo/reveals.html:391`).
- [ ] Build dedicated visual QA pages outside `demo/`, with a replayable row for each registry preset. The programmatic CSS sweep is at `test/browser/effect-sweep.test.mjs:87`.
- [ ] Add a browser check that scrolls `stacking-cards` and verifies each card pins and advances progress. The mobile suite counts candidates (`test/browser/scroll-page-mobile.test.mjs:130`).
- [ ] Add the deferred index note on using FFmpeg to turn a video URL into an MP4 or WebM.
- [ ] Use Claude in Chrome for visual regression captures. Commit a baseline for each demo and theme. The baseline directory is currently ignored (`.gitignore:31`).
- [ ] Add scroll matrix cards for `scroll-progress-bar`, `scroll-progress-bar-y`, `scroll-progress-ring`, and `scroll-desaturate`. Bar-y and ring are already shown in fixed page chrome (`demo/scroll.html:1381`).
- [ ] Say above the fold that kUInetic is a CSS animation library driven by HTML attributes. The index heading mentions HTML, and the kicker omits CSS (`demo/index.html:2158`, `demo/index.html:2218`).
- [ ] Widen demo cards and place their Show code button directly below the `data-kui` line.

### Owner decisions

- [ ] (check) Decide whether `cursor-trail` should offer an automatic or path mode on touch. Setup currently requires a fine pointer (`src/effects/catalog/cursor-trail.ts:78`).
- [ ] (check) Decide whether `rotate-out` and `zoom-out` should fade or keep their present end frames (`src/css/entrance.css:134` and `src/css/entrance.css:202`).
- [ ] (check) Decide whether activation merges should warn when both effects explicitly name different triggers (`src/core/host-facts.ts:47`).
- [ ] (check) Decide how shared pseudo-element painters should claim ownership. The baseline has seven collisions (`test/css-composition-invariants.test.ts:123`).
- [ ] (check) Decide whether to extend `EffectPhase` now that delivery has its own field (`src/core/types.ts:803`).
- [ ] (check) Agree on a testable parameter rule. Document public design tokens as parameters or CSS variables and decide which implementation values stay private (`docs/design.md:410`).
- [ ] (check) Decide whether to ship one opt-in composite bundle that requires the base. Several original candidates already ship in core. `./advanced` is separately exported (`package.json:36`).
- [ ] (check) Recover Astra’s eight library proposals from `kuinetic-20`. Compare `target:@children` and drag `touch-action` with the current library.
- [ ] (check) Ask whether to change the SVG artwork or the `draw-stroke` effect on the Icons card (`demo/icons-transitions.html:242`).
- [ ] (check) Ask before adding `reveal-direction-aware`, which needs scroll direction (`docs/catalog.md:176`).
- [ ] (check) Ask before adding pointer-driven `depth-layers-pointer` (`docs/catalog.md:1620`).
- [ ] (check) Ask before adding pointer-driven `perspective-grid` (`docs/catalog.md:1620`).
- [ ] (check) Review whether the index effect tags still need more engaging animation choices after the redesign (`demo/index.html:2398`).
- [ ] (check) Confirm nav visibility for Icons & Transitions and 3D & Perspective. Icons is linked again (`demo/nav.js:66`).

### Parked

- [ ] Study the [GSAP showcase](https://gsap.com/showcase/) when the owner selects examples. Turn the animation techniques into kUInetic effects or parameters.
- [ ] Review [Ripplix](https://www.ripplix.com/) when the owner is ready. Capture animation techniques for kUInetic.
- [ ] Continue the [Motion examples](https://motion.dev/examples) build from `ADS-memory/.local-artifacts/motion-examples/batches.md`. Work from previews. Build library effects first, then 3D, then demos.
- [ ] Defer Motion batches 23–25 and 30: `magnetic-filings`, `split-text-scatter`, `collision-hover-grid`, `apple-watch-home-screen`, `multifollow-pointer-with-spring`, `reorder-grid`, and `apple-intelligence`.
- [ ] Prioritize Motion lane D when 3D work resumes. Build the shared three.js renderer, then `three-tsl`, `vgpu-effect`, `particle-orb`, and `bend`. See `BEND-SPEC.md` in the Motion build notes.
- [ ] Build a CSS-first reeded-glass image effect with strips that blur and stretch toward one edge. Reuse the slat setup in `src/effects/catalog/media-shared.ts:133`.
- [ ] Add `gallery-depth-of-field`. See entry 31 in the Motion build plan.
- [ ] Revisit the remaining shader, scene, material, orbit, and WebGPU effects after the lane D renderer ships. See `REST-PLAN.md` in the Motion build notes.
- [ ] Find new Pinterest images when the owner resumes asset work.
- [ ] Add a way for separate scripts to add animations by name when the owner revisits it. Existing markup bundles use `data-kui-define` (`1267462`).
- [ ] Revisit `dock-magnify` and scroll-state affordances from the catalog review.
- [ ] Finish the parked `kuinetic/3d` tier from the grammar and skeleton in `57bae58`. Keep three.js an optional peer. Ship base with CSS, `kuinetic.3d.min.js`, and an all-in-one script.
- [ ] (check) Ask the owner which Astra images in the private `demo/showcase.html` still need replacing.
- [ ] (check) Compare the [micro-interactions video](https://www.youtube.com/watch?v=ld1zhQMXxXU) against the catalog, especially name-tag spring, tooltip bounce, and upgrade hover. Map examples by type for Micro-Intxns.
- [ ] Revisit `interpolate-size` when it ships in stable Safari. Accordion auto height is still measured in `src/effects/layout/primitives.ts:194`.
- [ ] Ask before adding rendered Z-depth coverage for `tilt-3d`. The depth suite records this gap (`test/browser/three-d-depth.test.mjs:51`).

### RULED OUT — do not build

- Keep `glass-refract` and SVG displacement of live DOM out of core. Revisit real refraction only in an opt-in WebGL tier.
- Skip a new shared spotlight-grid effect. Use per-card `cursor-spotlight`.
- Keep `interpolate-size` and `calc-size()` deferred. See the Safari follow-up above.
- Keep real `<kbd>` keydown animation out of core. Demo or docs tooling only.
- Use real CSS units for author-facing ranges.
- Keep CSS anchor positioning out unless support materially improves and moving anchors can animate.
- Keep Canvas and WebGL out of the base bundle. Use opt-in tiers.
