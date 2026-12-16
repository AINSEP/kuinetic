// Reanimated ships this matcher's typing only in a platform file the test tsconfig does not resolve.
declare namespace jest {
  interface Matchers<R> {
    toHaveAnimatedStyle(style: Record<string, unknown>[] | Record<string, unknown>): R
  }
}
