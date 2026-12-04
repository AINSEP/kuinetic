/**
 * The platform-free core of kUInetic.
 *
 * Everything under `src/shared` is a leaf: it imports nothing from the rest of `src`, and it uses
 * no DOM, Node or browser API. `tsconfig.shared.json` (no DOM lib, no ambient types), an ESLint
 * block and a dependency-cruiser pass each enforce that, so a React Native renderer can later
 * consume it without a browser.
 *
 * `src/core` keeps thin re-export shims over whatever lives here, so the web library's public
 * API does not change as code moves in.
 */
export {}
