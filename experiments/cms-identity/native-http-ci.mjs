import assert from 'node:assert/strict';
import { createSecretKey, randomBytes, randomUUID } from 'node:crypto';
import http from 'node:http';
import { getPayload } from 'payload';
import { readProbeEnvironment } from './environment.mjs';
import { describeNativeFailure } from './native-auth-diagnostics.mjs';
import { proveHttpSessions } from './native-http-session-ci.mjs';
import { proveHttpMfa } from './native-http-mfa-ci.mjs';
import { buildNativeHttpConfig, dispatchNativeHttp } from './native-http-boundary.mjs';

if (
  process.argv.length !== 2 ||
  process.env.CI !== 'true' ||
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
  process.env.RUNNER_OS !== 'Linux' ||
  process.env.NTC_CMS_PERSISTENCE_CI !== '1' ||
  process.env.VERCEL ||
  !/^ci-[a-f0-9]{32}$/.test(process.env.NTC_CMS_PERSISTENCE_LABEL ?? '')
) {
  throw new Error('Prova HTTP nativa exclusiva do CI hospedado.');
}
readProbeEnvironment();
const email = 'http-ci@example.invalid';
const password = randomBytes(32).toString('hex');
const cacheKey = 'default';
const authSecret = randomBytes(32).toString('hex');
const mfaContext = {
  key: createSecretKey(randomBytes(32)),
  admissionKey: createSecretKey(randomBytes(32)),
  keyId: 'http-mfa-ci',
  scope: randomUUID(),
};
let secondPool;
let payload;
let config;
let origin;
let stage = 'inicialização';
const server = http.createServer(async (incoming, outgoing) => {
  const reject = (status) => {
    outgoing.writeHead(status, { 'Cache-Control': 'no-store', Connection: 'close' });
    outgoing.end();
  };
  try {
    if (!config || !payload || !origin) return reject(503);
    if (incoming.socket.remoteAddress !== '127.0.0.1') return reject(403);
    const target = incoming.url ?? '';
    if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) {
      return reject(400);
    }
    const url = new URL(target, origin);
    if (url.pathname + url.search !== target) return reject(400);
    const length = incoming.headers['content-length'] ?? '0';
    if (incoming.headers['transfer-encoding'] || !/^\d{1,4}$/.test(length)) {
      return reject(413);
    }
    if (Number(length) > 4096) return reject(413);
    const chunks = [];
    let size = 0;
    for await (const chunk of incoming) {
      size += chunk.length;
      if (size > 4096) return reject(413);
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    const method = incoming.method;
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    }
    const request = new Request(url, {
      method,
      headers,
      body: ['GET', 'HEAD'].includes(method) ? undefined : body,
    });
    const result = await dispatchNativeHttp(request, { origin, config, cacheKey, mfaContext });
    for (const [key, value] of result.headers) {
      if (key !== 'set-cookie') outgoing.setHeader(key, value);
    }
    const cookies = result.headers.getSetCookie();
    if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
    outgoing.writeHead(result.status);
    outgoing.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error('Falha de transporte: ' + describeNativeFailure(error));
    if (!outgoing.headersSent) reject(500);
    else outgoing.destroy();
  }
});
server.requestTimeout = 10000;
server.headersTimeout = 5000;

function request(path, { method = 'POST', data = {}, headers = {}, raw } = {}) {
  return new Promise((resolve, reject) => {
    const body = ['GET', 'HEAD'].includes(method) ? undefined : (raw ?? JSON.stringify(data));
    const options = {
      method,
      headers: {
        Origin: origin,
        ...(body === undefined
          ? {}
          : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }),
        ...headers,
      },
    };
    if (Object.hasOwn(headers, 'Origin') && headers.Origin === undefined) {
      delete options.headers.Origin;
    }
    const req = http.request(origin + path, options, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, headers: res.headers, json });
      });
    });
    req.setTimeout(10000, () => req.destroy(new Error('HTTP timeout.')));
    req.on('error', reject);
    req.end(body);
  });
}

async function sessionCount() {
  const result = await payload.db.pool.query(
    'SELECT count(*)::int AS n FROM public.users_sessions',
  );
  return result.rows[0].n;
}

async function deny(path, options, status) {
  const result = await request(path, options);
  assert.equal(result.status, status);
  assert.ok(!result.headers['set-cookie']);
  assert.ok(!result.json?.token && !result.json?.user);
}

