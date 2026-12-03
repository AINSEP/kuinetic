import { createElement, forwardRef, useCallback, useEffect, useRef } from 'react'
import type { ComponentPropsWithoutRef, ForwardedRef } from 'react'
import { Animator } from '../core/animator.js'
import { createRegistry } from '../effects/index.js'
import { fxToSource, normalizeFx } from '../shared/fx.js'
import type { Fx } from '../shared/fx.js'

export interface KuiProps extends ComponentPropsWithoutRef<'div'> {
  /** A `data-kui` string, one step object or an array of steps. Wins over `data-kui`. */
  fx?: Fx
  /** The raw attribute, passed through when `fx` is not given. */
  'data-kui'?: string
}

/** Built on first mount, so importing this module touches nothing and a server render never builds it. */
let animator: Animator | undefined

function sharedAnimator(): Animator {
  animator ??= new Animator({ registry: createRegistry() })
  return animator
}

function assign<T>(ref: ForwardedRef<T>, value: T | null): void {
  if (typeof ref === 'function') ref(value)
  else if (ref) ref.current = value
}

/**
 * A `<div>` that animates from `fx` (or a raw `data-kui`).
 *
 * The attribute is written during render with `fxToSource`, so the server markup already carries
 * it and no `window` or `document` is read. On mount the declaration is handed to the animator,
 * which owns the element until its declaration changes or the component unmounts.
 */
export const Kui = forwardRef<HTMLDivElement, KuiProps>(function Kui(
  { fx, 'data-kui': raw, children, ...rest },
  forwarded,
) {
  const source = fx === undefined ? raw : fxToSource(fx)
  const local = useRef<HTMLDivElement | null>(null)
  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      local.current = node
      assign(forwarded, node)
    },
    [forwarded],
  )

  useEffect(() => {
    if (source === undefined) return undefined
    // Effects run after the commit, so the ref is attached.
    const el = local.current!
    const host = sharedAnimator()
    host.processDeclaration(el, normalizeFx(source))
    return () => host.forget(el)
  }, [source])

  return createElement('div', { ...rest, 'data-kui': source, ref: setRef }, children)
})
