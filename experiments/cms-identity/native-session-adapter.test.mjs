import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeSessionAdapter } from './native-session-adapter.mts';
import { SessionDenied } from './native-session-service.mts';

const user = { id: 42, _sid: 'sid', role: 'editor' };
const input = { email: 'fixture@example.test', password: 'fixture' };
function fixture() {
  const calls = [];
  const client = {};
  const session = { id: 42, sid: 'sid', fresh: true };
  const ports = {
    requireClosed(payload) {
      calls.push(['closed', payload]);
      if (!payload.allowed) throw new Error('closed fixture required');
    },
    async authenticate(payload, token) {
      calls.push(['authenticate', payload, token]);
      return user;
    },
    async persisted(payload, actual) {
      calls.push(['persisted', payload, actual]);
      return true;
    },
    async absent(payload, id, sid) {
      calls.push(['absent', payload, id, sid]);
      return true;
    },
    async transaction(payload, work) {
      calls.push(['transaction', payload]);
      const result = await work({
        account: async () => ({ id: 42, status: 'active', _verified: true }),
        login: async () => 'fixture-token',
        authenticate: async () => user,
        present: async () => true,
        logout: async () => true,
        audit: async (action, id) => { calls.push(['audit', action, id]); },
      });
      calls.push(['commit', payload]);
      return result;
    },
    async locked(payload, token, work) {
      calls.push(['locked', payload, token]);
      return work(client, session);
    },
  };
  return { adapter: createNativeSessionAdapter(ports), calls, client, session, ports };
}

test('login, logout and inspection preserve the service and post-commit checks', async () => {
  const { adapter, calls } = fixture();
  const payload = { allowed: true };
  assert.deepEqual(await adapter.loginNativeSession(payload, input, true), { token: 'fixture-token' });
  assert.equal(await adapter.logoutNativeSession(payload, 'fixture-token', true), true);
  assert.deepEqual(await adapter.inspectNativeSession(payload, 'fixture-token'), { id: 42, role: 'editor', assurance: 'password' });
  assert.deepEqual(calls, [
    ['closed', payload], ['transaction', payload], ['audit', 'login', 42], ['commit', payload],
    ['authenticate', payload, 'fixture-token'], ['persisted', payload, user],
    ['closed', payload], ['transaction', payload], ['audit', 'logout', 42], ['commit', payload],
    ['absent', payload, 42, 'sid'], ['closed', payload],
    ['authenticate', payload, 'fixture-token'], ['persisted', payload, user],
  ]);
});

test('closed fixture guard rejects operations before any trusted persistence call', async () => {
  const { adapter, calls } = fixture();
  const payload = { allowed: false };
  await assert.rejects(adapter.loginNativeSession(payload, input), /closed fixture required/);
  await assert.rejects(adapter.logoutNativeSession(payload, 'token'), /closed fixture required/);
  await assert.rejects(adapter.inspectNativeSession(payload, 'token'), /closed fixture required/);
  await assert.rejects(adapter.withNativeSessionLock(payload, 'token', async () => assert.fail()), /closed fixture required/);
  assert.deepEqual(calls, Array.from({ length: 4 }, () => ['closed', payload]));
  await assert.rejects(adapter.loginNativeSession(payload, {}), SessionDenied);
  assert.equal(calls.length, 4);
});

test('lock and session operations share the queue per payload, not across payloads', async () => {
  const { adapter, calls, client, session } = fixture();
  const a = { allowed: true }, b = { allowed: true };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const first = adapter.withNativeSessionLock(a, 'token', async (actualClient, actualSession) => {
    assert.equal(actualClient, client);
    assert.equal(actualSession, session);
    await gate;
    throw new Error('lock failure');
  });
  const rejected = assert.rejects(first, /lock failure/);
  const login = adapter.loginNativeSession(a, input);
  const logout = adapter.logoutNativeSession(a, 'token');
  assert.equal(await adapter.withNativeSessionLock(b, 'token', async () => 7), 7);
  assert.equal(calls.some(([name, payload]) => name === 'transaction' && payload === a), false);
  release();
  await rejected;
  assert.deepEqual(await login, { token: 'fixture-token' });
  assert.equal(await logout, true);
  assert.equal(calls.filter(([name, payload]) => name === 'transaction' && payload === a).length, 2);
});
