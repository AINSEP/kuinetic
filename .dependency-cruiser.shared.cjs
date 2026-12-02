/**
 * The leaf rule for `src/shared`, in its own pass because it needs a different option than the
 * main config: `tsPreCompilationDeps: true`, so an `import type` edge counts. The main config
 * leaves type-only edges out (they have no runtime existence), but a type edge from `shared` into
 * the DOM-bearing part of `src` is exactly the leak this pass exists to catch, since it drags
 * DOM types into code that must not have them.
 */
module.exports = {
  forbidden: [
    {
      name: 'shared-is-a-leaf',
      severity: 'error',
      comment:
        'src/shared is host-free and imports nothing outside itself: not core, effects or any ' +
        'other src folder, not a Node builtin, not an npm package. See docs/plans/shared-core-0.5.0.md.',
      from: { path: '^src/shared/' },
      to: { pathNot: '^src/shared/' },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.shared.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'types'] },
    doNotFollow: { path: 'node_modules' },
  },
}
