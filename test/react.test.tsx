// @vitest-environment jsdom
import { createRef, StrictMode } from 'react'
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { ATTR } from '../src/core/attrs.js'
import { Kui } from '../src/react/index.js'

// Tells React this is an act()-aware environment, so state and effects flush inside `act`.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('<Kui> — server render', () => {
  it('writes the string through unchanged', () => {
    expect(renderToString(<Kui fx="fade-up 400ms">hi</Kui>)).toBe('<div data-kui="fade-up 400ms">hi</div>')
  })

  it('writes a step as the string an author would have written', () => {
    const html = renderToString(<Kui fx={{ effect: 'fade-up', duration: 400, on: 'enter', distance: '20px' }} />)
    expect(html).toBe('<div data-kui="fade-up 400ms on:enter distance:20px"></div>')
  })

  it('writes an array of steps joined by commas', () => {
    const html = renderToString(<Kui fx={[{ effect: 'fade-up', duration: 600 }, { effect: 'lift' }]} />)
    expect(html).toBe('<div data-kui="fade-up 600ms, lift"></div>')
  })

  it('passes a raw data-kui through', () => {
    expect(renderToString(<Kui data-kui="lift on:hover" />)).toBe('<div data-kui="lift on:hover"></div>')
  })

  it('prefers fx over a raw data-kui', () => {
    expect(renderToString(<Kui fx="fade-up" data-kui="lift" />)).toBe('<div data-kui="fade-up"></div>')
  })

  it('omits the attribute when neither is given', () => {
    expect(renderToString(<Kui />)).toBe('<div></div>')
  })

  it('forwards other props', () => {
    expect(renderToString(<Kui fx="fade-up" id="a" className="b" />)).toBe(
      '<div id="a" class="b" data-kui="fade-up"></div>',
    )
  })
})

describe('<Kui> — in the browser', () => {
  let host: HTMLElement
  let root: Root
  const render = (node: ReactNode) => act(() => root.render(node))

  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  const el = () => host.firstElementChild as HTMLElement

  it('renders children and processes the element on mount', () => {
    const process = vi.spyOn(Animator.prototype, 'processDeclaration')
    render(<Kui fx="fade-up 400ms"><span>child</span></Kui>)
    expect(el().querySelector('span')?.textContent).toBe('child')
    expect(el().getAttribute(ATTR.source)).toBe('fade-up 400ms')
    expect(process).toHaveBeenCalledTimes(1)
    expect(process.mock.calls[0]![0]).toBe(el())
    expect(el().getAttribute(ATTR.state)).not.toBeNull()
  })

  it('processes a raw data-kui the same way', () => {
    render(<Kui data-kui="fade-up" />)
    expect(el().getAttribute(ATTR.state)).not.toBeNull()
  })

  it('does not touch the animator when there is no declaration', () => {
    const process = vi.spyOn(Animator.prototype, 'processDeclaration')
    render(<Kui id="plain" />)
    expect(process).not.toHaveBeenCalled()
    expect(el().hasAttribute(ATTR.source)).toBe(false)
  })

  it('re-processes when fx changes, releasing the old declaration first', () => {
    const process = vi.spyOn(Animator.prototype, 'processDeclaration')
    const reset = vi.spyOn(Animator.prototype, 'reset')
    render(<Kui fx="fade-up" />)
    const first = el()
    render(<Kui fx={{ effect: 'fade-up', duration: 800 }} />)
    expect(el()).toBe(first)
    expect(el().getAttribute(ATTR.source)).toBe('fade-up 800ms')
    expect(reset).toHaveBeenCalledTimes(1)
    expect(reset).toHaveBeenCalledWith(first)
    expect(process).toHaveBeenCalledTimes(2)
  })

  it('does not re-process when a rerender keeps the same declaration', () => {
    const process = vi.spyOn(Animator.prototype, 'processDeclaration')
    render(<Kui fx="fade-up" className="a" />)
    render(<Kui fx="fade-up" className="b" />)
    expect(process).toHaveBeenCalledTimes(1)
  })

  it.each([
    { change: 'unmounts', declaration: { fx: 'fade-up on:manual every:3s' }, next: null, observers: 1 },
    { change: 'loses fx', declaration: { fx: 'fade-up on:manual every:3s' }, next: <Kui />, observers: 1 },
    { change: 'loses data-kui', declaration: { 'data-kui': 'fade-up on:manual every:3s' }, next: <Kui />, observers: 1 },
    {
      change: 'changes data-kui',
      declaration: { 'data-kui': 'fade-up on:manual every:3s' },
      next: <Kui data-kui="fade-up 800ms on:manual every:3s" />,
      observers: 2,
    },
  ])('cancels the cadence timer and disconnects its observer when it $change', ({ declaration, next, observers }) => {
    vi.useFakeTimers()
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    const schedule = vi.spyOn(window, 'setTimeout')
    const cancel = vi.spyOn(window, 'clearTimeout')
    const observe = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      observe = observe
      disconnect = disconnect
    })

    render(<Kui {...declaration} />)
    const mounted = el()
    expect(observe).toHaveBeenCalledTimes(1)
    expect(observe).toHaveBeenCalledWith(mounted)
    expect(disconnect).not.toHaveBeenCalled()
    const cadence = schedule.mock.calls.findIndex(([, delay]) => delay === 3000)
    expect(cadence).toBeGreaterThanOrEqual(0)
    const timer = schedule.mock.results[cadence]!.value
    expect(cancel).not.toHaveBeenCalledWith(timer)

    render(next)

    expect(host.firstElementChild).toBe(next === null ? null : mounted)
    expect(cancel).toHaveBeenCalledWith(timer)
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(observe).toHaveBeenCalledTimes(observers)
    expect(schedule.mock.calls.filter(([, delay]) => delay === 3000)).toHaveLength(observers)
  })

  it('survives StrictMode double-mounting', () => {
    const reset = vi.spyOn(Animator.prototype, 'reset')
    render(
      <StrictMode>
        <Kui fx="fade-up" />
      </StrictMode>,
    )
    expect(reset).toHaveBeenCalled()
    expect(el().getAttribute(ATTR.state)).not.toBeNull()
  })

  it('forwards an object ref, then clears it on unmount', () => {
    const ref = createRef<HTMLDivElement>()
    render(<Kui fx="fade-up" ref={ref} />)
    expect(ref.current).toBe(el())
    act(() => root.render(null))
    expect(ref.current).toBeNull()
  })

  it('forwards a callback ref', () => {
    const seen: Array<HTMLDivElement | null> = []
    render(<Kui fx="fade-up" ref={(node) => {
      seen.push(node)
    }} />)
    expect(seen[0]).toBe(el())
  })

  it('works without a ref', () => {
    render(<Kui fx="fade-up" ref={null} />)
    expect(el().tagName).toBe('DIV')
  })
})
