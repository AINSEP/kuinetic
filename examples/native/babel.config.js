// The Reanimated 4 plugin lives in react-native-worklets; it must be listed last. It is what turns
// the `'worklet'` directives in `kuinetic/native`'s emitted JS into UI-thread code.
module.exports = function (api) {
  api.cache(true)
  return {
    presets: ['babel-preset-expo'],
    plugins: ['react-native-worklets/plugin'],
  }
}
