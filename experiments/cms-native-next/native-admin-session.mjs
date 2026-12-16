import { cache } from 'react';
import { getPayload } from 'payload';
import { buildNativeHttpConfig } from './native-http-boundary.mjs';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { readNativeAdminToken } from './native-admin-session-headers.mts';
import { admitNativeHttp } from './native-admission.mts';
import { readNativeNextEnvironment, readNativeNextMfaContext } from './native-next-environment.mts';

const { origin, secret } = readNativeNextEnvironment();
const mfaContext = readNativeNextMfaContext();
let authorityConfig;

// A instância nativa fechada permanece a única autoridade. Cache apenas por render React.
const resolveActor = cache(async (token) => {
  try {
    authorityConfig ??= buildNativeHttpConfig({ origin, secret });
    const payload = await getPayload({ config: authorityConfig, key: 'ntc-native-next' });
    if (!(await admitNativeHttp(payload, mfaContext.admissionKey))) return null;
    const mfa = createNativeMfaService(payload, mfaContext);
    const user = await mfa.authorize(token, 'admin.access', undefined, async (client, actor) => {
      const result = await client.query('SELECT email FROM public.users WHERE id = $1', [actor.id]);
      const email = result.rows[0]?.email;
      if (typeof email !== 'string') return null;
      return { id: actor.id, email, collection: 'users', _strategy: 'ntc-native-mfa' };
    });
    return user || null;
  } catch {
    return null;
  }
});

export async function resolveNativeAdminUser(headers) {
  const token = readNativeAdminToken(headers, origin);
  return token ? resolveActor(token) : null;
}
