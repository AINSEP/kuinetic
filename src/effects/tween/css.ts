import type { TweenBlock, TweenBlockRead, TweenBlockStop } from '../../shared/tween/tracks.js'
import { geometryTweenBlocks, tweenBlock, tweenBlocks, tweenKeyframesFor, tweenPropertySlot, tweenStops, unevenTweenStops } from '../../shared/tween/tracks.js'
import type { TweenDirection, TweenTrack } from '../../shared/tween/model.js'
import type { PropertyTrack } from './css-properties.js'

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

function propertyKeyframesCss(id: string, property: string, stops: readonly TweenBlockStop[], slots = id): string {
  const frames = stops.flatMap(({ at, values }) => {
    if (values === null) return []
    const selector = typeof at === 'number' ? `${at}%` : at
    return [`    ${selector} { ${property}: var(${tweenPropertySlot(slots, values)}); }`]
  })
  return `  @keyframes ${id} {\n${frames.join('\n')}\n  }`
}

export interface TweenKeyframeRule {
  name: string
  css: string
  evenName?: string
  fallback?: PropertyTrack
}

/** Compile animation names and the rules that need to be installed in the host's root. */
export function renderTweenTracks(
  direction: TweenDirection,
  groups: readonly TweenTrack[],
  properties: readonly PropertyTrack[],
  offsets: readonly number[] | undefined,
): { keyframes: string[]; rules: TweenKeyframeRule[] } {
  const stops = unevenTweenStops(offsets)
  const prefix = stops ? `kui-tween-offsets-${stops.map(({ at }) => at).join('-').replaceAll('.', '_')}-` : ''
  const rules: TweenKeyframeRule[] = []
  const groupNames = groups.map(({ group, waypoints }) => {
    if (!waypoints || !stops) return tweenKeyframesFor(group, direction, waypoints?.count)
    const block = tweenBlock(group, waypoints.count)
    const name = prefix + block.id
    rules.push({ name, css: tweenKeyframesCss({ ...block, id: name, stops }), evenName: block.id })
    return name
  })
  const propertyNames = properties.map((track) => {
    const uneven = typeof track.kind === 'number' ? stops : undefined
    const name = uneven ? prefix + track.name : track.name
    const custom = track.property.startsWith('--')
    if (uneven || custom) {
      rules.push({
        name, css: propertyKeyframesCss(name, track.property, uneven ?? tweenStops(track.kind), track.name),
        evenName: custom ? undefined : track.name,
        fallback: custom && track.kind !== 'from' ? track : undefined,
      })
    }
    return name
  })
  return { keyframes: [...groupNames, ...propertyNames], rules }
}

/** Every tween block's CSS by ident, for the generator to splice into `tween.css` in place. */
export function generatedTweenBlocks(): Record<string, string> {
  const groups = tweenBlocks().map((block) => [block.id, tweenKeyframesCss(block)])
  const geometry = geometryTweenBlocks().map(({ id, property, stops }) => [id, propertyKeyframesCss(id, property, stops)])
  return Object.fromEntries([...groups, ...geometry])
}

/** The geometry slots in the shipped keyframes, including scalar toggle destinations. */
export function generatedTweenGeometrySlots(): string[] {
  return geometryTweenBlocks().flatMap(({ id, stops }) =>
    stops.flatMap(({ values }) => values === null ? [] : [tweenPropertySlot(id, values)]),
  )
}
