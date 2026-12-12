# New effects audit

- reveal-direction-aware — OPEN. The catalog placeholder dates to `a7ef519`; JavaScript must sample scroll direction because CSS view timelines expose position only.
- depth-layers-pointer — OPEN. `d3b0223` shipped the same behavior as `tilt-parallax`; register the requested name over that implementation.
- perspective-grid — OPEN. `d3b0223` shipped single-card `tilt-3d`; use its pointer tracking for the whole grid plane.
- Video hero and backdrop pause — OPEN. `c75cdc8` added the shared gate used by in-view backgrounds; always-playing backgrounds need the same pause-scope subscription.
- Same-channel, same-phase combos — OPEN. `f75d5cf` shipped two fade/blur combos; `fade-up` and `zoom-in-up` both claim translate in the entrance phase, so the combined effect needs one CSS track.
- Shared named parts — OPEN. `41e72b5` shipped a flip-card-specific contract; the catalog lacks consolidated guidance for composite markup.
