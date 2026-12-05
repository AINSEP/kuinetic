import { useCallback, useLayoutEffect, useRef } from 'react'

/** Coalesce committed layouts and discard queued work when the measuring host detaches. */
export function useLayoutFrame(flush: () => void) {
  const state = useRef<{ flush: () => void; frame?: number; generation?: object }>({ flush }).current
  useLayoutEffect(() => { state.flush = flush })
  useLayoutEffect(() => {
    state.generation = {}
    return () => {
      state.generation = undefined
      if (state.frame !== undefined) globalThis.cancelAnimationFrame(state.frame)
      state.frame = undefined
    }
  }, [state])
  return useCallback(() => {
    const generation = state.generation
    if (!generation || state.frame !== undefined) return
    state.frame = globalThis.requestAnimationFrame(() => {
      if (state.generation !== generation) return
      state.frame = undefined
      state.flush()
    })
  }, [state])
}
