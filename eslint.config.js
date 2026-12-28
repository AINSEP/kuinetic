import sonarjs from 'eslint-plugin-sonarjs'
import tseslint from 'typescript-eslint'
import globals from 'globals'

/**
 * The second lint pass: only what Oxlint does not have. Oxlint (`.oxlintrc.json`) is the main lint
 * step and holds every other rule, including `complexity`, the size limits and the import and global
 * boundaries. Do not add a rule here that Oxlint can run.
 *
 * - `sonarjs`, including `sonarjs/cognitive-complexity`, capped at 10 and an error. It penalises
 *   *nesting*, which is what actually makes code hard to read; a flat 12-case switch scores low,
 *   three nested loops score high. Many sonarjs rules read types, hence `projectService`. A function
 *   that genuinely needs more must carry an inline `eslint-disable-next-line` with a comment
 *   stating why.
 * - `no-octal` and `no-dupe-args`.
 * - `no-irregular-whitespace` and `@typescript-eslint/no-unused-vars`, where Oxlint's versions are
 *   weaker.
 */
export default tseslint.config(
  // The TypeScript parser and the `@typescript-eslint` plugin, with no rules turned on.
  tseslint.configs.base,
  sonarjs.configs.recommended,
  {
    // Also what makes ESLint lint TypeScript at all: it only visits files some `files` matches.
    files: ['**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}'],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'sonarjs/cognitive-complexity': ['error', 10],
      'no-octal': 'error',
      // Oxlint runs both of these too, but misses cases these catch: irregular whitespace inside
      // template literals and regular expressions, and an unused ambient `declare module`.
      'no-irregular-whitespace': 'error',
      '@typescript-eslint/no-unused-vars': 'error',
      'sonarjs/no-nested-functions': 'off',
    },
  },
  {
    // TypeScript files are excluded: the compiler rejects duplicate parameters there.
    files: ['**/*.{js,mjs,cjs,jsx}'],
    rules: { 'no-dupe-args': 'error' },
  },
  {
    files: ['test/**/*.{ts,tsx}', 'src/advanced/__tests__/**/*.ts'],
    rules: { 'sonarjs/no-duplicate-string': 'off' },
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
    // run under plain Node, not the bundler), so the parser is repointed at plain
    // (non-type-aware) parsing here instead of failing with "not found by the project service".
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
    // silently mis-parsed. `.oxlintrc.json` ignores the same paths.
    ignores: ['node_modules', 'dist', 'test/browser/**', 'examples/**', 'src/native/path/vendor/**'],
  },
)
