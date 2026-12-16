import { withNativeSessionLock } from './native-session-transactions.mjs';
import { matchNativeTotpStep, nativeTotpUri } from './native-totp.mjs';
import { createNativeTotpServiceCore } from './native-totp-service.mts';

export { readFactor } from './native-mfa-rows.mts';
export { recordFailure } from './native-factor-writes.mts';

// Adaptador interno: nenhuma dependência é fornecida pelo transporte HTTP.
export function createNativeTotpService(payload, context, completion = {}) {
  return createNativeTotpServiceCore(
    (token, work) => withNativeSessionLock(payload, token, work),
    { matchNativeTotpStep, nativeTotpUri },
    context,
    completion,
  );
}
