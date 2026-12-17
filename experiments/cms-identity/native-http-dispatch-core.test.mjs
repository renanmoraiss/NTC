import assert from 'node:assert/strict';
import test from 'node:test';
import { createSecretKey } from 'node:crypto';
import { dispatchNativeHttpCore } from './native-http-dispatch-core.mts';
import { withValidatedNativeHttpRequest } from './native-http-request.mts';

const key = createSecretKey(Buffer.alloc(32, 5));
function fixture() {
  const calls = [];
  const actor = { id: 12, role: 'editor' };
  const payload = {};
  const options = {
    admissionKey: key, scope: 'fixture',
    draftWriter: { run: () => { calls.push('write'); return { status: 201, body: { id: 2 } }; } },
    mediaRights: { run: () => { calls.push('rights'); return { status: 200, body: { ok: true } }; } },
    contentReader: { read: () => { calls.push('read'); return { items: [] }; } },
  };
  const ports = {
    load: async () => { calls.push('load'); return payload; },
    admit: async (_payload, _key, email) => { calls.push(['admit', email]); return true; },
    cookies: () => ({}),
    login: async () => { calls.push('login'); return { token: 'secret-token' }; },
    logout: async () => { calls.push('logout'); },
    sessionCookie: (_, token) => 'session=' + token,
    expiredCookie: () => 'session=; Max-Age=0',
    readToken: (cookie) => cookie ? 'token' : null,
    mfa: () => ({ authorize: async (_token, action, _resource, work) => {
      calls.push(action); return work({}, actor, { sid: 'sid' });
    } }),
    mfaResponse: async () => Response.json({ error: 'forbidden' }, { status: 403 }),
    audit: async (_payload, action, outcome) => { calls.push([action, outcome]); },
    denied: () => new Error('denied'),
    knownDenial: (error) => error instanceof Error && error.message === 'denied',
    response: (status, body) => Response.json(body, { status }),
  };
  const run = (path, data = {}, headers = { cookie: 'session=x' }) => dispatchNativeHttpCore(
    new Request('http://localhost' + path, { headers }),
    { ok: true, path, data, login: path.endsWith('/login'), content: path.endsWith('/content'), draft: path.endsWith('/drafts'), rights: path.endsWith('/rights') },
    options, ports,
  );
  return { calls, ports, options, run };
}

test('rejected transport and admission never reach authentication', async () => {
  const f = fixture();
  const denied = Response.json({}, { status: 403 });
  assert.equal(await dispatchNativeHttpCore(new Request('http://localhost'), { ok: false, response: denied }, f.options, f.ports), denied);
  assert.deepEqual(f.calls, []);
  f.ports.admit = async () => false;
  assert.equal((await f.run('/api/users/login')).status, 429);
  assert.deepEqual(f.calls, ['load']);
});

test('login and logout preserve safe body and cookie semantics', async () => {
  const f = fixture();
  const login = await f.run('/api/users/login', { email: 'user@example.invalid', password: 'secret' });
  assert.deepEqual(await login.json(), { assurance: 'password' });
  assert.equal(login.headers.get('set-cookie'), 'session=secret-token');
  assert.deepEqual(f.calls, ['load', ['admit', 'user@example.invalid'], 'login']);
  const logout = await f.run('/api/users/logout');
  assert.deepEqual(await logout.json(), { signedOut: true });
  assert.equal(logout.headers.get('set-cookie'), 'session=; Max-Age=0');
});

test('editorial binding blocks stale sessions before writing and remains server-derived', async () => {
  const f = fixture();
  const check = await f.run('/api/ntc/admin/drafts', { command: 'session-check' });
  const { binding } = await check.json();
  assert.match(binding, /^[a-f0-9]{64}$/);
  assert.equal(check.headers.get('x-ntc-draft-session'), binding);
  assert.ok(!f.calls.includes('write'));
  const stale = await f.run('/api/ntc/admin/drafts', { command: 'create' }, { cookie: 'x', 'x-ntc-draft-session': '0'.repeat(64) });
  assert.equal(stale.status, 403);
  assert.equal(stale.headers.get('x-ntc-draft-session'), null);
  assert.ok(!f.calls.includes('write'));
  const created = await f.run('/api/ntc/admin/drafts', { command: 'create' }, { cookie: 'x', 'x-ntc-draft-session': binding });
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('x-ntc-draft-session'), binding);
  assert.ok(f.calls.includes('draft.create'));
  assert.ok(f.calls.includes('write'));
});

