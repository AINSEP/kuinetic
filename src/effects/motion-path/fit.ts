import { frameScheduler, watchElementSize } from '../../core/element-size.js'
import { createJsInstance } from '../../core/instances.js'
import type { Primitive } from '../../core/types.js'
import { ANCHORS, fitPath, parseViewBox } from '../../shared/path/fit.js'
import type { Bounds } from '../../shared/path/fit.js'

function layoutOffset(node: HTMLElement): [number, number] {
  let x = 0
  let y = 0
  let current: HTMLElement | null = node
  while (current) {
    x += current.offsetLeft
    y += current.offsetTop
    current = current.offsetParent as HTMLElement | null
  }
  return [x, y]
}

function mountGuide(node: HTMLElement, doc: Document) {
  const holder = doc.createElement('div')
  holder.className = 'kui-motion-path-guide'
  holder.setAttribute('aria-hidden', 'true')
  const ns = 'http://www.w3.org/2000/svg'
  const svg = holder.appendChild(doc.createElementNS(ns, 'svg'))
  const line = svg.appendChild(doc.createElementNS(ns, 'path'))
  node.before(holder)
  return {
    draw(path: string) {
      // Use the traveller's unanimated layout origin, in the guide's containing block.
      const [nx, ny] = layoutOffset(node)
      const [gx, gy] = layoutOffset(holder)
      svg.style.transform = `translate(${nx - gx}px, ${ny - gy}px)`
      line.setAttribute('d', path)
    },
    remove: () => holder.remove(),
  }
}

export const preparePathFit: NonNullable<Primitive['prepare']> = (el, params, ctx) => {
  const bounds = params.text('viewbox')
  const box = parseViewBox(bounds)
  const node = el as HTMLElement
  const parent = node.parentElement
  const HTMLElementCtor = (ctx.win as Window & { HTMLElement: typeof HTMLElement }).HTMLElement
  if ((bounds && !box) || !parent || !(el instanceof HTMLElementCtor)) {
    ctx.warn('motion-path viewbox expects four finite numbers with positive width and height and an HTML traveller with a containing element')
    return { ...createJsInstance({ activate() {}, destroy() {} }), setupOnly: true }
  }
  const path = params.text('path').replace(/^"|"$/g, '')
  const guide = params.is('guide') ? mountGuide(node, ctx.doc) : undefined
  const [ax, ay] = ANCHORS[params.text('anchor', '0 0')]!
  const fit = (bounds: Bounds): string => {
    const [nx, ny] = layoutOffset(node)
    const [px, py] = layoutOffset(parent)
    return fitPath(path, bounds, {
      parentWidth: parent.clientWidth,
      parentHeight: parent.clientHeight,
      nodeWidth: node.offsetWidth,
      nodeHeight: node.offsetHeight,
      offsetX: nx - px,
      offsetY: ny - py,
      anchor: [ax, ay],
    })
  }
  const measure = (): void => {
    const route = box ? fit(box) : path
    if (box) ctx.style.set('--kui-motion-path', `"${route}"`)
    guide?.draw(route)
  }
  measure()
  const frame = frameScheduler(ctx.win, measure)
  const watch = watchElementSize(ctx.win, frame.request)
  watch.observe(parent)
  watch.observe(node)
  return { ...createJsInstance({
    activate() {},
    destroy() { frame.cancel(); watch.disconnect(); guide?.remove() },
  }), setupOnly: true }
}
