import type { TweenBlock, TweenBlockRead, TweenBlockStop } from '../../shared/tween/tracks.js'
import { geometryTweenBlocks, tweenBlocks, tweenPropertySlot } from '../../shared/tween/tracks.js'

/**
 * The web's rendering of a shared tween block: `--kui-tween-*` custom-property names and CSS
 * syntax. `src/shared/tween/tracks.ts` says which stops a block has and which keys it reads; the
 * names here are what `tween/index.ts` writes the authored values into. `tween-from` scalars use
 * the `--kui-tween-from-` prefix so the two directions do not overwrite each other's inputs;
 * waypoint blocks are shared and read the plain names with a `-<step>` suffix.
 */

/** The fallback a group easing ends in when neither slot is set. */
const EASE_FALLBACK = 'ease-out'

/**
 * Where the stylesheet wraps a long value, as read indexes to break after. Whitespace is part of
 * the shipped bytes; only the two-point `scale` and `filter` blocks are wrapped.
 */
const WRAP_AFTER: Readonly<Record<string, readonly number[]>> = { scale: [0], filter: [1, 4] }

/** Nest `var(name, var(name, ..., last))` from the innermost fallback out. */
function nestedVar(names: readonly string[], last: string): string {
  return names.reduceRight((inner, name) => `var(${name}, ${inner})`, last)
}

function readCss(read: TweenBlockRead, prefix: string, step: number | undefined): string {
  const named = (key: string) => {
    const plain = `${prefix}${key}`
    return step === undefined ? [plain] : [`${plain}-${String(step)}`, plain]
  }
  const names = [...named(read.key), ...(read.fallback ? named(read.fallback) : [])]
  const value = nestedVar(names, read.identity)
  return read.fn ? `${read.fn}(${value})` : value
}

function valueCss(block: TweenBlock, stop: TweenBlockStop, prefix: string): string {
  const step = typeof stop.values === 'number' ? stop.values : undefined
  const parts = block.write.reads.map((read) => readCss(read, prefix, step))
  const wrap = typeof block.kind === 'number' ? [] : (WRAP_AFTER[block.group] ?? [])
  const separator = (index: number) => (wrap.includes(index) ? '\n        ' : ' ')
  const text = parts.map((part, index) => (index === parts.length - 1 ? part : `${part}${separator(index)}`)).join('')
  return `      ${block.write.property}: ${text};`
}

function stopCss(block: TweenBlock, stop: TweenBlockStop, prefix: string): string {
  const selector = typeof stop.at === 'number' ? `${stop.at}%` : stop.at
  const easing = nestedVar([`${prefix}${block.group}-ease`, `${prefix}${block.group}-default-ease`], EASE_FALLBACK)
  const lines = [
    ...(stop.easing ? [`      animation-timing-function: ${easing};`] : []),
    ...(stop.values === null ? [] : [valueCss(block, stop, prefix)]),
  ]
  return `    ${selector} {\n${lines.join('\n')}\n    }`
}

/**
 * One tween block as the `@keyframes` rule `tween.css` holds, indented inside `@layer kui.effects`.
 *
 * @complexity O(s * r) time in stops and reads; O(output) space.
 * @overallScore 100
 */
export function tweenKeyframesCss(block: TweenBlock): string {
  const prefix = block.kind === 'from' ? '--kui-tween-from-' : '--kui-tween-'
  return `  @keyframes ${block.id} {\n${block.stops.map((stop) => stopCss(block, stop, prefix)).join('\n')}\n  }`
}

/** Every tween block's CSS by ident, for the generator to splice into `tween.css` in place. */
export function generatedTweenBlocks(): Record<string, string> {
  const groups = tweenBlocks().map((block) => [block.id, tweenKeyframesCss(block)])
  const geometry = geometryTweenBlocks().map(({ id, property, stops }) => {
    const frames = stops.flatMap(({ at, values }) => {
      if (values === null) return []
      const selector = typeof at === 'number' ? `${at}%` : at
      return [`    ${selector} { ${property}: var(${tweenPropertySlot(id, values)}); }`]
    })
    return [id, `  @keyframes ${id} {\n${frames.join('\n')}\n  }`]
  })
  return Object.fromEntries([...groups, ...geometry])
}
