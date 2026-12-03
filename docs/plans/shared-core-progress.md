# shared-core progress (coordinator log)

Resume point for a restarted coordinator. Plan: `docs/plans/shared-core-0.5.0.md`.
PR #11's description carries the same log with CI run ids.

## Method
- One Sonnet subagent per commit, serially; the coordinator reviews the diff, runs the parity
  script (generate:css diff, compile fingerprint, stylesheet sha256 pins), pushes, and checks
  GitHub CI on PR #11.
- Commits 7-17 were built without local test runs (the session's permission classifier enforced
  CLAUDE.md's no-tests rule), so GitHub CI was the test runner and red runs got small fix commits.
- From commit 18 on, the owner allowed tests in the cloud session. Subagents are still refused
  test commands by the permission system, so the coordinator runs the full `npm run ci` locally on
  each commit before pushing; a red run gets a fresh fixer subagent.
- Browser tests locally: the repo's playwright-core 1.61 wants chromium_headless_shell-1228, which
  cannot be downloaded here (cdn.playwright.dev is blocked). A restarted container needs
  `ln -s /opt/pw-browsers/chromium_headless_shell-1243 /opt/pw-browsers/chromium_headless_shell-1228`.

## Log
| # | Hash | CI |
|---|---|---|
| fix | cbd8c1d fx.test reads generated file via cwd | red: coverage only, fixed by ccdce8f |
| 7 | fee4c5e kuinetic/react | green (with ccdce8f) |
| fix | ccdce8f exclude type-only shared files from coverage | green |
| 8 | ef20788 shared/timing sequence + playback | red: one test expectation, fixed by b68258e |
| 9 | dd4a710 fades, slides, reveal-once -> shared/motion/entrances | green (with b68258e) |
| fix | b68258e shared-timing expects both warnings | green |
| 10 | 2c4e036 zoom, rotate, character, flip -> shared/motion/{scale,rotation} | green |
| 11 | 972d6bc loops, wipes, press -> shared/motion/{loops,reveals,press} | red: two test expectations, fixed by 656ab19 |
| fix | 656ab19 loops test expectations | green |
| 12 | 854ad2e tween model -> shared/tween | green |
| 13 | 86deda9 path morph/fit/motion-path -> shared/path | green |
| 14 | cut (plan) | - |
| 15 | 5eee11e gesture + spring math -> shared/gesture, shared/spring | green |
| 16 | 80001aa carousel indexing + slide/fade (limited, no native alias) | green |
| 17 | e984186 carousel loop/place/coast/stack -> shared/carousel | green |
| 18 | 09c659b stagger ranks + cadence -> shared/stagger, shared/timing/cadence | local npm run ci green |
| 19 | 2e2d47f + 585443e tween CSS -> shared/tween/tracks (72 blocks) | local npm run ci green |
| 20 | 458b983 filters, glass, rotate-static -> shared/motion/{filters,materials,transforms} | local green (theme-reload browser check is flaky; passed on re-run) |
| 21 | 79c0245 ambient -> shared/motion/ambient | local green |
| 22 | 1001428 media tracks -> shared/motion/media | local green |
| 23 | 78bcc35 media geometry -> shared/media | local green (first attempt lost to a container restart; redone) |
| 24 | 1ffe978 feedback loops/notices -> shared/motion/feedback | local green |
| 25 | 32ecf78 + a38685f bursts -> shared/motion/bursts | local green after a test-count fix |
| 26 | 4e7122e text styling -> shared/text/tracks | local green (stale text.css comment left: bytes pinned) |
| 27 | 79f258a + 32c29d7 text segments + split reveals -> shared/text/{segments,reveal} | local green after a test-expectation fix |
| 28 | 98619ae + b56bd9c typewriter/scramble -> shared/text/playback | local green after a test-expectation fix |
| 29 | 2f77c61 counters/odometers -> shared/numbers | local green |
| 30 | a5b3ed2 meters -> shared/motion/meters | local green |
| 31 | ed750dc scroll/view tracks + ranges -> shared/scroll | local green |
| 32 | c862578 scroll progress/pinning -> shared/scroll/progress | local green |
| 33 | 9d93e19 scrub/spy/snap -> shared/scroll/{scrub,navigation} | local green |
| 34 | e891899 FLIP math + layout descriptors -> shared/layout/flip | local green |
| 35 | d77ab70 size/auto-height/indicator/departure -> shared/layout/{size,indicator} | local green (pushed early by its subagent after a stop hook; CI was green) |
| 36 | 78f242b + 1ed4c1c pointer/magnetic -> shared/pointer | local green after a signed-zero test fix |
| 37 | 8008e45 + 6fedce1 hover/states -> shared/motion/{hover,states} | local green after tests moved to file-based target lookup |
| 38 | 0299f12 anchored/intent reveals -> shared/pointer/reveal | local green |
| 39 | 5fc4db1 forms -> shared/forms | local green (CI re-run after a container restart) |
| 40 | a58f494 navigation + discrete -> shared/motion/{navigation,discrete} | local green |
| 41 | f57fe2b SVG draw/charts -> shared/svg/draw | local green |
| 42 | 5a749dc SVG morph/text-path/icons -> shared/svg | local green |
| 43 | 36482da view transitions (trimmed) -> shared/transitions/view | local green |
| 44 | 6194665 curtains/switcher/pause -> shared/transitions | local green |
| 45 | db707c8 + 3a69755 showcase slides/compare -> shared/showcase | local green after a target-list test fix |
| 46 | ebfbfcf + cdac9d5 showcase media/controls -> shared/showcase (query lookup injected by host) | local green |
| 47 | 75d0a82 3D cube/flip scenes -> shared/geometry/three-d/scenes | local green |
| 48 | aea1be4 3D ring placement/facing -> shared/geometry/three-d/ring | local green |
| 49 | 191e203 ring fitting + spatial variants -> shared/geometry/three-d/fit | local green |
| 50 | 5dba0a3 deck geometry + 3D model options -> shared/carousel/geometry, shared/geometry/three-d/model | local green |
| 51 | 81be436 + dbf790b shader options -> shared/shader/options | local green after a coverage test |
| 52 | f3b8b26 shader geometry + uniforms -> shared/shader | local green |
| 53 | cut (plan) | - |
| 54 | 7bccdb6 advanced scenes + camera -> shared/scene | local green |
| 55 | 90ffc5a particles/fluid/audio -> shared/simulation | local green |
| 56 | 8c202f9 composition rules -> shared/composition | local green |
| 57 | 3296ace shared catalog + verification -> shared/catalog | local green |

Last finished: 57. ALL PLANNED COMMITS DONE (14 and 53 cut). Run stopped here per the owner; no native phase. (then up to 57, skipping 53).
Problems: none open. Token use so far: ~7.14M of the 8M cap (subagents; estimate, one lost run unreported). The owner raised the cap from 5M to 7M, then to 8M.
Phase 2 (React Native) is cancelled for this session by the owner: no feat/native branch or PR. Stop after commit 57 with the final report.

## Final state (end of run)
- Coverage of the shared catalog (pinned in test/shared-catalog.test.ts): default 279/318 names, 3D 0/1,
  advanced 16/27; css-keyframes tracks 158/165. Every gap is an explicit, pinned web-only list.
- Open decisions for the owner are in PR #11's description ("Final report").
