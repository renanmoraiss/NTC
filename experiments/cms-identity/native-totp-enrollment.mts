import {
  createNativeTotpServiceCore,
  type NativeSessionLock,
  type NativeTotpCompletion,
  type NativeTotpContext,
  type NativeTotpProfile,
} from './native-totp-service.mts';
import type { NativeLockedSession } from './native-mfa-rows.mts';
import type { SessionSqlClient } from './native-session-execution.mts';

export { readFactor } from './native-mfa-rows.mts';
export { recordFailure } from './native-factor-writes.mts';

type FrameworkLock<P extends object> = <T>(
  payload: P,
  token: unknown,
  work: (client: SessionSqlClient, session: NativeLockedSession) => Promise<T>,
) => Promise<T>;

// The framework lock is bound once by trusted code, not by HTTP input.
export function bindNativeFactorLock<P extends object>(
  withLock: FrameworkLock<P>,
  payload: P,
): NativeSessionLock {
  return (token, work) => withLock(payload, token, work);
}

export function createNativeTotpAdapter<P extends object>(
  withLock: FrameworkLock<P>,
  profile: NativeTotpProfile,
) {
  return function createNativeTotpService<A = never, B = never>(
    payload: P,
    context: NativeTotpContext,
    completion: NativeTotpCompletion<A, B> = {},
  ) {
    return createNativeTotpServiceCore(bindNativeFactorLock(withLock, payload), profile, context, completion);
  };
}
