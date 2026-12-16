import type { AdminIdentity } from './native-admin-identity.mts';

type HeaderReader = Pick<Headers, 'get' | 'has'>;
type ResolveIdentity = (headers: HeaderReader) => Promise<AdminIdentity | null>;
type AdminRequest = { user?: unknown; headers?: HeaderReader };
const isRow = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// The presentation cannot grant authority independently of the native MFA resolver.
export function createNativeAdminPresentationAccess(resolve: ResolveIdentity) {
  return {
    async authenticate({ headers }: { headers: HeaderReader }): Promise<{ user: AdminIdentity | null }> {
      return { user: await resolve(headers) };
    },
    async admin({ req }: { req?: AdminRequest }): Promise<boolean> {
      if (!req?.user || !req.headers) return false;
      const user = await resolve(req.headers);
      return !!user && isRow(req.user) && user.id === req.user.id && req.user.collection === 'users';
    },
  };
}
