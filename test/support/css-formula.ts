import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * A just-enough CSS value evaluator for carousel.css's own arithmetic: `var()` with fallbacks,
 * `calc`, `min`, `max`, `clamp`, `tan`/`sin` over degrees and `cqi`, with lengths and angles as
 * bare numbers. Not `*.test.ts`, so vitest never collects it.
 */
function balanced(source: string, open: number): number {
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '(') depth++
    else if (source[i] === ')' && --depth === 0) return i
  }
  throw new Error('unbalanced')
}

function topLevel(source: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '(') depth++
    else if (source[i] === ')') depth--
    else if (source[i] === separator && depth === 0) { parts.push(source.slice(from, i).trim()); from = i + 1 }
  }
  parts.push(source.slice(from).trim())
  return parts
}

function resolveVars(source: string, vars: Record<string, string>): string {
  const at = source.indexOf('var(')
  if (at < 0) return source
  const close = balanced(source, at + 3)
  const [name, ...fallback] = topLevel(source.slice(at + 4, close), ',')
  const raw = vars[name!] ?? fallback.join(',')
  return resolveVars(`${source.slice(0, at)}(${resolveVars(raw, vars)})${source.slice(close + 1)}`, vars)
}

/** Evaluate an expression; `cq` is the container's inline size that `1cqi` is a hundredth of. */
export function evaluate(expression: string, vars: Record<string, string>, cq = 0): number {
  const js = resolveVars(expression, vars)
    .replace(/calc\(/g, '(')
    .replace(/cqi/g, '*cq/100')
    .replace(/(\d)(px|deg)/g, '$1')
  const rad = (deg: number): number => (deg * Math.PI) / 180
  const clamp = (low: number, value: number, high: number): number => Math.max(low, Math.min(value, high))
  // eslint-disable-next-line sonarjs/code-eval -- test-only: evaluates arithmetic from this repo's own stylesheet
  return new Function('max', 'min', 'clamp', 'tan', 'sin', 'cq', `return (${js})`)(
    Math.max, Math.min, clamp, (deg: number) => Math.tan(rad(deg)), (deg: number) => Math.sin(rad(deg)), cq,
  ) as number
}

/** The declarations of the first rule whose selector ends in `head` (comments stripped). */
export function ruleDeclarations(file: string, head: string): Record<string, string> {
  const css = readFileSync(join(process.cwd(), file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const start = css.indexOf(head) + head.length
  const block = css.slice(start, css.indexOf('\n  }', start))
  const declarations: Record<string, string> = {}
  let from = 0
  let depth = 0
  for (let i = 0; i < block.length; i++) {
    if (block[i] === '(') depth++
    else if (block[i] === ')') depth--
    else if (block[i] === ';' && depth === 0) {
      const text = block.slice(from, i)
      const colon = text.indexOf(':')
      declarations[text.slice(0, colon).trim()] = text.slice(colon + 1).trim().replace(/\s+/g, ' ')
      from = i + 1
    }
  }
  return declarations
}
