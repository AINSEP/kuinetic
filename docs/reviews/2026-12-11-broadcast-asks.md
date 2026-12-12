# Broadcast requests — 2026-12-11

- OPEN — Scroll-linked latch.
- OPEN — Scroll-driven carousel-3d start offset or external progress.
- OPEN — Touch fallback for hover.
- OPEN — Root margin for enter triggers.
- OPEN — Hover replay for finished entrances.
- OPEN — Marquee speed in pixels per second.
- OPEN — Stagger only members entering together.
- NEEDS-OWNER — Declarative pseudo-element animation depends on the open painter ownership decision. Choose how `::before` and `::after` painters claim slots, encode those claims in composition, then bind declarative tracks to those slots and test for collisions and cleanup.
- OPEN — TV-static page transition.
- OPEN — Header trigger keyed to another element leaving the viewport.

Marquee speed uses a resize measurement in the existing CSS effect. The browser animates the track, and JavaScript converts half its laid-out width to a duration because that width is the track's own travel distance.
