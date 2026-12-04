// Worklets' own jest mock: the JS-only runtime has no UI runtime holder, which RNGH 3 asks for
// when it installs its bindings. Must be registered before RNGH or Reanimated load.
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'))
