// Reanimated 4's documented Jest setup: wires the shared-value / animated-style test helpers.
// RNGH 3's mocks load from `react-native-gesture-handler/jestSetup` in jest.config.js.
import { setUpTests } from 'react-native-reanimated'

import { answerOs } from './os'

setUpTests()
beforeEach(() => answerOs(false))
