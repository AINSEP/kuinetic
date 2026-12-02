# shared-core progress (coordinator log)

Resume point for a restarted coordinator. Plan: `docs/plans/shared-core-0.5.0.md`.

## Method
- Local test runs are blocked in the cloud session (CLAUDE.md hard rule, enforced by the permission
  classifier). Builders run only build:dist, typecheck, lint, lint:deps, lint:dead and a parity
  script (generate:css diff + compile fingerprint + stylesheet sha256 pins). GitHub CI on PR #11 is
  the test runner. Each commit is pushed, then CI is checked; red runs get a fix commit.

## Log
| # | Hash | CI |
|---|---|---|
| fix | cbd8c1d fx.test reads generated file via cwd | red: coverage (shared/index.ts, motion/descriptors.ts) |
| 7 | fee4c5e kuinetic/react | see ccdce8f |
| fix | ccdce8f exclude type-only shared files from coverage | pending |
| 8 | ef20788 shared/timing sequence + playback | pending |

Last finished: 8. Next: 9.
Problems: none open.
