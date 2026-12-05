import { processColor, StyleSheet } from 'react-native'
import type { StyleProp } from 'react-native'
import { fillEndpoint, planTween, scaleAxisEndpoint } from '../../shared/tween/model.js'
import type { TweenEndpoint, TweenTrack } from '../../shared/tween/model.js'
import { TWEEN_GROUP_CHANNELS, TWEEN_VOCABULARY } from '../../shared/tween/properties.js'
import type { TweenGroup } from '../../shared/tween/properties.js'
import { TWEEN_GROUP_WRITES } from '../../shared/tween/tracks.js'
import { MAX_WAYPOINTS } from '../../shared/tween/waypoints.js'
import { filterValues } from '../media/filters.js'
import type { FilterName, FilterTrack } from '../media/filters.js'
import type { ResolvedEffect } from './resolve.js'
import { quantity, REST } from './styles.js'
import type { Kind, Quantity } from './styles.js'
import type { StyleChannel, StyleChannelTrack, StyleTrack } from './types.js'

const SLOTS = {
  x: 'translateX', y: 'translateY', z: 'translateZ', rotate: 'rotate', opacity: 'opacity',
  'scale-x': 'scaleX', 'scale-y': 'scaleY', color: 'color',
  'background-color': 'backgroundColor', 'border-radius': 'borderRadius',
} as const satisfies Record<string, StyleChannel>
type Key = keyof typeof SLOTS
const GROUP_KEYS: Record<Exclude<TweenGroup, 'filter'>, Key[]> = {
  translate: ['x', 'y', 'z'], rotate: ['rotate'], scale: ['scale-x', 'scale-y'],
  opacity: ['opacity'], color: ['color'], background: ['background-color'], 'border-radius': ['border-radius'],
}
const KEY_BY_SLOT = Object.fromEntries(Object.entries(SLOTS).map(([key, slot]) => [slot, key]))

function endsOf(endpoints: Record<string, TweenEndpoint>, key: Key): TweenEndpoint {
  return key === 'scale-x' || key === 'scale-y' ? scaleAxisEndpoint(endpoints, key) : endpoints[key] ?? {}
}

/** The shared model pads lists. A rejected waypoint falls back to the key's plain value or identity. */
function framesOf(track: TweenTrack, accepted: Map<string, (string | undefined)[]>, plain: Record<string, string>) {
  const keys = new Set([...Object.keys(track.endpoints), ...accepted.keys()])
  return Array.from({ length: track.waypoints!.count }, (_, index) =>
    Object.fromEntries(Array.from(keys, (key) => [
      key, fillEndpoint({ from: accepted.get(key)?.[index] ?? plain[key] }, TWEEN_VOCABULARY[key]!.identity),
    ])))
}

function nativeValue(key: Key, raw: string | number): ReturnType<typeof quantity> {
  const { type } = TWEEN_VOCABULARY[key]!
  if (type !== 'color') return quantity(String(raw), type as Kind)
  const color = processColor(raw)
  // RN returns ARGB. Reanimated's interpolation takes RGBA.
  if (typeof color === 'number') return { value: { value: ((color << 8) | (color >>> 24)) >>> 0, unit: 'color' } }
  return { why: `"${raw}" is not a static native color` }
}

function channelOf(key: Key, authored: (string | undefined)[], problems: string[]): StyleChannelTrack[] {
  const channel = SLOTS[key]
  let unit: Quantity['unit'] | undefined
  const stops = authored.flatMap((raw, index) => {
    if (raw === undefined) return []
    const parsed = nativeValue(key, raw)
    if ('why' in parsed) {
      problems.push(`parameter "${key}": ${parsed.why}`)
      return []
    }
    const value = parsed.value
    if (value.value !== 0 || value.unit !== 'px') {
      if (unit !== undefined && unit !== value.unit) problems.push(`parameter "${key}" mixes "${unit}" and "${value.unit}"`)
      unit = value.unit
    }
    return [{ at: index / (authored.length - 1), value: value.value }]
  })
  return stops.length ? [{ channel, unit: unit ?? 'px', stops }] : []
}

function groupChannels(track: TweenTrack & { group: Exclude<TweenGroup, 'filter'> }, accepted: Map<string, (string | undefined)[]> | undefined, effect: ResolvedEffect, problems: string[]) {
  const frames = accepted && framesOf(track, accepted, effect.tween!.params)
  return GROUP_KEYS[track.group].flatMap((key) => {
    const { from, to } = endsOf(track.endpoints, key)
    const values = frames ? frames.map((frame) => endsOf(frame, key).from) : [from, to]
    return channelOf(key, values, problems)
  })
}

function perspectiveOf(authored: string, problems: string[]): number {
  if (authored === '') return 0
  const parsed = quantity(authored, 'length')
  if ('value' in parsed && parsed.value.unit === 'px' && parsed.value.value > 1) return parsed.value.value
  problems.push('parameter "perspective" must be a native length greater than 1px')
  return 0
}

