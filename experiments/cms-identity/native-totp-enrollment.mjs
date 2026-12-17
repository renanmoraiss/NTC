import { withNativeSessionLock } from './native-session-transactions.mjs';
import { matchNativeTotpStep, nativeTotpUri } from './native-totp.mjs';
import { createNativeTotpAdapter } from './native-totp-enrollment.mts';

export { readFactor, recordFailure } from './native-totp-enrollment.mts';

// Internal framework binding; the service composition is typed.
export const createNativeTotpService = createNativeTotpAdapter(withNativeSessionLock, {
  matchNativeTotpStep,
  nativeTotpUri,
});
