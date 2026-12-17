import { cache } from 'react';
import { getPayload } from 'payload';
import { buildNativeHttpConfig } from './native-http-boundary.mjs';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { readNativeAdminToken } from './native-admin-session-headers.mts';
import { readNativeAdminIdentity } from './native-admin-identity.mts';
import { createNativeAdminAuthorityLoader, resolveNativeAdminActor } from './native-admin-session-core.mts';
import { admitNativeHttp } from './native-admission.mts';
import { readNativeNextEnvironment, readNativeNextMfaContext } from './native-next-environment.mts';

const { origin, secret } = readNativeNextEnvironment();
const mfaContext = readNativeNextMfaContext();
const loadAuthority = createNativeAdminAuthorityLoader(
  () => buildNativeHttpConfig({ origin, secret }),
  (config) => getPayload({ config, key: 'ntc-native-next' }),
);

// A instância nativa fechada permanece a única autoridade. Cache apenas por render React.
const resolveActor = cache((token) => resolveNativeAdminActor(token, {
  load: loadAuthority,
  admit: (payload) => admitNativeHttp(payload, mfaContext.admissionKey),
  authorize(payload, token) {
    const mfa = createNativeMfaService(payload, mfaContext);
    return mfa.authorize(token, 'admin.access', undefined, readNativeAdminIdentity);
  },
}));

export async function resolveNativeAdminUser(headers) {
  const token = readNativeAdminToken(headers, origin);
  return token ? resolveActor(token) : null;
}