try {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  origin = 'http://127.0.0.1:' + server.address().port;
  config = await buildNativeHttpConfig({
    origin,
    secret: authSecret,
  });
  payload = await getPayload({ config, key: cacheKey });
  stage = 'contrato de endpoints';
  assert.equal(payload.collections.users.config.endpoints, false);
  assert.deepEqual(payload.config.endpoints, []);
  stage = 'fixture';
  const empty = await payload.find({ collection: 'users', limit: 1, overrideAccess: true });
  assert.equal(empty.totalDocs, 0);
  assert.equal(await sessionCount(), 0);
  const created = await payload.create({
    collection: 'users',
    data: { email, password, role: 'administrator', status: 'active' },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  const login = { email, password };
  stage = 'login não verificado';
  await deny('/api/users/login', { data: login }, 401);
  assert.equal(await sessionCount(), 0);
  const stored = await payload.findByID({
    collection: 'users',
    id: created.id,
    overrideAccess: true,
    showHiddenFields: true,
  });
  assert.ok(typeof stored._verificationToken === 'string' && stored._verificationToken.length > 0);
  assert.equal(
    await payload.verifyEmail({ collection: 'users', token: stored._verificationToken }),
    true,
  );

  stage = 'negações de origem e entrada';
  for (const headers of [
    { Origin: 'null' },
    { Origin: 'https://example.invalid' },
    { Host: 'example.invalid' },
    { Forwarded: 'host=example.invalid' },
    { 'X-Forwarded-Host': 'example.invalid' },
    { 'X-Forwarded-Proto': 'https' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'X-HTTP-Method-Override': 'GET' },
    { 'X-Payload-HTTP-Method-Override': 'GET' },
    { Authorization: 'Bearer synthetic-invalid' },
  ]) {
    await deny('/api/users/login', { data: login, headers }, 403);
  }
  await deny('/api/users/login', { data: login, headers: { Origin: undefined } }, 403);
  await deny('/api/users/login', { data: login, headers: { Origin: '' } }, 403);
  await deny('/api/users/login?depth=2', { data: login }, 404);
  await deny('/api/users/login', { data: { ...login, role: 'administrator' } }, 400);
  await deny('/api/users/login', { raw: '{' }, 400);
  await deny('/api/users/login', { raw: 'x'.repeat(4097) }, 413);
  await deny('/api/users/login', { data: login, headers: { 'Content-Type': 'text/plain' } }, 415);
  await deny('/api/users/login', { data: { email, password: 'invalid' } }, 401);
  assert.equal(await sessionCount(), 0);
  console.log('OK: origem, overrides, entrada, verificação e senha inválida recusados via HTTP.');

  stage = 'login válido';
  const result = await request('/api/users/login', { data: login });
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { assurance: 'password' });
  assert.match(result.headers['cache-control'] ?? '', /no-store/i);
  assert.match(result.headers['x-robots-tag'] ?? '', /noindex/i);
  const cookies = result.headers['set-cookie'] ?? [];
  assert.equal(cookies.length, 1);
  const cookie = cookies[0].split(';', 1)[0];
  assert.ok(cookie.startsWith('ntc-native-ci-token=') && cookie.length > 40);
  assert.ok(/;\s*HttpOnly(?:=true)?(?:;|$)/i.test(cookies[0]));
  assert.ok(/;\s*SameSite=Strict(?:;|$)/i.test(cookies[0]));
  assert.ok(/;\s*Path=\/(?:;|$)/i.test(cookies[0]));
  assert.ok(!/;\s*Domain=/i.test(cookies[0]));
  assert.equal(await sessionCount(), 1);
  console.log('OK: login nativo HTTP, cookie HttpOnly/Strict e uma sessão persistida.');

  stage = 'superfície administrativa fechada';
  for (const [method, path] of [
    ['GET', '/admin'],
    ['GET', '/api/access'],
    ['GET', '/api/users'],
    ['GET', '/api/users/me'],
    ['GET', '/api/users/init'],
    ['POST', '/api/users'],
    ['PATCH', '/api/users/' + created.id],
    ['DELETE', '/api/users/' + created.id],
    ['POST', '/api/users/first-register'],
    ['POST', '/api/users/refresh-token'],
    ['POST', '/api/users/forgot-password'],
    ['POST', '/api/users/reset-password'],
    ['POST', '/api/users/verify/synthetic'],
    ['POST', '/api/users/unlock'],
    ['POST', '/api/graphql'],
    ['POST', '/api/users/logout?allSessions=true'],
  ]) {
    await deny(path, { method, headers: { Cookie: cookie } }, 404);
  }
  await deny('/api/users/logout', { headers: { Cookie: cookie, Origin: 'null' } }, 403);
  assert.equal(await sessionCount(), 1);
  const unchanged = await payload.findByID({ collection: 'users', id: created.id });
  assert.ok(unchanged.role === 'administrator' && unchanged.status === 'active');
  console.log('OK: sessão de senha não abre painel, CRUD, bootstrap, refresh ou recuperação.');

  stage = 'logout e replay';
  const logout = await request('/api/users/logout', { headers: { Cookie: cookie } });
  assert.equal(logout.status, 200);
  assert.deepEqual(logout.json, { signedOut: true });
  const expired = logout.headers['set-cookie'] ?? [];
  assert.equal(expired.length, 1);
  assert.ok(expired[0].startsWith('ntc-native-ci-token=;'));
  assert.equal(await sessionCount(), 0);
  await deny('/api/users/logout', { headers: { Cookie: cookie } }, 401);
  assert.equal(await sessionCount(), 0);
  stage = 'protocolo cooperante via HTTP';
  await proveHttpSessions({ payload, request, actorId: created.id, prefix: 'http-session' });
  assert.equal(await sessionCount(), 0);
  stage = 'MFA e recuperação via HTTP';
  const fixtureConfig = await buildNativeHttpConfig({ origin, secret: authSecret });
  secondPool = await getPayload({ config: fixtureConfig, key: 'http-mfa-fixture' });
  assert.notEqual(secondPool.db.pool, payload.db.pool);
  const proof = { payload: secondPool, request, mfaContext, prefix: 'http-mfa' };
  await proveHttpMfa(proof);
  assert.equal(await sessionCount(), 0);
  await payload.delete({ collection: 'users', id: created.id, overrideAccess: true });
  const final = await payload.find({ collection: 'users', limit: 1 });
  assert.equal(final.totalDocs, 0);
  console.log('OK: logout nativo, revogação persistida e replay de cookie recusado.');
} catch (error) {
  console.error('Falha na prova HTTP nativa: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  if (server.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  for (const instance of [secondPool, payload].filter(Boolean)) {
    try {
      await instance.destroy();
    } catch (error) {
      console.error('Falha no encerramento: ' + describeNativeFailure(error));
      process.exitCode = 1;
    }
  }
}
