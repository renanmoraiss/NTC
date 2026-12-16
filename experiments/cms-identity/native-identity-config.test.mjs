import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeIdentityBoundary, permitsNativeAction } from './native-identity-boundary.mts';
import { createNativeMfaBoundary } from './native-mfa-boundary.mts';
import { permitsNativeAction as policy } from './native-access-policy.mts';

test('configuração TypeScript conserva identidade única, acesso fechado e tempos de sessão', () => {
  const boundary = createNativeIdentityBoundary();
  assert.deepEqual(boundary.admin, { disable: true, user: 'users' });
  assert.deepEqual(boundary.graphQL, { disable: true });
  assert.equal(boundary.collections.length, 1);
  const users = boundary.collections[0];
  assert.equal(users.slug, 'users');
  assert.equal(users.endpoints, false);
  assert.equal(Object.hasOwn(users.auth, 'disableLocalStrategy'), false);
  assert.deepEqual(users.auth, {
    useAPIKey: false, useSessions: true,
    verify: true, maxLoginAttempts: 5, lockTime: 900000, tokenExpiration: 28800,
  });
  assert.deepEqual(Object.keys(users.access).sort(), ['admin', 'create', 'delete', 'read', 'readVersions', 'unlock', 'update']);
  for (const access of Object.values(users.access)) assert.equal(access({ req: { user: { role: 'administrator' } } }), false);
  assert.deepEqual(users.fields.map(({ name, options }) => ({ name, options })), [
    { name: 'role', options: ['administrator', 'editor', 'author'] },
    { name: 'status', options: ['active', 'suspended'] },
  ]);
  for (const field of users.fields) {
    assert.equal(field.required, true);
    assert.equal(field.saveToJWT, false);
    assert.equal(field.access.create(), false);
    assert.equal(field.access.update(), false);
  }
  assert.equal(permitsNativeAction, policy);
});

test('configuração TypeScript MFA conserva campos privados sem modificar a base', () => {
  const first = createNativeMfaBoundary();
  const users = first.collections[0];
  const sessions = users.fields.find((field) => field.name === 'sessions');
  assert.equal(sessions.type, 'array');
  assert.deepEqual(sessions.fields.map(({ name, type }) => ({ name, type })), [
    { name: 'mfa_factor', type: 'text' }, { name: 'mfa_seen', type: 'date' },
  ]);
  for (const field of sessions.fields) {
    assert.equal(field.hidden, true);
    assert.equal(field.saveToJWT, false);
    assert.deepEqual(Object.keys(field.access).sort(), ['create', 'read', 'update']);
    for (const access of Object.values(field.access)) assert.equal(access(), false);
  }
  sessions.fields[0].hidden = false;
  assert.equal(createNativeMfaBoundary().collections[0].fields[2].fields[0].hidden, true);
  assert.equal(createNativeIdentityBoundary().collections[0].fields.length, 2);
});
