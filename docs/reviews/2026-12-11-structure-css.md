# Structure CSS audit — 2026-12-11

- #11 Tween `origin:` — DONE (`08ed0e0`).
- #11 Perspective for tween `z` — DONE (`08ed0e0`).
- #11 Picture frame clipping and parallax slack — DONE (`214cdfd`).
- #11 Backstage ring rotation — DONE (`7a81bb4`). Screen-plane facing is library CSS; backstage rules place and size the ring.
- #11 Book page turn spine — OPEN. Interactive sets a width and translation for the effect.
- #11 Pin full-bleed — OPEN. Scroll sizes the full-height stage from the pin room itself.
- #11 Cube faces from images — DONE (`8a1ba9c`).
- #11 Motion-path guide overlay — DONE (`6e48488`).
- #11 Icon morph focus, role and accessible label — OPEN. `2f64447` supplies focusability; the demo still supplies the role and name.
- #12 Skeleton swap — DONE (`56b8c3f`).
- #12 Pixel curtain scene visibility — OPEN. `a16f361` manages `hidden`; the demo still conditions its scene layout on visibility.
- #12 FLIP filter — OPEN. Interactive changes `hidden` in a click handler.
- #12 FLIP sort — OPEN. Interactive sorts and reinserts children.
- #12 FLIP shuffle — OPEN. Interactive shuffles and reinserts children.
- #12 Tap-to-hold touch fallback — OPEN. Interactive adds touch focus rules for anchored preview and group dim.
- Viewport-gated pin hold with live progress — OPEN. The showcase sidebar still overrides inline sticky positioning (`9039224`).
- Single-element cube and book end states — OPEN. The default quarter turn and page turn hold their final angles.
- Gradient border host masking and contract — OPEN. Both rings mask the animated host.

## Implementation notes

- Gradient rings use a masked pseudo-element and its existing composition channel. The existing `mask` channel describes effects that intentionally mask the host. The rings need no new masking contract.

- Managed FLIP controls reuse the existing click delegation and FLIP observer. JavaScript changes DOM order and visibility so reading order follows sort order and the existing observer can animate the transition.
