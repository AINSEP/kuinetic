import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // Local runs share an 8-core laptop with Chrome, the dev server and agent CLIs; vitest's
    // default (cores - 1 workers) pinned the load at ~6x the core count. CI gets every core.
    // (vitest 2 defaults minWorkers to the core count, so it has to come down with the cap.)
    maxWorkers: process.env.CI ? undefined : 3,
    minWorkers: process.env.CI ? undefined : 1,
    include: ['test/**/*.test.{ts,tsx}', 'src/advanced/__tests__/**/*.test.ts'],
    // `test/native/**` runs under jest-expo (jest.config.cjs), not here.
    exclude: [...configDefaults.exclude, 'test/native/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx,js}'],
      exclude: [
        'src/**/*.d.ts',
        'src/css/**',
        // Type-only, no runtime code to cover.
        'src/core/effect-context.ts',
        'src/core/derived/types.ts',
        'src/shared/fx-value.ts',
        'src/shared/fx-params.generated.ts',
        'src/shared/motion/descriptors.ts',
        // `export {}` only: the leaf's placeholder barrel, no runtime code.
        'src/shared/index.ts',
        // Test files, not product code. They live under `src/` only so `src/advanced/`
        // can colocate its suite, and `coverage.include`'s `src/**` sweeps them up.
        // Grading a test file's own functions measures nothing.
        'src/**/__tests__/**',
        // React Native code cannot run under vitest (no RN runtime in Node). Its coverage is
        // enforced by the native jest job instead.
        'src/native/**',
      ],
      reporter: ['text', 'html', 'lcov'],
      thresholds: {
        branches: 100,
        functions: 100,
        lines: 100,
        statements: 100,
      },
    },
  },
})
