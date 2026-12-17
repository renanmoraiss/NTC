import { dispatchNativeMfa } from './native-http-mfa-dispatch.mts';
import { dispatchNativeHttpCore } from './native-http-dispatch-core.mts';
import { requireNativeHttpConfig, requireNativeHttpEnvironment } from './native-http-config.mts';
import { postgresAdapter } from '@payloadcms/db-postgres';
import {
  buildConfig,
  generateExpiredPayloadCookie,
  generatePayloadCookie,
  getPayload,
} from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import { createNativeMfaBoundary } from './native-mfa-boundary.mts';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { permitsNativeAction } from './native-identity-boundary.mts';
import { listAdminCollectionPresentation } from './collection-presentation.mts';
import {
  loginNativeSession,
  logoutNativeSession,
  SessionDenied,
} from './native-session-transactions.mjs';
import { cookiePrefix, readSessionCookie } from './native-session-cookie.mts';
import { admitNativeHttp } from './native-admission.mts';
import { auditSecurity } from './native-security-events.mts';

import { withValidatedNativeHttpRequest, response } from './native-http-request.mts';
export { isNativeHttpPath } from './native-http-request.mts';

const credentialErrors = new Set([
  'AuthenticationError',
  'LockedAuth',
  'UnverifiedEmail',
  'ValidationError',
]);

export async function buildNativeHttpConfig({ origin, secret }) {
  const { connectionString } = readProbeEnvironment();
  requireNativeHttpEnvironment(origin, isPersistenceFixtureAllowed());
  const boundary = createNativeMfaBoundary();
  const users = boundary.collections[0];
  // Somente a fronteira externa pode chamar as operações transacionais.
  users.endpoints = false;
  users.auth = {
    ...users.auth,
    removeTokenFromResponses: false,
    cookies: { sameSite: 'Strict', secure: false },
  };
  const config = await buildConfig({
    ...boundary,
    secret,
    db: postgresAdapter({
      pool: { connectionString, max: 4, connectionTimeoutMillis: 5000 },
      push: false,
      disableCreateDatabase: true,
    }),
    telemetry: false,
    logger: { options: { level: 'silent' } },
    typescript: { autoGenerate: false },
    serverURL: origin,
    cors: [origin],
    csrf: [origin],
    cookiePrefix,
    // Bearer apenas na Local API interna; o transporte rejeita Authorization.
    auth: { jwtOrder: ['Bearer'] },
  });
  config.endpoints = [];
  requireNativeHttpConfig(config);
  return config;
}

// Fronteira de teste: negar antes de chamar Payload, inclusive overrides e query strings.
export async function dispatchNativeHttp(
  request,
  { origin, config, cacheKey, mfaContext, contentReader, draftWriter, mediaRights },
) {
  return withValidatedNativeHttpRequest(
    request,
    { origin, contentReader, draftWriter, mediaRights },
    (parsed) => dispatchNativeHttpCore(
      request,
      parsed,
      { admissionKey: mfaContext.admissionKey, scope: mfaContext.scope, contentReader, draftWriter, mediaRights },
      {
        load: () => getPayload({ config, key: cacheKey }),
        admit: admitNativeHttp,
        cookies: (payload) => ({ collectionAuthConfig: payload.collections.users.config.auth, cookiePrefix }),
        login: (payload, data) => loginNativeSession(payload, data, true),
        logout: (payload, token) => logoutNativeSession(payload, token, true),
        sessionCookie: (options, token) => generatePayloadCookie({ ...options, token }),
        expiredCookie: generateExpiredPayloadCookie,
        readToken: readSessionCookie,
        mfa: (payload) => createNativeMfaService(payload, mfaContext),
        mfaResponse: dispatchMfa,
        audit: (payload, action, outcome) => auditSecurity(payload.db.pool, action, outcome),
        denied: () => new SessionDenied(),
        knownDenial: (error) => error instanceof SessionDenied || credentialErrors.has(error?.name),
        response,
      },
    ),
  );
}

function dispatchMfa(path, data, token, mfa, cookieOptions) {
  return dispatchNativeMfa(path, data, token, mfa, {
    response,
    navigation: (actor) => ({
      collections: listAdminCollectionPresentation(permitsNativeAction(actor, 'account.invite')),
      operationsEnabled: false,
    }),
    cookie: (token, tokenExpiration) =>
      generatePayloadCookie({
        ...cookieOptions,
        collectionAuthConfig: { ...cookieOptions.collectionAuthConfig, tokenExpiration },
        token,
      }),
    denied: () => new SessionDenied(),
  });
}
