import type { EventSourceBindings } from './event-sources.js'
import type { Cleanup } from './types.js'

type InputEvent = Event & {
  pointerType?: string
  sourceCapabilities?: { firesTouchEvents?: boolean } | null
}

export function isTouchEvent(event?: InputEvent): boolean {
  return event?.pointerType === 'touch' || event?.sourceCapabilities?.firesTouchEvents === true
}

/** Add touch taps to a named hover without treating touch pointer crossings as hover. */
export function bindHover(
  bindings: EventSourceBindings,
  sources: readonly Element[],
  { enter, leave }: { enter(): void; leave?: () => void },
): Cleanup {
  const releases = sources.map((source) => bindHoverSource(bindings, source, enter, leave))
  return () => { for (const release of releases) release() }
}

function bindHoverSource(
  bindings: EventSourceBindings,
  source: Element,
  enter: () => void,
  leave?: () => void,
): Cleanup {
  const sources = [source]
  let tapped = false
  let touchPress = false
  const hover = (run: () => void) => (event?: Event): void => {
    if (isTouchEvent(event)) return
    // Touch can focus a control before its click, even on browsers whose focus event has no
    // sourceCapabilities. Keyboard focus is still allowed to reveal it independently.
    if (touchPress && event?.type.startsWith('focus') && !(event.target as Element).matches(':focus-visible')) return
    tapped = false
    run()
  }
  const tap = (event?: Event): void => {
    // A touch-origin click confirms a tap. The pointerdown record also covers browsers that
    // report a tap as an ordinary MouseEvent.
    const touch = isTouchEvent(event) || (touchPress && (event as MouseEvent).detail > 0)
    touchPress = false
    if (!touch) return
    if (leave && tapped) {
      tapped = false
      leave()
      return
    }
    tapped = true
    enter()
  }
  const releases = [
    bindings.bind({ sources, types: ['pointerenter', 'focusin'], run: hover(enter) }),
    bindings.bind({ sources, types: ['click'], run: tap, keyboardClick: false }),
    bindings.bind({ sources, types: ['pointerdown', 'pointercancel'], run: (event) => {
      touchPress = event?.type === 'pointerdown' && isTouchEvent(event)
    } }),
  ]
  if (leave) releases.push(bindings.bind({ sources, types: ['pointerleave', 'focusout'], run: hover(leave) }))
  return () => {
    for (const release of releases) release()
  }
}
