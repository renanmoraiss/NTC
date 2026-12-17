import { readNativeAdminIdentity, type AdminIdentity } from './native-admin-identity.mts';
import {
  createNativeAdminAuthorityLoader,
  resolveNativeAdminActor,
} from './native-admin-session-core.mts';

type HeaderReader = Pick<Headers, 'get' | 'has'>;
type ResolveActor = (token: string) => Promise<AdminIdentity | null>;
type MfaAuthority = {
  authorize(
    token: string,
    action: 'admin.access',
    resource: undefined,
    work: typeof readNativeAdminIdentity,
  ): Promise<unknown>;
};

// Trusted server bindings only. React owns the render-scoped cache lifetime.
export function createNativeAdminSessionAdapter<
  Config,
  Payload,
  Context extends { admissionKey: unknown },
>(
  ports: {
    readEnvironment(): { origin: string; secret: string };
    readContext(): Context;
    build(input: { origin: string; secret: string }): Promise<Config>;
    load(input: { config: Promise<Config>; key: 'ntc-native-next' }): Promise<Payload>;
    cache(resolve: ResolveActor): ResolveActor;
    readToken(headers: HeaderReader, origin: string): string | null;
    admit(payload: Payload, key: Context['admissionKey']): Promise<boolean>;
    createMfa(payload: Payload, context: Context): MfaAuthority;
  },
) {
  const { origin, secret } = ports.readEnvironment();
  const context = ports.readContext();
  const loadAuthority = createNativeAdminAuthorityLoader(
    () => ports.build({ origin, secret }),
    (config) => ports.load({ config, key: 'ntc-native-next' }),
  );
  const resolveActor = ports.cache((token) =>
    resolveNativeAdminActor(token, {
      load: loadAuthority,
      admit: (payload) => ports.admit(payload, context.admissionKey),
      authorize: (payload, value) =>
        ports
          .createMfa(payload, context)
          .authorize(value, 'admin.access', undefined, readNativeAdminIdentity),
    }),
  );

  return async function resolveNativeAdminUser(headers: HeaderReader): Promise<AdminIdentity | null> {
    const token = ports.readToken(headers, origin);
    return token ? resolveActor(token) : null;
  };
}
