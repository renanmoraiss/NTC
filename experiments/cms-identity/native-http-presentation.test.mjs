import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeHttpPresentation } from './native-http-presentation.mts';

class SessionDenied extends Error {}
const options = {
  collectionAuthConfig: { tokenExpiration: 3600, cookies: { sameSite: 'Strict' } },
  cookiePrefix: 'fixture',
};
function fixture() {
  const calls = [];
  const presentation = createNativeHttpPresentation({
    generateCookie(input) {
      calls.push(['cookie', input]);
      return 'fixture=token; HttpOnly';
    },
    generateExpiredCookie(input) {
      calls.push(['expired', input]);
      return 'fixture=; Max-Age=0';
    },
    listCollections(canInvite) {
      calls.push(['navigation', canInvite]);
      return ['fixture'];
    },
    SessionDenied,
  });
  return { calls, presentation };
}

test('password and logout cookies preserve trusted options', () => {
  const f = fixture();
  assert.equal(f.presentation.sessionCookie(options, 'token'), 'fixture=token; HttpOnly');
  assert.equal(f.presentation.expiredCookie(options), 'fixture=; Max-Age=0');
  assert.deepEqual(f.calls, [['cookie', { ...options, token: 'token' }], ['expired', options]]);
});

test('MFA cookie uses the rotated token and bounded expiry without changing auth config', async () => {
  const f = fixture();
  const before = structuredClone(options);
  const mfa = { prove: async () => ({ token: 'rotated', tokenExpiration: 30 }) };
  const result = await f.presentation.mfaResponse('/api/ntc/mfa/verify', { code: 'fixture' }, 'old', mfa, options);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { assurance: 'mfa' });
  assert.equal(result.headers.get('set-cookie'), 'fixture=token; HttpOnly');
  assert.deepEqual(f.calls, [['cookie', { ...options, collectionAuthConfig: { ...options.collectionAuthConfig, tokenExpiration: 30 }, token: 'rotated' }]]);
  assert.deepEqual(options, before);
});

test('failed MFA emits no cookie and credential failures remain distinct from internal errors', async () => {
  const f = fixture();
  await assert.rejects(f.presentation.mfaResponse('/api/ntc/mfa/verify', {}, 'old', { prove: async () => false }, options), SessionDenied);
  assert.deepEqual(f.calls, []);
  assert.equal(f.presentation.knownDenial(f.presentation.denied()), true);
  for (const name of ['AuthenticationError', 'LockedAuth', 'UnverifiedEmail', 'ValidationError']) {
    assert.equal(f.presentation.knownDenial({ name }), true);
  }
  for (const error of [null, undefined, 'AuthenticationError', new Error('internal'), { name: 42 }]) {
    assert.equal(f.presentation.knownDenial(error), false);
  }
});

test('navigation uses the original permission policy and keeps operations disabled', async () => {
  for (const role of ['administrator', 'editor']) {
    const f = fixture();
    const mfa = { authorize: async (_token, _action, _resource, work) => work({}, { id: 42, role, status: 'active', assurance: 'mfa' }) };
    const result = await f.presentation.mfaResponse('/api/ntc/admin/navigation', {}, 'token', mfa, options);
    assert.deepEqual(await result.json(), { collections: ['fixture'], operationsEnabled: false });
    assert.deepEqual(f.calls, [['navigation', role === 'administrator']]);
    assert.equal(result.headers.get('set-cookie'), null);
  }
});
