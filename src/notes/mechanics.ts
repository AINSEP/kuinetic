import type { ParamNotes } from '../core/describe.js'

/**
 * `effects/layout/primitives.ts`, `effects/three-d/index.ts`, `effects/gestures/primitives.ts`,
 * `effects/svg/index.ts`, `effects/motion-path/index.ts`, `effects/tween/*` and the `blur`, `scale`,
 * `rotate`, `skew`, `progress` primitives in `effects/catalog/core.ts`.
 */
export const MECHANICS_NOTES: ParamNotes = {
  'text-path.curve': 'The SVG path data that sets the curve for plain text to follow.',
  'text-path.from': 'The starting offset of the lettering along its SVG path.',
  'text-path.to': 'The ending offset, using the same unit as from.',
  'text-path.duration': 'How long timed lettering takes to travel along its path.',
  'text-path.delay': 'How long timed lettering waits before moving.',
  'text-path.ease': 'How timed lettering accelerates and slows along its path.',
  'text-path.loop': 'Repeats timed lettering continuously when true.',
  'text-path.distance': 'How much scrolling moves the lettering from its starting offset to its ending offset.',
  'flip-container.controls': 'A selector for buttons that filter, sort or shuffle this layout.',
  'flip-container.by': 'Which attribute on each item to use for filtering or numeric sorting.',
  'flip-container.attribute': 'Also animate layout changes when this attribute changes on the host or its descendants.',
  'flip-container.nested': 'Include the host and descendants with corrected inherited translation and scale.',
  'flip-container.leave': 'Fade marked direct children out of flow and emit kui:leave-end so the app can remove each row.',
  'auto-height.axis': 'Animate height or width from its displayed size when interrupted.',
  'tween.toggle': 'Click to transition between the resting style and a scalar destination.',
  'tween-from.toggle': 'Use toggle on tween to transition between two positions.',
  'tween.origin': 'Choose the edge or centre to pivot around.',
  'tween-from.origin': 'Choose the edge or centre to pivot around.',
  'tween.perspective': 'Set the parent’s viewing distance for 3D motion, with smaller lengths giving stronger depth.',
  'tween-from.perspective': 'Set the parent’s viewing distance for 3D motion, with smaller lengths giving stronger depth.',
  'tween.border-radius': 'How round the corners become, with optional waypoint values.',
  'tween-from.border-radius': 'How round the corners start before returning to rest.',
  'tween.border-radius-ease': 'The curve used only for the corner rounding.',
  'tween-from.border-radius-ease': 'The curve used only for the corner rounding.',
  'auto-height.attribute': {
    why: 'Which attribute changing tells the panel it opened or closed, so it can animate its height.',
    whenOmitted: 'Watches data-open.',
  },

  'bar.from': 'How wide the bar starts, growing from its left edge: 0 is empty, 1 is full width.',

  'bar-grow.from': 'How short the bar starts, growing up from its base: 0 is flat, 1 is full height.',

  'blur.blur': 'How blurry it is at its blurriest, before sharpening or after fading out.',

  'card-toggle.delay': 'Wait this long before turning to the back; turning back to the front is never delayed.',
  'card-toggle.perspective': 'How deep the 3D looks as the card turns; smaller is more dramatic.',
  'card-toggle.trigger': {
    why: 'What turns the card: a click, a hover, a hover that stays turned, or a hover that flips each time.',
    whenOmitted: 'Click.',
  },

  'draggable.stiffness': 'How firmly it springs toward where it is headed; higher snaps harder.',
  'draggable.damping': 'How quickly the spring wobble dies out; lower wobbles longer.',
  'draggable.mass': 'How heavy it feels; higher is slower and swingier.',
  'draggable.axis': 'Limit dragging to sideways only, up and down only, or both.',
  'draggable.handle': {
    why: 'Start the drag only from the first descendant that matches this selector.',
    whenOmitted: 'The whole element can start a drag.',
  },
  'draggable.publish': 'Publish signed pixel numbers as --kui-drag-x and --kui-drag-y during dragging and settling.',
  'draggable.detents': 'Set space-separated pixel stops for the nearest release position on each enabled axis.',
  'draggable.limits': 'Use viewport for a hard stop at the viewport edges, or parent or a box selector for elastic edges.',
  'draggable.lock': 'Choose dominant to freeze the stronger axis after the drag threshold, with ties choosing sideways.',
  'draggable.wrap': 'One or two positive pixel periods wrap the final offset while the author repeats the content.',
  'draggable.bounds': {
    why: 'The furthest, in pixels, it can be pulled from its start; it gets stiffer near the limit.',
    whenOmitted: 'No limit.',
  },
  'draggable.return': {
    why: 'Use true to spring home, or edge with limits to return to the nearest valid offset without momentum.',
    whenOmitted: 'Off: it stays where you drop it.',
  },
  'draggable.inertia': {
    why: 'Keep gliding after you let go, carrying the speed of your flick.',
    whenOmitted: 'Off: it stops exactly where you released it.',
  },
  'draggable.resistance': 'How stiff it feels near the limit, from 0 to 1; lower is harder to stretch. Needs bounds.',
  'draggable.momentum': 'How far a flick carries it past the release point. Needs inertia, and does nothing with return.',

  'flip-container.scale': {
    why: 'Also stretch items that change size as they move, instead of only sliding them.',
    whenOmitted: 'Off: items only slide into place.',
  },
  'grid-to-list.scale': {
    why: 'Also stretch items that change size as they move, instead of only sliding them.',
    whenOmitted: 'On for this name, since every item changes shape between grid and list.',
  },
  'expand-to-modal.scale': {
    why: 'Also stretch items that change size as they move, instead of only sliding them.',
    whenOmitted: 'On for this name, since the item grows into the modal.',
  },

  'flip-face.angle': 'How far the face turns, in degrees; 180deg is a full flip.',
  'flip-face.perspective': 'How deep the 3D looks while turning; smaller is more dramatic.',
  'flip-face.parts': 'Use six authored faces to form a cube on cube-rotate.',
  'flip-face.tumble': 'Turn a six-faced cube continuously around all three axes.',

  'flip-indicator.follow': {
    why: 'Which element the indicator slides to, such as the active tab; the first match on the page.',
    whenOmitted: 'Nothing to follow, so the indicator stays put.',
    required: true,
  },
  'flip-indicator.attribute': {
    why: 'Which attribute changing tells it the active item has moved.',
    whenOmitted: 'Watches aria-selected.',
  },

  'icon-toggle.delay': 'Wait this long before opening; closing is never delayed.',
  'icon-toggle.parts': 'Use dots on hamburger-to-x to stretch four decorative dots into two crossing strokes.',
  'icon-toggle.toggle': 'Use click to let the button switch its own pressed or expanded state.',

  'magnetic.stiffness': 'How firmly it springs toward the pointer; higher follows tighter.',
  'magnetic.damping': 'How quickly the spring wobble dies out; lower wobbles longer.',
  'magnetic.mass': 'How heavy it feels; higher is slower and swingier.',
  'magnetic.radius': 'How close the pointer must come, in pixels, before it starts drifting toward it.',
  'magnetic.strength': 'How much of the pointer distance it follows; higher drifts further.',

  'motion-path.path': {
    why: 'The route it travels, drawn as SVG path data.',
    whenOmitted: "The name's own route; plain motion-path uses a straight 120 pixel line to the right.",
  },
  'motion-path.rotate': {
    why: 'Turn to face the way it travels (auto), the reverse way, or hold a fixed angle.',
    whenOmitted: 'Keeps its own orientation.',
  },
  'motion-path.anchor': {
    why: 'Which point of the element rides the path; use center when it turns to follow.',
    whenOmitted: 'Its top-left corner.',
  },
  'motion-path.from': 'Where along the path it starts, as a percentage of the length.',
  'motion-path.viewbox': 'Source coordinate bounds for fitting the path into its parent.',
  'motion-path.guide': 'Set to true to draw a dashed guide along the path.',
  'motion-path.to': 'Where along the path it stops, as a percentage of the length.',
  'motion-path.distance': {
    why: "A list of two to eight positions along the path, such as '0%,60%,60%,30%,100%'.",
    whenOmitted: 'Travels directly from the starting percentage to the ending percentage.',
  },

  'page-reveal.distance': 'How far the page slides as it fades in. Only the slide version moves.',
  'page-fade.distance': 'Does nothing here: page-fade only fades. Use page-slide to move as well.',

  'path-draw.length': {
    why: 'The total length of the line, so it draws fully; match it to your shape.',
    whenOmitted: 'Assumes 100.',
  },
  'shape-fill.outline': 'Set to true to keep a still outline behind the animated fill on an SVG path.',
  'shape-fill.toggle': 'Use click to flip a native button’s aria-pressed and reverse the fill in place. Apply the fill to the button or a descendant.',

  'path-morph.from': {
    why: 'The starting shape, as SVG path data.',
    whenOmitted: "Uses the path's own shape.",
  },
  'path-morph.to': {
    why: 'Use SVG path data or IDs like #rounded, with a pipe-separated list of either form when looping.',
    whenOmitted: 'Nothing to morph into: a warning, and the shape never changes.',
    required: true,
  },
  'path-morph.delay': 'Wait this long after the pointer arrives before morphing; moving away is never delayed.',
  'path-morph.loop': 'Loop through the starting path and each destination, pausing while the tab is hidden.',
  'path-morph.label': 'The accessible name to use on this SVG path when the markup provides none.',
  'path-morph.colors': 'With loop enabled, blend pipe-separated fill colors with one color for every shape including the start.',

  'pressable.duration': 'How long you must hold before it counts as a press.',
  'pressable.held': 'Mark the host while a pointer is held and clear it on cancellation.',

  'rotate.angle': 'How far it is turned at the start, before straightening up.',
  'rotate.origin': 'Use right-angle to pivot around the top-left corner of the shape’s bounds.',

  'scale.scale': 'How small it starts before growing to full size; 1 means no size change.',

  'skew.from': 'The tilt at the start of the scroll range.',
  'skew.to': 'The tilt at the end of the scroll range.',

  'swipeable.axis': 'Only count sideways swipes, only up and down swipes, or both.',
  'swipeable.velocity': 'How fast a flick must be, in pixels per second, to count as a swipe.',

  'tween.x': "How far it slides sideways by the end; a quoted list like x:'0,100,40' passes through each.",
  'tween.y': "How far it slides up or down by the end; a quoted list like y:'0,-60,0' passes through each.",
  'tween.z': 'How far it moves toward or away from you by the end.',
  'tween.rotate': "How far it has turned by the end; a quoted list like rotate:'0,90,45' passes through each.",
  'tween.scale': "How big it is by the end; 2 is double. A quoted list like scale:'1,1.2,1' passes through each.",
  'tween.scale-x': 'How wide it is by the end, separate from its height.',
  'tween.scale-y': 'How tall it is by the end, separate from its width.',
  'tween.opacity': "How see-through it is by the end; 0 is invisible. A quoted list like opacity:'1,0,1' steps through each.",
  'tween.blur': 'How blurry it is by the end.',
  'tween.brightness': 'How bright it is by the end; 1 is normal, 0 is black.',
  'tween.saturate': 'How vivid the colours are by the end; 0 is grey.',
  'tween.grayscale': 'How grey it is by the end; 1 is fully black and white.',
  'tween.contrast': 'How strong the light and dark difference is by the end.',
  'tween.hue-rotate': 'How far its colours have shifted around the colour wheel by the end.',
  'tween.invert': 'How inverted its colours are by the end; 1 is fully flipped.',
  'tween.sepia': 'How much of an old-photo brown tone it has by the end.',
  'tween.color': 'The text colour it fades to.',
  'tween.background-color': 'The background colour it fades to.',
  'tween.width': 'The width the box grows or shrinks to.',
  'tween.height': 'The height the box grows or shrinks to.',
  'tween.cx': 'The ending horizontal centre of an SVG circle or ellipse.',
  'tween.cy': 'The ending vertical centre of an SVG circle or ellipse.',
  'tween.r': 'The ending radius of an SVG circle.',
  'tween.rx': 'The ending horizontal radius of an SVG ellipse or rounded rectangle.',
  'tween.ry': 'The ending vertical radius of an SVG ellipse or rounded rectangle.',
  'tween.svg-x': 'The ending position along the SVG x axis.',
  'tween.svg-y': 'The ending position along the SVG y axis.',
  'tween.offsets': {
    why: 'Percentages of the duration when each value in every list is reached.',
    whenOmitted: 'Spaces the values evenly across the duration.',
  },
  'tween.translate-ease': {
    why: 'Speed curve for just the sliding part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween.rotate-ease': {
    why: 'Speed curve for just the turning part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween.scale-ease': {
    why: 'Speed curve for just the resizing part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween.opacity-ease': {
    why: 'Speed curve for just the fading part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween.filter-ease': {
    why: 'Speed curve for just the blur and colour-effect part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween.color-ease': {
    why: 'Speed curve for just the text colour change.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween.background-ease': {
    why: 'Speed curve for just the background colour change.',
    whenOmitted: 'Uses the main speed curve.',
  },

  'tween-from.x': "How far sideways it starts, then slides back; a quoted list like x:'80,-20,0' passes through each.",
  'tween-from.y': "How far up or down it starts, then slides back; a quoted list like y:'40,-10,0' passes through each.",
  'tween-from.z': 'How far toward or away from you it starts, then settles back.',
  'tween-from.rotate': 'How far it is turned at the start, before straightening up.',
  'tween-from.scale': 'How big it starts; 0.5 is half size, growing to normal.',
  'tween-from.scale-x': 'How wide it starts, separate from its height.',
  'tween-from.scale-y': 'How tall it starts, separate from its width.',
  'tween-from.opacity': 'How see-through it starts; 0 is invisible, fading in.',
  'tween-from.blur': 'How blurry it starts, sharpening to normal.',
  'tween-from.brightness': 'How bright it starts; 1 is normal, 0 is black.',
  'tween-from.saturate': 'How vivid the colours start; 0 is grey.',
  'tween-from.grayscale': 'How grey it starts; 1 is fully black and white.',
  'tween-from.contrast': 'How strong the light and dark difference starts.',
  'tween-from.hue-rotate': 'How far its colours start shifted around the colour wheel.',
  'tween-from.invert': 'How inverted its colours start; 1 is fully flipped.',
  'tween-from.sepia': 'How much of an old-photo brown tone it starts with.',
  'tween-from.color': 'The text colour it starts as, fading to its normal colour.',
  'tween-from.background-color': 'The background colour it starts as, fading to its normal one.',
  'tween-from.width': 'The starting width of the box before it returns to its resting size.',
  'tween-from.height': 'The starting height of the box before it returns to its resting size.',
  'tween-from.cx': 'The starting horizontal centre of an SVG circle or ellipse.',
  'tween-from.cy': 'The starting vertical centre of an SVG circle or ellipse.',
  'tween-from.r': 'The starting radius of an SVG circle.',
  'tween-from.rx': 'The starting horizontal radius of an SVG ellipse or rounded rectangle.',
  'tween-from.ry': 'The starting vertical radius of an SVG ellipse or rounded rectangle.',
  'tween-from.svg-x': 'The starting position along the SVG x axis.',
  'tween-from.svg-y': 'The starting position along the SVG y axis.',
  'tween-from.offsets': {
    why: 'Percentages of the duration when each value in every list is reached.',
    whenOmitted: 'Spaces the values evenly across the duration.',
  },
  'tween-from.translate-ease': {
    why: 'Speed curve for just the sliding part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween-from.rotate-ease': {
    why: 'Speed curve for just the turning part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween-from.scale-ease': {
    why: 'Speed curve for just the resizing part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween-from.opacity-ease': {
    why: 'Speed curve for just the fading part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween-from.filter-ease': {
    why: 'Speed curve for just the blur and colour-effect part.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween-from.color-ease': {
    why: 'Speed curve for just the text colour change.',
    whenOmitted: 'Uses the main speed curve.',
  },
  'tween-from.background-ease': {
    why: 'Speed curve for just the background colour change.',
    whenOmitted: 'Uses the main speed curve.',
  },
}
