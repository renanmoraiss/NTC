import { createNativeHttpPresentation } from './native-http-presentation.mts';
import { dispatchValidatedNativeHttp } from './native-http-adapter.mts';
import { createNativeHttpConfigBuilder } from './native-http-config.mts';
import { postgresAdapter } from '@payloadcms/db-postgres';
import {
  buildConfig,
  generateExpiredPayloadCookie,
  generatePayloadCookie,
  getPayload,
} from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import { createNativeMfaService } from './native-mfa-service.mjs';
import { listAdminCollectionPresentation } from './collection-presentation.mts';
import {
  loginNativeSession,
  logoutNativeSession,
  SessionDenied,
} from './native-session-transactions.mjs';
import { cookiePrefix, readSessionCookie } from './native-session-cookie.mts';
import { admitNativeHttp } from './native-admission.mts';
import { auditSecurity } from './native-security-events.mts';

import { response } from './native-http-request.mts';
export { isNativeHttpPath } from './native-http-request.mts';

const presentation = createNativeHttpPresentation({
  generateCookie: generatePayloadCookie,
  generateExpiredCookie: generateExpiredPayloadCookie,
  listCollections: listAdminCollectionPresentation,
  SessionDenied,
});

export const buildNativeHttpConfig = createNativeHttpConfigBuilder({
  readEnvironment: readProbeEnvironment,
  allowed: isPersistenceFixtureAllowed,
  makeDatabase: postgresAdapter,
  build: buildConfig,
});

// Fronteira de teste: negar antes de chamar Payload, inclusive overrides e query strings.
export async function dispatchNativeHttp(
  request,
  { origin, config, cacheKey, mfaContext, contentReader, draftWriter, mediaRights },
) {
  return dispatchValidatedNativeHttp(
    request,
    { origin, mfaContext, contentReader, draftWriter, mediaRights },
    () => ({
      load: () => getPayload({ config, key: cacheKey }),
      admit: admitNativeHttp,
      cookies: (payload) => ({ collectionAuthConfig: payload.collections.users.config.auth, cookiePrefix }),
      login: (payload, data) => loginNativeSession(payload, data, true),
      logout: (payload, token) => logoutNativeSession(payload, token, true),
      sessionCookie: presentation.sessionCookie,
      expiredCookie: presentation.expiredCookie,
      readToken: readSessionCookie,
      mfa: (payload) => createNativeMfaService(payload, mfaContext),
      mfaResponse: presentation.mfaResponse,
      audit: (payload, action, outcome) => auditSecurity(payload.db.pool, action, outcome),
      denied: presentation.denied,
      knownDenial: presentation.knownDenial,
      response,
    }),
  );
}
