# Library bugs

- Broadcast `wipe-circle` and `curtain-reveal` entrances — OPEN. Verify the public enter path. The existing zero-area tests exercise the observer in isolation.
- Broadcast `carousel-3d` clicks and lazy images — OPEN. The click fixes in 2fca3ab and 1b84ac0 cover the built-in lightbox path. Verify projected targets and lazy images.
- Fine-pointer motion on touch — OPEN. Tilt, the cursor effects, proximity, and wobble still gate on fine hover in the runtime.
- Finished manual effect after `reset()` and `process()` — OPEN. Reset releases the instance. Verify the reinstalled animation's actual frame in Chromium.
- Unequal labels in `masked-label-swap-x` — OPEN. The current percentage translate resolves against each animated box.
- First frame switching from `carousel-loop` to `carousel-3d-inside` — OPEN. The demo's centering and fit transform transition as the library changes arrangement.
- Default easing for scroll-linked effects — OPEN. Verify the compiler's native and sampled scroll timing.
- Phone `scroll-story` overlap and dark background — OPEN. The mobile sticky media sits under the text, whose cards paint `Canvas`.
- `focus-ring-grow` blur, comma chain, and forced colors — OPEN. 47edbd8 added the outline fallback. Verify it against the runtime's inline animation list.
- Escape from lightbox with `group-expand` — OPEN. 886ae60 restores focus, and group expansion observes focus visibility.
- `view-swap delay:` teardown — DONE (47edbd8). Teardown clears every pending swap timer. Add the browser verification.
- CSS animation playback and labels — OPEN. The existing sweep in eec9970 covers self-starting CSS keyframes. Run it and inspect catalog and demo labels.
