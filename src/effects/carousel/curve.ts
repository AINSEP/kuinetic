import type { Cleanup } from '../../core/types.js'
import type { DeckAttachment } from './deck.js'

const STRIPS = 12

/** A replaced image has one plane. Give CSS a plane for each strip, all sampling the same image. */
function mountStrips(image: HTMLImageElement): Cleanup {
  const doc = image.ownerDocument
  const mesh = doc.createElement('span')
  mesh.setAttribute('data-kui-curve-mesh', '')
  mesh.setAttribute('aria-hidden', 'true')
  for (let index = 0; index < STRIPS; index++) {
    const strip = doc.createElement('span')
    strip.style.setProperty('--kui-curve-strip', String(index))
    mesh.append(strip)
  }
  image.after(mesh)

  const clear = (): void => mesh.removeAttribute('style')
  const sync = (): void => {
    if (image.currentSrc && image.naturalWidth > 0) {
      mesh.style.setProperty('--kui-curve-image', `url(${JSON.stringify(image.currentSrc)})`)
    } else clear()
  }
  image.addEventListener('load', sync)
  image.addEventListener('error', clear)
  sync()
  return () => {
    image.removeEventListener('load', sync)
    image.removeEventListener('error', clear)
    mesh.remove()
  }
}

export function createCurveAttachment(warn: (message: string) => void): DeckAttachment {
  const strips = new Map<HTMLImageElement, Cleanup>()
  let warned = false
  function slideImage(node: Element): HTMLImageElement | null {
    if (!warned && node.localName === 'img') {
      warned = true
      warn('carousel shape:curve leaves direct images flat. Wrap each <img> in a <figure> to curve it.')
    }
    return node.querySelector<HTMLImageElement>(':scope > img')
  }

  return {
    render(nodes) {
      const images = new Set<HTMLImageElement>()
      for (const node of nodes) {
        const image = slideImage(node)
        if (image) images.add(image)
      }
      for (const [image, release] of strips) {
        if (images.has(image)) continue
        release()
        strips.delete(image)
      }
      for (const image of images) {
        if (!strips.has(image)) strips.set(image, mountStrips(image))
      }
    },
    release() {
      for (const release of strips.values()) release()
      strips.clear()
    },
  }
}
