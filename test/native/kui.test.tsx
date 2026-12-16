import { createRef, useContext, useLayoutEffect } from 'react'
import type { ComponentRef, ReactElement } from 'react'
import { StyleSheet, Text, TextInput, unstable_TextAncestorContext, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { Kui } from '../../src/native/index'
import type { Reporter } from '../../src/native/index'
import { KuiCompiledContext, KuiContext, KuiDeclarationContext } from '../../src/native/context'
import type { CompiledDeclaration } from '../../src/native/compile/index'
import * as shared from '../../src/shared/fx'
import type { Fx } from '../../src/shared/fx'
import type { ParsedValue } from '../../src/shared/types'

function render(element: ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(element)
  })
  return tree
}

/** Renders `fx` on a `Kui` and returns the ParsedValue the host resolved for the layers below. */
function resolve(props: { fx?: Fx; 'data-kui'?: Fx }, reporter?: Reporter): ParsedValue | undefined {
  let seen: ParsedValue | undefined
  const Probe = () => {
    seen = useContext(KuiDeclarationContext)
    return null
  }
  const node = (
    <Kui {...props}>
      <Probe />
    </Kui>
  )
  const tree = render(reporter ? <Kui.Provider reporter={reporter}>{node}</Kui.Provider> : node)
  act(() => tree.unmount())
  return seen
}

function collector(): Reporter & { messages: string[] } {
  const messages: string[] = []
  return { messages, warn: (message) => {
      messages.push(message)
    } }
}

describe('Kui declarations', () => {
  it('resolves string, array and object spellings to the same ParsedValue', () => {
    const text = 'fade-up 400ms on:enter, zoom-in 250ms at:with'
    const steps = [
      { effect: 'fade-up', duration: 400, on: 'enter' },
      { effect: 'zoom-in', duration: 250, at: 'with' },
    ] as const
    const fromString = resolve({ fx: text })
    expect(fromString?.specs.map((spec) => spec.name)).toEqual(['fade-up', 'zoom-in'])
    expect(fromString?.activation).toBeDefined()
    expect(resolve({ fx: steps })).toEqual(fromString)
    expect(resolve({ 'data-kui': steps })).toEqual(fromString)
    expect(resolve({ fx: steps[0] })).toEqual(resolve({ fx: 'fade-up 400ms on:enter' }))
  })

  it('keeps quoted values and hoisted keys identical across shapes', () => {
    const text = 'fade-up 300ms target:".a .b, .c" cascade:80ms rm:crossfade'
    const fromString = resolve({ fx: text })
    const fromObject = resolve({
      fx: { effect: 'fade-up', duration: 300, target: '.a .b, .c', cascade: '80ms', rm: 'crossfade' },
    })
    expect(fromObject).toEqual(fromString)
    expect(JSON.stringify(fromString)).toContain('.a .b, .c')
    const hoisted = resolve({ fx: { effect: 'fade-up', duration: 300, cascade: '80ms', rm: 'crossfade' } })
    expect(hoisted).toEqual(resolve({ fx: 'fade-up 300ms cascade:80ms rm:crossfade' }))
    expect(hoisted?.cascade).toBe('80ms')
    expect(hoisted?.rm).toBe('crossfade')
  })

  it('has no declaration without fx', () => {
    expect(resolve({})).toBeUndefined()
  })

  it('does not re-normalize for an equal inline object, but does for a changed one', () => {
    const spy = jest.spyOn(shared, 'normalizeFx')
    const view = (ms: number) => <Kui fx={{ effect: 'fade-up', duration: ms }} />
    const tree = render(view(400))
    act(() => tree.update(view(400)))
    act(() => tree.update(view(400)))
    expect(spy).toHaveBeenCalledTimes(1)
    act(() => tree.update(view(500)))
    expect(spy).toHaveBeenCalledTimes(2)
    act(() => tree.update(<Kui />))
    act(() => tree.update(view(500)))
    expect(spy).toHaveBeenCalledTimes(3)
    spy.mockRestore()
  })
})