export function prepareTween(effect: ResolvedEffect): { track: StyleTrack; channels: string[]; problems: string[] } {
  const { direction, ...read } = effect.tween!
  const problems: string[] = []
  const prefix = (message: string) => `"${effect.spec.name}": ${message}`
  const tooLong = read.values.find(([, values]) => values.length > MAX_WAYPOINTS)
  if (tooLong) return {
    track: { channels: [] }, channels: [],
    problems: [prefix(`"${tooLong[0]}" has ${tooLong[1].length} waypoints — at most ${MAX_WAYPOINTS} are supported`)],
  }
  const plan = planTween(direction, { ...read, params: effect.spec.params }, effect.spec.easing, (message) => effect.diagnostics.push(prefix(message)))
  if (plan.toggle.requested && !plan.toggle.eligible) effect.diagnostics.push(prefix('toggle:true needs a scalar tween'))
  const channels: string[] = []
  const groups: NonNullable<StyleTrack['tween']>['groups'] = []
  let filter: FilterTrack | undefined
  const stops = plan.tracks.flatMap((track) => {
    const accepted = plan.accepted.get(track.group)
    const index = groups.length
    if (track.group === 'filter') {
      const frames = accepted && framesOf(track, accepted, read.params)
      const ops = TWEEN_GROUP_WRITES.filter.reads.flatMap(({ key }) => {
        const endpoint = frames ? frames[0]![key] : track.endpoints[key]
        if (!endpoint) return []
        const name = key as FilterName
        const values = frames ? frames.map((frame) => frame[key]!.from) : [endpoint.from, endpoint.to]
        return [{ name, values: filterValues(name, values, problems) }]
      })
      if (ops.length === 0) return []
      filter = { ops, group: index }
    }
    const painted = track.group === 'filter' ? [] : groupChannels({ ...track, group: track.group }, accepted, effect, problems)
    if (painted.length === 0 && track.group !== 'filter') return []
    groups.push({ ease: track.easing.group ?? effect.ease, intervals: (track.waypoints?.count ?? 2) - 1 })
    channels.push(TWEEN_GROUP_CHANNELS[track.group])
    return painted.map((channel) => ({ ...channel, group: index }))
  })
  const perspective = perspectiveOf(effect.params.perspective!, problems)
  if (stops.some(({ channel }) => channel === 'translateZ') && perspective === 0) {
    problems.push('parameter "z" requires a projection (set "perspective")')
  }
  const origin = effect.params.origin
  if (origin) channels.push('transform-origin')
  return {
    track: { channels: stops, ...(filter && { filter }), ...(origin && { origin }), tween: { groups, toggle: plan.toggle.eligible, perspective } },
    channels, problems: problems.map(prefix),
  }
}

function baseValue(track: StyleChannelTrack, flat: Record<string, unknown>, transforms: Record<string, unknown>[]) {
  const { channel } = track
  const scaleAxis = channel === 'scaleX' || channel === 'scaleY'
  // The painter walks backwards and splits the first uniform scale it meets for any open axis.
  const slot = transforms.find((entry) => Object.hasOwn(entry, channel) || (scaleAxis && Object.hasOwn(entry, 'scale')))
  const raw = slot?.[channel] ?? slot?.scale ?? flat[channel]
  if (raw === undefined) return { value: { value: REST[channel], unit: track.unit } }
  if (typeof raw !== 'number' && typeof raw !== 'string') return { why: 'the host style is not static' }
  return nativeValue(KEY_BY_SLOT[channel] as Key, raw)
}

/** Bind the untouched end of each scalar tween to this host. A controller can attach to different bases. */
export function bindTweenStyle(track: StyleTrack, style: StyleProp<object>, problems: string[]): StyleTrack {
  const flat = StyleSheet.flatten(style) as Record<string, unknown> | undefined ?? {}
  const transforms: Record<string, unknown>[] = Array.isArray(flat.transform) ? [...flat.transform].reverse() : []
  const channels = track.channels.map((channel) => {
    if (channel.stops.length > 1) return channel
    const authored = channel.stops[0]!
    const base = baseValue(channel, flat, transforms)
    if ('why' in base) {
      problems.push(`channel "${channel.channel}": ${base.why}`)
      return channel
    }
    const { value, unit } = base.value
    if (unit !== channel.unit && value !== 0 && authored.value !== 0) {
      problems.push(`channel "${channel.channel}" mixes "${unit}" from the host and "${channel.unit}" from the tween`)
      return channel
    }
    const ends = fillEndpoint(authored.at === 0 ? { from: String(authored.value) } : { to: String(authored.value) }, String(value))
    return {
      ...channel, unit: authored.value === 0 ? unit : channel.unit,
      stops: [{ at: 0, value: Number(ends.from) }, { at: 1, value: Number(ends.to) }],
    }
  })
  return { ...track, channels }
}
