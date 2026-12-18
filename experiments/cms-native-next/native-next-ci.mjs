import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { executeAuthStrategies, getPayload } from 'payload';
import nativeAdminConfig from './native-admin-config.mts';
import { buildNativeHttpConfig } from './native-http-boundary.mts';
import { readNativeNextEnvironment, readNativeNextMfaContext } from './native-next-environment.mts';
import { describeNativeFailure } from './native-auth-diagnostics.mts';
import { proveHttpSessions } from './native-http-session-ci.mjs';
import { proveHttpMfa } from './native-http-mfa-ci.mjs';
import { proveNativeContent } from './native-content-read-ci.mjs';

const { origin, secret } = readNativeNextEnvironment();
const email = 'next-ci@example.invalid';
const password = randomBytes(32).toString('hex');
let payload;
let stage = 'inicialização';

function request(path, { method = 'POST', data = {}, headers = {}, raw } = {}) {
  return new Promise((resolve, reject) => {
    const body = ['GET', 'HEAD'].includes(method) ? undefined : (raw ?? JSON.stringify(data));
    const outgoing = {
      Origin: origin,
      ...(body === undefined
        ? {}
        : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }),
      ...headers,
    };
    if (outgoing.Origin === undefined) delete outgoing.Origin;
    const req = http.request(origin + path, { method, headers: outgoing }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          // O framework pode responder HTML para uma rota rejeitada.
        }
        resolve({ status: res.statusCode, headers: res.headers, json });
      });
    });
    req.setTimeout(120000, () => req.destroy(new Error('HTTP Next timeout.')));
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

async function denied(path, options, statuses) {
  const result = await request(path, options);
  assert.ok(statuses.includes(result.status), 'Status de recusa inesperado: ' + result.status);
  assert.ok(!result.headers['set-cookie']);
  assert.ok(!result.json?.token && !result.json?.user);
}

