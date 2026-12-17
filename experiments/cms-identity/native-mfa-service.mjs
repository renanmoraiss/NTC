import { getFieldsToSign, jwtSign } from 'payload';
import { withNativeSessionLock } from './native-session-transactions.mjs';
import { matchNativeTotpStep, nativeTotpUri } from './native-totp.mjs';
import { createNativeMfaServiceCore } from './native-mfa-service-core.mts';
import { bindNativeFactorLock } from './native-totp-enrollment.mts';

// Adaptador interno: usa somente o lock, perfil e assinante existentes.
export function createNativeMfaService(payload, context) {
  return createNativeMfaServiceCore(
    bindNativeFactorLock(withNativeSessionLock, payload),
    { matchNativeTotpStep, nativeTotpUri },
    (id, email, sid) => {
      const collectionConfig = payload.collections.users.config;
      const user = { id, email, collection: 'users' };
      const fieldsToSign = getFieldsToSign({ collectionConfig, email, user, sid });
      return {
        tokenExpiration: collectionConfig.auth.tokenExpiration,
        async sign(tokenExpiration) {
          const signed = await jwtSign({ fieldsToSign, secret: payload.secret, tokenExpiration });
          return signed.token;
        },
      };
    },
    context,
  );
}
