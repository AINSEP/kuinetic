// Reanimated 4's documented Jest setup: wires the shared-value / animated-style test helpers.
// RNGH 3's mocks load from `react-native-gesture-handler/jestSetup` in jest.config.js.
import { setUpTests } from 'react-native-reanimated'

import { answerOs } from './os'

// Jest loads RNGH's compiled entry. Match the context instance that entry's root provides.
jest.mock('react-native-gesture-handler/src/GestureHandlerRootViewContext', () =>
  jest.requireActual('react-native-gesture-handler/lib/module/GestureHandlerRootViewContext'))

setUpTests()
beforeEach(() => answerOs(false))
