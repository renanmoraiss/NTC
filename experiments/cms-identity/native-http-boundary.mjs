import { postgresAdapter } from '@payloadcms/db-postgres';
import { buildConfig, handleEndpoints } from 'payload';
import { readProbeEnvironment } from './environment.mjs';
import { createNativeIdentityBoundary } from './native-identity-boundary.mjs';

const allowed = new Set(['post:/login', 'post:/logout']);
const paths = new Set(['/api/users/login', '/api/users/logout']);
const maxBody = 4096;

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
  // Payload inclui endpoints nativos durante a sanitização. Reduzir antes de inicializar.
  users.endpoints = [];
  users.auth = {
    ...users.auth,
    removeTokenFromResponses: true,
    cookies: { sameSite: 'Strict', secure: false },
  };
  const config = await buildConfig({
    ...boundary,
    secret,
    db: postgresAdapter({
      pool: { connectionString, max: 2, connectionTimeoutMillis: 5000 },
      push: false,
      disableCreateDatabase: true,
    }),
    telemetry: false,
    logger: { options: { level: 'silent' } },
    typescript: { autoGenerate: false },
    serverURL: origin,
    cors: [origin],
    csrf: [origin],
    cookiePrefix: 'ntc-native-ci',
    auth: { jwtOrder: ['cookie'] },
  });
  config.endpoints = [];
  const collection = config.collections.find((item) => item.slug === 'users');
  collection.endpoints = collection.endpoints.filter((item) =>
    allowed.has(item.method + ':' + item.path),
  );
  if (
    collection.endpoints.length !== 2 ||
    new Set(collection.endpoints.map((item) => item.method + ':' + item.path)).size !== 2 ||
    config.auth.jwtOrder.join(',') !== 'cookie' ||
    config.admin.disable !== true ||
    config.graphQL.disable !== true
  ) {
    throw new Error('Contrato HTTP nativo incompatível.');
  }
  return config;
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

  const native = await handleEndpoints({
    config,
    payloadInstanceCacheKey: cacheKey,
    request: new Request(request.url, {
      method: 'POST',
      headers: request.headers,
      body: text,
    }),
  });
  if (native.status !== 200) {
    // Não propagar detalhes de credenciais, documentos ou erros internos.
    return response(native.status >= 500 ? 500 : 401, { error: 'authentication_failed' });
  }
  const cookies = native.headers.getSetCookie();
  if (cookies.length !== 1 || !cookies[0].startsWith('ntc-native-ci-token=')) {
    return response(500, { error: 'session_cookie_missing' });
  }
  const safe = response(200, login ? { assurance: 'password' } : { signedOut: true });
  safe.headers.append('Set-Cookie', cookies[0]);
  return safe;
}
