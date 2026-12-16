import assert from 'node:assert/strict';
import test from 'node:test';
import { readNativeAccountChange, readNativeLoginInput, isNativeSessionToken } from './native-identity-inputs.mts';

test('alterações de conta preservam pares de campo e valor e IDs int32', () => {
  for (const [field, values] of [['role', ['administrator', 'editor', 'author']], ['status', ['active', 'suspended']]]) {
    for (const value of values) {
      const input = { actorId: 1, targetId: 2147483647, field, value };
      assert.deepEqual(readNativeAccountChange(input), input);
      assert.notEqual(readNativeAccountChange(input), input);
    }
  }
  const base = { actorId: 1, targetId: 2, field: 'role', value: 'author' };
  for (const input of [null, {}, { ...base, actorId: '1' }, { ...base, targetId: 2147483648 }, { ...base, targetId: 0 }, { ...base, actorId: 1.5 }, { ...base, value: 'active' }, { ...base, field: 'status' }, { ...base, assurance: 'mfa' }]) {
    assert.equal(readNativeAccountChange(input), null);
  }
});

test('login normaliza somente o email e mantém limites e chaves fechadas', () => {
  assert.deepEqual(readNativeLoginInput({ email: ' USER@EXAMPLE.COM ', password: ' pass ' }), { email: 'user@example.com', password: ' pass ' });
  assert.deepEqual(readNativeLoginInput({ email: 'a'.repeat(254), password: 'b'.repeat(256) }), { email: 'a'.repeat(254), password: 'b'.repeat(256) });
  for (const input of [null, [], {}, { email: 1, password: 'x' }, { email: 'x', password: null }, { email: 'a'.repeat(255), password: 'x' }, { email: 'x', password: 'b'.repeat(257) }, { email: 'x', password: 'y', role: 'administrator' }]) {
    assert.equal(readNativeLoginInput(input), null);
  }
});

test('token mantém o formato e orçamento de caracteres sem autenticar o JWT', () => {
  assert.equal(isNativeSessionToken('a.B_2.c-3'), true);
  assert.equal(isNativeSessionToken('a'.repeat(8188) + '.b.c'), true);
  for (const token of [null, 123, '', 'a.b', 'a..c', 'a.b.c.d', 'a.b.c=', ' a.b.c', 'a'.repeat(8189) + '.b.c']) {
    assert.equal(isNativeSessionToken(token), false);
  }
});
