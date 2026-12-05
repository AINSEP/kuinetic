VERDICT: BLOCK

### BLOCK — B19 paints unredacted text before layout
`src/native/text/index.tsx:136–150` · `test/native/text-paint.test.tsx:139–149`

On the first commit and whenever measurement is invalidated, the redaction cover is absent but the source text is painted at full opacity. A delayed or manually triggered redaction can show the whole line for a frame on mount or after rotation, before the cover arrives. The test injects layout before its first visual assertion. Keep the measuring text visually concealed until the current cover is ready, preserve the accessible label, and assert the pre-layout and resize poses.

### BLOCK — B21 measures truncated marquee text as the full repeat
`src/native/text/moving.tsx:115–118,140–153` · `test/native/text-moving.test.tsx:127–136`

The rail's non-scrolling Yoga row measures both children with the available width. `flexShrink: 0` preserves the measured basis but does not make it unbounded, and `minWidth` only sets a floor. In an 80-point viewport, a 160-point string can be laid out as an 80-point, single-line ellipsis. The marquee scrolls two copies of that truncated prefix and never reveals the suffix. The test injects a 160-point child layout without exercising Yoga. Measure the untruncated run with unconstrained horizontal space, use that measured width for both copies, and clip only at the viewport. Check that the suffix actually passes through the viewport.

### BLOCK — B17 finishes a measured reveal on an assumed one-line timeline
`src/native/compile/index.ts:59–65` · `src/native/playhead/index.ts:235–245` · `src/native/text/split.tsx:123–129`

Before the first text-layout event, the bound duration assumes one line. If a two-line `split-lines 10ms stagger:200ms` starts before Fabric delivers that event, the playhead can signal completion at 10 ms. The subsequent measurement grows the span to 210 ms, but the runs see the already-finished state and snap open. Keep the first playback intent pending until the initial line count is known. Test by starting playback and advancing past 10 ms before delivering the two-line event, then verify the second line and completion independently.

### BLOCK — B17/B19 accept a composed split step and never draw it
`src/native/text/index.tsx:90–99,132–148`

`split-lines 300ms, text-outline-fill 300ms at:after` claims disjoint channels, so both steps survive compilation. The mere presence of the outline makes `runStep` undefined for the whole declaration. The split never measures or paints, even during its own interval. Bind a surface that can deliver both effects at their scheduled times, or reject the incompatible pair at binding with a diagnostic and exclude the refused step from the timeline. Test the accepted output or the diagnostic through `Kui.Text`.

### BLOCK — B22 restarts a caller-owned clock on a token update
`src/native/text/numbers.tsx:198–207`

Changing the children of a `number-formatting` host unconditionally calls `clock.restart()`. Updating a price on a paused `motion` controller therefore resumes and rewinds the whole declaration, including unrelated sibling tracks or other attached hosts. Put token-update playback behind the host's activation and ownership rules. Keep a paused or manual controller untouched, and assert its elapsed time and state after replacing a token.

### MINOR — B22 drops the leading column too early on a reverse carry
`src/native/text/numbers.tsx:155–175` · `test/native/numbers.test.tsx:106–128`

Columns and separators come only from the lower integer. On a slow `1,000 → 999` roll, as soon as the value dips below 1,000 the leading digit and comma vanish, while the other strips still visibly favor their upper zeros. The display briefly reads as three rolling zeros. Build the transition from both adjacent formatted values and retain the leading slot through the carry. Test both directions and verify the grouping boundary at a fractional sample.

### MINOR — B18 cadence replaces a word swap before it settles
`src/native/text/playback.tsx:173–189,208–213,268–275` · `test/native/text-playback.test.tsx:261–282`

Every tick advances the index and overwrites the start time, even when the current swap is still resolving. With `word-cycler words:ALPHA|BRAVO|CHARLIE swap:scramble step:500ms every:1s`, the next tick cuts off the previous swap several seconds early. Gate cadence advances on completion of the active swap, or coalesce them into one pending advance. Test that a slow scramble reaches a complete word before the next swap starts.

### MINOR — B18 autoplay loops keep scheduling JS work offscreen
`src/native/kui.tsx:319–330` · `src/native/text/playback.tsx:231–236,277–283`

Visibility holds the playhead for ambient effects, but a `typewriter-loop` without `every:` never asks for visibility observation. Scroll several looping labels out of a `Kui.ScrollView` and their reactions still queue JS work roughly every 32 ms while the screen is focused and the app is active. Reuse the host's visibility hold for automatic text loops and test scrolling out and back without a burst or a phase jump.

### MINOR — B21 installs a font-axis mapper even on plain text
`src/native/text/index.tsx:70–77` · `src/native/text/moving.tsx:89–107`

The early return only controls whether the animated props are attached. Every `Kui.Text` still installs a mapper that captures the samples, including labels that have never used a variable-font effect. A list of plain labels pays the per-label setup and teardown, and non-axis animated labels can rerun a mapper with no painted output. Scope the mapper to an active axis binding and restore the authored style when that binding is removed.

### MINOR — B18 duplicates seeded randomness and does not test the seed contract
`src/native/text/playback.tsx:160–167` · `src/shared/stagger.ts:321` · `test/native/text-playback.test.tsx:177–189`

Scramble adds a second seedable generator even though shared already exposes one. The test named deterministic only checks character classes, one resolved prefix and the final string. Replacing the seed with `Math.random` passes those assertions. Reuse the shared generator and assert an independently fixed intermediate frame, including the same frame after replay.

Counts — BLOCK 5, MINOR 5.
