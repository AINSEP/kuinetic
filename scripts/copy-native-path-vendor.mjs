import { cpSync } from 'node:fs'

cpSync(
  new URL('../src/native/path/vendor/', import.meta.url),
  new URL('../dist/native/native/path/vendor/', import.meta.url),
  { recursive: true },
)
