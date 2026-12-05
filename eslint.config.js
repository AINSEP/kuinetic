import js from '@eslint/js'
import sonarjs from 'eslint-plugin-sonarjs'
import tseslint from 'typescript-eslint'
import globals from 'globals'

/**
 * Complexity gate.
 *
 * Both metrics are capped at 10 and are errors, not warnings — the ceiling is enforced by CI
 * rather than asserted in review. A function that genuinely needs more must carry an inline
 * `eslint-disable-next-line` with a comment stating why; that makes every exception visible in
 * the diff and greppable in the repo.
 *
 * - `complexity` counts independent paths through a function (cyclomatic).
 * - `sonarjs/cognitive-complexity` penalises *nesting*, which is what actually makes code hard
 *   to read; a flat 12-case switch scores low, three nested loops score high.
 */
export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  sonarjs.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      complexity: ['error', 10],
      'sonarjs/cognitive-complexity': ['error', 10],
      'max-depth': ['error', 3],
      'max-params': ['error', 4],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      'sonarjs/no-nested-functions': 'off',
    },
  },
  {
    // `src/shared` is the host-free leaf (docs/plans/shared-core-0.5.0.md): no browser global, and
    // no import from the rest of `src`. `tsconfig.shared.json` rejects DOM types and
    // dependency-cruiser rejects the edge too; this block makes the failure show up in the editor.
    files: ['src/shared/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...Object.keys(globals.browser).map((name) => ({
          name,
          message: 'src/shared is host-free: take what you need as a parameter instead.',
        })),
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/core', '**/core/**', '**/effects', '**/effects/**', '**/showcase', '**/showcase/**',
                '**/advanced', '**/advanced/**', '**/3d', '**/3d/**', '**/browser', '**/browser/**',
                '**/notes', '**/notes/**', '**/react', '**/react/**', '**/native', '**/native/**',
                'node:*',
              ],
              message: 'src/shared is a leaf: it may only import from src/shared.',
            },
          ],
        },
      ],
    },
  },
  {
    // The catalog is the one shared module that gathers every family's descriptors, and the shared
    // showcase family lives in `src/shared/showcase/`. The `**/showcase/**` glob above exists to keep
    // the *web* `src/showcase` out; it cannot tell the two apart by path, so the catalog alone may
    // name it. Every other restricted path still applies, and `shared-is-a-leaf` in
    // `.dependency-cruiser.shared.cjs` checks the resolved target, not the spelling.
    files: ['src/shared/catalog/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/core', '**/core/**', '**/effects', '**/effects/**',
                '**/advanced', '**/advanced/**', '**/3d', '**/3d/**', '**/browser', '**/browser/**',
                '**/notes', '**/notes/**', '**/react', '**/react/**', '**/native', '**/native/**',
                'node:*',
              ],
              message: 'src/shared is a leaf: it may only import from src/shared.',
            },
          ],
        },
      ],
    },
  },
  {
    // `src/native` is the React Native host. It consumes `src/shared` and the RN libraries and
    // nothing else: no web runtime (`core`, `effects`, `browser`, `react`, ...), and no DOM global,
    // since a native app has none. `src/native/tsconfig.json` rejects DOM types too, and
    // dependency-cruiser's `native-only-shared-and-rn` rule checks the resolved target.
    files: ['src/native/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...Object.keys(globals.browser)
          .filter((name) => name !== 'console') // React Native provides `console`.
          .map((name) => ({
          name,
          message: 'src/native has no DOM: use React Native APIs, or take what you need as a parameter.',
        })),
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/core', '**/core/**', '**/effects', '**/effects/**',
                '**/advanced', '**/advanced/**', '**/3d', '**/3d/**', '**/browser', '**/browser/**',
                '**/notes', '**/notes/**', '../react', '../react/**', 'react-dom', 'react-dom/**',
                'node:*',
                '!**/shared/**',
              ],
              message: 'src/native may only import from src/shared and the React Native libraries.',
            },
            {
              // Distinguish the internal and shared showcase families from the web directory.
              regex: '^(?!(?:\\./|.*/(?:shared|native)/)showcase(?:/|$)).*(?:^|/)showcase(?:/|$)',
              message: 'src/native cannot import the web showcase runtime.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['test/**/*.{ts,tsx}', 'src/advanced/__tests__/**/*.ts'],
    rules: {
      'sonarjs/no-duplicate-string': 'off',
      // A thorough `it()`/`describe()` block reads better as one place with all its assertions
      // together than split apart to satisfy a line count; the 60-line cap is a production-code
      // readability signal that doesn't transfer to test bodies the same way.
      'max-lines-per-function': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    // The jest-expo suite drives React through `react-test-renderer`, which React 19 marks
    // deprecated but which RNGH 3's jest utilities and Reanimated's test helpers still target.
    files: ['test/native/**/*.{ts,tsx}'],
    rules: { 'sonarjs/deprecation': 'off' },
  },
  {
    // Plain Node scripts (build tooling, dev server, Playwright-driven verification) — not
    // library source, not bundled, not type-checked as part of the project. `projectService`
    // requires TS-project membership, which these `.mjs` files intentionally have none of (they
    // run under plain Node, not the bundler), so the base `typescript-eslint/base` config's parser
    // is repointed at plain (non-type-aware) parsing here instead of failing with "not found by
    // the project service". `tseslint.configs.recommended`'s rules are all syntactic — none need
    // type info — so they still apply in full; only the parser wiring changes.
    //
    // Globals are both Node's (the scripts themselves) and the browser's (`dev-server.mjs`'s
    // inlined livereload snippet, and every `page.evaluate`/`page.$eval` callback in the
    // Playwright-driven scripts — those callbacks are serialised and run inside the browser page,
    // not Node, even though they live in the same file).
    files: ['scripts/**/*.mjs', 'eslint.config.js', 'jest.config.cjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
      parserOptions: { projectService: false, project: false },
    },
    rules: {
      // These scripts intentionally resolve `npm`/`npx` via PATH rather than an absolute path —
      // see browser-harness.mjs's `loadChromium` doc comment, which rejects hardcoding an
      // absolute path for the same class of command as unrunnable outside one machine. They're
      // internal build/verification tooling invoked with fixed, hardcoded arguments in a trusted
      // dev/CI environment, not processing untrusted input, so PATH-based resolution is the
      // correct tradeoff here rather than the injection risk this rule guards against elsewhere.
      'sonarjs/no-os-command-from-path': 'off',
    },
  },
  {
    // `test/browser/**/*.mjs` sits under `test/`, so `npm run lint`'s `test` argument would
    // otherwise pull it in as TS-project-checked source; it's plain-Node Playwright suites on the
    // same footing as `scripts/`, just not in scope for this pass. Keep it ignored rather than
    // silently mis-parsed.
    ignores: ['node_modules', 'dist', 'test/browser/**', 'examples/**', 'src/native/path/vendor/**'],
  },
)
