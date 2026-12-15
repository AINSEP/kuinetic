import type { PrepareContext } from '../../core/effect-context.js'
import { frameScheduler } from '../../core/element-size.js'

/** Marks a row's extra image. It is never a slide, whatever selector the deck was given. */
export const ROW_COPY_ATTR = 'data-kui-row-copy'
export const RING_COPY_ATTR = 'data-kui-ring-copy'

/** Copy only an image's visuals, never its IDs, effects or semantics. */
export function copySlideImage(image: HTMLImageElement): HTMLImageElement {
  const copy = image.ownerDocument.createElement('img')
  copy.src = image.currentSrc || image.src
  copy.className = image.className
  copy.style.cssText = image.style.cssText
  for (const name of Array.from(copy.style)) if (name.startsWith('--kui-')) copy.style.removeProperty(name)
  copy.alt = ''
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  return copy
}

export function repeatDirectImages(host: Element, originals: readonly Element[], sets: number, warn: PrepareContext['warn']): Element[] {
  if (sets <= 1 || !originals.length) return []
  if (originals.some(node => node.localName !== 'img' || !host.isSameNode(node.parentElement))) {
    warn('carousel copies: supports direct images only; keeping the original set.')
    return []
  }
  const copies = Array.from({ length: sets - 1 }, () => originals.map(original => {
    const copy = copySlideImage(original as HTMLImageElement)
    for (const name of ['src', 'srcset', 'sizes', 'width', 'height', 'loading', 'decoding', 'dir']) {
      if (original.hasAttribute(name)) copy.setAttribute(name, original.getAttribute(name)!)
    }
    copy.draggable = false
    copy.setAttribute('inert', '')
    copy.setAttribute(RING_COPY_ATTR, '')
    return copy
  })).flat()
  host.append(...copies)
  return copies
}

/** Slide membership and fixed-size image sources can change without a resize. */
export function watchRowChanges(host: Element, ctx: PrepareContext, refresh: () => void, watchSources: boolean) {
  const frame = frameScheduler(ctx.win, refresh)
  const original = (node: Node): boolean => node.nodeType === 1
    && !(node as Element).hasAttribute(ROW_COPY_ATTR) && !(node as Element).hasAttribute(RING_COPY_ATTR)
  const Observer = (ctx.win as Window & { MutationObserver?: typeof MutationObserver }).MutationObserver
  const observer = Observer ? new Observer(records => {
    const changed = records.some(record => {
      if (record.type === 'attributes') return original(record.target)
      return record.target === host && [...record.addedNodes, ...record.removedNodes].some(original)
    })
    if (changed) frame.request()
  }) : undefined
  observer?.observe(host, watchSources
    ? { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'sizes', 'dir'] }
    : { childList: true })
  const load = (event: Event): void => { if (original(event.target as Element)) frame.request() }
  if (watchSources) host.addEventListener('load', load, true)
  return () => {
    observer?.disconnect()
    if (watchSources) host.removeEventListener('load', load, true)
    frame.cancel()
  }
}

/** Fresh image visuals only: never duplicate links, IDs, effects or semantic slides. */
export function createRowCopies(host: Element, ctx: PrepareContext) {
  let copies: HTMLImageElement[] = []
  let warned = false
  const clear = (): void => {
    for (const copy of copies) copy.remove()
    copies = []
  }
  return {
    clear,
    measure(slides: readonly HTMLElement[], widths: number[], cycle: number, required: number): HTMLImageElement[] {
      clear()
      if (!slides.length || cycle <= 0) return copies
      if (slides.some(slide => slide.localName !== 'img')) {
        if (!warned) ctx.warn('carousel-loop copies:auto supports direct images only; keeping the original strip.')
        warned = true
        return copies
      }
      const turns = Math.max(0, Math.ceil(required / cycle) - 1)
      if (turns > 32) return copies
      const heights = slides.map(slide => slide.offsetHeight)
      for (let turn = 0; turn < turns; turn++) {
        slides.forEach((slide, index) => {
          const copy = copySlideImage(slide as HTMLImageElement)
          copy.style.boxSizing = 'border-box'
          copy.style.width = `${widths[index]}px`
          copy.style.height = `${heights[index]}px`
          copy.setAttribute(ROW_COPY_ATTR, '')
          host.append(copy)
          copies.push(copy)
        })
      }
      return copies
    },
  }
}
