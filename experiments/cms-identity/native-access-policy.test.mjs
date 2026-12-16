import assert from 'node:assert/strict';
import test from 'node:test';
import { nativeRoles, nativeStates, isNativeRole, permitsNativeAction } from './native-access-policy.mts';
import { createNativeIdentityBoundary, permitsNativeAction as boundaryPolicy } from './native-identity-boundary.mjs';

const actor = (role, id = 1) => ({ id, role, status: 'active', assurance: 'mfa' });
const matrix = [
  ['admin.access', [true, true, true]],
  ['account.invite', [true, false, false]],
  ['account.change-role', [true, false, false]],
  ['account.suspend', [true, false, false]],
  ['session.revoke-other', [true, false, false]],
  ['audit.read', [true, false, false]],
  ['draft.create', [true, true, true]],
  ['media.ingest', [true, true, true]],
  ['media.decide', [true, true, false]],
  ['draft.read', [true, true, false]],
  ['draft.update', [true, true, false]],
  ['draft.submit', [true, true, false]],
  ['review.decide', [true, true, false]],
  ['content.publish', [true, true, false]],
  ['unknown', [false, false, false]],
];

test('matriz TypeScript preserva todos os papéis e ações da fronteira nativa', () => {
  assert.equal(boundaryPolicy, permitsNativeAction);
  assert.deepEqual(nativeRoles, ['administrator', 'editor', 'author']);
  assert.deepEqual(nativeStates, ['active', 'suspended']);
  assert.ok(Object.isFrozen(nativeRoles) && Object.isFrozen(nativeStates));
  for (const [action, expected] of matrix) {
    assert.deepEqual(nativeRoles.map((role) => permitsNativeAction(actor(role), action, { ownerId: 2 })), expected, action);
  }
  const boundary = createNativeIdentityBoundary();
  boundary.collections[0].fields[0].options.push('unknown');
  assert.deepEqual(createNativeIdentityBoundary().collections[0].fields[0].options, [...nativeRoles]);
  assert.equal(isNativeRole('unknown'), false);
});

test('matriz TypeScript exige MFA ativo e preserva identidade estrita sem coerção', () => {
  for (const subject of [null, undefined, [], {}, 1, 'administrator',
    { ...actor('administrator'), assurance: 'password' },
    { ...actor('administrator'), status: 'suspended' }, actor('unknown'), actor('administrator', 0)]) {
    for (const [action] of matrix)
      assert.equal(permitsNativeAction(subject, action, { ownerId: 1 }), false);
  }
  for (const action of ['draft.read', 'draft.update', 'draft.submit']) {
    assert.equal(permitsNativeAction(actor('author'), action, { ownerId: 1 }), true);
    assert.equal(permitsNativeAction(actor('author', '1'), action, { ownerId: '1' }), true);
    for (const ownerId of ['1', '', ' 1', 0, -1, 1.5, null, undefined, Number.MAX_SAFE_INTEGER + 1])
      assert.equal(permitsNativeAction(actor('author'), action, { ownerId }), false);
    assert.equal(permitsNativeAction(actor('administrator'), action), false);
  }
  assert.equal(permitsNativeAction(actor('editor'), 'media.decide', { ownerId: 1 }), true);
  assert.equal(permitsNativeAction(actor('author'), 'media.decide', { ownerId: 1 }), false);
  assert.equal(permitsNativeAction(actor('editor'), 'media.decide'), false);
  assert.equal(permitsNativeAction(actor('administrator'), { toString: () => 'admin.access' }), false);
});
