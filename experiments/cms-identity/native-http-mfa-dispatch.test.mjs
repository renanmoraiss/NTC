import assert from 'node:assert/strict';
import { createHmac, createSecretKey } from 'node:crypto';
import test from 'node:test';
import {
  dispatchNativeMfa,
  draftSessionBinding,
  matchesDraftSession,
} from './native-http-mfa-dispatch.mts';

const token = 'internal-token';
const rotated = { token: 'rotated-token', tokenExpiration: 37, sid: 'private-sid' };
const actor = { id: 12, role: 'editor' };
const calls = [];
const ports = {
  response: (status, body) => Response.json(body, { status }),
  navigation: (value) => ({ role: value.role, operationsEnabled: false }),
  cookie: (value, expiration) => {
    calls.push([value, expiration]);
    return 'session=' + value;
  },
  denied: () => new Error('session denied'),
};
const run = (path, mfa, data = {}) => dispatchNativeMfa(path, data, token, mfa, ports);

test('binding preserves digest domain and rejects invalid or different values', () => {
  const key = createSecretKey(Buffer.alloc(32, 5));
  const session = { sid: 'session-a' };
  const value = draftSessionBinding(key, 'scope', actor, session);
  const legacy = createHmac('sha256', key)
    .update(JSON.stringify(['ntc:draft-session:v1', 'scope', 12, 'editor', 'session-a']))
    .digest('hex');
  assert.equal(value, legacy);
  assert.ok(matchesDraftSession(value, legacy));
  assert.equal(matchesDraftSession(value, 'bad'), false);
  assert.equal(matchesDraftSession('A'.repeat(64), value), false);
  assert.equal(matchesDraftSession(value, draftSessionBinding(key, 'other', actor, session)), false);
  assert.equal(matchesDraftSession(value, draftSessionBinding(key, 'scope', actor, { sid: 'b' })), false);
});

test('access and navigation use server-defined actions and the authorized actor', async () => {
  const actions = [];
  const mfa = {
    async authorize(value, action, resource, work) {
      assert.equal(value, token);
      assert.equal(resource, undefined);
      actions.push(action);
      return work ? work({}, actor) : action === 'admin.access';
    },
  };
  assert.deepEqual(await (await run('/api/ntc/access', mfa)).json(), { allowed: true });
  assert.equal((await run('/api/ntc/audit-access', mfa)).status, 403);
  assert.deepEqual(await (await run('/api/ntc/admin/navigation', mfa)).json(), {
    role: 'editor', operationsEnabled: false,
  });
  assert.deepEqual(actions, ['admin.access', 'audit.read', 'admin.access']);
  assert.equal((await run('/api/ntc/admin/navigation', { authorize: async () => false })).status, 403);
});

test('rotation routes set cookie with actual expiration without leaking token or SID in body', async () => {
  for (const [route, method] of [['activate', 'activate'], ['verify', 'prove'], ['recover', 'recover'], ['regenerate', 'regenerate']]) {
    const recoveryCodes = method === 'activate' || method === 'regenerate' ? ['code'] : undefined;
    const mfa = {
      [method]: async (value, code) => {
        assert.equal(value, token);
        assert.equal(code, '001234');
        return { ...rotated, recoveryCodes };
      },
    };
    const result = await run('/api/ntc/mfa/' + route, mfa, { code: '001234' });
    assert.equal(result.status, 200);
    assert.equal(result.headers.get('set-cookie'), 'session=rotated-token');
    assert.deepEqual(await result.json(), recoveryCodes ? { assurance: 'mfa', recoveryCodes } : { assurance: 'mfa' });
    assert.deepEqual(calls.at(-1), ['rotated-token', 37]);
  }
});

test('enrollment, revocation and denied rotation preserve response behavior', async () => {
  const mfa = { begin: async () => ({ pending: true }), revokeOthers: async () => ({ revoked: 3 }) };
  assert.deepEqual(await (await run('/api/ntc/mfa/enroll', mfa)).json(), { pending: true });
  assert.deepEqual(await (await run('/api/ntc/sessions/revoke-others', mfa)).json(), { revoked: 3 });
  assert.equal((await run('/api/ntc/sessions/revoke-others', { revokeOthers: async () => false })).status, 403);
  await assert.rejects(run('/api/ntc/mfa/enroll', { begin: async () => false }), /session denied/);
  await assert.rejects(run('/api/ntc/mfa/verify', { prove: async () => false }), /session denied/);
  assert.equal((await run('/api/ntc/unknown', {})).status, 404);
});
