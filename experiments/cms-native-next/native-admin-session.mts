import { cache } from 'react';
import { getPayload } from 'payload';
import { buildNativeHttpConfig } from './native-http-boundary.mts';
import { createNativeMfaService } from './native-mfa-service.mts';
import { readSessionCookie } from './native-session-cookie.mts';
import { admitNativeHttp } from './native-admission.mts';
import { readNativeNextEnvironment, readNativeNextMfaContext } from './native-next-environment.mts';

export const nativeAdminStrategy = 'ntc-native-mfa';

type NativeAdminUser = {
  id: number;
  email: string;
  collection: 'users';
  _strategy: typeof nativeAdminStrategy;
};

const { origin, secret } = readNativeNextEnvironment();
const host = new URL(origin).host;
const mfaContext = readNativeNextMfaContext();
let authorityConfig: ReturnType<typeof buildNativeHttpConfig> | undefined;

// A instância nativa fechada permanece a única autoridade. Cache apenas por render React.
const resolveActor = cache(async (token: string): Promise<NativeAdminUser | null> => {
  try {
    authorityConfig ??= buildNativeHttpConfig({ origin, secret });
    const payload = await getPayload({ config: authorityConfig, key: 'ntc-native-next' });
    if (!(await admitNativeHttp(payload, mfaContext.admissionKey))) return null;
    const mfa = createNativeMfaService(payload, mfaContext);
    const user = await mfa.authorize(
      token,
      'admin.access',
      undefined,
      async (client, actor): Promise<NativeAdminUser | null> => {
        const result = await client.query('SELECT email FROM public.users WHERE id = $1', [
          actor.id,
        ]);
        const row = result.rows[0];
        if (!row || typeof row !== 'object' || !('email' in row) || typeof row.email !== 'string') {
          return null;
        }
        return {
          id: actor.id,
          email: row.email,
          collection: 'users',
          _strategy: nativeAdminStrategy,
        };
      },
    );
    return user || null;
  } catch {
    return null;
  }
});

export async function resolveNativeAdminUser(
  headers: Pick<Headers, 'get' | 'has'>,
): Promise<NativeAdminUser | null> {
  if (
    headers.get('host') !== host ||
    (headers.has('origin') && headers.get('origin') !== origin) ||
    headers.has('forwarded') ||
    headers.has('authorization') ||
    headers.has('x-http-method-override') ||
    headers.has('x-payload-http-method-override') ||
    headers.get('sec-fetch-site') === 'cross-site'
  ) {
    return null;
  }
  const proxyHeaders = [
    ['x-forwarded-host', host],
    ['x-forwarded-proto', 'http'],
    ['x-forwarded-port', '3201'],
  ] as const;
  for (const [name, expected] of proxyHeaders) {
    if (headers.has(name) && headers.get(name) !== expected) return null;
  }
  const token = readSessionCookie(headers.get('cookie'));
  return token ? resolveActor(token) : null;
}
