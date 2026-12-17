import assert from 'node:assert/strict';
import test from 'node:test';
import { authenticateNativeSession } from './native-session-authentication.mts';

const token = 'header.payload.signature';
const user = { collection: 'users', status: 'active', _verified: true, id: 42, _sid: 'sid', role: 'editor' };
function fixture({ transactionID = 'tx', returnedUser = user, before, during } = {}) {
  const calls = [];
  const request = { transactionID };
  let headers;
  const ports = {
    async createRequest(actual, id) {
      calls.push(['request', id]);
      headers = actual;
      assert.equal(headers.get('Authorization'), 'Bearer ' + token);
      assert.equal(headers.get('DisableAutologin'), 'true');
      if (before) before(request);
      return request;
    },
    async authenticate(actual, req) {
      calls.push('authenticate');
      assert.equal(actual, headers);
      assert.equal(req, request);
      if (during) during(request);
      return { user: returnedUser };
    },
  };
  const guard = async (work) => {
    calls.push('guard');
    return work();
  };
  return { calls, ports, guard };
}

test('preserves the native authenticated user and guards both Payload calls', async () => {
  const f = fixture();
  assert.equal(await authenticateNativeSession(token, 'tx', f.ports, f.guard), user);
  assert.deepEqual(f.calls, ['guard', ['request', 'tx'], 'guard', 'authenticate']);
  const unlocked = fixture();
  assert.equal(await authenticateNativeSession(token, undefined, unlocked.ports), user);
  assert.deepEqual(unlocked.calls, [['request', undefined], 'authenticate']);
});

test('malformed tokens never call the trusted ports', async () => {
  for (const input of [null, 42, '', 'bad', 'a.b.c\n', 'a.b.' + 'x'.repeat(8192)]) {
    const f = fixture();
    assert.equal(await authenticateNativeSession(input, 'tx', f.ports, f.guard), null);
    assert.deepEqual(f.calls, []);
  }
});

test('transaction mismatch before or after authentication denies the result', async () => {
  const replace = (req) => { req.transactionID = 'other'; };
  const f = fixture({ before: replace });
  assert.equal(await authenticateNativeSession(token, 'tx', f.ports, f.guard), null);
  assert.deepEqual(f.calls, ['guard', ['request', 'tx']]);
  const g = fixture({ during: replace });
  assert.equal(await authenticateNativeSession(token, 'tx', g.ports, g.guard), null);
  assert.deepEqual(g.calls, ['guard', ['request', 'tx'], 'guard', 'authenticate']);
});

test('rejects missing, inactive, unverified or malformed user evidence', async () => {
  for (const returnedUser of [null, {}, { ...user, collection: 'other' }, { ...user, status: 'suspended' }, { ...user, _verified: 'true' }, { ...user, id: '42' }, { ...user, id: 1.5 }, { ...user, _sid: null }]) {
    const f = fixture({ returnedUser });
    assert.equal(await authenticateNativeSession(token, 'tx', f.ports, f.guard), null);
  }
});

test('transaction guard errors propagate without returning authentication evidence', async () => {
  const failure = new Error('transaction replaced');
  const f = fixture();
  await assert.rejects(authenticateNativeSession(token, 'tx', f.ports, async () => { throw failure; }), (error) => error === failure);
  assert.deepEqual(f.calls, []);
});