describe('Kui diagnostics', () => {
  const dev = __DEV__
  afterEach(() => {
    ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev
  })

  it('reports an unknown effect and a parser warning once per mount', () => {
    const reporter = collector()
    const parsed = resolve({ fx: 'nope-effect 400ms, fade-up 400ms nonsense' }, reporter)
    expect(reporter.messages).toContain('unknown effect "nope-effect"')
    for (const warning of parsed!.warnings) expect(reporter.messages).toContain(warning)
    expect(parsed!.warnings.length).toBeGreaterThan(0)
    const again = collector()
    const view = (ms: number) => (
      <Kui.Provider reporter={again}>
        <Kui fx={`nope-effect ${ms}ms`} />
      </Kui.Provider>
    )
    const tree = render(view(400))
    act(() => tree.update(view(500)))
    act(() => tree.update(view(600)))
    expect(again.messages).toEqual(['unknown effect "nope-effect"'])
  })

  it('accepts known catalog names silently', () => {
    const reporter = collector()
    resolve({ fx: 'fade-up 400ms' }, reporter)
    expect(reporter.messages).toEqual([])
  })

  it('data-kui wins over fx and warns once; one prop alone does not warn', () => {
    const reporter = collector()
    const parsed = resolve({ fx: 'fade-up 400ms', 'data-kui': 'zoom-in 250ms' }, reporter)
    expect(parsed?.specs[0]?.name).toBe('zoom-in')
    expect(reporter.messages).toEqual(['both `fx` and `data-kui` are set: `data-kui` wins'])
    const quiet = collector()
    resolve({ fx: 'fade-up 400ms' }, quiet)
    resolve({ 'data-kui': 'zoom-in 250ms' }, quiet)
    expect(quiet.messages).toEqual([])
  })

  it('reports nothing outside dev', () => {
    ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false
    const reporter = collector()
    resolve({ fx: 'nope-effect 400ms', 'data-kui': 'nope-effect 400ms' }, reporter)
    expect(reporter.messages).toEqual([])
  })

  it('falls back to console.warn with a kuinetic: prefix outside a Provider', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    resolve({ fx: 'nope-effect 400ms' })
    expect(warn).toHaveBeenCalledWith('kuinetic: unknown effect "nope-effect"')
    warn.mockRestore()
  })

  it('Provider with no reporter keeps the console default', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    resolve({ fx: 'nope-effect 400ms' })
    render(
      <Kui.Provider>
        <Kui fx="nope-effect 400ms" />
      </Kui.Provider>,
    )
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})

describe('Kui hosts', () => {
  it('forwards ref and View props', () => {
    const ref = createRef<unknown>()
    const tree = render(
      <Kui ref={ref as never} fx="fade-up 400ms" testID="box" accessibilityLabel="card" accessible style={{ opacity: 0.5 }} />,
    )
    const box = tree.root.findByProps({ testID: 'box' })
    expect(box.props.accessibilityLabel).toBe('card')
    expect(box.props.accessible).toBe(true)
    expect(ref.current).not.toBeNull()
    expect(box.props.style).toEqual(expect.objectContaining({ opacity: 0.5 }))
  })

  it('Kui.Text renders Text and forwards its ref', () => {
    const ref = createRef<unknown>()
    const tree = render(
      <Kui.Text ref={ref as never} fx="fade-up 400ms" testID="t">
        hello
      </Kui.Text>,
    )
    expect(tree.root.findAllByType(Text).length).toBeGreaterThan(0)
    expect(tree.root.findByProps({ testID: 't' }).props.children).toBe('hello')
    expect(ref.current).not.toBeNull()
  })

  it('keeps renderer parts off the native host props', () => {
    const tree = render(<Kui testID="box" parts={{ overlay: <Text>Overlay</Text> }} />)
    const paint = tree.root.findAllByType(View).find((node) => node.props.testID === 'box')
    expect(paint?.props.testID).toBe('box')
    expect(paint!.props).not.toHaveProperty('parts')
  })

  it('Provider renders GestureHandlerRootView, flex 1 unless overridden, and provides the reporter', () => {
    const reporter = collector()
    let got: Reporter | undefined
    const Read = () => {
        got = useContext(KuiContext).reporter
      return null
    }
    const tree = render(
      <Kui.Provider reporter={reporter}>
        <Read />
      </Kui.Provider>,
    )
    expect(got).toBe(reporter)
    expect(tree.root.findByType(GestureHandlerRootView).props.style).toEqual({ flex: 1 })
    const styled = render(<Kui.Provider style={{ height: 3 }} />)
    expect(styled.root.findByType(GestureHandlerRootView).props.style).toEqual({ height: 3 })
  })
})

