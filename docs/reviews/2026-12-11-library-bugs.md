# Library bugs

- Broadcast `wipe-circle` and `curtain-reveal` entrances — NEEDS-OWNER. Both start and reveal on default-threshold entry in Chromium. The failing Broadcast page or its markup is needed to reproduce the theme behavior.
- Broadcast `carousel-3d` clicks and lazy images — NEEDS-OWNER. 2fca3ab and 1b84ac0 cover card targeting. Mouse, touch, and a deferred bare image pass in Chromium. The failing theme markup is needed to check its targeting and image loader.
- Fine-pointer motion on touch — DONE (cb038b5, afc7a5f). Tilt, parallax, spotlight, proximity, and directional wobble respond to primary touch. CSS hover presets share one private contact state because Chromium can defer native press styling until after release. Cursor dots and trails stay hover-only, and flip cards keep their touch click control.
- Finished manual effect after `reset()` and `process()` — DONE (3a259ed). Chromium reproduced the finished frame persisting. Teardown clears the old CSS playhead before reinstall.
- Unequal labels in `masked-label-swap-x` — DONE (e6481b7, cb038b5). The shorter label showed at rest with `distance:120%`. Both copies now travel against the shared grid width.
- First frame switching from `carousel-loop` to `carousel-3d-inside` — DONE (da56f55). Replay now records outgoing poses, and the library glides to the centered arrangement at 390, 820, and 1280px.
- Default easing for scroll-linked effects — DONE (754c843). The listed keyframe presets interpolate linearly across view, scroll, and supported pin timelines. Authored easing still wins.
- Phone `scroll-story` overlap and dark background — DONE (6909081). At 390px the sticky media stays above passing steps, and step backgrounds let the page theme show through.
- `focus-ring-grow` blur, comma chain, and forced colors — DONE (211ecb3, e6481b7). Bare rings reverse on blur, the paired comma chain plays in both directions, and the focused wrapper gets a forced-color outline.
- Escape from lightbox with `group-expand` — DONE (35afd2c). Escape restores focus. A pointer-opened card can collapse, while a keyboard-opened card keeps its expansion.
- `view-swap delay:` teardown — DONE (47edbd8). Chromium verified that a live click swaps and reset prevents both queued clicks from mutating the target.
- CSS animation playback and labels — DONE (3005743). The Chromium catalog sweep checks all 165 CSS-keyframe labels, including a real SVG stroke. A bare `gradient-stroke` now changes color.
