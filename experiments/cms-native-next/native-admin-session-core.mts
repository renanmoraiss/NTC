import type { AdminIdentity } from './native-admin-identity.mts';

type AdminSessionAuthority<Payload> = {
  load(): Promise<Payload>;
  admit(payload: Payload): Promise<boolean>;
  authorize(payload: Payload, token: string): Promise<unknown>;
};

function isAdminIdentity(value: unknown): value is AdminIdentity {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  if (!('id' in value) || !('email' in value) || !('collection' in value) || !('_strategy' in value)) return false;
  const id = value.id;
  return ((typeof id === 'number' && Number.isSafeInteger(id) && id > 0) ||
    (typeof id === 'string' && id.length > 0 && id.trim() === id)) &&
    typeof value.email === 'string' && value.collection === 'users' && value._strategy === 'ntc-native-mfa';
}

// Internal orchestration only; the injected MFA authority must authenticate and authorize.
export async function resolveNativeAdminActor<Payload>(token: string, authority: AdminSessionAuthority<Payload>): Promise<AdminIdentity | null> {
  try {
    const payload = await authority.load();
    if ((await authority.admit(payload)) !== true) return null;
    const user = await authority.authorize(payload, token);
    if (!isAdminIdentity(user)) return null;
    return { id: user.id, email: user.email, collection: 'users', _strategy: 'ntc-native-mfa' };
  } catch {
    return null;
  }
}

// Share configuration construction, never the result of authentication.
// A rejected build is not a permanent cache entry. No request is retried here.
export function createNativeAdminAuthorityLoader<Config, Payload>(
  build: () => Promise<Config>,
  load: (config: Promise<Config>) => Promise<Payload>,
): () => Promise<Payload> {
  let configuration: Promise<Config> | undefined;
  return async () => {
    const pending = (configuration ??= Promise.resolve().then(build));
    try {
      await pending;
    } catch (error) {
      if (configuration === pending) configuration = undefined;
      throw error;
    }
    return load(pending);
  };
}
