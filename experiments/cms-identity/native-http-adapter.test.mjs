import assert from 'node:assert/strict';
import test from 'node:test';
import { dispatchValidatedNativeHttp } from './native-http-adapter.mts';
import { response } from './native-http-request.mts';

const origin = 'http://127.0.0.1:3000';
const admissionKey = Buffer.alloc(32, 7);
const data = { email: 'fixture@example.invalid', password: 'fixture' };
function request(path, body, headers = {}) {
  return new Request(origin + path, {
    method: 'POST',
    headers: { host: '127.0.0.1:3000', origin, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}
function fixture() {
  const calls = [];
  const payload = {};
  const cookies = {};
  const options = { origin, mfaContext: { admissionKey, scope: 'fixture' } };
  const ports = {
    async load() { calls.push('load'); return payload; },
    async admit(actual, key, email) {
      assert.equal(actual, payload);
      assert.equal(key, admissionKey);
      calls.push(['admit', email]);
      return true;
    },
    cookies(actual) { assert.equal(actual, payload); return cookies; },
    async login(actual, credentials) {
      assert.equal(actual, payload);
      assert.deepEqual(credentials, data);
      calls.push('login');
      return { token: 'fixture-token' };
    },
    sessionCookie(actual, token) {
      assert.equal(actual, cookies);
      assert.equal(token, 'fixture-token');
      calls.push('cookie');
      return 'fixture=token; HttpOnly';
    },
    readToken: () => 'fixture-token',
    mfa: () => ({ authorize: async (_token, _action, _resource, work) => work({}, { id: 42, role: 'editor' }, { sid: 'fixture' }) }),
    async audit(_payload, action, outcome) { calls.push([action, outcome]); },
    denied: () => new Error('denied'),
    knownDenial: () => false,
    response,
  };
  return { calls, options, ports, run: (req) => dispatchValidatedNativeHttp(req, options, () => {
    calls.push('ports');
    return ports;
  }) };
}

test('invalid transport never reads MFA context or constructs framework ports', async () => {
  const f = fixture();
  Object.defineProperty(f.options, 'mfaContext', { get: () => assert.fail('context read before validation') });
  for (const [req, status] of [
    [request('/api/users/login', data, { authorization: 'Bearer injected' }), 403],
    [request('/api/users/login?overrideAccess=true', data), 404],
    [request('/api/users/login', { ...data, overrideAccess: true }), 400],
  ]) {
    assert.equal((await f.run(req)).status, status);
  }
  assert.deepEqual(f.calls, []);
});

test('accepted login preserves admission, cookie and safe response order', async () => {
  const f = fixture();
  const result = await f.run(request('/api/users/login', data));
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { assurance: 'password' });
  assert.equal(result.headers.get('set-cookie'), 'fixture=token; HttpOnly');
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(f.calls, ['ports', 'load', ['admit', data.email], 'login', 'cookie']);
});

test('optional content service validates and runs under the real dispatch authorization', async () => {
  const f = fixture();
  f.options.contentReader = {
    validate(input) { f.calls.push('validate'); return input.command === 'read'; },
    read(_client, actor, input) { f.calls.push('read'); return { actor: actor.id, command: input.command }; },
  };
  const invalid = await f.run(request('/api/ntc/admin/content', { command: 'write' }));
  assert.equal(invalid.status, 400);
  assert.deepEqual(f.calls, ['validate']);
  f.calls.length = 0;
  const accepted = await f.run(request('/api/ntc/admin/content', { command: 'read' }));
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { actor: 42, command: 'read' });
  assert.deepEqual(f.calls, ['validate', 'ports', 'load', ['admit', null], 'read']);
});

test('failed login returns a safe error without issuing a cookie', async () => {
  const f = fixture();
  f.ports.login = async () => { throw new Error('internal secret'); };
  const result = await f.run(request('/api/users/login', data));
  assert.equal(result.status, 500);
  assert.deepEqual(await result.json(), { error: 'authentication_failed' });
  assert.equal(result.headers.get('set-cookie'), null);
  assert.deepEqual(f.calls, ['ports', 'load', ['admit', data.email], ['http.error', 'error']]);
});
