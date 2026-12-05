import { AccessibilityInfo } from 'react-native'
import type { EmitterSubscription } from 'react-native'

/**
 * Makes the OS's reduced-motion answer arrive with the subscription itself, as a change event, so
 * a host mounted by a synchronous test is not held waiting for the async first read (hosts hold
 * autoplay until the preference is known). Tests that exercise the cold start spy on
 * `isReduceMotionEnabled` / `addEventListener` themselves.
 */
export function answerOs(reduced: boolean): void {
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, handler: (reduced: boolean) => void) => {
    handler(reduced)
    return { remove() {} } as EmitterSubscription
  }) as typeof AccessibilityInfo.addEventListener)
}