describe('Kui compile wiring', () => {
  function compiled(fx: Fx, reporter: Reporter) {
    let seen: CompiledDeclaration | undefined
    const Probe = () => {
      seen = useContext(KuiCompiledContext)
      return null
    }
    render(
      <Kui.Provider reporter={reporter}>
        <Kui fx={fx}><Probe /></Kui>
      </Kui.Provider>,
    )
    return seen
  }

  it('exposes the compiled declaration and reports its diagnostics once', () => {
    const reporter = collector()
    const result = compiled('fade-up 400ms, zoom-in 250ms at:with, blur-in target:".card"', reporter)
    expect(result?.steps.map((s) => [s.effect, s.startMs, s.support, s.target])).toEqual([
      ['fade-up', 0, 'supported', { kind: 'host' }],
      ['zoom-in', 0, 'supported', { kind: 'host' }],
      ['blur-in', 0, 'unsupported', null],
    ])
    expect(reporter.messages.filter((m) => m.includes('"target"'))).toHaveLength(1)
  })

  it('has no compiled declaration without fx', () => {
    let seen: CompiledDeclaration | undefined = {} as CompiledDeclaration
    const Probe = () => {
      seen = useContext(KuiCompiledContext)
      return null
    }
    render(<Kui><Probe /></Kui>)
    expect(seen).toBeUndefined()
  })
})

it.each([
  ['fade-up on:enter', Kui.Provider],
  ['fade-up, drag-x', Kui.Provider],
  ['fade-up, drag-x', GestureHandlerRootView],
] as const)('keeps the host and an uncontrolled input mounted when changing to %s', (fx, Root) => {
  const mounted = jest.fn()
  const unmounted = jest.fn()
  const host = createRef<ComponentRef<typeof View>>()
  const input = createRef<ComponentRef<typeof TextInput>>()
  function Editor() {
    useLayoutEffect(() => {
      mounted()
      return () => { unmounted() }
    }, [])
    return <TextInput ref={input} defaultValue="draft" />
  }
  const scene = (declaration: string) => (
    <Root><Kui ref={host} fx={declaration} style={{ width: 120 }} testID="editor"><Editor /></Kui></Root>
  )
  const tree = render(scene('fade-up'))
  try {
    const paint = host.current
    const editor = input.current
    expect(editor).not.toBeNull()
    const stable = () => tree.root.findAllByType(View).find((view) =>
      view.props.collapsable === false && view.props.children?.props?.testID === 'editor')
    act(() => editor!.focus())
    const before = stable()
    const beforeStyle = StyleSheet.flatten(before?.props.style)
    act(() => tree.update(scene(fx)))
    expect([mounted.mock.calls.length, unmounted.mock.calls.length]).toEqual([1, 0])
    expect(host.current).toBe(paint)
    expect(input.current).toBe(editor)
    expect(stable()?.instance).toBe(before?.instance)
    expect(beforeStyle).toMatchObject({ width: 120 })
    expect(StyleSheet.flatten(stable()?.props.style)).toMatchObject({ width: 120 })
  } finally {
    act(() => tree.unmount())
  }
})

it('keeps nested Kui.Text inline under a native text ancestor', () => {
  const tree = render(
    <unstable_TextAncestorContext.Provider value={true}>
      <Text>Before <Kui.Text fx="fade-up" testID="inline">inline</Kui.Text> after</Text>
    </unstable_TextAncestorContext.Provider>,
  )
  expect(tree.root.findAllByType(View)).toHaveLength(0)
  expect(tree.root.findAllByType(Text).find((node) => node.props.testID === 'inline')?.props.children).toBe('inline')
  act(() => tree.unmount())
})
