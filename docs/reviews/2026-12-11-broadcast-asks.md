# Broadcast requests — 2026-12-11

- DONE (45fc979) — Scroll-linked latch.
- DONE (fe63767) — Start offset for scroll-driven carousel-3d.
- DONE (f184bef) — Touch fallback for hover.
- DONE (a27226f) — Root margin for enter triggers.
- DONE (8707e87) — Hover replay for finished entrances.
- DONE (d97bec0) — Marquee speed in pixels per second.
- DONE (f5e76d3) — Stagger only members entering together.
- NEEDS-OWNER — Declarative pseudo-element animation depends on the open painter ownership decision. Choose how `::before` and `::after` painters claim slots, encode those claims in composition, then bind declarative tracks to those slots and test for collisions and cleanup.
- DONE (12c78c2) — TV-static page transition.
- DONE (248b64c) — Header trigger keyed to another element leaving the viewport.

Marquee speed uses a resize measurement in the existing CSS effect. The browser animates the track, and JavaScript converts half its laid-out width to a duration because that width is the track's own travel distance.

The latch pauses the existing native CSS animation at its endpoint and holds the existing tracker output for JavaScript-driven scrubs. The viewport stagger uses the observer delivery to identify which siblings started together, then CSS applies their delays. These changes reuse the existing primitives.
