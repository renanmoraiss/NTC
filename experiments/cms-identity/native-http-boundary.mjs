import { postgresAdapter } from '@payloadcms/db-postgres';
import {
  buildConfig,
  generateExpiredPayloadCookie,
  generatePayloadCookie,
  getPayload,
} from 'payload';
import { readProbeEnvironment } from './environment.mjs';
import { createNativeIdentityBoundary } from './native-identity-boundary.mjs';
import {
  loginNativeSession,
  logoutNativeSession,
  SessionDenied,
} from './native-session-transactions.mjs';

const cookiePrefix = 'ntc-native-ci';
const paths = new Set(['/api/users/login', '/api/users/logout']);
const maxBody = 4096;
const credentialErrors = new Set([
  'AuthenticationError',
  'LockedAuth',
  'UnverifiedEmail',
  'ValidationError',
]);

export async function buildNativeHttpConfig({ origin, secret }) {
  const { connectionString } = readProbeEnvironment();
  if (
    process.env.CI !== 'true' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.RUNNER_OS !== 'Linux' ||
    process.env.NTC_CMS_PERSISTENCE_CI !== '1' ||
    process.env.VERCEL ||
    !/^ci-[a-f0-9]{32}$/.test(process.env.NTC_CMS_PERSISTENCE_LABEL ?? '') ||
    !/^http:\/\/127[.]0[.]0[.]1:[0-9]{1,5}$/.test(origin)
  ) {
    throw new Error('Fronteira HTTP experimental não autorizada.');
  }
  const boundary = createNativeIdentityBoundary();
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
  if (
    collection?.endpoints !== false ||
    config.auth.jwtOrder.join(',') !== 'Bearer' ||
    config.admin.disable !== true ||
    config.graphQL.disable !== true
  ) {
    throw new Error('Contrato HTTP nativo incompatível.');
  }
  return config;
}

// JWT nativo não precisa de decodificação de cookie. Rejeitar duplicidade e ambiguidade.
export function readSessionCookie(header) {
  if (typeof header !== 'string' || header.length > 8192 || header.includes(',')) return null;
  const name = cookiePrefix + '-token';
  const matches = [];
  for (const pair of header.split(';')) {
    const separator = pair.indexOf('=');
    const key = (separator === -1 ? pair : pair.slice(0, separator)).trim();
    if (key === name) matches.push(separator === -1 ? '' : pair.slice(separator + 1));
  }
  if (matches.length !== 1) return null;
  const token = matches[0];
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) ? token : null;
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
export async function dispatchNativeHttp(request, { origin, config, cacheKey }) {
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
  if (request.method !== 'POST' || url.search || !paths.has(url.pathname)) {
    return response(404, { error: 'not_found' });
  }
  if (request.headers.get('content-type') !== 'application/json') {
    return response(415, { error: 'unsupported_media_type' });
  }

  let text;
  let data;
  try {
    text = await request.text();
    if (Buffer.byteLength(text) > maxBody) return response(413, { error: 'too_large' });
    data = JSON.parse(text);
  } catch {
    return response(400, { error: 'invalid_request' });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return response(400, { error: 'invalid_request' });
  }
  const login = url.pathname === '/api/users/login';
  if (
    (login &&
      (Object.keys(data).sort().join(',') !== 'email,password' ||
        typeof data.email !== 'string' ||
        data.email.length > 254 ||
        typeof data.password !== 'string' ||
        data.password.length > 256)) ||
    (!login && Object.keys(data).length !== 0)
  ) {
    return response(400, { error: 'invalid_request' });
  }

  try {
    const payload = await getPayload({ config, key: cacheKey });
    const collectionAuthConfig = payload.collections.users.config.auth;
    const cookieOptions = { collectionAuthConfig, cookiePrefix };
    const safe = response(200, login ? { assurance: 'password' } : { signedOut: true });
    let cookie;
    if (login) {
      const result = await loginNativeSession(payload, data);
      cookie = generatePayloadCookie({ ...cookieOptions, token: result.token });
    } else {
      const token = readSessionCookie(request.headers.get('cookie'));
      if (!token) throw new SessionDenied();
      await logoutNativeSession(payload, token);
      cookie = generateExpiredPayloadCookie(cookieOptions);
    }
    safe.headers.append('Set-Cookie', cookie);
    return safe;
  } catch (error) {
    // Não propagar mensagens, tokens, documentos ou erros de banco.
    const knownDenial = error instanceof SessionDenied || credentialErrors.has(error?.name);
    return response(knownDenial ? 401 : 500, { error: 'authentication_failed' });
  }
}
