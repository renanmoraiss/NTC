import { dispatchNativeMfa } from './native-http-mfa-dispatch.mts';
import { response } from './native-http-request.mts';
import { permitsNativeAction } from './native-access-policy.mts';

type CookieOptions<Auth> = { collectionAuthConfig: Auth; cookiePrefix: string };
type Mfa = Parameters<typeof dispatchNativeMfa>[3];
const credentialErrors = new Set([
  'AuthenticationError',
  'LockedAuth',
  'UnverifiedEmail',
  'ValidationError',
]);

// Trusted presentation ports only. Authentication and authorization remain in the core.
export function createNativeHttpPresentation<Auth extends { tokenExpiration: number }>(ports: {
  generateCookie(options: CookieOptions<Auth> & { token: string }): string;
  generateExpiredCookie(options: CookieOptions<Auth>): string;
  listCollections(canInvite: boolean): unknown;
  SessionDenied: new () => Error;
}) {
  function sessionCookie(options: CookieOptions<Auth>, token: string): string {
    return ports.generateCookie({ ...options, token });
  }

  function knownDenial(error: unknown): boolean {
    if (error instanceof ports.SessionDenied) return true;
    return (
      ((typeof error === 'object' && error !== null) || typeof error === 'function') &&
      'name' in error &&
      typeof error.name === 'string' &&
      credentialErrors.has(error.name)
    );
  }

  return {
    sessionCookie,
    expiredCookie: (options: CookieOptions<Auth>) => ports.generateExpiredCookie(options),
    knownDenial,
    denied: () => new ports.SessionDenied(),
    mfaResponse(path: string, data: Record<string, unknown>, token: string, mfa: Mfa,
      options: CookieOptions<Auth>) {
      return dispatchNativeMfa(path, data, token, mfa, {
        response,
        navigation: (actor) => ({
          collections: ports.listCollections(permitsNativeAction(actor, 'account.invite')),
          operationsEnabled: false,
        }),
        cookie: (issued, tokenExpiration) =>
          sessionCookie({
            ...options,
            collectionAuthConfig: { ...options.collectionAuthConfig, tokenExpiration },
          }, issued),
        denied: () => new ports.SessionDenied(),
      });
    },
  };
}
