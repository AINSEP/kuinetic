import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    // Local runs share an 8-core laptop with Chrome, the dev server and agent CLIs; vitest's
    // default (cores - 1 workers) pinned the load at ~6x the core count. CI gets every core.
    maxWorkers: process.env.CI ? undefined : 3,
    include: ['test/**/*.test.{ts,tsx}', 'src/advanced/__tests__/**/*.test.ts'],
    // `test/native/**` runs under jest-expo (jest.config.cjs), not here.
    exclude: [...configDefaults.exclude, 'test/native/**'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx,js}'],
      exclude: [
        'src/**/*.d.ts', // Declarations emit no runtime code.
        'src/css/**', // Stylesheets are verified by CSS and browser checks, not JS coverage.
        'src/core/effect-context.ts', // Type-only prepare context.
        'src/core/derived/types.ts', // Type-only derived-value contracts.
        'src/shared/fx-value.ts', // Type-only effect values.
        'src/shared/fx-params.generated.ts', // Generated parameter declarations, not runtime code.
        'src/shared/motion/descriptors.ts', // Type-only motion descriptors.
        'src/shared/catalog/tier.ts', // Type-only catalog tier contract.
        'src/shared/index.ts', // Empty package barrel.
        'src/**/__tests__/**', // Colocated tests are not product code.
        'src/native/**', // Native runtime coverage is enforced by Jest.
      ],
      reporter: ['text', 'html', 'lcov'],
      thresholds: {
        perFile: true,
        branches: 100,
        functions: 100,
        lines: 100,
        statements: 100,
      },
    },
  },
})