try {
  stage = 'prontidão HTTP do App Router';
  const readiness = await request('/admin', { method: 'GET' });
  assert.equal(readiness.status, 404);
  assert.deepEqual(readiness.json, { error: 'not_found' });
  assert.match(readiness.headers['cache-control'] ?? '', /no-store/i);
  assert.ok(!readiness.headers['set-cookie']);
  for (const method of ['HEAD', 'OPTIONS', 'PUT']) {
    const result = await request('/api/users/login', { method });
    assert.equal(result.status, 404);
    assert.match(result.headers['cache-control'] ?? '', /no-store/i);
    assert.ok(!result.headers['set-cookie']);
    assert.deepEqual(result.json, method === 'HEAD' ? null : { error: 'not_found' });
  }
  console.log('OK: App Router manteve a recusa de HEAD, OPTIONS e PUT pelo manipulador HTTP.');
  console.log('OK: App Router compilado e fronteira fechada respondeu via HTTP.');
  stage = 'inicialização da fixture';
  const config = await buildNativeHttpConfig({ origin, secret });
  payload = await getPayload({ config, key: 'ntc-native-next-fixture' });
  assert.equal(payload.collections.users.config.endpoints, false);
  assert.deepEqual(payload.config.endpoints, []);
  stage = 'fixture';
  assert.equal((await payload.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  assert.equal(await sessionCount(), 0);
  const created = await payload.create({
    collection: 'users',
    data: { email, password, role: 'administrator', status: 'active' },
    overrideAccess: true,
    disableVerificationEmail: true,
  });
  const login = { email, password };
  stage = 'login não verificado pelo Next';
  await denied('/api/users/login', { data: login }, [401]);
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

  stage = 'origem e headers Next';
  for (const headers of [
    { Origin: undefined },
    { Origin: 'null' },
    { Origin: 'https://example.invalid' },
    { Host: 'example.invalid' },
    { Forwarded: 'host=example.invalid' },
    { 'X-Forwarded-Host': 'example.invalid' },
    { 'X-Forwarded-Proto': 'https' },
    { 'X-Forwarded-Port': '443' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'X-HTTP-Method-Override': 'GET' },
    { 'X-Payload-HTTP-Method-Override': 'GET' },
    { Authorization: 'Bearer synthetic-invalid' },
  ]) {
    await denied('/api/users/login', { data: login, headers }, [403]);
  }
  await denied('/api/users/login?depth=2', { data: login }, [404]);
  await denied('/api/users/login/', { data: login }, [404]);
  await denied('/api/users/login', { data: { ...login, role: 'administrator' } }, [400]);
  await denied('/api/users/login', { raw: '{' }, [400]);
  await denied('/api/users/login', { raw: 'x'.repeat(4097) }, [413]);
  const plainText = { data: login, headers: { 'Content-Type': 'text/plain' } };
  await denied('/api/users/login', plainText, [415]);
  await denied('/api/users/login', { data: { email, password: 'invalid' } }, [401]);
  assert.equal(await sessionCount(), 0);
  console.log('OK: Next App Router recusou origem, overrides, corpo e credenciais inválidas.');

  stage = 'login Next válido';
  const result = await request('/api/users/login', { data: login });
  assert.equal(result.status, 200);
  assert.deepEqual(result.json, { assurance: 'password' });
  assert.match(result.headers['cache-control'] ?? '', /no-store/i);
  assert.match(result.headers['x-robots-tag'] ?? '', /noindex/i);
  assert.equal(result.headers['x-frame-options'], 'DENY');
  const cookies = result.headers['set-cookie'] ?? [];
  assert.equal(cookies.length, 1);
  const cookie = cookies[0].split(';', 1)[0];
  assert.ok(cookie.startsWith('ntc-native-ci-token=') && cookie.length > 40);
  assert.ok(/;\s*HttpOnly(?:=true)?(?:;|$)/i.test(cookies[0]));
  assert.ok(/;\s*SameSite=Strict(?:;|$)/i.test(cookies[0]));
  assert.ok(/;\s*Path=\/(?:;|$)/i.test(cookies[0]));
  assert.ok(!/;\s*Domain=/i.test(cookies[0]));
  assert.equal(await sessionCount(), 1);
  console.log('OK: login via Next, cookie nativo protegido e sessão PostgreSQL confirmada.');

  stage = 'superfície administrativa Next';
  for (const [method, path] of [
    ['GET', '/admin'],
    ['GET', '/admin/login'],
    ['GET', '/admin/collections/users'],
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
    await denied(path, { method, headers: { Cookie: cookie } }, [404]);
  }
  await denied('/api/users/logout', { headers: { Cookie: cookie, Origin: 'null' } }, [403]);
  assert.equal(await sessionCount(), 1);
  const unchanged = await payload.findByID({ collection: 'users', id: created.id });
  assert.ok(unchanged.role === 'administrator' && unchanged.status === 'active');
  console.log('OK: cookie de senha não abre painel ou endpoints não autorizados via Next.');

  stage = 'logout Next e replay';
  const logout = await request('/api/users/logout', { headers: { Cookie: cookie } });
  assert.equal(logout.status, 200);
  assert.deepEqual(logout.json, { signedOut: true });
  const expired = logout.headers['set-cookie'] ?? [];
  assert.equal(expired.length, 1);
  assert.ok(expired[0].startsWith('ntc-native-ci-token=;'));
  assert.equal(await sessionCount(), 0);
  await denied('/api/users/logout', { headers: { Cookie: cookie } }, [401]);
  assert.equal(await sessionCount(), 0);
  stage = 'protocolo cooperante via HTTP';
  const proof = { payload, request, actorId: created.id, prefix: 'next-session' };
  await proveHttpSessions(proof);
  assert.equal(await sessionCount(), 0);
  stage = 'contrato da apresentação nativa';
  const presentation = await getPayload({
    config: nativeAdminConfig,
    key: 'ntc-native-admin-probe',
  });
  try {
    assert.deepEqual(
      presentation.authStrategies.map(({ name }) => name),
      ['ntc-native-mfa'],
    );
    assert.equal(presentation.config.admin.user, 'users');
    assert.equal(presentation.config.graphQL.disable, true);
    assert.equal(presentation.collections.users.config.endpoints, false);
    for (const slug of [
      'entries',
      'categories',
      'laboratories',
      'equipment',
      'publications',
      'projects',
      'services',
      'people',
      'partners',
      'media',
    ]) {
      const collection = presentation.collections[slug]?.config;
      assert.equal(collection?.endpoints, false);
      assert.equal(collection.admin.hidden, true);
      assert.equal(await collection.access.read({ req: {} }), false);
      assert.equal(await collection.access.create({ req: {} }), false);
      assert.equal(await collection.access.update({ req: {} }), false);
      assert.equal(await collection.access.delete({ req: {} }), false);
    }
    assert.deepEqual(presentation.config.endpoints, []);
    const mode = await presentation.db.pool.query('SHOW transaction_read_only');
    assert.equal(mode.rows[0]?.transaction_read_only, 'on');
    const access = presentation.collections.users.config.access;
    const forged = { user: { id: created.id, collection: 'users', role: 'administrator' } };
    for (const check of Object.values(access)) {
      assert.equal(await check({ req: forged }), false);
    }
    const denied = await executeAuthStrategies({
      payload: presentation,
      headers: new Headers({ Host: new URL(origin).host, Authorization: 'Bearer invalid' }),
      canSetHeaders: false,
    });
    assert.equal(denied.user, null);
    console.log('OK: apresentação Payload sem fallback JWT, escrita ou acesso por ator forjado.');
  } finally {
    await presentation.destroy();
  }
  stage = 'MFA e recuperação via Next';
  const mfaContext = readNativeNextMfaContext();
  await proveHttpMfa({
    payload,
    request,
    mfaContext,
    prefix: 'next-mfa',
    verifyNavigation: (sessions) => proveNativeContent({ request, sessions, authority: payload }),
  });
  assert.equal(await sessionCount(), 0);
  await payload.delete({ collection: 'users', id: created.id, overrideAccess: true });
  assert.equal((await payload.find({ collection: 'users', limit: 1 })).totalDocs, 0);
  console.log('OK: logout via Next, replay recusado e nenhuma conta ou sessão residual.');
} catch (error) {
  console.error('Falha na prova Next nativa: ' + stage);
  console.error('Diagnóstico seguro: ' + describeNativeFailure(error));
  process.exitCode = 1;
} finally {
  if (payload) {
    try {
      await payload.destroy();
    } catch (error) {
      console.error('Falha no encerramento: ' + describeNativeFailure(error));
      process.exitCode = 1;
    }
  }
}
