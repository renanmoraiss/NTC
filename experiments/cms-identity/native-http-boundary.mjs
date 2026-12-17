import {
  dispatchNativeMfa,
  draftSessionBinding,
  matchesDraftSession,
} from './native-http-mfa-dispatch.mts';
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

import { readNativeHttpRequest, response } from './native-http-request.mts';
export { isNativeHttpPath } from './native-http-request.mts';

const credentialErrors = new Set([
  'AuthenticationError',
  'LockedAuth',
  'UnverifiedEmail',
  'ValidationError',
]);

export async function buildNativeHttpConfig({ origin, secret }) {
  const { connectionString } = readProbeEnvironment();
  if (!isPersistenceFixtureAllowed() || !/^http:\/\/127[.]0[.]0[.]1:[0-9]{1,5}$/.test(origin)) {
    throw new Error('Fronteira HTTP experimental não autorizada.');
  }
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
  const collection = config.collections.find((item) => item.slug === 'users');
  const sessions = collection?.fields.find((field) => field.name === 'sessions');
  const marker = sessions?.fields.find((field) => field.name === 'mfa_factor');
  const activity = sessions?.fields.find((field) => field.name === 'mfa_seen');
  if (
    activity?.hidden !== true ||
    activity.saveToJWT !== false ||
    marker?.hidden !== true ||
    marker.saveToJWT !== false ||
    collection?.endpoints !== false ||
    config.auth.jwtOrder.join(',') !== 'Bearer' ||
    config.admin.disable !== true ||
    config.graphQL.disable !== true
  ) {
    throw new Error('Contrato HTTP nativo incompatível.');
  }
  return config;
}

// Fronteira de teste: negar antes de chamar Payload, inclusive overrides e query strings.
export async function dispatchNativeHttp(
  request,
  { origin, config, cacheKey, mfaContext, contentReader, draftWriter, mediaRights },
) {
  const parsed = await readNativeHttpRequest(request, { origin, contentReader, draftWriter, mediaRights });
  if (!parsed.ok) return parsed.response;
  const { path, data, login, content, draft, rights } = parsed;

  let payload;
  let admitted = false;
  try {
    payload = await getPayload({ config, key: cacheKey });
    const email = login ? data.email : null;
    admitted = await admitNativeHttp(payload, mfaContext.admissionKey, email);
    if (!admitted) return response(429, { error: 'rate_limited' });
    const collectionAuthConfig = payload.collections.users.config.auth;
    const cookieOptions = { collectionAuthConfig, cookiePrefix };
    const safe = response(200, login ? { assurance: 'password' } : { signedOut: true });
    let cookie;
    if (login) {
      const result = await loginNativeSession(payload, data, true);
      cookie = generatePayloadCookie({ ...cookieOptions, token: result.token });
    } else {
      const token = readSessionCookie(request.headers.get('cookie'));
      if (!token) throw new SessionDenied();
      if (path !== '/api/users/logout') {
        const mfa = createNativeMfaService(payload, mfaContext);
        if (rights) {
          const result = await mfa.authorize(token, 'admin.access', undefined, (client, actor) =>
            mediaRights.run(client, actor, data),
          );
          if (!result) {
            await auditSecurity(payload.db.pool, 'http.denial', 'denied');
            return response(403, { error: 'forbidden' });
          }
          return response(result.status, result.body);
        }
        if (draft) {
          const action = data.command === 'create' ? 'draft.create' : 'admin.access';
          const expected = request.headers.get('x-ntc-draft-session');
          let authorizedBinding;
          const result = await mfa.authorize(token, action, undefined, (client, actor, session) => {
            const binding = draftSessionBinding(
              mfaContext.admissionKey,
              mfaContext.scope,
              actor,
              session,
            );
            if (expected !== null && !matchesDraftSession(expected, binding)) {
              return { status: 403, body: { error: 'forbidden' } };
            }
            authorizedBinding = binding;
            if (data.command === 'session-check') {
              return { status: 200, body: { binding } };
            }
            return draftWriter.run(client, actor, data);
          });
          if (!result) {
            await auditSecurity(payload.db.pool, 'http.denial', 'denied');
            return response(403, { error: 'forbidden' });
          }
          const outgoing = response(result.status, result.body);
          if (result.status >= 200 && result.status < 300 && authorizedBinding) {
            outgoing.headers.set('X-NTC-Draft-Session', authorizedBinding);
          }
          return outgoing;
        }
        const result = content
          ? await mfa.authorize(token, 'admin.access', undefined, (client, actor) =>
              contentReader.read(client, actor, data),
            )
          : await dispatchMfa(path, data, token, mfa, cookieOptions);
        if (content) {
          if (!result) {
            await auditSecurity(payload.db.pool, 'http.denial', 'denied');
            return response(403, { error: 'forbidden' });
          }
          return response(200, result);
        }
        if (result.status === 403) await auditSecurity(payload.db.pool, 'http.denial', 'denied');
        return result;
      }
      await logoutNativeSession(payload, token, true);
      cookie = generateExpiredPayloadCookie(cookieOptions);
    }
    safe.headers.append('Set-Cookie', cookie);
    return safe;
  } catch (error) {
    // Não propagar mensagens, tokens, documentos ou erros de banco.
    const knownDenial = error instanceof SessionDenied || credentialErrors.has(error?.name);
    if (admitted) {
      try {
        const action = knownDenial ? 'http.denial' : 'http.error';
        await auditSecurity(payload.db.pool, action, knownDenial ? 'denied' : 'error');
      } catch {
        return response(500, { error: 'authentication_failed' });
      }
    }
    return response(knownDenial ? 401 : 500, { error: 'authentication_failed' });
  }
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
