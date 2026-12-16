// The React Native contract suite. vitest cannot host RN (no RN runtime in Node), so
// `test/native/**` runs here under jest-expo and vitest.config.ts excludes that folder.
// Coverage grades `src/native/**` at 100%, replacing the vitest grading commit 1 excluded.
/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  rootDir: '.',
  // Reanimated 4 / Worklets 0.13 resolve their web-flavoured JS-only runtime under jest.
  resolver: require.resolve('react-native-reanimated/jest/resolver'),
  // Source imports keep their `.js` specifiers (as Metro and the emit need); jest resolves the .ts/.tsx.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  testMatch: ['<rootDir>/test/native/**/*.test.{ts,tsx}'],
  setupFiles: ['<rootDir>/test/native/setup-worklets.ts', 'react-native-gesture-handler/jestSetup'],
  setupFilesAfterEnv: ['<rootDir>/test/native/setup.ts'],
  testResultsProcessor: '<rootDir>/scripts/native-catalog-results.mjs',
  collectCoverageFrom: [
    'src/native/**/*.{ts,tsx,js}',
    '!src/native/**/*.d.ts', // Declarations emit no runtime code.
    '!src/native/fx-params.generated.ts', // Generated parameter declarations, not runtime code.
    '!src/native/fx.ts', // Type-only native effect declarations.
    '!src/native/index.ts', // Pure re-export barrel; verify:native loads the published entry in Metro.
    '!src/native/path/vendor/**', // Vendored upstream code and its declarations, including the shipped JS.
  ],
  // Jest evaluates a glob against each matched file. A directory prefix would aggregate them.
  coverageThreshold: {
    './src/native/**/*.{ts,tsx,js}': { branches: 100, functions: 100, lines: 100, statements: 100 },
  },
}