test('MFA denial never invokes editorial effects and is audited', async () => {
  const f = fixture();
  f.ports.mfa = () => ({ authorize: async () => false });
  for (const path of ['/api/ntc/admin/content', '/api/ntc/admin/drafts', '/api/ntc/admin/media/rights', '/api/ntc/access']) {
    assert.equal((await f.run(path)).status, 403);
  }
  assert.equal(f.calls.filter((call) => Array.isArray(call) && call[0] === 'http.denial').length, 4);
  assert.ok(!f.calls.some((call) => ['write', 'read', 'rights'].includes(call)));
  const allowed = fixture();
  assert.deepEqual(await (await allowed.run('/api/ntc/admin/content')).json(), { items: [] });
  assert.deepEqual(await (await allowed.run('/api/ntc/admin/media/rights')).json(), { ok: true });
});

test('authentication errors and audit failures return sanitized responses', async () => {
  const f = fixture();
  const missing = await f.run('/api/users/logout', {}, {});
  assert.equal(missing.status, 401);
  assert.deepEqual(await missing.json(), { error: 'authentication_failed' });
  f.ports.login = async () => { throw new Error('private database detail'); };
  const failed = await f.run('/api/users/login');
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: 'authentication_failed' });
  assert.ok(f.calls.some((call) => Array.isArray(call) && call[0] === 'http.error'));
  f.ports.audit = async () => { throw new Error('private audit detail'); };
  assert.equal((await f.run('/api/users/logout', {}, {})).status, 500);
});

const origin = 'http://127.0.0.1:3201';
function transportRequest(path, body = '{}', overrides = {}) {
  return new Request(origin + path, {
    method: 'POST',
    body,
    headers: { host: '127.0.0.1:3201', origin, 'content-type': 'application/json' },
    ...overrides,
  });
}

test('transport rejection does not construct authentication or framework bindings', async () => {
  const cases = [
    [transportRequest('/api/ntc/access', '{}', { headers: { origin: 'https://other.invalid' } }), 403],
    [transportRequest('/api/ntc/access?override=1'), 404],
    [transportRequest('/api/ntc/access', '{}', { headers: { host: '127.0.0.1:3201', origin, 'content-type': 'text/plain' } }), 415],
    [transportRequest('/api/ntc/access', '{'), 400],
    [transportRequest('/api/ntc/access', JSON.stringify({ extra: 'x'.repeat(4096) })), 413],
    [transportRequest('/api/ntc/admin/content'), 404],
  ];
  let bindings = 0;
  for (const [request, status] of cases) {
    const result = await withValidatedNativeHttpRequest(request, { origin }, async () => {
      bindings++;
      throw new Error('Authentication context must not be read');
    });
    assert.equal(result.status, status);
    assert.equal(result.headers.get('cache-control'), 'private, no-store');
    assert.equal(result.headers.get('set-cookie'), null);
  }
  assert.equal(bindings, 0);
});

test('valid transport constructs bindings once and delegates to the actual dispatch core', async () => {
  const f = fixture();
  const request = transportRequest('/api/users/login', JSON.stringify({ email: 'fixture@example.invalid', password: 'synthetic' }));
  let bindings = 0;
  const result = await withValidatedNativeHttpRequest(request, { origin }, (parsed) => {
    bindings++;
    assert.equal(parsed.login, true);
    return dispatchNativeHttpCore(request, parsed, f.options, f.ports);
  });
  assert.equal(bindings, 1);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { assurance: 'password' });
  assert.deepEqual(f.calls, ['load', ['admit', 'fixture@example.invalid'], 'login']);
});
