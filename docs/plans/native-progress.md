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
| 1 | feat(native): package subpath, peers and Expo SDK 58 example shell | (this commit) | `npm run ci` green: 8203 tests, 100% coverage, 1549/1549 browser checks |

## Next

- Plan commit 2: required native CI (Jest 30 + jest-expo, Reanimated/RNGH mocks, isolated
  tarball install of examples/native, `expo export` for iOS and Android, as a GitHub job), and a
  native jest coverage gate on `src/native/**` (vitest excludes `src/native/**`; jest must grade it).
  Commit 1 left the entry type-only, so commit 2/3 must prove Metro resolves `./native` at runtime.

## Environment notes (cloud)

- Playwright-core 1.61.1 wants chromium build 1228; the container has 1243 in /opt/pw-browsers
  and the 1228 download is blocked. Run CI with `PLAYWRIGHT_BROWSERS_PATH` pointing at a dir that
  symlinks `chromium-1228` / `chromium_headless_shell-1228` to the 1243 builds.
- SDK 58 tuple (from expo@58.1.1 bundledNativeModules.json): react 19.3.0, RN 0.88.1,
  Reanimated 4.7.1, Worklets 0.13.0, RNGH ~3.3.0, SVG 15.16.0. Optional peer ranges are tight
  (`~4.7.1`, `~0.13.0`, `~3.3.0`, RN `>=0.86 <0.89`) because a caret Reanimated range let npm pick
  4.8.0, which needs Worklets 0.14 (ERESOLVE). Confirm the RNGH pin against a real build.

## Device verification pending

- Commit 1: example shell only exported via Metro (iOS 596 modules, Android 594); not run on a
  simulator or device.

## Open issues / decisions for the owner

- vitest coverage excludes `src/native/**` (RN cannot run under vitest); native coverage moves to
  the native jest job with its own 100% threshold (from commit 2).
- Native emit lands at `dist/native/native/index.js` (tsc keeps rootDir at `src` so the shared
  files sit beside it).

- Web `<Kui>` (src/react/kui.tsx) lets `fx` win over `data-kui`; native follows the owner rule
  (`data-kui` wins, dev warning). Web left unchanged on purpose.
- The Claude GitHub App is not installed on AINSEP/kuinetic, so PR events do not reach the
  coordinator session; CI is checked by polling.
