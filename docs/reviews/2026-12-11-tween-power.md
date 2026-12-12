# Tween power audit

1. OPEN — Tween resolves a fixed property list with no width, height, custom properties, or SVG geometry.
2. OPEN — Motion paths support target staggering and independent transform effects; distance only has two endpoints and cannot pause or reverse mid-track.
3. OPEN — Angles accept `var()` since `e9c8a8a`, but both Burst scenes still tilt their cards in CSS.
4. OPEN — The bounce demo combines a slide with repeated vertical hops; it has no shrinking semicircles.
