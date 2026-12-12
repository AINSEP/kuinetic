import type { ParamNotes } from '../core/describe.js'

/**
 * The reserved `data-kui` keys — the ones the parser keeps for itself rather than handing to an
 * effect. Keyed `'data-kui.<key>'` (`KEY_NOTE_OWNER` in `core/describe.ts`), so no effect name can
 * shadow them. The first block applies to the whole element; the second to the step it is in.
 */
export const KEY_NOTES: ParamNotes = {
  'data-kui.on': {
    why: 'What starts it: scrolling into view, a hover, a click, or any event name.',
    whenOmitted: 'Each effect picks: most start in view, hover and drag ones are ready on load.',
  },
  'data-kui.via': {
    why: 'Which other elements supply events or which element the viewport trigger observes.',
    whenOmitted: 'The trigger uses the animated element.',
  },
  'data-kui.actions': {
    why: 'What to do each time it scrolls in, out, back in and back out.',
    whenOmitted: 'It plays on the way in and nothing else.',
  },
  'data-kui.timeline': {
    why: 'Choose time, view or scroll, optionally followed by an axis and a CSS timeline name inside quotes.',
    whenOmitted: 'It plays over time, at its own speed.',
  },
  'data-kui.range': {
    why: 'Where the effect starts and ends along a scroll or view timeline.',
    whenOmitted: 'It uses the full timeline unless timeline sets a range.',
  },
  'data-kui.latch': {
    why: 'Hold the final frame the first time scroll progress reaches the end.',
    whenOmitted: 'The effect continues to follow scroll in both directions.',
  },
  'data-kui.root-margin': {
    why: 'Expand or contract the viewport used by enter and leave triggers with one to four px or percent values.',
    whenOmitted: 'The trigger uses the viewport edges.',
  },
  'data-kui.threshold': {
    why: 'How much of the element must be in view before it starts.',
    whenOmitted: 'It starts as soon as any part of it shows.',
  },
  'data-kui.cascade': {
    why: 'Extra wait for each child, so they arrive one after another.',
    whenOmitted: 'The children all start together.',
  },
  'data-kui.spread': {
    why: 'Total time for all children to start, however many there are.',
    whenOmitted: 'The children all start together, unless cascade sets a step.',
  },
  'data-kui.stagger-ease': {
    why: 'With spread, changes the gaps between starts while keeping the first and last starts in place.',
    whenOmitted: 'Starts are spaced linearly across the ranks.',
  },
  'data-kui.order': {
    why: 'Which child goes first: start, end, center, edges, random or a position.',
    whenOmitted: 'The first child goes first.',
  },
  'data-kui.cols': {
    why: 'How many columns the children sit in, so order can mean a cell in a grid.',
    whenOmitted: 'The children are treated as one line, in page order.',
  },
  'data-kui.along': {
    why: 'Keep a grid stagger to one direction: across (x) or down (y).',
    whenOmitted: 'The wave spreads both ways.',
  },
  'data-kui.rm': {
    why: 'What to do for visitors who ask for less motion: shorten, fade, or skip it.',
    whenOmitted: 'The effects choose, and the strictest choice wins.',
  },
  'data-kui.func': {
    why: 'The name of a page function to call when the effects finish.',
    whenOmitted: 'Nothing is called.',
  },
  'data-kui.every': {
    why: 'How often this element starts, cycles or replays its effects, with a minimum of two seconds.',
    whenOmitted: 'The element has no automatic replay timer.',
  },
  'data-kui.at': {
    why: 'Start this step relative to the one before: with it, after it, or a time off.',
    whenOmitted: 'It starts at the same moment as the other steps.',
  },
  'data-kui.split': {
    why: 'Split text into characters or words, or slice an image into tiles that crop unless you set fit:stretch.',
    whenOmitted: 'The step runs without splitting its subject into pieces.',
  },
  'data-kui.rows': {
    why: 'How many rows of tiles to make when splitting an image.',
    whenOmitted: 'Tiles are not generated without a row count.',
  },
  'data-kui.above': {
    why: 'Only run this step when the screen is at least this wide.',
    whenOmitted: 'It runs at every screen width.',
  },
  'data-kui.below': {
    why: 'Only run this step when the screen is narrower than this.',
    whenOmitted: 'It runs at every screen width.',
  },
  'data-kui.wide': {
    why: 'Only run this step when its container is at least this wide.',
    whenOmitted: 'It runs at every container width.',
  },
  'data-kui.narrow': {
    why: 'Only run this step when its container is narrower than this.',
    whenOmitted: 'It runs at every container width.',
  },
  'data-kui.repeat': {
    why: 'How many times this step plays, or infinite to keep going.',
    whenOmitted: 'It plays once.',
  },
  'data-kui.repeat-delay': {
    why: 'How long to hold the end of one play before starting the next.',
    whenOmitted: 'The next play starts without a wait.',
  },
  'data-kui.yoyo': {
    why: 'Play every other repeat backwards, so it swings back and forth.',
    whenOmitted: 'Every repeat plays forwards.',
  },
}
