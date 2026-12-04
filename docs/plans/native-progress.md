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

## Next

- Plan commit 1: native package and Expo fixture.

## Device verification pending

(none yet)

## Open issues / decisions for the owner

- Web `<Kui>` (src/react/kui.tsx) lets `fx` win over `data-kui`; native follows the owner rule
  (`data-kui` wins, dev warning). Web left unchanged on purpose.
- The Claude GitHub App is not installed on AINSEP/kuinetic, so PR events do not reach the
  coordinator session; CI is checked by polling.
