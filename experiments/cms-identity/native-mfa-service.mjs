import { getFieldsToSign, jwtSign } from 'payload';
import { withNativeSessionLock } from './native-session-transactions.mjs';
import { matchNativeTotpStep, nativeTotpUri } from './native-totp.mjs';
import { createNativeMfaAdapter } from './native-mfa-service.mts';

// Internal framework binding; rotation and signing composition are typed.
export const createNativeMfaService = createNativeMfaAdapter(
  withNativeSessionLock,
  { matchNativeTotpStep, nativeTotpUri },
  {
    collectionConfig: (payload) => payload.collections.users.config,
    fieldsToSign: (input) => getFieldsToSign(input),
    secret: (payload) => payload.secret,
    sign: (input) => jwtSign(input),
  },
);
