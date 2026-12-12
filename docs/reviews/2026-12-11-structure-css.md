# Structure CSS audit — 2026-12-11

- #11 Tween `origin:` — DONE (`08ed0e0`).
- #11 Perspective for tween `z` — DONE (`08ed0e0`).
- #11 Picture frame clipping and parallax slack — DONE (`214cdfd`).
- #11 Backstage ring rotation — DONE (`7a81bb4`). Screen-plane facing is library CSS; backstage rules place and size the ring.
- #11 Book page turn spine — DONE (`f6f2fc9`).
- #11 Pin full-bleed — DONE (`db8256b`).
- #11 Cube faces from images — DONE (`8a1ba9c`).
- #11 Motion-path guide overlay — DONE (`6e48488`).
- #11 Icon morph focus, role and accessible label — DONE (`8853c76`).
- #12 Skeleton swap — DONE (`56b8c3f`).
- #12 Pixel curtain scene visibility — DONE (`a07ee19`).
- #12 FLIP filter — DONE (`2cc8f82`).
- #12 FLIP sort — DONE (`2cc8f82`).
- #12 FLIP shuffle — DONE (`2cc8f82`).
- #12 Tap-to-hold touch fallback — DONE (`dd4081a`).
- Viewport-gated pin hold with live progress — DONE (`ee9ed17`).
- Single-element cube and book end states — DONE (`f6f2fc9`).
- Gradient border host masking and contract — DONE (`1d1ecbb`).

## Implementation notes

- Gradient rings use a masked pseudo-element and its existing composition channel. The existing `mask` channel describes effects that intentionally mask the host. The rings need no new masking contract.
- Managed FLIP controls reuse the existing click delegation and FLIP observer. JavaScript changes DOM order and visibility so reading order follows sort order and the existing observer can animate the transition.
- The Scroll reference now uses the catalog’s `lg` hold gate (1024px at default font settings). Its progress stays active below the gate.
