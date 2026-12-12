# Page scripts audit, 2026-12-11

- OPEN — Auto Show-code captions landed in `83d2990` and `cefe03f`; some caption text still duplicates live attributes.
- DONE (`f532154`) — The library binds the icon demo buttons via `toggle:click`; nav uses ARIA for its own responsive panel state and theme persistence.
- DONE (`c50daae`) — Ambient and interactive click replays use `via:` or `switcher`; their forced-reflow replay helper is gone.
- DONE (`3fda0f7`) — Scroll showcase beats share one `target:` declaration on the copy block.
- OPEN — The six pinned Scroll list items still repeat the same fade declaration.
- OPEN — Hero counters support cascade (`0e5ef23`), but `cefe03f` restored per-counter delays after cascade also staggered card hover effects.
- DONE (`d49ad01`) — The named carousel effects omit redundant `transition:` overrides.
- OPEN — Scroll lightbox still uses a compound exclusion selector.
- OPEN — The demos mix quoted and bare `words:` lists.
- DONE (`d49ad01`) — The affected ambient examples use positional duration.
- DONE (`d49ad01`) — The tween bounce uses the existing `circ-out` easing name.
- DONE (`401761e`) — Scroll story step zero is implicit.
