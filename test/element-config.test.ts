// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { readAttributes, resolveConfig, resolveGroupConfig, resolveTimelineHead } from '../src/core/element-config.js'
import { parse } from '../src/core/parse.js'
import { parseToggleActions } from '../src/core/toggle-actions.js'
import type { SegmentHoists } from '../src/core/types.js'

describe('readAttributes', () => {
  it('defaults source to an empty string when the attribute is absent', () => {
    const el = document.createElement('div')
    expect(readAttributes(el).source).toBe('')
  })
})

describe('resolveConfig', () => {
  const attrs = { source: '', on: null, threshold: null }

  it('falls back to time for an unrecognised timeline value', () => {
    const config = resolveConfig(attrs, parse('fade-up timeline:bogus'))
    expect(config.timeline).toBe('time')
  })

  it('uses the explicit intro range and keeps quoted axis/name syntax', () => {
    const range = "range:'cover 45% cover 80%'"
    expect(resolveConfig(attrs, parse(`fade-up timeline:view ${range}`))).toMatchObject({
      timeline: 'view', range: 'cover 45% cover 80%',
    })
    expect(resolveConfig(attrs, parse(`fade-up timeline:'view block --hero entry 0% cover 60%' ${range}`))).toMatchObject({
      timeline: 'view', timelineAxis: 'block', timelineName: '--hero', range: 'cover 45% cover 80%',
    })
  })

  it('accepts any event name in the longhand attribute, not a closed list of six', () => {
    for (const on of ['pointerleave', 'submit', 'cart:updated', 'pointerenter/pointerleave']) {
      const config = resolveConfig({ ...attrs, on }, parse(''))
      expect(config.activation, on).toBe(on)
      expect(config.activationAuthored, on).toBe(true)
    }
  })

  it('carries a longhand from: selector beside its activation', () => {
    const config = resolveConfig({ ...attrs, on: 'submit from:"#signup form"' }, parse(''))
    expect(config.activation).toBe('submit')
    expect(config.activationAuthored).toBe(true)
    expect(config.activationSource).toBe('#signup form')
  })

  it('inline via takes precedence without changing legacy from resolution', () => {
    const longhand = { ...attrs, on: 'click from:#legacy' }
    expect(resolveConfig(longhand, parse('fade-up')).activationSource).toBe('#legacy')
    expect(resolveConfig(longhand, parse('fade-up on:hover')).activationSource).toBeUndefined()
    expect(resolveConfig(longhand, parse('fade-up via:#play'))).toMatchObject({
      activation: 'click', activationSource: '#play',
    })
    const base = resolveConfig(longhand, parse('fade-up on:hover via:#main'))
    const scoped = parse('fade-up target:p on:click via:#group').specs[0]!.hoists
    expect(resolveGroupConfig(base, scoped)).toMatchObject({ activation: 'click', activationSource: '#group' })
    expect(base.activationSource).toBe('#main')
  })

  it('falls back to the default when the longhand holds something unbindable', () => {
    // No reporter here, so a dropped value is silent at this layer by design — `parse.ts` warns
    // for the inline `on:` spelling and `animator.ts` for an event no document recognises.
    const config = resolveConfig({ ...attrs, on: 'a/b/c' }, parse(''))
    expect(config.activation).toBe('enter')
    expect(config.activationAuthored).toBe(false)
  })
})

describe('resolveGroupConfig', () => {
  const attrs = { source: '', on: null, threshold: null }
  const base = resolveConfig(attrs, parse(''))

  it('returns the base config unchanged when the group scoped no hoists at all', () => {
    expect(resolveGroupConfig(base, undefined)).toBe(base)
  })

  it('splits a recognised scoped timeline into its head and range', () => {
    const config = resolveGroupConfig(base, { timeline: 'view 300px' } as SegmentHoists)
    expect(config.timeline).toBe('view')
    expect(config.range).toBe('300px')
  })

  it('overrides only the range without discarding the host axis or name', () => {
    const named = resolveConfig(attrs, parse("fade-up timeline:'scroll inline --row' range:'10% 90%'"))
    expect(resolveGroupConfig(named, { range: '20% 80%' })).toMatchObject({
      timeline: 'scroll', timelineAxis: 'inline', timelineName: '--row', range: '20% 80%',
    })
    expect(resolveGroupConfig(named, { timeline: 'view block' })).toMatchObject({
      timeline: 'view', timelineAxis: 'block', range: '',
    })
    expect(resolveGroupConfig(named, {
      timeline: 'view block entry 0% cover 60%', range: 'cover 45% cover 80%',
    }).range).toBe('cover 45% cover 80%')
    expect(named.range).toBe('10% 90%')
  })

  it('falls back to the base timeline for an unrecognised scoped timeline head', () => {
    const config = resolveGroupConfig(base, { timeline: 'bogus' } as SegmentHoists)
    expect(config.timeline).toBe(base.timeline)
    expect(config.range).toBe('')
  })

  it('parses a scoped actions hoist the same way the longhand attribute does', () => {
    const config = resolveGroupConfig(base, { actions: 'play/pause' } as SegmentHoists)
    expect(config.actions).toEqual(parseToggleActions('play/pause'))
  })
})

it('inherits the host root margin unless a target group overrides it', () => {
  const base = resolveConfig({ source: '', on: null, threshold: null }, parse('fade-up root-margin:20px'))
  expect(resolveGroupConfig(base, {}).rootMargin).toBe('20px')
  expect(resolveGroupConfig(base, { rootMargin: '-8px' }).rootMargin).toBe('-8px')
})

it('keeps a scroll latch on the host and lets a target group turn it off', () => {
  const base = resolveConfig({ source: '', on: null, threshold: null }, parse('parallax-y latch:true'))
  expect(resolveGroupConfig(base, {}).scrollLatch).toBe(true)
  expect(resolveGroupConfig(base, { latch: 'false' }).scrollLatch).toBe(false)
})

describe('resolveTimelineHead', () => {
  it('recognises a valid head', () => {
    expect(resolveTimelineHead('view', 'time')).toBe('view')
  })

  it('falls back to the given default for an unrecognised head', () => {
    expect(resolveTimelineHead('bogus', 'time')).toBe('time')
  })
})
