import assert from 'node:assert/strict';
import test from 'node:test';
import { readNativeAdminIdentity } from './native-admin-identity.mts';

const identity = { id: 7, email: 'editor@example.test', collection: 'users', _strategy: 'ntc-native-mfa' };
test('consulta parametrizada retorna apenas a identidade administrativa mínima', async () => {
  const client = { async query(sql, values) {
    assert.equal(sql, 'SELECT email FROM public.users WHERE id = $1');
    assert.deepEqual(values, [7]);
    return { rows: [{ email: identity.email, password: 'not projected', role: 'editor' }] };
  } };
  assert.deepEqual(await readNativeAdminIdentity(client, { id: 7 }), identity);
});
test('mantém IDs textuais compatíveis com a autoridade de identidade', async () => {
  const client = { async query(sql, values) {
    assert.deepEqual(values, ['7']);
    return { rows: [{ email: identity.email }] };
  } };
  assert.deepEqual(await readNativeAdminIdentity(client, { id: '7' }), { ...identity, id: '7' });
});
test('ator inválido não consulta o banco', async () => {
  const client = { async query() { assert.fail('unexpected query'); } };
  for (const actor of [null, [], {}, { id: 0 }, { id: -1 }, { id: NaN }, { id: 1.5 }, { id: '' }, { id: ' 7' }, { id: true }]) {
    assert.equal(await readNativeAdminIdentity(client, actor), null);
  }
});
test('ausência, duplicidade ou email inválido não produz identidade', async () => {
  for (const rows of [[], [null], [{ email: null }], [{ email: 7 }], [{ email: identity.email }, { email: identity.email }]]) {
    assert.equal(await readNativeAdminIdentity({ async query() { return { rows }; } }, { id: 7 }), null);
  }
});
test('falha SQL não é convertida em uma identidade autorizada', async () => {
  await assert.rejects(readNativeAdminIdentity({ async query() { throw new Error('db unavailable'); } }, { id: 7 }), /db unavailable/);
});
