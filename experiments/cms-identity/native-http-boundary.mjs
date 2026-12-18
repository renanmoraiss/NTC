import { createHmac, timingSafeEqual } from 'node:crypto';
import { postgresAdapter } from '@payloadcms/db-postgres';
import {
  buildConfig,
  generateExpiredPayloadCookie,
  generatePayloadCookie,
  getPayload,
} from 'payload';
import { isPersistenceFixtureAllowed, readProbeEnvironment } from './environment.mts';
import { createNativeMfaBoundary } from './native-mfa-boundary.mts';
import { createNativeMfaService } from './native-mfa-service.mts';
import { permitsNativeAction } from './native-identity-boundary.mts';
import { listAdminCollectionPresentation } from './collection-presentation.mts';
import {
  loginNativeSession,
  logoutNativeSession,
  SessionDenied,
} from './native-session-transactions.mts';
import { cookiePrefix, readSessionCookie } from './native-session-cookie.mts';
import { admitNativeHttp } from './native-admission.mts';
import { auditSecurity } from './native-security-events.mts';

const paths = new Set([
  '/api/users/login',
  '/api/users/logout',
  '/api/ntc/mfa/enroll',
  '/api/ntc/mfa/activate',
  '/api/ntc/mfa/verify',
  '/api/ntc/mfa/recover',
  '/api/ntc/mfa/regenerate',
  '/api/ntc/access',
  '/api/ntc/admin/navigation',
  '/api/ntc/admin/content',
  '/api/ntc/admin/drafts',
  '/api/ntc/admin/media/rights',
  '/api/ntc/audit-access',
  '/api/ntc/sessions/revoke-others',
]);
const codePaths = new Set([
  '/api/ntc/mfa/activate',
  '/api/ntc/mfa/verify',
  '/api/ntc/mfa/recover',
  '/api/ntc/mfa/regenerate',
]);

export function isNativeHttpPath(path) {
  return paths.has(path);
}

const maxBody = 4096;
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

// Vínculo de apresentação, não credencial: a autorização MFA continua obrigatória.
// Domínio independente do cálculo de admissão, sem expor token, SID ou identidade.
function draftSessionBinding(key, scope, actor, session) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['ntc:draft-session:v1', scope, actor.id, actor.role, session.sid]))
    .digest('hex');
}

function matchesDraftSession(expected, actual) {
  return (
    /^[a-f0-9]{64}$/.test(expected) &&
    timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex'))
  );
}

function response(status, data) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}

// Fronteira de teste: negar antes de chamar Payload, inclusive overrides e query strings.
export async function dispatchNativeHttp(
  request,
  { origin, config, cacheKey, mfaContext, contentReader, draftWriter, mediaRights },
) {
  const url = new URL(request.url);
  if (
    url.origin !== origin ||
    request.headers.get('host') !== new URL(origin).host ||
    request.headers.get('origin') !== origin ||
    request.headers.has('forwarded') ||
    request.headers.has('x-forwarded-host') ||
    request.headers.has('x-forwarded-proto') ||
    request.headers.has('authorization') ||
    request.headers.has('x-http-method-override') ||
    request.headers.has('x-payload-http-method-override') ||
    request.headers.get('sec-fetch-site') === 'cross-site'
  ) {
    return response(403, { error: 'forbidden' });
  }
  if (request.method !== 'POST' || url.search || !isNativeHttpPath(url.pathname)) {
    return response(404, { error: 'not_found' });
  }
  if (request.headers.get('content-type') !== 'application/json') {
    return response(415, { error: 'unsupported_media_type' });
  }

  const path = url.pathname;
  const draft = path === '/api/ntc/admin/drafts';
  const limit = draft && draftWriter ? draftWriter.maxBodyBytes ?? maxBody : maxBody;
  let text;
  let data;
  try {
    text = await request.text();
    const bytes = Buffer.byteLength(text);
    if (bytes > limit) return response(413, { error: 'too_large' });
    data = JSON.parse(text);
    if (bytes > maxBody && (!draft || !['create', 'update'].includes(data?.command)))
      return response(413, { error: 'too_large' });
  } catch {
    return response(400, { error: 'invalid_request' });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return response(400, { error: 'invalid_request' });
  }
  const login = path === '/api/users/login';
  const content = path === '/api/ntc/admin/content';
  if (content && !contentReader) return response(404, { error: 'not_found' });
  if (draft && !draftWriter) return response(404, { error: 'not_found' });
  const rights = path === '/api/ntc/admin/media/rights';
  if (rights && !mediaRights) return response(404, { error: 'not_found' });
  const code = codePaths.has(path);
  if (
    (login &&
      (Object.keys(data).sort().join(',') !== 'email,password' ||
        typeof data.email !== 'string' ||
        data.email.length > 254 ||
        typeof data.password !== 'string' ||
        data.password.length > 256)) ||
    (code &&
      (Object.keys(data).join(',') !== 'code' ||
        typeof data.code !== 'string' ||
        data.code.length > 32)) ||
    (content && !contentReader.validate(data)) ||
    (draft && !draftWriter.validate(data)) ||
    (rights && !mediaRights.validate(data)) ||
    (!login && !code && !content && !draft && !rights && Object.keys(data).length !== 0)
  ) {
    return response(400, { error: 'invalid_request' });
  }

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

async function dispatchMfa(path, data, token, mfa, cookieOptions) {
  if (path === '/api/ntc/sessions/revoke-others') {
    const result = await mfa.revokeOthers(token);
    return result ? response(200, result) : response(403, { error: 'forbidden' });
  }
  if (path === '/api/ntc/admin/navigation') {
    // O ator provém da sessão persistida, sob o mesmo lock da autorização.
    const navigation = await mfa.authorize(token, 'admin.access', undefined, (_client, actor) => ({
      collections: listAdminCollectionPresentation(permitsNativeAction(actor, 'account.invite')),
      operationsEnabled: false,
    }));
    return navigation ? response(200, navigation) : response(403, { error: 'forbidden' });
  }
  if (path === '/api/ntc/access' || path === '/api/ntc/audit-access') {
    const action = path === '/api/ntc/access' ? 'admin.access' : 'audit.read';
    const allowed = await mfa.authorize(token, action);
    return allowed ? response(200, { allowed: true }) : response(403, { error: 'forbidden' });
  }
  if (path === '/api/ntc/mfa/enroll') {
    const pending = await mfa.begin(token);
    if (!pending) throw new SessionDenied();
    return response(200, pending);
  }
  let result;
  switch (path) {
    case '/api/ntc/mfa/activate':
      result = await mfa.activate(token, data.code);
      break;
    case '/api/ntc/mfa/verify':
      result = await mfa.prove(token, data.code);
      break;
    case '/api/ntc/mfa/recover':
      result = await mfa.recover(token, data.code);
      break;
    case '/api/ntc/mfa/regenerate':
      result = await mfa.regenerate(token, data.code);
      break;
    default:
      return response(404, { error: 'not_found' });
  }
  if (!result || typeof result.token !== 'string') throw new SessionDenied();
  const body = { assurance: 'mfa' };
  if (result.recoveryCodes) body.recoveryCodes = result.recoveryCodes;
  const safe = response(200, body);
  const collectionAuthConfig = {
    ...cookieOptions.collectionAuthConfig,
    tokenExpiration: result.tokenExpiration,
  };
  const options = { ...cookieOptions, collectionAuthConfig, token: result.token };
  safe.headers.append('Set-Cookie', generatePayloadCookie(options));
  return safe;
}
